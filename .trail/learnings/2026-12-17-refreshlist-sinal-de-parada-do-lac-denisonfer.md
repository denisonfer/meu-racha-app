---
title: "refreshList: sinal de parada do laço de refetch cancelado"
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

- O laço do `refreshList` (use-event-attendance.ts) repete quando algum check de `checkKey` tem `state.submittedAt >= startedAt` (startedAt antes de cada refetch). Para por `errorUpdatedAt` avançado ou query ausente.
- `submittedAt` é gravado na action `pending` (query-core 5.103.2, mutation.js:246), antes do `onMutate`.

## Tried and ruled out

- `dataUpdatedAt` como sinal: o `setQueryData` do otimista do onMutate também o avança, então o laço pode sair com a lista velha.
- Só pôr 5 ms entre o início e o check no teste não reproduz: a ordem das microtarefas decide, não o milissegundo.

## Watch out

- Para o teste falhar com o código antigo é preciso semear a lista (sem ela o onMutate não grava o otimista) e fazer `qc.refetchQueries` devolver com atraso real.
