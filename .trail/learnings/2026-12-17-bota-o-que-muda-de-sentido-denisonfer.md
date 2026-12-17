---
title: Botão que muda de sentido espera a recarga do dado
author: Denisonfer
date: 2026-12-17
branch: main
cost: { minutes: 30, tokens: 19032 }
touches:
  - apps/mobile/src/features/racha/hooks/use-event-attendance.ts
  - apps/mobile/src/features/racha/screens/attendance/use-attendance-screen.ts
---

## Decided

- Botão que fica na tela e muda de sentido conforme o dado (Confirmar/Cancelar presença, Começar, Excluir, Inclusão/Volta do Sorteio) fica em carregando até `await queryClient.refetchQueries({ queryKey, exact: true })` da chave que ele mostra. Folhas e checks da Presença não esperam.
- `refetchQueries` no query-core 5.103.2 nunca rejeita (`queryClient.js:331`) e cancela a recarga duplicada do `settle`.
- Presença: estado local `isMyPressRunning` mais `isAttendanceBusy`; segundo toque em Confirmar com a vaga tomada manda o Membro para o fim da fila.

## Tried and ruled out

- Esperar a recarga nas folhas da Partida: fora de escopo, ficam sem esperar.

## Watch out

- Chaves: `eventMatchKey`, `eventSortKey`, `openEventsKey`. Usar a que a tela lê.
- `bunx prettier --write` recebe os caminhos como argumentos separados, não uma string só.
