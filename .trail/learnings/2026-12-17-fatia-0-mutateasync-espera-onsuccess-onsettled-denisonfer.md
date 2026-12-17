---
title: "Fatia 0: mutateAsync espera onSuccess/onSettled (TanStack 5.103.2)"
author: Denisonfer
date: 2026-12-17
branch: main
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

- mutateAsync só resolve depois de onSuccess/onSettled (query-core mutation.js:179-183). Devolver a Promise de invalidateQueries prende a tela; usar `void invalidateQueries` nos callbacks, inclusive no onError.
- "veio"/"pagou" otimistas em use-event-attendance.ts: mutationKey "attendance-check", rollback só do campo da pessoa via setQueryData funcional, recarga só quando isMutating({mutationKey}) === 1 (no onSettled a própria mutação ainda conta como pending).
- Trava da Presença por linha: busyKeys (Set) em use-attendance-screen.ts.

## Tried and ruled out

- Restaurar a lista inteira no onError: apagaria a outra linha marcada nesse meio-tempo.

## Watch out

- setForMember/addGuest/removeGuest não têm o mutationKey de checagem; a recarga deles pode chegar no meio de um check em andamento.
- Outros hooks (Logística, PIX, Comprovante, Solicitações, Perfil) ainda devolvem Promise de invalidate; ficaram fora da fatia 0.
