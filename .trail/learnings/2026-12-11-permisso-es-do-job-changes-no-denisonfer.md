---
title: Permissões do job changes no workflow do GitHub Actions
author: Denisonfer
date: 2026-12-11
branch: build-setup-cicd
cost: { minutes: 135, tokens: 174975 }
touches:
  - ".github/workflows/main.yml"
  - package.json
  - docs/devops/learning-log.md
---

## Decided

O job `changes` em `.github/workflows/main.yml` usa `contents: read` e `pull-requests: read`. O `dorny/paths-filter` só lê a lista de arquivos do PR e não precisa de `write`.

## Tried and ruled out

`pull-requests: "read and write"` é inválido: cada permissão aceita apenas `read`, `write` ou `none`.

## Watch out

Quando um job declara `permissions`, toda permissão omitida vira `none`. Sem `contents: read`, o `actions/checkout` falha.
