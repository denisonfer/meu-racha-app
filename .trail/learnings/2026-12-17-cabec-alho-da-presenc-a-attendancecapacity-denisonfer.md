---
title: "Cabeçalho da Presença: attendanceCapacity (fatia 1 goleiro)"
author: Denisonfer
date: 2026-12-17
branch: main
touches:
  - apps/mobile/src/features/racha/hooks/use-update-racha-logistics.ts
  - apps/mobile/src/features/racha/racha-api.ts
  - apps/mobile/src/features/racha/racha-types.ts
  - apps/mobile/src/features/racha/screens/attendance/attendance-screen.tsx
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
  - apps/mobile/src/features/racha/screens/logistics/logistics-form.tsx
  - apps/mobile/src/features/racha/screens/logistics/logistics-schema.test.ts
  - apps/mobile/src/features/racha/screens/logistics/logistics-schema.ts
  - apps/mobile/src/features/racha/screens/logistics/use-logistics-screen.ts
  - apps/mobile/src/features/racha/utils/racha-messages.test.ts
---

## Decided

Texto do cabeçalho vem de `attendanceCapacity` (utils/racha-messages.ts), pura, devolve {count, label}. Com limite: linha do banco + "de N vagas"/"Lotado". Sem limite: confirmed.length (inclui goleiro) + "confirmado(s)".

## Tried and ruled out

Manter capacityText com regex `replace(/^\d+ /, "")` na tela: "Lotado" não tem dígito e o regex vira gambiarra; a tela agora usa capacityCount/capacityLabel.

## Watch out

Spec cita "10 de 10 vagas" e "Lotado" para o cheio; implementado Lotado, então "10 de 10 vagas" nunca aparece. `sed -i` do macOS falha com "\n" no replace; use Edit.
