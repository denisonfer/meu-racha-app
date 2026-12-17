---
title: Goleiro (fatia 1) espera o commit do Comprovante
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/src/lib/query-client.ts
  - ".github/workflows/main.yml"
  - package.json
  - docs/devops/learning-log.md
---

## Decided

- A fatia 1 do goleiro (spec 2026-12-17-goleiro-caixa-e-vagas-design.md) só começa com a árvore do meu-racha-app limpa: o diff do Comprovante, ainda sem commit, toca attendance-row, payment-card, pay-screen, payment-view, racha-api e database.types.
- O Comprovante é commitado antes, com o aval do dono; o teste real com a API da Anthropic fica pendente e roda depois, em cima da main.
- O caso real com a Anthropic é uma rodada única de verificação, fora do `bun e2e` de rotina (custa crédito e as leituras variam de uma execução para outra).

## Tried and ruled out

- Seguir com o goleiro por cima do diff do Comprovante: os dois diffs se misturam e ficam impossíveis de revisar e commitar separados.

## Watch out

- Promover a fila dentro da migração dispara a Notificação de vaga de verdade no Homolog e na produção.
- A regra de quem é goleiro (Gol no Onde joga ou Avulso goleiro) deve ficar num lugar só no banco.
- Critério 11: a apuração continua lendo os pagamentos de goleiro registrados antes da migração.
