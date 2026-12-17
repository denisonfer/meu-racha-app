---
title: "Liberar RAM: parar Supabase local e Docker"
author: Denisonfer
date: 2026-11-01
branch: main
cost: { minutes: 1, tokens: 1195 }
---

## Decided

- Para liberar memória: `bunx supabase stop` em meu-racha-app (mantém os volumes, dados locais preservados) e depois fechar o Docker Desktop. A VM do Docker ocupa ~740 MB com os 12 containers do Supabase.
- Voltar: abrir o Docker Desktop e `bunx supabase start`.

## Tried and ruled out

- `supabase stop --no-backup`: apagaria os dados locais (superman, Jardins). Não usar para liberar RAM.

## Watch out

- `osascript -e 'quit app "Docker"'` derruba o daemon, mas a janela e os helpers do Docker Desktop continuam; foi preciso `pkill -f 'Docker Desktop'` e `pkill -f com.docker.virtualization`.
- `com.docker.vmnetd` (helper privilegiado, pequeno) continua rodando; é normal.
