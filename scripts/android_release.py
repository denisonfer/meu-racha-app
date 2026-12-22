#!/usr/bin/env python3
"""Verifica os schemas remotos antes de gerar o AAB da loja."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
ANDROID_DIR = ROOT / "apps/mobile/android"
EXPECTED_PROJECTS = {"meu-racha", "meu-racha-homolog"}

ENV = os.environ.copy()
ENV["SUPABASE_TELEMETRY_DISABLED"] = "1"
ENV["SUPABASE_NO_UPDATE_NOTIFIER"] = "1"


class ReleaseGateError(Exception):
    pass


def cli_json(args: list[str]) -> dict[str, Any]:
    try:
        result = subprocess.run(
            ["bunx", "supabase", *args],
            cwd=ROOT,
            env=ENV,
            capture_output=True,
            check=False,
            text=True,
        )
    except OSError as error:
        raise ReleaseGateError(
            "Não foi possível iniciar o Supabase CLI via bunx."
        ) from error

    if result.returncode != 0:
        raise ReleaseGateError(
            "Consulta ao Supabase falhou; confira conexão e login. "
            "O AAB não foi gerado."
        )

    try:
        body = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ReleaseGateError(
            "O Supabase CLI não retornou JSON válido. O AAB não foi gerado."
        ) from error

    if not isinstance(body, dict):
        raise ReleaseGateError(
            "O Supabase CLI não retornou um objeto JSON. O AAB não foi gerado."
        )
    return body


def project_map() -> dict[str, dict[str, Any]]:
    result = cli_json(["projects", "list", "--output-format", "json"])
    projects = result.get("projects")
    if not isinstance(projects, list):
        raise ReleaseGateError(
            "Não foi possível ler a lista de projetos Supabase. O AAB não foi gerado."
        )

    found: dict[str, dict[str, Any]] = {}
    for project in projects:
        if isinstance(project, dict) and project.get("name") in EXPECTED_PROJECTS:
            name = project["name"]
            if name in found:
                raise ReleaseGateError(
                    f"Há mais de um projeto Supabase chamado {name}; "
                    "o AAB não foi gerado."
                )
            found[name] = project

    missing = EXPECTED_PROJECTS - found.keys()
    if missing:
        names = ", ".join(sorted(missing))
        raise ReleaseGateError(
            f"Projeto(s) não encontrado(s) na conta Supabase: {names}. "
            "O AAB não foi gerado."
        )

    for name, project in found.items():
        if project.get("status") != "ACTIVE_HEALTHY":
            raise ReleaseGateError(
                f"Projeto Supabase {name} não está ativo e saudável. "
                "O AAB não foi gerado."
            )
        if not isinstance(project.get("id"), str) or not project["id"]:
            raise ReleaseGateError(
                f"O projeto {name} não retornou um project ref válido. "
                "O AAB não foi gerado."
            )

    return found


def check_migrations(name: str, project_ref: str) -> None:
    result = cli_json(
        [
            "migration",
            "list",
            "--project-ref",
            project_ref,
            "--output-format",
            "json",
        ]
    )
    migrations = result.get("migrations")
    if not isinstance(migrations, list):
        raise ReleaseGateError(
            f"Não foi possível ler o histórico de migrations de {name}. "
            "O AAB não foi gerado."
        )

    mismatches = [
        migration
        for migration in migrations
        if not isinstance(migration, dict)
        or not isinstance(migration.get("local"), str)
        or not migration["local"]
        or migration["local"] != migration.get("remote")
    ]
    # Lista vazia ou truncada passaria na comparação linha a linha; os arquivos
    # do repositório dizem o que o CLI tinha que ter devolvido.
    expected = {
        path.name.split("_")[0]
        for path in (ROOT / "supabase/migrations").glob("*.sql")
    }
    listed = set() if mismatches else {migration["local"] for migration in migrations}
    if mismatches or not expected or listed != expected:
        versions = []
        for migration in mismatches:
            if isinstance(migration, dict):
                local = migration.get("local") or "—"
                remote = migration.get("remote") or "—"
                versions.append(f"local {local} / remoto {remote}")
        details = "; ".join(versions) or (
            "a lista do Supabase CLI não bate com os arquivos de supabase/migrations"
        )
        raise ReleaseGateError(
            f"Histórico de migrations divergente em {name}: {details}. "
            "Alinhe o schema com autorização e rode novamente. O AAB não foi gerado."
        )

    print(f"OK: histórico de migrations alinhado em {name}.")


def main() -> int:
    check_only = "--check-only" in sys.argv[1:]
    try:
        projects = project_map()
    except ReleaseGateError as error:
        print(f"Bloqueado: {error}", file=sys.stderr)
        return 1

    errors = []
    for name in sorted(EXPECTED_PROJECTS):
        try:
            check_migrations(name, projects[name]["id"])
        except ReleaseGateError as error:
            errors.append(str(error))
    if errors:
        for error in errors:
            print(f"Bloqueado: {error}", file=sys.stderr)
        return 1

    if check_only:
        print("Pré-checagem concluída; nenhum build foi iniciado.")
        return 0

    print("Schemas alinhados; iniciando bundleRelease.")
    result = subprocess.run(
        ["./gradlew", "--console=plain", ":app:bundleRelease"],
        cwd=ANDROID_DIR,
        check=False,
    )
    if result.returncode != 0:
        return result.returncode

    artifact = ANDROID_DIR / "app/build/outputs/bundle/release/app-release.aab"
    if not artifact.is_file():
        print("Gradle terminou sem gerar o AAB esperado.", file=sys.stderr)
        return 1

    digest = hashlib.sha256()
    with artifact.open("rb") as bundle:
        for chunk in iter(lambda: bundle.read(1024 * 1024), b""):
            digest.update(chunk)

    print(f"AAB gerado: {artifact.relative_to(ROOT)}")
    print(f"SHA-256: {digest.hexdigest()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
