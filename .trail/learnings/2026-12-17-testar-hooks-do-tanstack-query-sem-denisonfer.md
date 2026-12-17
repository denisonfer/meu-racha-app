---
title: Testar hooks do TanStack Query sem renderer de hook (fatia 0)
author: Denisonfer
date: 2026-12-17
branch: main
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

- O projeto não tem react-test-renderer nem testing-library. Hook com useMutation é testado com `renderToString` de `react-dom/server` + `QueryClientProvider` e um componente que captura o retorno do hook; o `mutateAsync` funciona sem efeitos montados.
- `rachaApi` entra por `mock.module("../racha-api")`; `@/lib/supabase` e `@/features/auth` também precisam de mock (auth puxa o react-native, que o bun não carrega: "Unexpected typeof").
- Recarga medida trocando `queryClient.invalidateQueries` por spy que devolve Promise que nunca resolve: se o mutateAsync esperasse a recarga, o teste travaria.
- Teste: apps/mobile/src/features/racha/hooks/use-event-attendance.test.ts.

## Tried and ruled out

- Testar `isChecksBusy`: está inline no useAttendanceScreen (expo-router, sessão, toast); sem seam. Exigiria extrair função pura em utils/.
- `sed -i` no macOS falha com flag; usar python para editar.

## Watch out

- setAttendanceForMember/addGuest/removeGuest não entram na contagem `attendance-check`: a recarga deles no meio de um "veio" em andamento traz o valor antigo da linha (teste atual afirma esse comportamento; inverter se corrigirem).
- O hook devolve `setAttendanceAttended`/`setAttendancePaid`, não `setAttended`/`setPaid`.
