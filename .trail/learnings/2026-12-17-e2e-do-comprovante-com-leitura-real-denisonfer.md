---
title: E2E do Comprovante com leitura real pela IA (local)
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - supabase/snippets/seed-jardins-roster.sql
  - supabase/snippets/seed-terca-15-12-homolog.sql
  - supabase/snippets/seed-terca-roster.sql
  - apps/mobile/app.json
  - apps/mobile/src/features/racha/screens/resenha/resenha-poster.tsx
  - packages/domain/src/resenha/resenha.test.ts
  - packages/domain/src/resenha/resenha.ts
  - ".prettierignore"
  - README.md
  - apps/mobile/.maestro/receipt-print.jpg
---

## Decided

- O runtime do `supabase start` não serve funções neste projeto: para a `read-receipt` local use `bunx supabase functions serve` (carrega `supabase/functions/.env` sozinho) e encerre no fim.
- `E2E_RECEIPT_REAL=1` no `run.ts` grava o `receipt_read_secret` no Vault e apaga ao terminar; a rotina sempre apaga (o Vault persiste entre rodadas). Fluxo real fica em `.maestro/real/` (a rotina só roda o nível de cima).
- O `addMedia` do Maestro só acha arquivo relativo ao fluxo (não aceita caminho absoluto nem variável): o `run.ts` copia o print para `real/receipt-real.jpg` (ignorado pelo git) e apaga no fim.
- Um jogador por print nos scripts: o teto é 5 envios por dia por jogador. Nome de perfil sem dígitos (constraint `display_name_is_reasonable`).

## Tried and ruled out

- `addMedia` com `${E2E_RECEIPT_IMAGE}` e caminho absoluto: "Media File Not Found".
- Dispensar o alerta "Abrir com meu racha?" com um fluxo temporário (tap em Cancelar) não curou a rotina.

## Watch out

- A mesma imagem lida duas vezes cai em `id_used` (tabela `receipt_fingerprint`); apague a reserva dos Rachas de teste para repetir um print.
- `bun e2e` de rotina falhou com o alerta do iOS cobrindo o login; causa não provada (suspeitas: deep link do `reset-password.yaml`, dois Metros no ar, outro agente no simulador).
- O `tsconfig` do mobile não cobre `.maestro/run.ts`; cheque à parte com `tsc --strict --types bun`.
