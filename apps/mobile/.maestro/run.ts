// Seed do E2E: cria as contas pela Admin API (o gatilho do banco faz o perfil,
// como no Cadastro) e roda o Maestro com elas. Contas novas a cada rodada: apagar
// o usuário não cascateia e o limite de rachas do Dono travaria a mesma conta.
import { createClient } from "@supabase/supabase-js";
import { seedSwapRacha } from "./swap-seed";

const repoRoot = `${import.meta.dir}/../../..`;

const status = Bun.spawnSync(["bunx", "supabase", "status", "-o", "env"], {
  cwd: repoRoot,
});
const env = Object.fromEntries(
  status.stdout
    .toString()
    .split("\n")
    .flatMap((line) => {
      const match = line.match(/^(\w+)="?(.*?)"?$/);
      return match ? [[match[1], match[2]]] : [];
    })
);
if (!env.API_URL || !env.SERVICE_ROLE_KEY) {
  console.error("Supabase local fora do ar: rode bun db:start");
  process.exit(1);
}

const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

async function createAccount(
  email: string,
  password: string,
  displayName = "Dono Teste"
) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      display_name: displayName,
      birth_date: "1990-01-01",
      plays_as: "OUTFIELD",
      primary_position: "ANY",
      secondary_position: null,
      terms_accepted: true,
    },
  });
  if (error) {
    console.error("seed do E2E falhou:", error.message);
    process.exit(1);
  }
  return data.user.id;
}

const stamp = Date.now();
const email = `e2e${stamp}@meuracha.test`;
const password = crypto.randomUUID();
await createAccount(email, password);

// O Redefinir senha troca a senha: conta própria, para não derrubar os outros fluxos.
// O link sai da Admin API, sem depender do e-mail chegar; vale 10 minutos.
const resetEmail = `e2e${stamp}-reset@meuracha.test`;
await createAccount(resetEmail, crypto.randomUUID());
const { data: link, error: linkError } = await admin.auth.admin.generateLink({
  type: "recovery",
  email: resetEmail,
});
if (linkError) {
  console.error("link de recuperação do E2E falhou:", linkError.message);
  process.exit(1);
}

// Comprovante: Dono com Pro, Racha pago com Chave PIX, Evento aberto e um jogador
// confirmado. Na rotina só o receipt_read_url vai ao Vault, sem o receipt_read_secret:
// o banco não chama a Edge Function (não há chave da IA no E2E) e o envio para na
// leitura (CPA3). Com E2E_RECEIPT_REAL=1 o segredo vai junto (o mesmo do
// supabase/functions/.env, com `bunx supabase functions serve` no ar) e a IA lê de verdade.
const isReceiptReal = process.env.E2E_RECEIPT_REAL === "1";
const receiptReadSecret = isReceiptReal
  ? // só esta linha do .env: a ANTHROPIC_API_KEY nunca é lida aqui
    (await Bun.file(`${repoRoot}/supabase/functions/.env`).text()).match(
      /^RECEIPT_READ_SECRET=(.+)$/m
    )?.[1]
  : undefined;
if (isReceiptReal && !receiptReadSecret) {
  console.error(
    "E2E_RECEIPT_REAL=1 exige RECEIPT_READ_SECRET em supabase/functions/.env"
  );
  process.exit(1);
}
const receiptOwnerEmail = `e2e${stamp}-dono-pro@meuracha.test`;
const receiptOwnerPassword = crypto.randomUUID();
const receiptOwnerId = await createAccount(
  receiptOwnerEmail,
  receiptOwnerPassword,
  "Dono Pro"
);
const receiptPlayerEmail = `e2e${stamp}-jogador@meuracha.test`;
const receiptPlayerPassword = crypto.randomUUID();
const receiptPlayerId = await createAccount(
  receiptPlayerEmail,
  receiptPlayerPassword,
  "Jogador Recibo"
);
const receiptRachaName = `Racha Recibo ${stamp}`;
// código de convite: 6 letras do alfabeto permitido, sem colidir entre rodadas
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const inviteCode = Array.from(
  { length: 6 },
  () => alphabet[Math.floor(Math.random() * alphabet.length)]
).join("");
const receiptSql = `
begin;
-- a Chave PIX exige o e-mail do Dono confirmado
update public.profile set email_verified_at = now() where id = :'owner';
insert into public.subscription
  (profile_id, expires_at, product_id, store, is_trial, will_renew, is_sandbox, sync_source)
values (:'owner', now() + interval '30 days', 'pro', 'PLAY_STORE', false, true, true, 'app');
insert into public.racha
  (name, invite_code, place, weekday, kickoff_time, is_paid, price, spot_limit,
   monthly_price, outfield_per_team, payer_target)
values (:'name', :'code', 'Quadra E2E', 1, '19:00', true, 25, 20, 100, 5, 2);
insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
select r.id, p.profile_id, p.role::public.member_role, 'OUTFIELD', 'ANY', 3
from public.racha r
cross join (values (:'owner'::uuid, 'OWNER'), (:'player'::uuid, 'PLAYER')) as p(profile_id, role)
where r.invite_code = :'code';
insert into public.event (
  racha_id, starts_on, starts_at, place, status, conductor_id,
  is_paid, price, spot_limit, payer_target, reminder_lead_hours,
  outfield_per_team, game_mode, max_consecutive_wins, tie_rule,
  tie_return_order, consider_position, match_duration_min
)
select r.id, current_date + 3, time '19:00', r.place, 'upcoming', null,
  true, r.price, r.spot_limit, r.payer_target, r.reminder_lead_hours,
  r.outfield_per_team, r.game_mode, r.max_consecutive_wins, r.tie_rule,
  r.tie_return_order, r.consider_position, r.match_duration_min
from public.racha r where r.invite_code = :'code';
insert into public.event_attendance (event_id, profile_id, status)
select e.id, :'player'::uuid, 'confirmed'
from public.event e join public.racha r on r.id = e.racha_id
where r.invite_code = :'code';
select set_config('request.jwt.claim.sub', :'owner', true);
select set_config('request.jwt.claims', '', true);
select public.set_racha_pix_key(r.id, 'dono@exemplo.test', 'Fulano de Tal Inventado')
from public.racha r where r.invite_code = :'code';
delete from vault.secrets where name = 'receipt_read_url';
select vault.create_secret('http://kong:8000/functions/v1/read-receipt', 'receipt_read_url');
-- o Vault persiste entre as rodadas: a rotina apaga o segredo que uma rodada real deixou
delete from vault.secrets where name = 'receipt_read_secret';
${isReceiptReal ? "select vault.create_secret(:'secret', 'receipt_read_secret');" : ""}
commit;
`;
const seed = Bun.spawnSync(
  [
    "docker",
    "exec",
    "-i",
    "supabase_db_meu-racha-app",
    "psql",
    "-q",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    `owner=${receiptOwnerId}`,
    "-v",
    `player=${receiptPlayerId}`,
    "-v",
    `name=${receiptRachaName}`,
    "-v",
    `code=${inviteCode}`,
    ...(receiptReadSecret ? ["-v", `secret=${receiptReadSecret}`] : []),
    "-f",
    "-",
  ],
  { stdin: Buffer.from(receiptSql) }
);
if (seed.exitCode !== 0) {
  console.error("carga do Comprovante falhou:", seed.stderr.toString());
  process.exit(1);
}

// Troca manual: um Dono e um Racha por fluxo (rascunho e confirmado).
const stampShort = String(stamp).slice(-5);
const swapEnv: string[] = [];
for (const [key, confirm] of [
  ["DRAFT", false],
  ["CONF", true],
] as const) {
  const swapEmail = `e2e${stamp}-troca-${key.toLowerCase()}@meuracha.test`;
  const swapPassword = crypto.randomUUID();
  const ownerId = await createAccount(swapEmail, swapPassword, "Dono Troca");
  const rachaName = `Troca ${key} ${stampShort}`;
  const data = seedSwapRacha(ownerId, rachaName, confirm);
  const vars: Record<string, string> = {
    EMAIL: swapEmail,
    PASSWORD: swapPassword,
    RACHA: rachaName,
    LINK: data.link,
    A1: data.t1[0]!,
    A2: data.t1[1]!,
    B1: data.t2[0]!,
    B2: data.t2[1]!,
    C1: data.t3[0]!,
    C2: data.t3[1]!,
    Q1: data.queue[0]!,
    Q2: data.queue[1]!,
    Q3: data.queue[2]!,
  };
  for (const [name, value] of Object.entries(vars)) {
    swapEnv.push("-e", `${key}_${name}=${value}`);
  }
}
// O addMedia do Maestro só acha arquivo relativo ao fluxo: o print real (E2E_RECEIPT_IMAGE,
// fora do git, tem dado pessoal) é copiado para a pasta do fluxo real e apagado no fim.
const realPrint = `${import.meta.dir}/real/receipt-real.jpg`;
if (isReceiptReal) {
  if (!process.env.E2E_RECEIPT_IMAGE) {
    console.error(
      "E2E_RECEIPT_REAL=1 exige E2E_RECEIPT_IMAGE com o caminho do print"
    );
    process.exit(1);
  }
  await Bun.write(realPrint, Bun.file(process.env.E2E_RECEIPT_IMAGE));
}

const maestro = Bun.spawnSync(
  [
    "maestro",
    "-p",
    "ios",
    "test",
    "-e",
    `E2E_EMAIL=${email}`,
    "-e",
    `E2E_PASSWORD=${password}`,
    "-e",
    `E2E_RESET_EMAIL=${resetEmail}`,
    "-e",
    `E2E_RESET_TOKEN=${link.properties.hashed_token}`,
    "-e",
    `E2E_PLAYER_EMAIL=${receiptPlayerEmail}`,
    "-e",
    `E2E_PLAYER_PASSWORD=${receiptPlayerPassword}`,
    "-e",
    `E2E_RECEIPT_RACHA=${receiptRachaName}`,
    "-e",
    `E2E_OWNER_EMAIL=${receiptOwnerEmail}`,
    "-e",
    `E2E_OWNER_PASSWORD=${receiptOwnerPassword}`,
    ...swapEnv,
    // sem argumento roda a pasta toda; com um, só aquele fluxo
    ...(process.argv.length > 2 ? process.argv.slice(2) : [import.meta.dir]),
  ],
  {
    stdio: ["inherit", "inherit", "inherit"],
    env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1" },
  }
);
if (isReceiptReal) {
  await Bun.file(realPrint).delete();
  // a rodada real não deixa o segredo no Vault: a rotina seguinte não gasta crédito da IA.
  // Também solta a reserva do ID do print: sem isso a próxima rodada cai em "id_used".
  Bun.spawnSync(
    [
      "docker",
      "exec",
      "-i",
      "supabase_db_meu-racha-app",
      "psql",
      "-q",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-c",
      "delete from vault.secrets where name = 'receipt_read_secret'",
      "-c",
      `delete from public.receipt_fingerprint f using public.payment_receipt pr, public.event e, public.racha r
       where pr.id = f.first_receipt_id and e.id = pr.event_id and r.id = e.racha_id
         and r.name = '${receiptRachaName}'`,
    ],
    { stdio: ["ignore", "ignore", "inherit"] }
  );
}
process.exit(maestro.exitCode ?? 1);
