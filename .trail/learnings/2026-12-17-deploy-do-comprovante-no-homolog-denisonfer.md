---
title: Deploy do comprovante no Homolog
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

- 17/12: no Homolog (tlodirfuqhxvhfnndewi) foram publicadas, nesta ordem, send-push v11, revenuecat-sync v9, a migration 20261210100000_payment_receipt e read-receipt v1. Os crons queue-stuck-receipts e sweep-receipts estão ativos.
- A leitura usa a API da Anthropic (claude-haiku-5-5), com crédito pré-pago no Claude Console. A assinatura do Claude não cobre a API. A chave é do tipo "Em outro lugar", com validade de 30 dias.
- Segredos: ANTHROPIC_API_KEY e RECEIPT_READ_SECRET ficam na função; receipt_read_secret (o mesmo valor do RECEIPT_READ_SECRET) e receipt_read_url ficam no Vault. O receipt_read_url é gravado por último, porque liga o envio no app.

## Tried and ruled out

- Publicar a devhub-staging-config no Homolog: ela só existe na produção, pelo README. O passo 2.2 do plano da Tarefa 13 estava errado nisso.

## Watch out

- Sem o RECEIPT_READ_SECRET, a read-receipt responde 500, e isso é o esperado. Se o segredo da função for diferente do segredo do Vault, ela responde 401 e todo comprovante vai para a fila como read_failed.
- Chave vencida ou crédito zerado também mandam tudo para a fila. O app não quebra.
- A produção não recebe o receipt_read_url enquanto a Política e os Termos não forem publicados.
