# meu-racha-app

Expo/React Native, monorepo Bun: `apps/mobile` é o app, `packages/*` é código
compartilhado, `supabase/` é banco e Edge Functions. Mobile-first, performance
e compatibilidade entre plataformas. Método comum e regras de pesquisa de
biblioteca: `AGENTS.md` da raiz `meu-racha/`, sem repetir aqui.

## Expo muda a cada SDK

Não confie na memória de treino para API de Expo, EAS ou React Native:

1. Leia a versão maior do `expo` em `apps/mobile/package.json`.
2. Abra a página versionada específica da API tocada:
   `https://docs.expo.dev/versions/v<major>.0.0/`.
3. `https://docs.expo.dev/llms.txt` é só índice para localizar a página; não
   carregue o índice inteiro como contexto de rotina.
4. Roteamento: https://docs.expo.dev/router/introduction.md
   EAS: https://docs.expo.dev/eas/index.md

## Comandos canônicos (Bun, da raiz deste repositório)

```bash
bun start                    # dev server (apps/mobile)
bun ios                      # run:ios
bun android                  # run:android
bun lint                     # lint de todos os workspaces
bun typecheck                # typecheck de todos os workspaces
bun test                     # testes
bunx expo install <pacote>   # dependência compatível com o SDK; nunca
                             # npm/yarn/pnpm/bun add para pacote do ecossistema
bunx expo-doctor             # diagnóstico de dependência/config
bunx expo install --fix      # corrige versões incompatíveis
bunx eas-cli <comando>       # build/submit/update na nuvem
```

Não use `npx` neste repositório. Rode lint e typecheck antes de declarar
tarefa pronta; teste direcionado quando a tarefa for pequena, suíte completa
no portão final.

## Regras

- **Expo Router** para toda navegação. Rotas em `apps/mobile/src/app/`: cada
  arquivo é uma tela, `_layout.tsx` define navigator. Código que não é rota
  (componentes, hooks, utils) fica fora de `src/app/`. Importe `Link`,
  `router` e `useLocalSearchParams` de `expo-router`.
- UI segue a seção Componentes do `AGENTS.md` da raiz, por referência.
- `apps/mobile/ios/` e `android/` existem neste projeto. Mudança nativa se
  configura em `app.json` e config plugins; só edite as pastas nativas quando
  a tarefa for explicitamente nativa e o motivo estiver registrado.
- Expo Go só inclui os módulos nativos dele. Biblioteca nova com código nativo
  exige development build: `bun ios`/`bun android` local ou
  `bunx eas-cli build --profile development`.
- Prefira módulo recomendado do Expo a biblioteca de terceiros e confira as
  skills disponíveis antes de adicionar dependência.
