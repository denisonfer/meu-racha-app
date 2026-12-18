---
title: "Goleiro no app (fatia 1, T4): o que o Front mostra"
author: Denisonfer
date: 2026-12-17
branch: main
touches:
  - apps/mobile/src/features/racha/hooks/use-update-racha-logistics.ts
  - apps/mobile/src/features/racha/racha-api.ts
  - apps/mobile/src/features/racha/racha-types.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
  - apps/mobile/src/features/racha/screens/logistics/logistics-form.tsx
  - apps/mobile/src/features/racha/screens/logistics/logistics-schema.test.ts
  - apps/mobile/src/features/racha/screens/logistics/logistics-schema.ts
  - apps/mobile/src/features/racha/screens/logistics/use-logistics-screen.ts
  - apps/mobile/src/features/racha/utils/racha-messages.ts
  - apps/mobile/src/lib/database.types.ts
---

## Decided

- Isenção vem do banco: `isPaymentExempt` na Presença esconde o pagou (via `showPaid`, que já é prop da linha, então `sameRowProps` cobre) e `showPayment` exige `!me.isPaymentExempt`, o que também impede a chamada a `get_payment`.
- Chave "Goleiro paga" fica dentro do bloco do Pago; o salvar manda `p_goalkeeper_pays` sempre.
- Legenda das vagas anexada ao `SPOT_LIMIT_HINT` compartilhado (Logística e Evento).

## Tried and ruled out

- Tratar `payment_exempt` em `receiptErrorMessage`: inalcançável pela UI, pois o único caminho para Pagar/Comprovante é o cartão.
- Calcular vagas no app: nada calcula; usa `confirmed_count` do banco.

## Watch out

- `bun typecheck` não cobre `*.test.ts`: fixture sem campo novo passa; só `bun test` pega.
- Cabeçalho "N confirmados" (banco, só linha) diverge de "Confirmados · N" da lista (inclui goleiro). Decisão de produto pendente.
