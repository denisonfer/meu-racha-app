---
title: EXPO_PUBLIC_REVENUECAT_KEY não chega a nenhum build
author: Denisonfer
date: 2026-12-10
branch: main
cost: { minutes: 9, tokens: 51036 }
touches:
  - docs/devops/learning-log.md
---

## Decided

- A `EXPO_PUBLIC_REVENUECAT_KEY` não está em `.env.local`, nem em `.env.production.local`, nem no shell, nem no `eas.json` (que só tem o perfil `development`). O `babel-preset-expo` (57.0.15, `build/plugins/inline-env-vars.js`) embute `EXPO_PUBLIC_*` na hora do bundle. Sem valor, fica `undefined`.
- `optionalRevenuecatKey(undefined)` deixa a chave de fora e `purchase-availability` devolve false. A compra fica escondida e o app não quebra. É o esperado até a spec 2.
- Hoje a chave só chega pelo DevHub/Homolog: o secret `STAGING_REVENUECAT_KEY` → a função `devhub-staging-config` → `staging-config.ts` → SecureStore.
- Isso responde à pergunta aberta em `docs/devops/learning-log.md:32`.

## Tried and ruled out

- Bundle de release de 05/12 (`android/app/build/generated/assets/react/release/index.android.bundle`): não tem nenhuma chave com prefixo `goog_`, `appl_` ou `test_`.

## Watch out

- Para ligar a compra na produção, grave a chave em `apps/mobile/.env.production.local` antes do build local (passo 7 do README). O build na nuvem não enxerga os `.env*.local`.
