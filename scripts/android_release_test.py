"""Trava de release com Supabase, git e EAS simulados; nenhum processo externo roda."""

import contextlib
import io
import json
import runpy
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("android_release.py")
PRODUCTION = {"name": "meu-racha", "id": "fake-prod", "status": "ACTIVE_HEALTHY"}
STAGING = {"name": "meu-racha-homolog", "id": "fake-test", "status": "ACTIVE_HEALTHY"}
PROJECTS = {"projects": [PRODUCTION, STAGING]}
VERSIONS = sorted(
    path.name.split("_")[0]
    for path in (SCRIPT.parents[1] / "supabase/migrations").glob("*.sql")
)
ROWS = [{"local": version, "remote": version} for version in VERSIONS]
ALIGNED = {"migrations": ROWS}


def cli_response(body, code=0):
    return subprocess.CompletedProcess([], code, json.dumps(body), "")


class ReleaseGateTests(unittest.TestCase):
    def run_gate(
        self, *args, projects=None, production=None, staging=None, git=None
    ):
        responses = {
            "projects": projects or cli_response(PROJECTS),
            "fake-prod": production or cli_response(ALIGNED),
            "fake-test": staging or cli_response(ALIGNED),
        }
        git_output = {
            "fetch --quiet origin main": "",
            "status --porcelain": "",
            "rev-parse HEAD": "abc",
            "rev-parse origin/main": "abc",
            **(git or {}),
        }

        # Todo comando é observado e nunca executado; a trava só pode listar.
        def fake_run(argv, **kwargs):
            if argv[0] == "git":
                output = git_output[" ".join(argv[1:])]
                return subprocess.CompletedProcess(argv, output is None, output)
            if argv[:2] == ["bunx", "eas-cli"]:
                self.assertIn("--non-interactive", argv)
                return subprocess.CompletedProcess(argv, 98)
            self.assertEqual(argv[:2], ["bunx", "supabase"])
            if argv[2:4] == ["projects", "list"]:
                return responses["projects"]
            self.assertEqual(argv[2:5], ["migration", "list", "--project-ref"])
            return responses[argv[5]]

        with (
            patch.object(sys, "argv", [str(SCRIPT), *args]),
            patch.object(subprocess, "run", side_effect=fake_run) as run,
            contextlib.redirect_stdout(io.StringIO()),
            contextlib.redirect_stderr(io.StringIO()) as stderr,
        ):
            try:
                runpy.run_path(str(SCRIPT), run_name="__main__")
            except SystemExit as error:
                code = error.code
            except Exception as error:
                code = type(error).__name__
        builds = [c for c in run.call_args_list if c.args[0][1] == "eas-cli"]
        return code, len(builds), stderr.getvalue()

    def assert_blocked(self, message, **responses):
        code, builds, errors = self.run_gate(**responses)
        self.assertEqual((code, builds), (1, 0))
        self.assertIn("Bloqueado: ", errors)
        self.assertIn(message, errors)

    def test_missing_project(self):
        for project in (PRODUCTION, STAGING):
            with self.subTest(project=project["name"]):
                self.assert_blocked(
                    "não encontrado", projects=cli_response({"projects": [project]})
                )

    def test_inactive_project(self):
        inactive = {**STAGING, "status": "INACTIVE"}
        self.assert_blocked(
            "não está ativo",
            projects=cli_response({"projects": [PRODUCTION, inactive]}),
        )

    def test_local_and_remote_divergence(self):
        for side in ("local", "remote"):
            for environment in ("production", "staging"):
                with self.subTest(side=side, environment=environment):
                    body = {"migrations": [*ROWS, {side: "29990101000000"}]}
                    self.assert_blocked(
                        "divergente", **{environment: cli_response(body)}
                    )

    def test_both_environments_reported(self):
        empty = cli_response({"migrations": []})
        _, _, errors = self.run_gate(production=empty, staging=empty)
        self.assertIn("em meu-racha:", errors)
        self.assertIn("em meu-racha-homolog:", errors)

    def test_cli_failure(self):
        for step in ("projects", "production", "staging"):
            with self.subTest(step=step):
                self.assert_blocked(
                    "Consulta ao Supabase falhou", **{step: cli_response({}, 3)}
                )

    def test_invalid_json(self):
        bad = subprocess.CompletedProcess([], 0, "{invalid", "")
        for step in ("projects", "production", "staging"):
            with self.subTest(step=step):
                self.assert_blocked("JSON válido", **{step: bad})

    def test_json_root_is_not_an_object(self):
        for body in ([], None, 1, "x"):
            for step in ("projects", "production", "staging"):
                with self.subTest(body=body, step=step):
                    self.assert_blocked("objeto JSON", **{step: cli_response(body)})

    def test_missing_envelopes(self):
        self.assert_blocked("lista de projetos", projects=cli_response({}))
        self.assert_blocked("histórico", production=cli_response({}))

    def test_invalid_migration_records(self):
        rows = (
            {},
            {"local": None, "remote": None},
            {"local": 1, "remote": 1},
            {"local": "", "remote": ""},
            None,
        )
        for row in rows:
            with self.subTest(row=row):
                body = {"migrations": [*ROWS, row]}
                self.assert_blocked("divergente", staging=cli_response(body))

    def test_history_differs_from_local_files(self):
        unknown = {"local": "29990101000000", "remote": "29990101000000"}
        cases = {"empty": [], "truncated": ROWS[:-1], "unknown": [*ROWS, unknown]}
        for label, rows in cases.items():
            with self.subTest(label):
                body = {"migrations": rows}
                self.assert_blocked("divergente", staging=cli_response(body))

    def test_no_migration_files(self):
        with patch.object(Path, "glob", return_value=[]):
            self.assert_blocked("divergente", staging=cli_response({"migrations": []}))

    def test_aligned_check_only(self):
        # A pré-checagem serve em qualquer branch: não olha o git.
        dirty = {"status --porcelain": " M x", "rev-parse HEAD": "def"}
        self.assertEqual(self.run_gate("--check-only", git=dirty), (0, 0, ""))

    def test_code_outside_main(self):
        self.assert_blocked("sem commit", git={"status --porcelain": "?? x"})
        self.assert_blocked("main do GitHub", git={"rev-parse HEAD": "def"})
        self.assert_blocked("git fetch", git={"fetch --quiet origin main": None})

    def test_aligned_runs_eas(self):
        self.assertEqual(self.run_gate()[:2], (98, 1))


if __name__ == "__main__":
    unittest.main()
