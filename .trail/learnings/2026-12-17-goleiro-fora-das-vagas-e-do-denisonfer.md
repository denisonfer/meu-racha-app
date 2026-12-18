---
title: "Goleiro fora das vagas e do caixa (fatia 1, banco)"
author: Denisonfer
date: 2026-12-17
branch: main
touches:
  - apps/mobile/src/lib/database.types.ts
  - supabase/tests/event_sort.sql
  - supabase/tests/event_sort_after.sql
  - supabase/migrations/20261217100000_goalkeeper_pays_option.sql
  - supabase/migrations/20261217110000_goalkeeper_no_spot.sql
  - supabase/migrations/20261217120000_goalkeeper_payment_exempt.sql
  - supabase/tests/goalkeeper.sql
---

## Decided

- Goleiro = plays_as GOALKEEPER no member/event_guest; event_occupancy conta só linha, e todo leitor de vaga herda dali. try_confirm_member, add_guest e as 3 funções de Inclusão/Volta do Sorteio pulam o teto para goleiro.
- Isenção: private.is_payment_exempt(event, plays_as) + is_member_payment_exempt(event_id, profile_id). member_has_event_monthly_pass devolve false para isento (um ponto cobre Mensalista, sync e fila). count_present_payers só tira a cobertura de Mensalista; pagamento antigo segue contando (D5).
- update_racha_logistics ganhou p_goalkeeper_pays default null = manter.

## Tried and ruled out

- Mexer em apply_credit_fifo, settle_member_fact e mark_paid_core: desnecessário, isento não chega neles.
- Checar payment_exempt em receipt_block_reason depois de Pix/plano: os motivos anteriores mascaravam; ficou logo após receipt_event_free.

## Watch out

- Pegar a versão atual das funções com pg_get_functiondef no banco local, não da migration antiga (update_racha_logistics já tinha mudado).
- Testes antigos de Sorteio assumiam goleiro ocupando vaga; ajustar limite/ocupação, não a função.
- Nomes de teste: display_name sem dígitos e invite_code só letras (constraints).
- text_input_fuzz.sql falha por lentidão do email_available (conhecida) e para o db:test; rode os arquivos seguintes à mão.
