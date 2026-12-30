---
title: "QA no aparelho: E2E, emulador próprio e limpeza de dados"
author: Denisonfer
date: 2026-12-30
branch: feat/presenca-sorteio
touches:
  - apps/mobile/.maestro/queue-order.yaml
  - apps/mobile/.maestro/subflows/login-swap-conf.yaml
  - apps/mobile/.maestro/subflows/login-swap-draft.yaml
  - apps/mobile/.maestro/swap-confirmed.yaml
  - apps/mobile/.maestro/swap-draft.yaml
  - apps/mobile/src/app/(app)/_layout.tsx
  - "apps/mobile/src/app/(app)/racha/[id]/event/[eventId]/attendance.tsx"
  - "apps/mobile/src/app/(app)/racha/[id]/event/[eventId]/sort.tsx"
  - apps/mobile/src/features/racha/components/attendance-row.tsx
  - apps/mobile/src/features/racha/components/sort-balance-card.tsx
---

## Decided

- Emulador próprio sem avdmanager: AVD novo com o config.ini de um existente, em outra porta, e apagado no fim. App debug aponta para o Metro 8082 por `debug_http_host` + `adb reverse`; não usar `clearState`, que apaga essa preferência.
- Limpeza após E2E: apagar `event_match` antes do `racha`; perfis não cascateiam de `auth.users`; arquivos saem pela API do Storage.

## Tried and ruled out

- Filtrar usuários de teste só por `auth.users.created_at`: os do `swap-seed.ts` ficam sem data e sem e-mail; achar pelos `member` dos Rachas criados na rodada.

## Watch out

- O primeiro fluxo do `bun e2e` pode falhar em "Entrar": o bundle frio passa dos 20 s do `login.yaml`.
- Mudar `font_scale` no Android recria a tela e volta ao início; navegar de novo depois da troca.
