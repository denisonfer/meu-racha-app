---
title: "Presença virtualizada: título da Lista de espera e colHead"
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/app.json
  - apps/mobile/src/features/racha/hooks/use-assume-event-conduction.ts
  - apps/mobile/src/features/racha/hooks/use-cancel-event.ts
  - apps/mobile/src/features/racha/hooks/use-confirm-attendance.ts
  - apps/mobile/src/features/racha/hooks/use-event-attendance.test.ts
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/hooks/use-event-match-actions.ts
  - apps/mobile/src/features/racha/hooks/use-event-sort-proposal.ts
  - apps/mobile/src/features/racha/hooks/use-event-sort.ts
  - apps/mobile/src/features/racha/hooks/use-expel-member.ts
---

## Decided

- A contagem do título da Lista de espera é montada no hook (`use-attendance-screen.ts`), não no util: `buildAttendanceListItems` recebe `waitlistedTitle` como string pronta.
- Margem de espaçamento entre itens da FlatList vem só de `spaceBefore`; estilo com `marginBottom` duplica o espaço (caso do `colHead`).

## Tried and ruled out

- Teste novo para a contagem: o hook não tem teste e o util só recebe a string, então ficou sem.

## Watch out

- Ao mover margens de estilo para `spaceBefore`, conferir todos os estilos (sectionHeadItem, note, cancelledToggle, colHead).
