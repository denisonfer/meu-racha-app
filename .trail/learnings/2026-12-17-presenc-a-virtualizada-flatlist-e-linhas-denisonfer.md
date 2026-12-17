---
title: "Presença virtualizada: FlatList e linhas estáveis"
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

- Presença usa FlatList plana (Screen sem isScrollable); o espaço entre blocos vem de `spaceBefore` em utils/attendance-list-items.ts, não de gap.
- AttendanceRow é memo com `sameRowProps`; callbacks recebem a chave e leem um Map em ref publicado em useEffect. React Compiler está ligado, mas não estabiliza closures que dependem de busyKeys/people.

## Tried and ruled out

- Mutar um Map dentro de toRow depois do useEffect: o lint do compilador (react-hooks/immutability) barra. Montar a lista antes do efeito resolve.

## Watch out

- Lista virtualizada não pode ficar dentro do ScrollView do Screen.
- Visual (cantos, divisores, espaços) só se confirma no aparelho.
