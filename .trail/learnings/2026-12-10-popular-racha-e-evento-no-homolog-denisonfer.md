---
title: Popular racha e evento no Homolog remoto
author: Denisonfer
date: 2026-12-10
branch: build-setup-cicd
cost: { minutes: 27, tokens: 17976 }
touches:
  - ".github/workflows/main.yml"
  - package.json
  - docs/devops/learning-log.md
  - supabase/snippets/seed-jardins-roster.sql
---

## Decided

- Para colocar elenco num racha do Homolog, reaproveitar `supabase/snippets/seed-jardins-roster.sql` (lista com estrelas) adaptado: contas `{slug}@racha.local` só para quem ainda não existe, membros com `on conflict do nothing`.
- Evento criado pelo RPC `public.create_event` como o dono: `set_config('request.jwt.claims', '{"sub":<owner>,"role":"authenticated"}', true)` dentro do mesmo bloco. Mantém as regras e o aviso `event_created`.
- Presença: insert direto em `event_attendance` com status `confirmed`; `did_attend` fica false até o dono marcar no app (o sorteio usa só quem compareceu).
- Rodar com `bunx supabase db query --linked -f arquivo.sql` (o projeto linkado é o Homolog, ref em `supabase/.temp/project-ref`). Use `-o csv` para ler resultados; o JSON sai com vírgula sobrando e quebra o `json.load`.

## Tried and ruled out

- `supabase` direto no PATH não existe; use `bunx supabase`.
- A tabela de presença não se chama `presence`, e sim `event_attendance`.

## Watch out

- O Homolog já tem contas `@racha.local` do Racha terça com os mesmos slugs (magno, fernando, fran...), às vezes com outro nome de exibição. Não recrie: reaproveite.
- `create_event` recusa horário passado (fuso America/Sao_Paulo) e mais de um evento `upcoming` por racha.
- No Homolog, `crypt`/`gen_salt` precisam do prefixo `extensions.`.
