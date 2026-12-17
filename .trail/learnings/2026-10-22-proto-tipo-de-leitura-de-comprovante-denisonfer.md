---
title: Protótipo de leitura de comprovante PIX (Opus x Haiku)
author: Denisonfer
date: 2026-10-22
branch: main
cost: { minutes: 16, tokens: 212663 }
touches:
  - supabase/snippets/seed-jardins-roster.sql
  - apps/mobile/app.json
  - apps/mobile/src/app/_layout.tsx
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-19-18-52-57.jpg
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-19-20-29-58.jpg
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-19-21-40-32.jpg
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-20-09-00-32.jpg
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-20-12-10-03.jpg
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-20-15-32-00.jpg
  - prototypes/pix-receipt/receipts/PHOTO-2026-10-20-15-49-33.jpg
---

## Decided

- Rodamos o prototypes/pix-receipt sem API key: o Opus leu as imagens na própria sessão e um subagente com model haiku leu as mesmas imagens. São 13 comprovantes reais de 7 apps (Nubank, Inter, Itaú, C6, PagBank, BB, Mercado Pago).
- Haiku = Opus em valor, data e hora, recebedor e chave nos 13. As divergências ficaram só no ID end-to-end: 2 erros de dígito (um a menos, um a mais), que o regex E\d{8}\d{12}[A-Za-z0-9]{11} pegou, e 1 troca de I por l, que o regex não pega.
- A chave PIX só aparece em 4 dos 13 (Itaú, C6, BB). Em 8 aparece o CPF mascarado do recebedor (***.XXX.XXX-**), que confere com a chave quando ela é CPF. Nos comprovantes enviados pelo Nubank só vêm o nome e a instituição do recebedor.

## Tried and ruled out

- ChatGPT Plus não dá acesso à API (é cobrada à parte) e responderia outra pergunta.

## Watch out

- Conferir o recebedor só pela chave falharia em 9 de 13: tem que aceitar a chave, ou os dígitos do meio do CPF mascarado, ou o nome mais a instituição.
- I/l e O/0 no ID são ambíguos na própria fonte do banco. O ID serve para impedir que o mesmo comprovante seja usado duas vezes, e a comparação deveria ignorar essas trocas.
- O comprovante não prova autenticidade, porque uma imagem montada passa na leitura.
- Os comprovantes têm dados pessoais: receipts/ fica no .gitignore e nada sai da máquina.
