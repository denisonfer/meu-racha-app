---
title: "QA da fatia 1 do goleiro: testes de banco extras"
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

- Testes extras em supabase/tests/goalkeeper_qa.sql (fila mista, isento com pagamento antigo e Crédito, transição com vários goleiros). Todos passam; sem bug de produto provado.

## Tried and ruled out

- Racha de teste com limite 4 e 2 de linha por Time: o banco exige outfield_per_team entre 3 e 10 e spot_limit >= 2x. Use limite 6 com 3 de linha.
- bun db:reset para provar a migration real: proibido ao QA; o teste copia o bloco da migration, então diverge se ela mudar.

## Watch out

- text_input_fuzz.sql falha por lentidão do email_available e o db:test para ali; rode à parte trigger_function_grants.sql e yellow_card_mode.sql.
- Divergência possível com a spec: goleiro isento com pagamento antigo ainda conta na Meta (decisão do Back), e a spec diz que isento não conta.
- A tela Pagar não trata payment_exempt; só o cartão Seu pagamento some via isPaymentExempt.
