---
title: "Presença: recarga da lista reaplica checks pendentes"
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

- `useAttendanceAdmin.refreshList()` faz refetch da lista e reaplica `withAttended`/`withPaid` dos checks pendentes (via `getMutationCache().findAll`, `meta.check` distingue veio/pagou). A ação de status do Admin espera esse `refreshList()` antes de soltar a chave do `runCheck`.
- A `mutationKey` dos dois checks continua a mesma: `findAll`/`isMutating` casam por prefixo (query-core 5.103.2, `matchMutation`).

## Tried and ruled out

- Migrar `settle` de setForMember/addGuest/removeGuest para a reaplicação: não reduz código, o `settleCheck` ainda precisa do `isMutating`.

## Watch out

- Check que termina durante o refetch com resposta antiga não é reaplicado (já não está pending); o `settleCheck` recarrega depois.
- O hook da tela não é testável sem renderer RN; os testes compõem as chamadas do hook.
