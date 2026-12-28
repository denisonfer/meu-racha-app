# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Push local

O gatilho de push só chama a Edge Function `send-push` quando o Vault tem os dois segredos. Sem eles, o Aviso é gravado e nenhum push sai.

1. Crie `supabase/functions/.env` (fica fora do git) com o segredo que a função confere:

   ```bash
   echo "PUSH_FUNCTION_SECRET=$(openssl rand -hex 24)" > supabase/functions/.env
   ```

2. Grave no Vault a URL da função e o mesmo segredo:

   ```bash
   docker exec -i supabase_db_meu-racha-app psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
     -v secret="$(grep PUSH_FUNCTION_SECRET supabase/functions/.env | cut -d= -f2)" \
     -f - < supabase/snippets/push_local_secrets.sql
   ```

Depois, `bunx supabase functions serve` sobe a função. A função usa o domínio por `supabase/functions/_shared/domain-push.js`, gerado por `bun functions:build`; o `bun test` falha se ele estiver desatualizado.

## Comprovante com IA (`read-receipt`)

O envio do comprovante só aparece quando o Vault tem o `receipt_read_url`. Sem ele, o `receipt_block_reason` devolve `receipt_unavailable` e o app esconde o envio; a produção fica assim até a Política e os Termos saírem.

- **Edge Function `read-receipt`:** lê o print com o modelo de visão, roda a conferência do domínio (`supabase/functions/_shared/domain-receipt.js`, gerado por `bun functions:build`) e chama o `settle_receipt`. Tem três modos: `{receipt_id}` (leitura), `{sweep}` (limpeza dos 30 dias) e `{purge_profile_id}` (conta apagada).
- **Segredos da função** (`bunx supabase secrets set`, nunca no repositório): `ANTHROPIC_API_KEY` (chave do provedor de IA) e `RECEIPT_READ_SECRET` (o segredo que o banco manda no cabeçalho `x-receipt-secret`).
- **Segredos no Vault:** `receipt_read_url` (URL da função), `receipt_read_secret` (o mesmo valor do `RECEIPT_READ_SECRET`) e `receipt_auto_approve`. Com `receipt_auto_approve = off`, a leitura continua, mas tudo vai para a fila do Dono. Sem o `receipt_read_secret`, o banco não chama a função.
- **Crons** (`pg_cron`): `queue-stuck-receipts`, de 5 em 5 minutos, põe na fila com `read_failed` o comprovante preso em `reading` há mais de 3 minutos; `sweep-receipts`, todo dia às 06:17 UTC, manda a função apagar as imagens com mais de 30 dias.
- **E2E:** o `bun e2e` carrega só o `receipt_read_url` no Vault local, então o fluxo `receipt.yaml` para na tela de espera. A leitura real exige a `ANTHROPIC_API_KEY` e fica para o teste manual.

## Homolog

O Homolog é um projeto Supabase à parte (`meu-racha-homolog`), usado por testadores e revisores das lojas. O build de produção não leva o config dele: o app o busca na Edge Function `devhub-staging-config` quando o testador digita a chave no DevHub (segurar a logo da tela de login por 3 segundos).

### Criar o projeto (uma vez)

1. Crie o projeto `meu-racha-homolog` na org promentech, em São Paulo. O Free permite 2 projetos ativos (somando as orgs em que você é Owner ou Admin; projeto pausado não conta) e não faz backup automático.
2. Repita a Auth da produção: site_url e redirects do pages.dev e `meuracha://**`, senha mínima 8, cadastro ligado, SMTP, template "Magic Link" com `{{ .Token }}` e limite de 30 e-mails por hora. Sem SMTP, a confirmação de e-mail e a recuperação de senha não funcionam no Homolog. O detalhe está na spec: `meu-racha-docs/docs/superpowers/specs/2026-10-21-homolog-e-devhub-design.md`.
3. Aplique as migrations e publique a `send-push` (próxima seção). Depois, configure o push igual à produção:
   - gere o `PUSH_FUNCTION_SECRET` e anote-o num gerenciador de senhas (o Vault precisa do mesmo valor), depois grave-o nos secrets da função. Use um arquivo temporário fora do repo, para o segredo não ficar no histórico do shell, e apague-o depois:

     ```bash
     bunx supabase link --project-ref <ref-do-homolog>
     echo "PUSH_FUNCTION_SECRET=$(openssl rand -hex 24)" > "$TMPDIR/homolog.env"
     cat "$TMPDIR/homolog.env"   # anote o valor
     bunx supabase secrets set --env-file "$TMPDIR/homolog.env" --project-ref <ref-do-homolog>
     rm "$TMPDIR/homolog.env"
     ```

   - no Vault (painel, ou SQL com `vault.create_secret`), os segredos `push_function_url` (a URL da `send-push` do Homolog) e `push_function_secret` (o valor anotado acima). Sem eles o gatilho não chama a função e o Homolog fica sem push.

### Rotina de publicação

O `supabase link` fica gravado no repositório. Relinke antes de cada `db push`, `deploy` ou `secrets set`, para não publicar no projeto errado. O ref da produção é `ddsxzfshtitbwpcvtgbp`; o do Homolog é `<ref-do-homolog>`.

1. As funções e as migrations vão primeiro para o Homolog e depois para a produção. Em cada um, as funções sobem **antes** do `db push`: a `send-push` precisa reconhecer um tipo de Aviso novo (como `presence_reminder`) antes de a migration liberá-lo no `CHECK`, senão o gatilho quebra o envio. Rode `bun functions:build` antes e confira o `updated_at` das funções depois do deploy:

   ```bash
   bunx supabase link --project-ref <ref>
   bunx supabase functions deploy send-push
   bunx supabase functions deploy revenuecat-sync
   bunx supabase db push
   ```

   Sem o Docker aberto, acrescente `--use-api` a cada `functions deploy`.

   No Homolog, grave o segredo `ALLOW_SANDBOX=true` antes de publicar a `revenuecat-sync` (o dono do produto roda o `secrets set`); o comando está na seção "Assinatura Pro (RevenueCat)".

2. A `devhub-staging-config` e os três secrets dela vão só para a produção. Gere a chave com `openssl rand -base64 32` e guarde-a num gerenciador de senhas. Os valores `STAGING_*` são a URL e a anon key do Homolog (painel do Homolog, em API):

   ```bash
   bunx supabase link --project-ref ddsxzfshtitbwpcvtgbp
   bunx supabase functions deploy devhub-staging-config
   ```

   Os secrets vão por arquivo temporário fora do repo, apagado depois:

   ```bash
   printf 'DEVHUB_KEY=%s\nSTAGING_SUPABASE_URL=%s\nSTAGING_SUPABASE_ANON_KEY=%s\n' \
     '<chave>' '<url-do-homolog>' '<anon-key-do-homolog>' > "$TMPDIR/devhub.env"
   bunx supabase secrets set --env-file "$TMPDIR/devhub.env" --project-ref ddsxzfshtitbwpcvtgbp
   rm "$TMPDIR/devhub.env"
   ```

3. O Free pausa o Homolog depois de 1 semana sem uso. Entre rodadas de teste, reative-o no painel.

### Trava antes de gerar AAB de loja

Gere a versão Android de loja somente com `bun run android:release`. O comando:

1. exige a pasta sem mudanças e igual à `main` do GitHub, ou seja, código que passou no PR;
2. exige Produção (`meu-racha`) e Homolog (`meu-racha-homolog`) ativos, com o histórico de migrations igual ao do código;
3. gera o AAB no EAS, já assinado, e envia ao **teste interno** da Play. O `versionCode` sobe sozinho no EAS; o do `app.json` só vale para build local.

`bun run android:release:check` confere só os bancos, em qualquer branch, sem gerar nada. A trava não aplica migrations. Se bloquear, investigue a divergência, obtenha a autorização necessária, aplique as migrations nos dois ambientes pela rotina acima e confira de novo.

A upload key e a conta de serviço da Play ficam nas credenciais do EAS. **Nunca deixe o EAS gerar uma upload key nova:** a Play recusaria o app. As `EXPO_PUBLIC_*` de Produção ficam no ambiente `production` do EAS; o `.env.production.local` só vale para build local.

Depois do build, instale pelo teste interno, entre no Homolog pelo DevHub e abra um Racha existente. Confirme também os fluxos das mudanças incluídas antes de promover a versão no painel da Play.

Sem builds no mês (o plano grátis dá 15), gere no Mac: rode a pré-checagem, ajuste o `versionCode` do `app.json` para um número maior que o último enviado e use `bunx expo prebuild -p android --no-install` e `:app:bundleRelease`.

### Assinatura Pro (RevenueCat)

O Homolog tem projeto RevenueCat e é onde a compra de teste roda, pelo Android, com testador de licença da Play. A produção entra com a abertura da venda (spec "Lembretes Pro"); o roteiro dela está depois do roteiro do Homolog, abaixo.

A venda abre pela chave pública da RevenueCat no build: com a chave, o Android mostra a compra; sem ela, a compra fica escondida. O app não tem mais interruptor de venda no código.

1. No painel da RevenueCat, crie o projeto do Homolog com o app Android, as credenciais de serviço da Play (levam cerca de 36 horas para valer), o direito `pro` ligado aos dois produtos, uma oferta com os pacotes mensal e anual, e um webhook para a URL da `revenuecat-sync` do Homolog com "HMAC webhook signing" ligado.
2. Grave os três secrets da função no Homolog. Anote o `REVENUECAT_SYNC_SECRET` num gerenciador de senhas (o Vault precisa do mesmo valor) e use um arquivo temporário fora do repo, apagado depois:

   ```bash
   bunx supabase link --project-ref <ref-do-homolog>
   printf 'REVENUECAT_SECRET_KEY=%s\nREVENUECAT_WEBHOOK_SECRET=%s\nREVENUECAT_SYNC_SECRET=%s\n' \
     '<chave-secreta-da-revenuecat>' '<segredo-hmac-do-webhook>' "$(openssl rand -hex 24)" > "$TMPDIR/revenuecat.env"
   cat "$TMPDIR/revenuecat.env"   # anote o REVENUECAT_SYNC_SECRET
   bunx supabase secrets set --env-file "$TMPDIR/revenuecat.env" --project-ref <ref-do-homolog>
   rm "$TMPDIR/revenuecat.env"
   bunx supabase functions deploy revenuecat-sync
   ```

   **`ALLOW_SANDBOX` existe só no Homolog.** Grave `ALLOW_SANDBOX=true` ali (`bunx supabase secrets set ALLOW_SANDBOX=true --project-ref <ref-do-homolog>`, antes do deploy da função): sem ele, a `revenuecat-sync` grava a compra de teste (`is_sandbox`) como sem direito, e o job das :07 expira a assinatura do testador. Na produção a variável fica de fora, e uma compra de teste não vira Pro. O `supabase/functions/.env` local já a traz ligada.

3. No Vault do Homolog (painel, ou SQL com `vault.create_secret`), grave `revenuecat_sync_url` (a URL da `revenuecat-sync`) e `revenuecat_sync_secret` (o valor anotado acima). O job `sync-renewing-subscriptions` (`pg_cron`, minuto 7 de toda hora) chama a função com eles; sem os dois no Vault, o job não faz nada. No ambiente local, `supabase/snippets/revenuecat_local_secrets.sql` grava os dois, no mesmo formato do `push_local_secrets.sql`.
4. Aplique a migration nos dois projetos (produção e Homolog) antes de publicar o app com versionCode 3: o app novo pede `admin_limit` em toda leitura de racha.
5. Na produção, grave só `STAGING_REVENUECAT_KEY` (a chave pública Android do projeto do Homolog), junto dos outros `STAGING_*`, para a `devhub-staging-config` devolver `revenuecatKey` ao app. Sem os segredos no Vault, o job da produção não faz nada.
6. O bundle do domínio mudou (`parseNotifications` descarta tipo desconhecido), então republique a `send-push` nos dois projetos, depois de `bun functions:build`:

   ```bash
   bunx supabase functions deploy send-push
   ```

#### Roteiro da produção

Tudo fora do código e na ordem abaixo. Quem faz é o dono do produto; as chaves nunca entram no repositório.

1. Na RevenueCat, crie o projeto de produção com o app Android, as credenciais de serviço da Play, o direito `pro` ligado aos dois produtos, a oferta `default` com os pacotes mensal e anual, e um webhook para a URL da `revenuecat-sync` da produção com "HMAC webhook signing" ligado.
2. Grave os três secrets da função na produção (`REVENUECAT_SECRET_KEY`, `REVENUECAT_WEBHOOK_SECRET`, `REVENUECAT_SYNC_SECRET`), com o mesmo arquivo temporário fora do repo do roteiro do Homolog e com `--project-ref ddsxzfshtitbwpcvtgbp`. **Sem `ALLOW_SANDBOX`.**
3. No Vault da produção, grave `revenuecat_sync_url` e `revenuecat_sync_secret` (o mesmo valor do `REVENUECAT_SYNC_SECRET`).
4. Configure a RTDN: o tópico do Pub/Sub da Play apontando para o webhook da RevenueCat, conforme as perguntas abertas da spec "Lembretes Pro".
5. Publique `send-push` e `revenuecat-sync`, e só depois rode o `db push`, como na rotina de publicação (`--project-ref ddsxzfshtitbwpcvtgbp`).
6. Antes de publicar a versão: confira que a tabela `subscription` da produção está vazia (nenhum Pro de teste da spec 1), conclua o roteiro manual da spec 1 e confirme os Termos e a Privacidade com o Pro no ar.
7. Grave `EXPO_PUBLIC_REVENUECAT_KEY` (a chave pública Android do projeto de produção) no ambiente `production` do EAS (`bunx eas-cli env:set production`), gere a versão com `bun run android:release` e promova na Play.
8. Depois de cada deploy, rode `supabase/snippets/presence_reminder_check.sql`: ele mostra as últimas execuções de `send-presence-reminders` e os Lembretes das últimas 48h por Evento. Para parar os envios sem versão nova do app, use `cron.unschedule('send-presence-reminders')`.

**Conferir e consertar um Plano.** `supabase/snippets/plan_check.sql` tem as consultas: Pro vencido que ainda diz que renova, linhas com problema de cobrança e total de Pro ativos, para comparar com o painel da RevenueCat. Para ressincronizar um Perfil errado, chame a entrada do job com o `profile_id` (sem o filtro das 24 horas):

```bash
curl -X POST "$SUPABASE_URL/functions/v1/revenuecat-sync" \
  -H "x-sync-secret: $SYNC_SECRET" \
  -H "content-type: application/json" \
  -d '{"profile_id":"<uuid>"}'
```

### Loja

Cole o texto abaixo nas Notes for Review da Apple e em "Acesso ao app" do Google Play, e inclua a chave na própria nota (nunca neste repositório):

> This app includes an internal panel called DevHub, meant for testers to switch the app to our staging (homologation) environment. To open it, press and hold the logo on the sign-in screen for 3 seconds, then enter the key. The key is provided in this note. You can review the app against staging with its demo account, or against production if you prefer.
