---
title: "Goleiro fatia 1: transição da fila e confirmed_total"
author: Denisonfer
date: 2026-12-18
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

- A transição da migration 20261217110000 promove a fila em TODO Evento upcoming com fila, não só nos que têm goleiro na fila: goleiro já confirmado também libera vaga quando a ocupação passa a contar só linha.
- Cartões do Evento ganharam confirmed_total (Membro confirmado + Avulso ativo, goleiro incluso) em list_open_events e list_my_racha_events (migration 20261217140000); confirmed_count segue só linha.

## Tried and ruled out

- Teste de fila com limite 6: a constraint spot_limit_fits_two_teams exige limite >= 2 x outfield_per_team (5), então o mínimo nos testes é 10.

## Watch out

- Em testes, now() é igual na transação toda: dê waitlisted_at diferentes, senão o desempate por profile_id é aleatório e o teste fica intermitente.
- invite_code de teste não aceita a letra I e não pode repetir entre blocos do mesmo arquivo (ZZGKAE já era usado).
- No macOS, `sed -i` precisa de '' como sufixo.
