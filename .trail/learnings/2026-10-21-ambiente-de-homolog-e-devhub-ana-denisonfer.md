---
title: "Ambiente de homolog e DevHub: análise inicial"
author: Denisonfer
date: 2026-10-21
branch: main
cost: { minutes: 1, tokens: 51431 }
---

## Decided

Nada decidido pelo dono ainda (21/10). Recomendação levada: variantes de build (dev/staging/prod com bundle id próprio) e DevHub (segurar logo 3s no login) só nos builds dev e staging, nunca no de produção.

## Tried and ruled out

Troca de ambiente em runtime no build de produção: supabase.ts cria o cliente no import com EXPO_PUBLIC_* embutidas no bundle; trocar exige recriar cliente, limpar queryClient e re-registrar push; expo-updates não está instalado, então release não recarrega sozinho. Local (http/localhost) não funciona em release: supabase.ts lança erro com http fora de **DEV**, e ATS bloqueia.

## Watch out

supabase-js 2.117.1 usa storageKey sb-<subdomínio>-auth-token, então sessões de ambientes diferentes não colidem. Homolog exige espelhar migrations, edge functions, secrets (SMTP, push, PIX), redirect URLs e EXPO_PUBLIC_WEB_URL. Pendente conferir: guia de app variants do Expo SDK 57, limite de projetos do plano Supabase, regra da Apple sobre recurso escondido.
