---
title: "Fatia 0: settle respeita check em andamento (isMutating)"
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

setForMember/addGuest/removeGuest recarregam a lista de Presença só se isMutating({mutationKey: checkKey}) === 0. O onSettled do check usa settleCheck separado (=== 1), porque dentro do onSettled o próprio check ainda conta como em andamento. isRowBusy/busyKeyOf foram para utils/attendance-busy.ts para serem testáveis sem renderer.

## Tried and ruled out

Passar o onSettled do check pelo mesmo settle com a condição === 0: quebrou 3 testes (nunca recarregava a lista no último check). Dar o mutationKey do check aos três: mudaria a contagem de "último check".

## Watch out

removeGuest compartilha o settle com addGuest e não tem teste próprio.
