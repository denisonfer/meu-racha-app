---
title: Cartão do Evento usa attendanceCapacity (fatia 1 goleiro)
author: Denisonfer
date: 2026-12-18
branch: main
touches:
  - apps/mobile/src/features/racha/components/event-attendance-cta.tsx
  - apps/mobile/src/features/racha/hooks/use-update-racha-logistics.ts
  - apps/mobile/src/features/racha/racha-api.ts
  - apps/mobile/src/features/racha/racha-types.ts
  - apps/mobile/src/features/racha/screens/attendance/attendance-screen.tsx
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
  - apps/mobile/src/features/racha/screens/logistics/logistics-form.tsx
  - apps/mobile/src/features/racha/screens/logistics/logistics-schema.test.ts
  - apps/mobile/src/features/racha/screens/logistics/logistics-schema.ts
  - apps/mobile/src/features/racha/screens/logistics/use-logistics-screen.ts
---

## Decided

- Cartões da home e de Meus Rachas recebem `capacity: {count, label}` pronto; os hooks (`use-racha-home-screen`, `use-rachas-screen`) chamam `attendanceCapacity` com `confirmedCount` (linha) e `confirmedTotal` (com goleiro). `EventAttendanceCta` só desenha.
- `ATTENDANCE_CONFIRMED_COUNT` e `spotLimit` do `EventCard` foram removidos por ficarem sem uso.

## Tried and ruled out

- Passar `confirmedTotal`/`spotLimit` até o CTA: poria regra no componente.

## Watch out

- Em edição por script, `"      spotLimit: shownEvent.spotLimit,"` casa também com a linha mais indentada do bloco `capacity`; ancore com `\n`.
