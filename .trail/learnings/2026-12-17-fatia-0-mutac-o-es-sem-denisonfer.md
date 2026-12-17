---
title: "Fatia 0: mutações sem esperar recarga, exceções pontuais"
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

- Regra da fatia 0: mutateAsync não espera as recargas (invalidate com void). Exceções com `await queryClient.refetchQueries({queryKey, exact: true})`: aviso de fila (agenda), confirmar Sorteio (eventSortKey) e prepareSort (openEventsKey).
- Lista de Presença só é invalidada sem check em andamento (`isMutating(attendanceCheckKey(...)) === 0`); setMonthlyPass usa `predicate` por Evento.

## Tried and ruled out

- Teste de tela com expo-router/react-native: o projeto não tem renderer; só hooks via renderToString.

## Watch out

- `refetchQueries` engole erro por padrão (throwOnError falso): não precisa try/catch para não barrar navegação.
- Chave de query tem eventId na posição 3 e o segmento na 4; o predicate depende disso.
