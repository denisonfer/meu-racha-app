-- Comprovante com IA: envio (start_receipt), get_payment e acesso à imagem.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < supabase/tests/payment_receipt.sql
begin;

-- ============================================================
-- Helpers
-- ============================================================
create function pg_temp.err(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;

create function pg_temp.assert_that(p_ok boolean, p_msg text) returns void
language plpgsql as $$
begin
  if not coalesce(p_ok, false) then
    raise exception 'FAIL: %', p_msg;
  end if;
end $$;

create function pg_temp.as_(p uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.person(p_name text, p_verified boolean default false) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, raw_user_meta_data)
  values (v_id, jsonb_build_object(
    'display_name', p_name,
    'birth_date', '1990-01-01',
    'plays_as', 'OUTFIELD',
    'primary_position', 'ANY',
    'terms_accepted', true
  ));
  if p_verified then
    update public.profile set email_verified_at = now() where id = v_id;
  end if;
  return v_id;
end $$;

-- Grava a validade do Plano como a Edge Function faria.
create function pg_temp.pro(p uuid, p_until timestamptz) returns void
language sql as $$
  insert into public.subscription (
    profile_id, expires_at, product_id, store, is_trial, will_renew, is_sandbox, sync_source
  ) values (p, p_until, 'pro', 'PLAY_STORE', false, true, true, 'app')
  on conflict (profile_id) do update set expires_at = excluded.expires_at
$$;

create function pg_temp.racha(p_name text, p_code text) returns uuid
language sql as $$
  insert into public.racha
    (name, invite_code, place, weekday, kickoff_time, is_paid, price, spot_limit,
     monthly_price, outfield_per_team, payer_target)
  values (p_name, p_code, 'Quadra ' || p_name, 1, '19:00', true, 25, 20, 100, 5, 2)
  returning id
$$;

create function pg_temp.member(p_racha uuid, p_profile uuid, p_role public.member_role)
returns void
language sql as $$
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (p_racha, p_profile, p_role, 'OUTFIELD', 'ANY', 3)
$$;

-- Evento direto na tabela, para ter aberto, encerrado e grátis no mesmo Racha.
create function pg_temp.event(
  p_racha uuid, p_status public.event_status, p_conductor uuid, p_days integer,
  p_paid boolean default true
) returns uuid
language sql as $$
  insert into public.event (
    racha_id, starts_on, starts_at, place, status, conductor_id, ended_at, ended_by,
    is_paid, price, spot_limit, payer_target, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule,
    tie_return_order, consider_position, match_duration_min
  )
  select r.id, current_date + p_days, time '19:00', r.place, p_status, p_conductor,
    case when p_status = 'finished' then now() end,
    case when p_status = 'finished' then p_conductor end,
    p_paid, case when p_paid then r.price end, r.spot_limit,
    case when p_paid then r.payer_target end,
    r.reminder_lead_hours, r.outfield_per_team, r.game_mode,
    r.max_consecutive_wins, r.tie_rule, r.tie_return_order,
    r.consider_position, r.match_duration_min
  from public.racha r where r.id = p_racha
  returning id
$$;

create function pg_temp.attend(p_event uuid, p_who uuid, p_status public.attendance_status)
returns void
language sql as $$
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (p_event, p_who, p_status, case when p_status = 'waitlisted' then now() end)
$$;

-- Racha com Dono Pro e Chave PIX, p_players jogadores e um Evento aberto e pago
-- (R$ 25). Devolve {owner, racha, event, players}.
create function pg_temp.setup(p_tag text, p_code text, p_players integer, p_pro boolean default true)
returns jsonb
language plpgsql as $$
declare
  v_owner uuid := pg_temp.person('Dono ' || p_tag, true);
  v_racha uuid := pg_temp.racha('Racha ' || p_tag, p_code);
  v_players uuid[] := '{}';
  v_pid uuid;
  v_i integer;
begin
  perform pg_temp.member(v_racha, v_owner, 'OWNER');
  for v_i in 1..p_players loop
    v_pid := pg_temp.person('Jogador ' || p_tag || ' ' || chr(64 + v_i));
    perform pg_temp.member(v_racha, v_pid, 'PLAYER');
    v_players := v_players || v_pid;
  end loop;
  if p_pro then
    perform pg_temp.pro(v_owner, now() + interval '30 days');
  end if;
  perform pg_temp.as_(v_owner);
  perform public.set_racha_pix_key(v_racha, 'ana@x.com', 'Ana Paula Souza');
  return jsonb_build_object(
    'owner', v_owner,
    'racha', v_racha,
    'event', pg_temp.event(v_racha, 'upcoming', null, 3),
    'players', to_jsonb(v_players)
  );
end $$;

-- Jogador N (1..) do grupo.
create function pg_temp.p(g jsonb, n integer) returns uuid
language sql as $$ select (g -> 'players' ->> (n - 1))::uuid $$;

-- O app sobe o arquivo pela API do Storage; aqui o objeto entra direto.
create function pg_temp.object(p_path text) returns text
language sql as $$
  insert into storage.objects (bucket_id, name, owner_id)
  values ('receipts', p_path, split_part(p_path, '/', 1))
  returning name
$$;

create function pg_temp.new_path(p_who uuid) returns text
language sql as $$ select p_who || '/' || gen_random_uuid() || '.jpg' $$;

-- Sobe um arquivo na pasta de quem envia e chama o start_receipt. Devolve 'ok' ou o erro.
create function pg_temp.send(p_event uuid, p_who uuid) returns text
language plpgsql as $$
declare
  v_path text := pg_temp.object(pg_temp.new_path(p_who));
begin
  perform pg_temp.as_(p_who);
  return pg_temp.err(format('select public.start_receipt(%L, %L)', p_event, v_path));
end $$;

-- Envio antigo direto na tabela, para o teto do dia.
create function pg_temp.past_receipt(
  p_racha uuid, p_who uuid, p_at timestamptz, p_status text default 'rejected'
) returns uuid
language sql as $$
  insert into public.payment_receipt (
    racha_id, event_id, profile_id, object_path, created_at, expected_amount,
    expected_pix_key, expected_pix_key_type, expected_holder, window_start, window_end, status
  ) values (
    p_racha, gen_random_uuid(), p_who, pg_temp.new_path(p_who), p_at, 25,
    'ana@x.com', 'email', 'Ana Paula Souza', p_at - interval '1 day', p_at + interval '1 day',
    p_status
  )
  returning id
$$;

-- Meia-noite de hoje em São Paulo.
create function pg_temp.sp_day_start() returns timestamptz
language sql as $$
  select date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'
$$;

create function pg_temp.queue_mark() returns bigint
language sql as $$
  select coalesce(max(q.id), 0) from net.http_request_queue q
$$;

-- Pedidos de leitura que o pg_net pôs na fila depois de p_after (só os deste teste).
create function pg_temp.read_requests(p_after bigint) returns setof net.http_request_queue
language sql as $$
  select q.* from net.http_request_queue q
  where q.id > p_after and q.url = 'http://receipt.test/read-receipt'
  order by q.id
$$;

-- O ambiente local pode ter os segredos do snippet; o teste usa os seus.
delete from vault.secrets where name in ('receipt_read_url', 'receipt_read_secret');
select vault.create_secret('http://receipt.test/read-receipt', 'receipt_read_url');
select vault.create_secret('segredo-de-teste', 'receipt_read_secret');

-- ============================================================
-- start_receipt: recusas da regra "pode enviar"
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Recusa', 'RCPTAA', 6);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_racha uuid := (g ->> 'racha')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_full uuid := pg_temp.p(g, 1);
  v_monthly uuid := pg_temp.p(g, 2);
  v_credit uuid := pg_temp.p(g, 3);
  v_out uuid := pg_temp.p(g, 4);
  v_paid uuid := pg_temp.p(g, 5);
  v_left uuid := pg_temp.p(g, 6);
  v_stranger uuid := pg_temp.person('Sem Racha');
  v_free uuid;
  v_closed uuid;
  v_p uuid;
  v_err text;
  v_off text;
  v_mark bigint;
  g_free jsonb := pg_temp.setup('Free', 'RCPTAB', 1, false);
  g_nokey jsonb := pg_temp.setup('Semchave', 'RCPTAC', 1);
begin
  foreach v_p in array array[v_full, v_monthly, v_credit, v_paid] loop
    perform pg_temp.attend(v_event, v_p, 'confirmed');
  end loop;
  perform pg_temp.attend(v_event, v_left, 'left');

  perform pg_temp.as_(v_owner);
  perform public.set_monthly_pass(v_racha, v_monthly,
    (select private.event_civil_year_month(e.starts_on, e.starts_at)
     from public.event e where e.id = v_event), true);
  insert into public.racha_credit_entry (
    racha_id, profile_id, source_event_id, operation_key, entry_kind, amount_delta, expires_at
  ) values (v_racha, v_credit, v_event, 'seed:rcpt:c', 'cancel_daily', 30, now() + interval '6 months');
  perform public.set_attendance_paid(v_event, v_paid, null, true);

  -- Sem a URL da leitura no Vault: desligado.
  delete from vault.secrets where name = 'receipt_read_url';
  v_err := pg_temp.send(v_event, v_full);
  perform pg_temp.assert_that(v_err = 'receipt_unavailable', 'sem receipt_read_url: ' || v_err);
  perform vault.create_secret('http://receipt.test/read-receipt', 'receipt_read_url');
  raise notice 'PASS: sem receipt_read_url → receipt_unavailable';

  -- receipt_reading = off: sem leitura nova, mas a limpeza segue pedindo (mesma URL).
  perform vault.create_secret('off', 'receipt_reading');
  v_err := pg_temp.send(v_event, v_full);
  perform pg_temp.assert_that(v_err = 'receipt_unavailable', 'receipt_reading off: ' || v_err);
  perform pg_temp.assert_that(
    private.receipt_block_reason(v_event, v_full) = 'receipt_unavailable',
    'receipt_block_reason com receipt_reading off');
  v_off := pg_temp.object(pg_temp.new_path(v_full));
  update storage.objects set created_at = now() - interval '31 days'
    where bucket_id = 'receipts' and name = v_off;
  v_mark := pg_temp.queue_mark();
  perform private.request_receipt_sweep();
  perform pg_temp.assert_that(
    exists (select 1 from pg_temp.read_requests(v_mark) r
            where convert_from(r.body, 'UTF8')::jsonb -> 'sweep' ? v_off),
    'a limpeza chama com receipt_reading off');
  delete from vault.secrets where name = 'receipt_reading';
  raise notice 'PASS: receipt_reading = off → receipt_unavailable e a limpeza segue chamando';

  v_err := pg_temp.send(v_event, v_monthly);
  perform pg_temp.assert_that(v_err = 'receipt_nothing_due', 'Mensalista: ' || v_err);
  raise notice 'PASS: Mensalista → receipt_nothing_due';

  v_err := pg_temp.send(v_event, v_credit);
  perform pg_temp.assert_that(v_err = 'receipt_nothing_due', 'Crédito cobre: ' || v_err);
  raise notice 'PASS: Crédito que cobre a diária → receipt_nothing_due';

  v_err := pg_temp.send(v_event, v_out);
  perform pg_temp.assert_that(v_err = 'receipt_not_in_event', 'fora da Presença: ' || v_err);
  v_err := pg_temp.send(v_event, v_left);
  perform pg_temp.assert_that(v_err = 'receipt_not_in_event', 'saiu da Presença: ' || v_err);
  v_err := pg_temp.send(v_event, v_stranger);
  perform pg_temp.assert_that(v_err = 'receipt_not_in_event', 'fora do Racha: ' || v_err);
  raise notice 'PASS: nem confirmada nem na espera → receipt_not_in_event';

  v_err := pg_temp.send(v_event, v_paid);
  perform pg_temp.assert_that(v_err = 'receipt_already_paid', 'pago marcado: ' || v_err);
  raise notice 'PASS: pago já marcado → receipt_already_paid';

  v_closed := pg_temp.event(v_racha, 'finished', v_owner, -2);
  perform pg_temp.attend(v_closed, v_full, 'confirmed');
  v_err := pg_temp.send(v_closed, v_full);
  perform pg_temp.assert_that(v_err = 'receipt_event_closed', 'encerrado: ' || v_err);
  raise notice 'PASS: Evento encerrado → receipt_event_closed';

  v_free := pg_temp.event(v_racha, 'active', v_owner, 0, false);
  perform pg_temp.attend(v_free, v_full, 'confirmed');
  v_err := pg_temp.send(v_free, v_full);
  perform pg_temp.assert_that(v_err = 'receipt_event_free', 'grátis: ' || v_err);
  raise notice 'PASS: Evento grátis → receipt_event_free';

  perform pg_temp.attend((g_nokey ->> 'event')::uuid, pg_temp.p(g_nokey, 1), 'confirmed');
  update public.event set pix_key = null, pix_key_type = null, pix_key_holder = null
    where id = (g_nokey ->> 'event')::uuid;
  v_err := pg_temp.send((g_nokey ->> 'event')::uuid, pg_temp.p(g_nokey, 1));
  perform pg_temp.assert_that(v_err = 'receipt_no_pix_key', 'sem chave: ' || v_err);
  raise notice 'PASS: Evento sem Chave PIX → receipt_no_pix_key';

  perform pg_temp.attend((g_free ->> 'event')::uuid, pg_temp.p(g_free, 1), 'confirmed');
  v_err := pg_temp.send((g_free ->> 'event')::uuid, pg_temp.p(g_free, 1));
  perform pg_temp.assert_that(v_err = 'receipt_owner_not_pro', 'Dono Free: ' || v_err);
  raise notice 'PASS: Dono Free → receipt_owner_not_pro';

  perform pg_temp.assert_that(
    not exists (select 1 from public.payment_receipt r where r.racha_id in (
      v_racha, (g_free ->> 'racha')::uuid, (g_nokey ->> 'racha')::uuid)),
    'nenhuma recusa grava comprovante'
  );
end $$;

-- ============================================================
-- start_receipt: aceito, envio em aberto, teto do dia e caminho
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Aceito', 'RCPTBA', 4);
  v_racha uuid := (g ->> 'racha')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_wait uuid := pg_temp.p(g, 1);
  v_limit uuid := pg_temp.p(g, 2);
  v_path_user uuid := pg_temp.p(g, 3);
  v_partial uuid := pg_temp.p(g, 4);
  v_mark bigint := pg_temp.queue_mark();
  v_path text;
  v_id uuid;
  v_row public.payment_receipt;
  v_req net.http_request_queue;
  v_err text;
  v_i integer;
begin
  perform pg_temp.attend(v_event, v_wait, 'waitlisted');
  perform pg_temp.attend(v_event, v_limit, 'confirmed');
  perform pg_temp.attend(v_event, v_path_user, 'confirmed');
  perform pg_temp.attend(v_event, v_partial, 'confirmed');
  insert into public.racha_credit_entry (
    racha_id, profile_id, source_event_id, operation_key, entry_kind, amount_delta, expires_at
  ) values (v_racha, v_partial, v_event, 'seed:rcpt:p', 'cancel_daily', 10, now() + interval '6 months');

  -- Pessoa na espera envia: a linha nasce em reading com o esperado do momento.
  v_path := pg_temp.object(pg_temp.new_path(v_wait));
  perform pg_temp.as_(v_wait);
  v_id := public.start_receipt(v_event, v_path);
  select * into v_row from public.payment_receipt r where r.id = v_id;
  perform pg_temp.assert_that(
    v_row.status = 'reading' and v_row.reason is null
      and v_row.racha_id = v_racha and v_row.event_id = v_event and v_row.profile_id = v_wait
      and v_row.object_path = v_path and v_row.expected_amount = 25
      and v_row.expected_pix_key = 'ana@x.com' and v_row.expected_pix_key_type = 'email'
      and v_row.expected_holder = 'Ana Paula Souza'
      and v_row.extraction is null and v_row.checks is null,
    'linha do envio: ' || row_to_json(v_row)::text
  );
  perform pg_temp.assert_that(
    (select v_row.window_start = e.created_at
        and v_row.window_end = (e.starts_on + e.starts_at) at time zone 'America/Sao_Paulo'
          + interval '48 hours'
     from public.event e where e.id = v_event),
    'janela: da criação do Evento ao início + 48h'
  );
  raise notice 'PASS: pessoa na espera → aceita e devolve o id';

  select * into v_req from pg_temp.read_requests(v_mark);
  perform pg_temp.assert_that(
    v_req.method = 'POST'
      and v_req.headers ->> 'x-receipt-secret' = 'segredo-de-teste'
      and convert_from(v_req.body, 'UTF8')::jsonb = jsonb_build_object('receipt_id', v_id)
      and v_req.timeout_milliseconds = 60000,
    'pedido de leitura: ' || coalesce(row_to_json(v_req)::text, 'nenhum')
  );
  perform pg_temp.assert_that((select count(*) from pg_temp.read_requests(v_mark)) = 1,
    'um pedido de leitura por envio');
  raise notice 'PASS: start_receipt chama a read-receipt pelo pg_net';

  -- Foco da revisão 4: dois envios seguidos da mesma pessoa no mesmo Evento.
  v_err := pg_temp.send(v_event, v_wait);
  perform pg_temp.assert_that(v_err = 'receipt_open', 'segundo envio: ' || v_err);
  update public.payment_receipt set status = 'queued', reason = 'amount' where id = v_id;
  v_err := pg_temp.send(v_event, v_wait);
  perform pg_temp.assert_that(v_err = 'receipt_open', 'envio na fila: ' || v_err);
  perform pg_temp.assert_that(
    (select count(*) from public.payment_receipt r
     where r.event_id = v_event and r.profile_id = v_wait) = 1,
    'só um envio em aberto'
  );
  raise notice 'PASS: envio em aberto → receipt_open (dois envios seguidos)';

  -- O esperado é o amount_due: Crédito de 10 numa diária de 25.
  v_path := pg_temp.object(pg_temp.new_path(v_partial));
  perform pg_temp.as_(v_partial);
  v_id := public.start_receipt(v_event, v_path);
  perform pg_temp.assert_that(
    (select r.expected_amount = 15 from public.payment_receipt r where r.id = v_id),
    'expected_amount desconta o Crédito'
  );
  raise notice 'PASS: expected_amount é o amount_due';

  -- Teto: o envio de ontem (1 s antes da meia-noite de São Paulo) não conta.
  perform pg_temp.past_receipt(v_racha, v_limit, pg_temp.sp_day_start() - interval '1 second');
  for v_i in 1..4 loop
    perform pg_temp.past_receipt(v_racha, v_limit, pg_temp.sp_day_start());
  end loop;
  v_err := pg_temp.send(v_event, v_limit);
  perform pg_temp.assert_that(v_err = 'ok', 'quinto envio do dia: ' || v_err);
  update public.payment_receipt set status = 'unreadable'
    where event_id = v_event and profile_id = v_limit;
  v_err := pg_temp.send(v_event, v_limit);
  perform pg_temp.assert_that(v_err = 'receipt_daily_limit', 'sexto envio do dia: ' || v_err);
  raise notice 'PASS: sexto envio do dia em São Paulo → receipt_daily_limit';

  -- Caminho de outra pasta, objeto inexistente e caminho já usado.
  v_path := pg_temp.object(pg_temp.new_path(v_limit));
  perform pg_temp.as_(v_path_user);
  v_err := pg_temp.err(format('select public.start_receipt(%L, %L)', v_event, v_path));
  perform pg_temp.assert_that(v_err = 'receipt_bad_path', 'outra pasta: ' || v_err);
  v_err := pg_temp.err(format('select public.start_receipt(%L, %L)',
    v_event, pg_temp.new_path(v_path_user)));
  perform pg_temp.assert_that(v_err = 'receipt_bad_path', 'objeto inexistente: ' || v_err);
  v_path := pg_temp.object(pg_temp.new_path(v_path_user));
  v_id := public.start_receipt(v_event, v_path);
  update public.payment_receipt set status = 'unreadable' where id = v_id;
  v_err := pg_temp.err(format('select public.start_receipt(%L, %L)', v_event, v_path));
  perform pg_temp.assert_that(v_err = 'receipt_bad_path', 'caminho já usado: ' || v_err);
  raise notice 'PASS: caminho de outra pasta, inexistente ou já usado → receipt_bad_path';
end $$;

-- ============================================================
-- get_payment: o que a tela Pagar e o cartão Seu pagamento leem
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Pagar', 'RCPTCA', 2);
  v_racha uuid := (g ->> 'racha')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_player uuid := pg_temp.p(g, 1);
  v_paid uuid := pg_temp.p(g, 2);
  v_path text;
  v_id uuid;
  v_row record;
begin
  perform pg_temp.attend(v_event, v_player, 'confirmed');
  perform pg_temp.attend(v_event, v_paid, 'confirmed');
  perform pg_temp.as_((g ->> 'owner')::uuid);
  perform public.set_attendance_paid(v_event, v_paid, null, true);

  perform pg_temp.as_(v_player);
  select * into v_row from public.get_payment(v_event);
  perform pg_temp.assert_that(
    v_row.receipt_block_reason is null and v_row.receipt_id is null
      and v_row.receipt_status is null and v_row.receipts_left_today = 5
      and v_row.amount_due = 25,
    'sem envio: ' || row_to_json(v_row)::text
  );

  -- Virada do dia: o de 1 s antes da meia-noite de São Paulo é de ontem.
  perform pg_temp.past_receipt(v_racha, v_player, pg_temp.sp_day_start() - interval '1 second');
  perform pg_temp.past_receipt(v_racha, v_player, pg_temp.sp_day_start());
  perform pg_temp.past_receipt(v_racha, v_player, pg_temp.sp_day_start() + interval '1 minute');
  select * into v_row from public.get_payment(v_event);
  perform pg_temp.assert_that(v_row.receipts_left_today = 3,
    'dois envios hoje: ' || row_to_json(v_row)::text);

  v_path := pg_temp.object(pg_temp.new_path(v_player));
  v_id := public.start_receipt(v_event, v_path);
  select * into v_row from public.get_payment(v_event);
  perform pg_temp.assert_that(
    v_row.receipt_block_reason = 'receipt_open' and v_row.receipt_id = v_id
      and v_row.receipt_status = 'reading' and v_row.receipts_left_today = 2,
    'em leitura: ' || row_to_json(v_row)::text
  );

  update public.payment_receipt set status = 'queued', reason = 'amount' where id = v_id;
  select * into v_row from public.get_payment(v_event);
  perform pg_temp.assert_that(v_row.receipt_status = 'queued' and v_row.receipt_id = v_id,
    'na fila: ' || row_to_json(v_row)::text);

  -- Esgota o dia: o motivo vira o teto, e o que resta não fica negativo.
  update public.payment_receipt set status = 'rejected' where id = v_id;
  perform pg_temp.past_receipt(v_racha, v_player, now());
  perform pg_temp.past_receipt(v_racha, v_player, now());
  perform pg_temp.past_receipt(v_racha, v_player, now());
  select * into v_row from public.get_payment(v_event);
  perform pg_temp.assert_that(
    v_row.receipt_block_reason = 'receipt_daily_limit' and v_row.receipts_left_today = 0
      and v_row.receipt_status = 'rejected',
    'teto: ' || row_to_json(v_row)::text
  );

  perform pg_temp.as_(v_paid);
  select * into v_row from public.get_payment(v_event);
  perform pg_temp.assert_that(v_row.receipt_block_reason = 'receipt_already_paid' and v_row.is_paid,
    'pago: ' || row_to_json(v_row)::text);
  raise notice 'PASS: get_payment com receipt_block_reason, receipt_status e receipts_left_today';
end $$;

-- ============================================================
-- Acesso à imagem no bucket receipts
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Imagem', 'RCPTDA', 2);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_player uuid := pg_temp.p(g, 1);
  v_other uuid := pg_temp.p(g, 2);
  v_admin uuid := pg_temp.person('Admin Imagem');
  v_path text;
  v_loose text;
  v_count integer;
  v_err text;
begin
  perform pg_temp.member((g ->> 'racha')::uuid, v_admin, 'ADMIN');
  perform pg_temp.attend(v_event, v_player, 'confirmed');
  v_path := pg_temp.object(pg_temp.new_path(v_player));
  perform pg_temp.as_(v_player);
  perform public.start_receipt(v_event, v_path);
  -- Arquivo sem comprovante: nem o Dono do Racha lê.
  v_loose := pg_temp.object(pg_temp.new_path(v_player));

  perform pg_temp.as_(v_owner);
  set local role authenticated;
  select count(*) into v_count from storage.objects o
    where o.bucket_id = 'receipts' and o.name in (v_path, v_loose);
  reset role;
  perform pg_temp.assert_that(v_count = 1, 'Dono lê só a do comprovante: ' || v_count);
  raise notice 'PASS: Dono lê a imagem do comprovante do seu Racha';

  perform pg_temp.as_(v_admin);
  set local role authenticated;
  select count(*) into v_count from storage.objects o
    where o.bucket_id = 'receipts' and o.name = v_path;
  reset role;
  perform pg_temp.assert_that(v_count = 0, 'Admin lê: ' || v_count);
  perform pg_temp.as_(v_other);
  set local role authenticated;
  select count(*) into v_count from storage.objects o
    where o.bucket_id = 'receipts' and o.name = v_path;
  reset role;
  perform pg_temp.assert_that(v_count = 0, 'outro jogador lê: ' || v_count);
  raise notice 'PASS: Admin e outro jogador não leem a imagem';

  perform pg_temp.as_(v_player);
  set local role authenticated;
  select count(*) into v_count from storage.objects o
    where o.bucket_id = 'receipts' and o.name in (v_path, v_loose);
  v_err := pg_temp.err(format(
    'insert into storage.objects (bucket_id, name) values (%L, %L)',
    'receipts', pg_temp.new_path(v_player)));
  reset role;
  perform pg_temp.assert_that(v_count = 2, 'quem enviou lê a própria pasta: ' || v_count);
  perform pg_temp.assert_that(v_err = 'ok', 'grava na própria pasta: ' || v_err);
  set local role authenticated;
  v_err := pg_temp.err(format(
    'insert into storage.objects (bucket_id, name) values (%L, %L)',
    'receipts', pg_temp.new_path(v_other)));
  reset role;
  perform pg_temp.assert_that(v_err like 'new row violates row-level security%',
    'grava na pasta de outro: ' || v_err);
  raise notice 'PASS: quem envia grava e lê só a própria pasta';

  -- O Storage liga allow_delete_query antes de apagar; sem policy, nada sai.
  perform set_config('storage.allow_delete_query', 'true', true);
  set local role authenticated;
  delete from storage.objects o where o.bucket_id = 'receipts' and o.name = v_path;
  update storage.objects o set metadata = '{}'::jsonb
    where o.bucket_id = 'receipts' and o.name = v_path;
  reset role;
  perform set_config('storage.allow_delete_query', 'false', true);
  perform pg_temp.assert_that(
    exists (select 1 from storage.objects o
            where o.bucket_id = 'receipts' and o.name = v_path and o.metadata is null),
    'o jogador apagou ou trocou o print'
  );
  raise notice 'PASS: jogador não apaga nem troca na própria pasta';
end $$;

-- ============================================================
-- Permissões e bucket
-- ============================================================
do $$
declare
  v_fn text;
begin
  perform pg_temp.assert_that(
    (select not b.public and b.file_size_limit = 5242880
       and b.allowed_mime_types = array['image/jpeg']
     from storage.buckets b where b.id = 'receipts'),
    'bucket receipts privado, 5 MB, só JPEG'
  );

  foreach v_fn in array array[
    'public.start_receipt(uuid, text)',
    'public.get_payment(uuid)',
    'public.can_read_receipt_object(text)'
  ] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and has_function_privilege('authenticated', v_fn, 'execute'),
      'só authenticated executa ' || v_fn
    );
  end loop;

  foreach v_fn in array array[
    'private.receipt_daily_limit()',
    'private.receipt_block_reason(uuid, uuid)',
    'private.request_receipt_read(uuid)'
  ] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and not has_function_privilege('authenticated', v_fn, 'execute'),
      'ninguém do app executa ' || v_fn
    );
  end loop;

  perform pg_temp.assert_that(
    not has_table_privilege('authenticated', 'public.payment_receipt', 'select')
      and not has_table_privilege('anon', 'public.payment_receipt', 'select')
      and not has_table_privilege('authenticated', 'public.receipt_fingerprint', 'select')
      and not has_table_privilege('anon', 'public.receipt_fingerprint', 'select'),
    'tabelas fechadas ao app'
  );
  raise notice 'PASS: permissões e bucket';
end $$;

-- ============================================================
-- Helpers da conferência
-- ============================================================

-- A Edge Function chama com a service_role, sem sessão de usuário.
create function pg_temp.as_service() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

-- ID de 32 caracteres com um I, para o caso do I lido como l.
create function pg_temp.e2e() returns text
language sql as $$ select 'EI' || upper(substr(md5(random()::text), 1, 30)) $$;

-- extraction no formato do contrato. p_read é o ID como a IA leu.
create function pg_temp.extraction(p_e2e text, p_read text default null) returns jsonb
language sql as $$
  select jsonb_build_object(
    'is_pix_receipt', true,
    'amount_cents', 2500,
    'paid_at', '2026-12-10T19:42',
    'is_scheduled', false,
    'payer_name', 'MARIA S SOUZA',
    'recipient_name', 'ANA P SOUZA',
    'recipient_key', 'ana@x.com',
    'recipient_document_masked', '***.456.789-**',
    'recipient_institution', 'Banco Exemplo',
    'end_to_end_id', coalesce(p_read, p_e2e),
    'e2e_normalized', p_e2e,
    'uncertain_fields', '[]'::jsonb
  )
$$;

create function pg_temp.checks_ok() returns jsonb
language sql as $$
  select '{
    "fields": {"amount": "ok", "date": "ok", "recipient": "ok", "scheduled": "ok",
               "payer": "ok", "e2e_format": "ok"},
    "first_reason": null,
    "is_unreadable": false
  }'::jsonb
$$;

create function pg_temp.checks_payer() returns jsonb
language sql as $$
  select '{
    "fields": {"amount": "ok", "date": "ok", "recipient": "ok", "scheduled": "ok",
               "payer": "diverged", "e2e_format": "ok"},
    "first_reason": "payer_is_member",
    "is_unreadable": false
  }'::jsonb
$$;

create function pg_temp.checks_amount() returns jsonb
language sql as $$
  select '{
    "fields": {"amount": "diverged", "date": "ok", "recipient": "ok", "scheduled": "ok",
               "payer": "ok", "e2e_format": "ok"},
    "first_reason": "amount",
    "is_unreadable": false
  }'::jsonb
$$;

create function pg_temp.checks_unreadable() returns jsonb
language sql as $$
  select '{
    "fields": {"amount": "missing", "date": "missing", "recipient": "missing",
               "scheduled": "ok", "payer": "ok", "e2e_format": "ok"},
    "first_reason": "amount",
    "is_unreadable": true
  }'::jsonb
$$;

-- Envio aceito, em reading. Devolve o id.
create function pg_temp.reading(p_event uuid, p_who uuid) returns uuid
language plpgsql as $$
begin
  perform pg_temp.as_(p_who);
  return public.start_receipt(p_event, pg_temp.object(pg_temp.new_path(p_who)));
end $$;

create function pg_temp.settle(p_id uuid, p_extraction jsonb, p_checks jsonb) returns void
language plpgsql as $$
begin
  perform pg_temp.as_service();
  perform public.settle_receipt(p_id, p_extraction, p_checks);
end $$;

create function pg_temp.queued_notices(p_id uuid) returns integer
language sql as $$
  select count(*)::integer from public.notification n
  where n.kind = 'receipt_queued' and n.payload ->> 'receipt_id' = p_id::text
$$;

-- Na fila com o motivo, sem pago, e um Aviso receipt_queued só ao Dono, com o nome.
create function pg_temp.assert_queued(p_id uuid, p_reason text, p_msg text) returns void
language plpgsql as $$
declare
  v_row public.payment_receipt;
begin
  select * into v_row from public.payment_receipt r where r.id = p_id;
  perform pg_temp.assert_that(v_row.status = 'queued' and v_row.reason = p_reason,
    p_msg || ': ' || coalesce(row_to_json(v_row)::text, 'sem linha'));
  perform pg_temp.assert_that(
    not exists (select 1 from public.event_payment_fact f
                where f.event_id = v_row.event_id and f.profile_id = v_row.profile_id),
    p_msg || ': marcou pago');
  perform pg_temp.assert_that(
    (select count(*) = 1
       and bool_and(n.event_id = v_row.event_id
         and n.payload ->> 'player_name' = p.display_name
         and n.recipient_id = (select m.profile_id from public.member m
                               where m.racha_id = v_row.racha_id and m.role = 'OWNER'))
     from public.notification n
     join public.profile p on p.id = v_row.profile_id
     where n.kind = 'receipt_queued' and n.payload ->> 'receipt_id' = p_id::text),
    p_msg || ': Aviso receipt_queued ao Dono com player_name');
end $$;

delete from vault.secrets where name = 'receipt_auto_approve';

-- ============================================================
-- settle_receipt: a decisão depois da leitura
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Confere', 'RCPTEA', 9);
  v_racha uuid := (g ->> 'racha')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_ok uuid := pg_temp.p(g, 1);
  v_wait uuid := pg_temp.p(g, 2);
  v_reuse uuid := pg_temp.p(g, 3);
  v_blur uuid := pg_temp.p(g, 4);
  v_left uuid := pg_temp.p(g, 5);
  v_late uuid := pg_temp.p(g, 6);
  v_img uuid := pg_temp.p(g, 7);
  v_manual uuid := pg_temp.p(g, 8);
  v_payer uuid := pg_temp.p(g, 9);
  v_e2e text := pg_temp.e2e();
  v_other_e2e text;
  v_id uuid;
  v_first uuid;
  v_row public.payment_receipt;
  v_fact public.event_payment_fact;
begin
  foreach v_id in array array[v_ok, v_reuse, v_blur, v_left, v_late, v_img, v_manual, v_payer] loop
    perform pg_temp.attend(v_event, v_id, 'confirmed');
  end loop;
  perform pg_temp.attend(v_event, v_wait, 'waitlisted');
  insert into public.racha_credit_entry (
    racha_id, profile_id, source_event_id, operation_key, entry_kind, amount_delta, expires_at
  ) values (v_racha, v_ok, v_event, 'seed:rcpt:s', 'cancel_daily', 10, now() + interval '6 months');

  -- Tudo bate: pago com o receipt_id e o Crédito aplicado como no pago manual.
  v_first := pg_temp.reading(v_event, v_ok);
  perform pg_temp.settle(v_first, pg_temp.extraction(v_e2e), pg_temp.checks_ok());
  select * into v_row from public.payment_receipt r where r.id = v_first;
  perform pg_temp.assert_that(
    v_row.status = 'approved' and v_row.reason is null
      and v_row.extraction = pg_temp.extraction(v_e2e) and v_row.checks = pg_temp.checks_ok(),
    'tudo bate: ' || row_to_json(v_row)::text);
  select * into v_fact from public.event_payment_fact f
    where f.event_id = v_event and f.profile_id = v_ok;
  perform pg_temp.assert_that(
    v_fact.receipt_id = v_first and v_fact.paid_marked_at is not null
      and v_fact.cash_paid_amount = 15 and v_fact.credit_applied_amount = 10
      and v_fact.had_slot_since_payment
      and private.credit_balance(v_racha, v_ok) = 0,
    'pago do comprovante: ' || coalesce(row_to_json(v_fact)::text, 'sem fato'));
  perform pg_temp.assert_that(
    (select f.first_receipt_id = v_first from public.receipt_fingerprint f
     where f.e2e_normalized = v_e2e),
    'ID registrado');
  perform pg_temp.assert_that(pg_temp.queued_notices(v_first) = 0, 'aprovado não avisa');
  raise notice 'PASS: tudo bate → approved, pago com receipt_id e Crédito aplicado';

  -- Foco da revisão 3: na espera no envio, promovida antes da conferência.
  v_id := pg_temp.reading(v_event, v_wait);
  update public.event_attendance set status = 'confirmed', waitlisted_at = null
    where event_id = v_event and profile_id = v_wait;
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_that(
    (select r.status = 'approved' from public.payment_receipt r where r.id = v_id)
      and (select f.receipt_id = v_id from public.event_payment_fact f
           where f.event_id = v_event and f.profile_id = v_wait),
    'promovida durante a leitura');
  raise notice 'PASS: promovida da espera durante a leitura → approved, não changed';

  -- O mesmo ID, lido com l no lugar de I.
  v_id := pg_temp.reading(v_event, v_reuse);
  perform pg_temp.settle(v_id, pg_temp.extraction(v_e2e, replace(v_e2e, 'I', 'l')),
    pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'id_used', 'ID já registrado');
  perform pg_temp.assert_that(
    (select f.first_receipt_id = v_first from public.receipt_fingerprint f
     where f.e2e_normalized = v_e2e),
    'o registro continua do primeiro');
  raise notice 'PASS: ID já registrado (I no lugar de l) → fila com id_used';

  -- Ilegível: a primeira não reserva o ID; a segunda vai para o Dono.
  v_other_e2e := pg_temp.e2e();
  v_id := pg_temp.reading(v_event, v_blur);
  perform pg_temp.settle(v_id, pg_temp.extraction(v_other_e2e), pg_temp.checks_unreadable());
  select * into v_row from public.payment_receipt r where r.id = v_id;
  perform pg_temp.assert_that(v_row.status = 'unreadable' and v_row.reason is null,
    'primeira ilegível: ' || row_to_json(v_row)::text);
  perform pg_temp.assert_that(
    not exists (select 1 from public.receipt_fingerprint f where f.e2e_normalized = v_other_e2e),
    'ilegível não registra o ID');
  perform pg_temp.assert_that(pg_temp.queued_notices(v_id) = 0, 'ilegível não avisa');
  v_id := pg_temp.reading(v_event, v_blur);
  perform pg_temp.settle(v_id, pg_temp.extraction(v_other_e2e), pg_temp.checks_unreadable());
  perform pg_temp.assert_queued(v_id, 'unreadable_twice', 'segunda ilegível');
  raise notice 'PASS: ilegível → unreadable sem registrar o ID; segunda → unreadable_twice';

  v_id := pg_temp.reading(v_event, v_left);
  update public.event_attendance set status = 'left'
    where event_id = v_event and profile_id = v_left;
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'changed', 'saiu durante a leitura');
  raise notice 'PASS: pessoa saiu durante a leitura → fila com changed, sem pago';

  -- O cron já pôs na fila: a resposta tardia só reserva o ID.
  v_other_e2e := pg_temp.e2e();
  v_id := pg_temp.reading(v_event, v_late);
  update public.payment_receipt set status = 'queued', reason = 'read_failed' where id = v_id;
  perform pg_temp.settle(v_id, pg_temp.extraction(v_other_e2e), pg_temp.checks_ok());
  select * into v_row from public.payment_receipt r where r.id = v_id;
  perform pg_temp.assert_that(
    v_row.status = 'queued' and v_row.reason = 'read_failed'
      and v_row.extraction is null and v_row.checks is null,
    'já na fila: ' || row_to_json(v_row)::text);
  perform pg_temp.assert_that(
    (select f.first_receipt_id = v_id from public.receipt_fingerprint f
     where f.e2e_normalized = v_other_e2e),
    'já na fila registra o ID');
  perform pg_temp.assert_that(pg_temp.queued_notices(v_id) = 0, 'já na fila não avisa de novo');
  raise notice 'PASS: já na fila com read_failed → não muda, mas registra o ID';

  v_id := pg_temp.reading(v_event, v_img);
  update public.payment_receipt set image_deleted_at = now() where id = v_id;
  v_other_e2e := pg_temp.e2e();
  perform pg_temp.settle(v_id, pg_temp.extraction(v_other_e2e), pg_temp.checks_ok());
  perform pg_temp.assert_that(
    (select r.extraction = pg_temp.extraction(v_other_e2e) - array[
        'payer_name', 'recipient_name', 'recipient_key',
        'recipient_document_masked', 'recipient_institution']
     from public.payment_receipt r where r.id = v_id),
    'imagem apagada: extraction sem os campos pessoais');
  raise notice 'PASS: imagem já apagada → extraction sem os campos pessoais';

  perform vault.create_secret('off', 'receipt_auto_approve');
  v_id := pg_temp.reading(v_event, v_manual);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  delete from vault.secrets where name = 'receipt_auto_approve';
  perform pg_temp.assert_queued(v_id, 'manual_review', 'aprovação desligada');
  raise notice 'PASS: receipt_auto_approve = off e tudo bate → fila com manual_review';

  v_id := pg_temp.reading(v_event, v_payer);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_payer());
  perform pg_temp.assert_queued(v_id, 'payer_is_member', 'pagador Membro');
  perform pg_temp.assert_that(
    (select r.checks = pg_temp.checks_payer() from public.payment_receipt r where r.id = v_id),
    'checks gravados');
  raise notice 'PASS: pagador com o nome de outro Membro → fila com payer_is_member';
  raise notice 'PASS: toda ida para a fila → Aviso receipt_queued ao Dono, com player_name';
end $$;

-- O Evento e o Racha mudam durante a leitura: um grupo para cada.
do $$
declare
  g_price jsonb := pg_temp.setup('Valor', 'RCPTEB', 1);
  g_gone jsonb := pg_temp.setup('Apagado', 'RCPTEC', 1);
  g_racha jsonb := pg_temp.setup('Sem Racha', 'RCPTED', 1);
  v_id uuid;
  v_err text;
begin
  perform pg_temp.attend((g_price ->> 'event')::uuid, pg_temp.p(g_price, 1), 'confirmed');
  v_id := pg_temp.reading((g_price ->> 'event')::uuid, pg_temp.p(g_price, 1));
  update public.event set price = 30 where id = (g_price ->> 'event')::uuid;
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'changed', 'Valor mudou');
  raise notice 'PASS: Valor mudado durante a leitura → fila com changed';

  perform pg_temp.attend((g_gone ->> 'event')::uuid, pg_temp.p(g_gone, 1), 'confirmed');
  v_id := pg_temp.reading((g_gone ->> 'event')::uuid, pg_temp.p(g_gone, 1));
  delete from public.event where id = (g_gone ->> 'event')::uuid;
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'changed', 'Evento apagado');
  raise notice 'PASS: Evento apagado durante a leitura → fila com changed';

  perform pg_temp.attend((g_racha ->> 'event')::uuid, pg_temp.p(g_racha, 1), 'confirmed');
  v_id := pg_temp.reading((g_racha ->> 'event')::uuid, pg_temp.p(g_racha, 1));
  delete from public.racha where id = (g_racha ->> 'racha')::uuid;
  perform pg_temp.as_service();
  v_err := pg_temp.err(format('select public.settle_receipt(%L, %L, %L)',
    v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok()));
  perform pg_temp.assert_that(v_err = 'ok', 'Racha apagado: ' || v_err);
  raise notice 'PASS: Racha apagado → retorna sem erro';
end $$;

-- Sem ID para reservar e os outros "o estado mudou durante a leitura".
do $$
declare
  g jsonb := pg_temp.setup('Muda', 'RCPTEH', 5);
  g_key jsonb := pg_temp.setup('Chave', 'RCPTEM', 1);
  g_holder jsonb := pg_temp.setup('Titular', 'RCPTEJ', 1);
  g_free jsonb := pg_temp.setup('Gratis', 'RCPTEN', 1);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_noid uuid := pg_temp.p(g, 1);
  v_empty uuid := pg_temp.p(g, 2);
  v_hand uuid := pg_temp.p(g, 3);
  v_monthly uuid := pg_temp.p(g, 4);
  v_nokey uuid := pg_temp.p(g, 5);
  v_id uuid;
  v_ext jsonb := pg_temp.extraction(pg_temp.e2e());
  v_g jsonb;
begin
  foreach v_id in array array[v_noid, v_empty, v_hand, v_monthly, v_nokey] loop
    perform pg_temp.attend(v_event, v_id, 'confirmed');
  end loop;

  -- Sem a chave first_reason (diferente de first_reason nulo): nunca aprova.
  v_id := pg_temp.reading(v_event, v_nokey);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()),
    pg_temp.checks_ok() - 'first_reason');
  perform pg_temp.assert_queued(v_id, 'manual_review', 'checks sem first_reason');
  raise notice 'PASS: checks sem a chave first_reason → fila com manual_review';

  -- Leitura legível sem e2e_normalized: nunca aprova sem reservar o ID.
  v_id := pg_temp.reading(v_event, v_noid);
  perform pg_temp.settle(v_id, v_ext - 'e2e_normalized', pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'id_format', 'sem e2e_normalized');
  v_id := pg_temp.reading(v_event, v_empty);
  perform pg_temp.settle(v_id, v_ext || '{"e2e_normalized": ""}', pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'id_format', 'e2e_normalized vazio');
  raise notice 'PASS: legível sem e2e_normalized (nulo ou vazio) → fila com id_format';

  v_id := pg_temp.reading(v_event, v_hand);
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_hand, null, true);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_that(
    (select r.status = 'queued' and r.reason = 'changed'
     from public.payment_receipt r where r.id = v_id)
      and (select f.receipt_id is null from public.event_payment_fact f
           where f.event_id = v_event and f.profile_id = v_hand)
      and pg_temp.queued_notices(v_id) = 1,
    'pago à mão durante a leitura');
  raise notice 'PASS: pago marcado à mão durante a leitura → fila com changed, pago manual mantido';

  v_id := pg_temp.reading(v_event, v_monthly);
  perform pg_temp.as_(v_owner);
  perform public.set_monthly_pass((g ->> 'racha')::uuid, v_monthly,
    (select private.event_civil_year_month(e.starts_on, e.starts_at)
     from public.event e where e.id = v_event), true);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  -- O passe grava o fato da cobertura mensal: o que importa é que não virou pago do comprovante.
  perform pg_temp.assert_that(
    (select r.status = 'queued' and r.reason = 'changed'
     from public.payment_receipt r where r.id = v_id)
      and not exists (select 1 from public.event_payment_fact f
                      where f.event_id = v_event and f.profile_id = v_monthly
                        and (f.receipt_id is not null or f.paid_marked_at is not null))
      and pg_temp.queued_notices(v_id) = 1,
    'virou Mensalista');
  raise notice 'PASS: virou Mensalista durante a leitura → fila com changed';

  foreach v_g in array array[g_key, g_holder, g_free] loop
    perform pg_temp.attend((v_g ->> 'event')::uuid, pg_temp.p(v_g, 1), 'confirmed');
  end loop;

  v_id := pg_temp.reading((g_key ->> 'event')::uuid, pg_temp.p(g_key, 1));
  perform pg_temp.as_((g_key ->> 'owner')::uuid);
  perform public.set_event_pix_key((g_key ->> 'event')::uuid, 'bia@x.com', 'Ana Paula Souza');
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'changed', 'chave mudou');

  v_id := pg_temp.reading((g_holder ->> 'event')::uuid, pg_temp.p(g_holder, 1));
  perform pg_temp.as_((g_holder ->> 'owner')::uuid);
  perform public.set_event_pix_key((g_holder ->> 'event')::uuid, 'ana@x.com', 'Bia Lima');
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'changed', 'Titular mudou');
  raise notice 'PASS: chave ou Titular mudados durante a leitura → fila com changed';

  v_id := pg_temp.reading((g_free ->> 'event')::uuid, pg_temp.p(g_free, 1));
  update public.event set is_paid = false, price = null, payer_target = null
    where id = (g_free ->> 'event')::uuid;
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.assert_queued(v_id, 'changed', 'ficou grátis');
  raise notice 'PASS: Evento que ficou grátis durante a leitura → fila com changed';
end $$;

-- ============================================================
-- Cron da leitura presa
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Presa', 'RCPTEF', 2);
  v_event uuid := (g ->> 'event')::uuid;
  v_stuck uuid;
  v_recent uuid;
begin
  perform pg_temp.attend(v_event, pg_temp.p(g, 1), 'confirmed');
  perform pg_temp.attend(v_event, pg_temp.p(g, 2), 'confirmed');
  v_stuck := pg_temp.reading(v_event, pg_temp.p(g, 1));
  v_recent := pg_temp.reading(v_event, pg_temp.p(g, 2));
  update public.payment_receipt set created_at = now() - interval '3 minutes 1 second'
    where id = v_stuck;
  update public.payment_receipt set created_at = now() - interval '2 minutes'
    where id = v_recent;

  perform pg_temp.as_service();
  perform private.queue_stuck_receipts();
  perform pg_temp.assert_queued(v_stuck, 'read_failed', 'leitura presa');
  perform pg_temp.assert_that(
    (select r.status = 'reading' and r.reason is null
     from public.payment_receipt r where r.id = v_recent),
    'leitura de 2 minutos continua');
  perform pg_temp.assert_that(pg_temp.queued_notices(v_recent) = 0, 'leitura recente não avisa');
  perform pg_temp.assert_that(
    (select j.schedule = '*/5 * * * *' and j.command = 'select private.queue_stuck_receipts()'
     from cron.job j where j.jobname = 'queue-stuck-receipts'),
    'cron de 5 em 5 minutos');
  raise notice 'PASS: reading há mais de 3 minutos → fila com read_failed e Aviso ao Dono';
  raise notice 'PASS: reading há 2 minutos → não muda';
end $$;

-- ============================================================
-- set_attendance_paid com comprovante
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Pagou', 'RCPTEG', 3);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_auto uuid := pg_temp.p(g, 1);
  v_queue uuid := pg_temp.p(g, 2);
  v_hand uuid := pg_temp.p(g, 3);
  v_admin uuid := pg_temp.person('Admin Pagou');
  v_id uuid;
  v_row public.payment_receipt;
  v_err text;
begin
  perform pg_temp.member((g ->> 'racha')::uuid, v_admin, 'ADMIN');
  perform pg_temp.attend(v_event, v_auto, 'confirmed');
  perform pg_temp.attend(v_event, v_queue, 'confirmed');
  perform pg_temp.attend(v_event, v_hand, 'confirmed');

  v_id := pg_temp.reading(v_event, v_auto);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());

  perform pg_temp.as_(v_admin);
  v_err := pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, false)',
    v_event, v_auto));
  perform pg_temp.assert_that(v_err = 'receipt_paid_locked', 'Admin desmarca: ' || v_err);
  perform pg_temp.assert_that(
    exists (select 1 from public.event_payment_fact f
            where f.event_id = v_event and f.profile_id = v_auto and f.receipt_id = v_id),
    'o pago continua');
  raise notice 'PASS: Admin desmarca o pago de origem comprovante → receipt_paid_locked';

  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_auto, null, false);
  select * into v_row from public.payment_receipt r where r.id = v_id;
  perform pg_temp.assert_that(
    v_row.status = 'undone' and v_row.decided_by = v_owner and v_row.decided_at is not null,
    'Dono desfaz: ' || row_to_json(v_row)::text);
  perform pg_temp.assert_that(
    not exists (select 1 from public.event_payment_fact f
                where f.event_id = v_event and f.profile_id = v_auto),
    'o pago saiu');
  perform pg_temp.assert_that(
    (select count(*) = 1 and bool_and(n.recipient_id = v_auto
       and n.payload = jsonb_build_object('receipt_id', v_id, 'amount_cents', 25))
     from public.notification n
     where n.kind = 'receipt_rejected' and n.payload ->> 'receipt_id' = v_id::text),
    'Aviso receipt_rejected ao jogador');
  raise notice 'PASS: Dono desmarca o pago de origem comprovante → undone e Aviso receipt_rejected';

  -- O "Pagou" à mão do Admin sobre a fila resolve o comprovante.
  v_id := pg_temp.reading(v_event, v_queue);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_amount());
  perform pg_temp.as_(v_admin);
  perform public.set_attendance_paid(v_event, v_queue, null, true);
  select * into v_row from public.payment_receipt r where r.id = v_id;
  perform pg_temp.assert_that(
    v_row.status = 'confirmed' and v_row.decided_by = v_admin and v_row.decided_at is not null,
    'pago sobre a fila: ' || row_to_json(v_row)::text);
  perform pg_temp.assert_that(
    exists (select 1 from public.event_payment_fact f
            where f.event_id = v_event and f.profile_id = v_queue
              and f.receipt_id = v_id and f.paid_marked_at is not null),
    'o fato ganha o receipt_id');
  raise notice 'PASS: pago manual numa linha da fila → confirmed, fato com receipt_id';

  -- O pago sem comprovante segue como antes: sem receipt_id, e o Admin desfaz.
  perform public.set_attendance_paid(v_event, v_hand, null, true);
  perform pg_temp.assert_that(
    exists (select 1 from public.event_payment_fact f
            where f.event_id = v_event and f.profile_id = v_hand and f.receipt_id is null),
    'pago manual sem receipt_id');
  perform public.set_attendance_paid(v_event, v_hand, null, false);
  perform pg_temp.assert_that(
    not exists (select 1 from public.event_payment_fact f
                where f.event_id = v_event and f.profile_id = v_hand),
    'Admin desfaz o pago manual');
  raise notice 'PASS: pago manual sem comprovante continua igual';
end $$;

-- ============================================================
-- Permissões da conferência
-- ============================================================
do $$
declare
  v_fn text;
begin
  perform pg_temp.assert_that(
    not has_function_privilege('anon', 'public.settle_receipt(uuid, jsonb, jsonb)', 'execute')
      and not has_function_privilege('authenticated',
        'public.settle_receipt(uuid, jsonb, jsonb)', 'execute')
      and has_function_privilege('service_role',
        'public.settle_receipt(uuid, jsonb, jsonb)', 'execute'),
    'só service_role executa settle_receipt'
  );
  foreach v_fn in array array[
    'private.mark_paid_core(public.event, uuid, uuid)',
    'private.queue_receipt(uuid, text)',
    'private.queue_stuck_receipts(timestamptz)',
    'private.receipt_without_personal(jsonb)'
  ] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and not has_function_privilege('authenticated', v_fn, 'execute'),
      'ninguém do app executa ' || v_fn
    );
  end loop;
  raise notice 'PASS: permissões da conferência';
end $$;

-- ============================================================
-- Helpers da decisão do Dono
-- ============================================================

-- Envio que foi para a fila com o motivo amount. Devolve o id.
create function pg_temp.queued(p_event uuid, p_who uuid) returns uuid
language plpgsql as $$
declare
  v_id uuid := pg_temp.reading(p_event, p_who);
begin
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_amount());
  return v_id;
end $$;

-- Com a sessão de quem chama. Devolve 'ok' ou o erro.
create function pg_temp.decide(p_id uuid, p_decision text) returns text
language sql as $$
  select pg_temp.err(format('select public.decide_receipt(%L, %L)', p_id, p_decision))
$$;

-- Ano e mês civil do Evento, para o passe mensal.
create function pg_temp.year_month(p_event uuid) returns text
language sql as $$
  select private.event_civil_year_month(e.starts_on, e.starts_at)
  from public.event e where e.id = p_event
$$;

-- ============================================================
-- decide_receipt: a decisão do Dono sobre a fila
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Decide', 'RCPTFA', 6);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_racha uuid := (g ->> 'racha')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_rej uuid := pg_temp.p(g, 1);
  v_out uuid := pg_temp.p(g, 2);
  v_hand uuid := pg_temp.p(g, 3);
  v_monthly uuid := pg_temp.p(g, 4);
  v_auto uuid := pg_temp.p(g, 5);
  v_late uuid := pg_temp.p(g, 6);
  v_admin uuid := pg_temp.person('Admin Decide');
  v_id uuid;
  v_rej_id uuid;
  v_row public.payment_receipt;
  v_fact public.event_payment_fact;
  v_err text;
begin
  perform pg_temp.member(v_racha, v_admin, 'ADMIN');
  foreach v_id in array array[v_rej, v_out, v_hand, v_monthly, v_auto, v_late] loop
    perform pg_temp.attend(v_event, v_id, 'confirmed');
  end loop;

  v_rej_id := pg_temp.queued(v_event, v_rej);
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.decide(v_rej_id, 'not_received');
  perform pg_temp.assert_that(v_err = 'ok', 'Não recebi: ' || v_err);
  select * into v_row from public.payment_receipt r where r.id = v_rej_id;
  perform pg_temp.assert_that(
    v_row.status = 'rejected' and v_row.decided_by = v_owner and v_row.decided_at is not null,
    'Não recebi: ' || row_to_json(v_row)::text);
  perform pg_temp.assert_that(
    not exists (select 1 from public.event_payment_fact f
                where f.event_id = v_event and f.profile_id = v_rej),
    'Não recebi não marca pago');
  perform pg_temp.assert_that(
    (select count(*) = 1 and bool_and(n.recipient_id = v_rej and n.event_id = v_event
       and n.payload = jsonb_build_object('receipt_id', v_rej_id, 'amount_cents', 25))
     from public.notification n
     where n.kind = 'receipt_rejected' and n.payload ->> 'receipt_id' = v_rej_id::text),
    'Aviso receipt_rejected ao jogador');
  raise notice 'PASS: "Não recebi" → rejected e Aviso receipt_rejected ao jogador';

  v_id := pg_temp.queued(v_event, v_out);
  perform pg_temp.as_(v_admin);
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'not_allowed', 'Admin decide: ' || v_err);
  perform pg_temp.as_(v_out);
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'not_allowed', 'jogador decide: ' || v_err);
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.decide(v_id, 'talvez');
  perform pg_temp.assert_that(v_err = 'not_allowed', 'decisão inválida: ' || v_err);
  v_err := pg_temp.decide(gen_random_uuid(), 'paid');
  perform pg_temp.assert_that(v_err = 'not_allowed', 'comprovante inexistente: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'queued' from public.payment_receipt r where r.id = v_id),
    'a recusa não mexe na fila');
  raise notice 'PASS: Admin → recusa (e jogador, decisão inválida, id inexistente)';

  -- Decisão 33: o pago fica para a apuração de falta e de fila.
  update public.event_attendance set status = 'left'
    where event_id = v_event and profile_id = v_out;
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'fora da Presença: ' || v_err);
  select * into v_fact from public.event_payment_fact f
    where f.event_id = v_event and f.profile_id = v_out;
  perform pg_temp.assert_that(
    v_fact.receipt_id = v_id and v_fact.paid_marked_at is not null
      and v_fact.cash_paid_amount = 25 and not v_fact.had_slot_since_payment,
    'pago durável: ' || coalesce(row_to_json(v_fact)::text, 'sem fato'));
  select * into v_row from public.payment_receipt r where r.id = v_id;
  perform pg_temp.assert_that(
    v_row.status = 'confirmed' and v_row.decided_by = v_owner and v_row.decided_at is not null,
    'confirmado: ' || row_to_json(v_row)::text);
  raise notice 'PASS: pessoa fora da Presença → pago durável gravado';

  -- Pago marcado à mão durante a leitura: a fila recebe com changed.
  v_id := pg_temp.reading(v_event, v_hand);
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_hand, null, true);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'pago à mão: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id)
      and (select f.receipt_id is null and f.paid_marked_at is not null
           from public.event_payment_fact f where f.event_id = v_event and f.profile_id = v_hand),
    'pago à mão continua manual');
  raise notice 'PASS: pago já marcado à mão → confirmed, fato sem receipt_id';

  v_id := pg_temp.queued(v_event, v_monthly);
  perform pg_temp.as_(v_owner);
  perform public.set_monthly_pass(v_racha, v_monthly, pg_temp.year_month(v_event), true);
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'virou Mensalista: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id)
      and not exists (select 1 from public.event_payment_fact f
                      where f.event_id = v_event and f.profile_id = v_monthly
                        and (f.receipt_id is not null or f.paid_marked_at is not null)),
    'Mensalista: só confirma');
  raise notice 'PASS: pessoa que virou Mensalista → confirmed, sem pago';

  v_id := pg_temp.reading(v_event, v_auto);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'receipt_not_queued', 'aprovado: ' || v_err);
  v_err := pg_temp.decide(v_rej_id, 'paid');
  perform pg_temp.assert_that(v_err = 'receipt_not_queued', 'recusado: ' || v_err);
  v_id := pg_temp.reading(v_event, v_late);
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.decide(v_id, 'not_received');
  perform pg_temp.assert_that(v_err = 'receipt_not_queued', 'em leitura: ' || v_err);
  raise notice 'PASS: comprovante fora da fila → receipt_not_queued';

  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_amount());
  perform pg_temp.pro(v_owner, now() - interval '1 day');
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'Dono sem Pro decide: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id)
      and exists (select 1 from public.event_payment_fact f
                  where f.event_id = v_event and f.profile_id = v_late and f.receipt_id = v_id),
    'Dono sem Pro marca pago');
  v_err := pg_temp.send(v_event, v_rej);
  perform pg_temp.assert_that(v_err = 'receipt_owner_not_pro', 'envio novo sem Pro: ' || v_err);
  raise notice 'PASS: Dono que deixou de ser Pro → ainda decide; envio novo recebe receipt_owner_not_pro';
end $$;

-- O Evento apagado, grátis ou encerrado pelo relógio: um Racha para cada.
do $$
declare
  g_gone jsonb := pg_temp.setup('Sumiu', 'RCPTFB', 1);
  g_free jsonb := pg_temp.setup('Gratuito', 'RCPTFC', 1);
  g_fin jsonb := pg_temp.setup('Encerrou', 'RCPTFD', 1);
  g_hand jsonb := pg_temp.setup('Cancelou', 'RCPTFE', 1);
  v_owner uuid;
  v_racha uuid;
  v_event uuid;
  v_who uuid;
  v_id uuid;
  v_err text;
begin
  v_owner := (g_gone ->> 'owner')::uuid;
  v_racha := (g_gone ->> 'racha')::uuid;
  v_event := (g_gone ->> 'event')::uuid;
  v_who := pg_temp.p(g_gone, 1);
  perform pg_temp.attend(v_event, v_who, 'confirmed');
  v_id := pg_temp.queued(v_event, v_who);
  delete from public.event where id = v_event;
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    public.get_receipt(v_id) -> 'event' = jsonb_build_object('id', v_event, 'state', 'deleted'),
    'get_receipt do Evento apagado');
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'Evento apagado: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id),
    'Evento apagado: confirmed');
  perform pg_temp.assert_that(
    (select count(*) = 1 and bool_and(c.entry_kind = 'cancel_daily' and c.amount_delta = 25
       and c.profile_id = v_who and c.source_event_id = v_event
       and c.expires_at > now() + interval '5 months'
       and c.expires_at <= now() + interval '6 months')
     from public.racha_credit_entry c where c.operation_key = 'receipt:' || v_id || ':grant'),
    'Crédito de expected_amount');
  perform pg_temp.assert_that(private.credit_balance(v_racha, v_who) = 25, 'saldo de 25');
  perform pg_temp.assert_that(
    not exists (select 1 from public.notification n
                where n.recipient_id = v_who and n.kind = 'credit_created'),
    'sem Aviso credit_created');
  perform pg_temp.assert_that(
    not exists (select 1 from public.event_payment_fact f where f.event_id = v_event),
    'sem pago no Evento apagado');
  raise notice 'PASS: Evento apagado → Crédito de expected_amount, sem Aviso credit_created';

  -- A segunda chamada já acha confirmed; mesmo voltando à fila, a operation_key segura.
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'receipt_not_queued', 'segunda vez: ' || v_err);
  update public.payment_receipt set status = 'queued' where id = v_id;
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'de novo na fila: ' || v_err);
  perform pg_temp.assert_that(
    (select count(*) = 1 from public.racha_credit_entry c
     where c.operation_key = 'receipt:' || v_id || ':grant')
      and private.credit_balance(v_racha, v_who) = 25,
    'um Crédito só');
  raise notice 'PASS: "Marcar pago" duas vezes no Evento apagado → um Crédito só';

  -- Pago à mão durante a leitura e Evento cancelado: o cancelamento já devolveu o pago.
  v_owner := (g_hand ->> 'owner')::uuid;
  v_racha := (g_hand ->> 'racha')::uuid;
  v_event := (g_hand ->> 'event')::uuid;
  v_who := pg_temp.p(g_hand, 1);
  perform pg_temp.attend(v_event, v_who, 'confirmed');
  v_id := pg_temp.reading(v_event, v_who);
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_who, null, true);
  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  perform pg_temp.as_(v_owner);
  perform public.cancel_event(v_event);
  perform pg_temp.assert_that(private.credit_balance(v_racha, v_who) = 25,
    'o cancelamento devolve o pago à mão');
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'pago à mão e Evento cancelado: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id)
      and not exists (select 1 from public.racha_credit_entry c
                      where c.operation_key = 'receipt:' || v_id || ':grant')
      and private.credit_balance(v_racha, v_who) = 25,
    'Crédito em dobro: saldo ' || private.credit_balance(v_racha, v_who));
  raise notice 'PASS: pago à mão e Evento cancelado → confirmed, sem Crédito em dobro';

  v_owner := (g_free ->> 'owner')::uuid;
  v_racha := (g_free ->> 'racha')::uuid;
  v_event := (g_free ->> 'event')::uuid;
  v_who := pg_temp.p(g_free, 1);
  perform pg_temp.attend(v_event, v_who, 'confirmed');
  v_id := pg_temp.queued(v_event, v_who);
  update public.event set is_paid = false, price = null, payer_target = null where id = v_event;
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    public.get_receipt(v_id) -> 'event' = jsonb_build_object('id', v_event, 'state', 'free'),
    'get_receipt do Evento grátis');
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'Evento grátis: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id)
      and not exists (select 1 from public.event_payment_fact f where f.event_id = v_event)
      and not exists (select 1 from public.racha_credit_entry c
                      where c.racha_id = v_racha and c.profile_id = v_who),
    'Evento grátis: só confirma');
  raise notice 'PASS: Evento que ficou grátis → confirmed, sem pago e sem Crédito';

  -- Na espera e não veio: a apuração dá o Crédito da fila (waitlist_daily).
  v_owner := (g_fin ->> 'owner')::uuid;
  v_racha := (g_fin ->> 'racha')::uuid;
  v_event := (g_fin ->> 'event')::uuid;
  v_who := pg_temp.p(g_fin, 1);
  perform pg_temp.attend(v_event, v_who, 'waitlisted');
  v_id := pg_temp.queued(v_event, v_who);
  update public.event set
    status = 'finished', conductor_id = v_owner, ended_at = now(), ended_by_system = true
    where id = v_event;
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    public.get_receipt(v_id) -> 'event' = jsonb_build_object('id', v_event, 'state', 'finished'),
    'get_receipt do Evento encerrado');
  v_err := pg_temp.decide(v_id, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'Evento encerrado: ' || v_err);
  perform pg_temp.assert_that(
    (select r.status = 'confirmed' from public.payment_receipt r where r.id = v_id)
      and exists (select 1 from public.event_payment_fact f
                  where f.event_id = v_event and f.profile_id = v_who
                    and f.receipt_id = v_id and f.paid_marked_at is not null),
    'Evento encerrado: pago com receipt_id');
  perform pg_temp.assert_that(
    exists (select 1 from public.racha_credit_entry c
            where c.racha_id = v_racha and c.profile_id = v_who
              and c.entry_kind = 'waitlist_daily' and c.amount_delta = 25),
    'apuração refeita: Crédito da fila');
  raise notice 'PASS: Evento encerrado pelo relógio → pago e apuração refeita';
end $$;

-- ============================================================
-- Leitura e acesso
-- ============================================================
-- Já cobertos acima: get_payment (com a virada do dia), a imagem do Dono e do Admin,
-- e o jogador que não apaga na própria pasta.
do $$
declare
  g jsonb := pg_temp.setup('Leitura', 'RCPTGA', 3);
  g_other jsonb := pg_temp.setup('Vizinho', 'RCPTGB', 1);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_a uuid := pg_temp.p(g, 1);
  v_b uuid := pg_temp.p(g, 2);
  v_c uuid := pg_temp.p(g, 3);
  v_admin uuid := pg_temp.person('Admin Leitura');
  v_e2e text := pg_temp.e2e();
  v_far_e2e text := pg_temp.e2e();
  v_a_id uuid;
  v_b_id uuid;
  v_c_id uuid;
  v_notice uuid;
  v_err text;
  v_line record;
begin
  perform pg_temp.member((g ->> 'racha')::uuid, v_admin, 'ADMIN');
  perform pg_temp.attend(v_event, v_a, 'confirmed');
  perform pg_temp.attend(v_event, v_b, 'confirmed');
  perform pg_temp.attend(v_event, v_c, 'confirmed');
  perform pg_temp.attend((g_other ->> 'event')::uuid, pg_temp.p(g_other, 1), 'confirmed');

  -- O ID de v_far_e2e fica registrado em outro Racha.
  perform pg_temp.settle(
    pg_temp.reading((g_other ->> 'event')::uuid, pg_temp.p(g_other, 1)),
    pg_temp.extraction(v_far_e2e), pg_temp.checks_ok());
  v_a_id := pg_temp.reading(v_event, v_a);
  perform pg_temp.settle(v_a_id, pg_temp.extraction(v_e2e), pg_temp.checks_ok());
  v_b_id := pg_temp.reading(v_event, v_b);
  perform pg_temp.settle(v_b_id, pg_temp.extraction(v_e2e), pg_temp.checks_ok());
  v_c_id := pg_temp.reading(v_event, v_c);
  perform pg_temp.settle(v_c_id, pg_temp.extraction(v_far_e2e), pg_temp.checks_ok());

  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    (select public.get_receipt(v_b_id) = jsonb_build_object(
        'id', v_b_id, 'status', 'queued', 'reason', 'id_used', 'created_at', r.created_at,
        'object_path', r.object_path, 'image_deleted_at', null,
        'expected', jsonb_build_object('amount', 25, 'pix_key', 'ana@x.com',
          'pix_key_type', 'email', 'holder', 'Ana Paula Souza'),
        'extraction', pg_temp.extraction(v_e2e), 'checks', pg_temp.checks_ok(),
        'player', jsonb_build_object('id', v_b, 'name', 'Jogador Leitura B'),
        'used_by', jsonb_build_object('player_name', 'Jogador Leitura A',
          'event_starts_on', e.starts_on),
        'event', jsonb_build_object('id', v_event, 'state', 'open'))
     from public.payment_receipt r, public.event e
     where r.id = v_b_id and e.id = v_event),
    'get_receipt: ' || public.get_receipt(v_b_id)::text);
  perform pg_temp.assert_that(
    public.get_receipt(v_c_id) -> 'used_by' = '{"other_racha": true}'::jsonb,
    'usado em outro Racha: ' || (public.get_receipt(v_c_id) -> 'used_by')::text);
  perform pg_temp.assert_that(
    jsonb_typeof(public.get_receipt(v_a_id) -> 'used_by') = 'null',
    'o primeiro a usar não tem used_by');
  raise notice 'PASS: get_receipt → chaves da conferência, used_by e estado do Evento';

  perform pg_temp.as_(v_admin);
  v_err := pg_temp.err(format('select public.get_receipt(%L)', v_b_id));
  perform pg_temp.assert_that(v_err = 'not_allowed', 'Admin get_receipt: ' || v_err);
  perform pg_temp.as_(v_b);
  v_err := pg_temp.err(format('select public.get_receipt(%L)', v_b_id));
  perform pg_temp.assert_that(v_err = 'not_allowed', 'jogador get_receipt: ' || v_err);
  raise notice 'PASS: Admin → não lê o get_receipt';

  perform pg_temp.as_(v_owner);
  select * into v_line from public.list_event_attendance(v_event) l where l.profile_id = v_a;
  perform pg_temp.assert_that(
    v_line.paid_via_receipt and v_line.open_receipt_status is null
      and v_line.open_receipt_sent_at is null
      and v_line.receipt_id = v_a_id and v_line.receipt_payer_name = 'MARIA S SOUZA',
    'Dono, pago pelo comprovante: ' || row_to_json(v_line)::text);
  select * into v_line from public.list_event_attendance(v_event) l where l.profile_id = v_b;
  perform pg_temp.assert_that(
    not v_line.paid_via_receipt and v_line.open_receipt_status = 'queued'
      and v_line.open_receipt_sent_at
        = (select r.created_at from public.payment_receipt r where r.id = v_b_id)
      and v_line.receipt_id = v_b_id and v_line.receipt_payer_name = 'MARIA S SOUZA',
    'Dono, na fila: ' || row_to_json(v_line)::text);

  perform pg_temp.as_(v_admin);
  select * into v_line from public.list_event_attendance(v_event) l where l.profile_id = v_a;
  perform pg_temp.assert_that(
    v_line.paid_via_receipt and v_line.receipt_id is null and v_line.receipt_payer_name is null,
    'Admin, pago pelo comprovante: ' || row_to_json(v_line)::text);
  select * into v_line from public.list_event_attendance(v_event) l where l.profile_id = v_b;
  perform pg_temp.assert_that(
    v_line.open_receipt_status = 'queued' and v_line.open_receipt_sent_at is not null
      and v_line.receipt_id is null and v_line.receipt_payer_name is null,
    'Admin, na fila: ' || row_to_json(v_line)::text);

  perform pg_temp.as_(v_c);
  select * into v_line from public.list_event_attendance(v_event) l where l.profile_id = v_b;
  perform pg_temp.assert_that(
    v_line.open_receipt_status = 'queued' and v_line.receipt_id is null,
    'jogador vê o status sem o id: ' || row_to_json(v_line)::text);
  raise notice 'PASS: list_event_attendance → Admin recebe receipt_id e receipt_payer_name nulos, o Dono preenchidos';

  perform pg_temp.as_(v_owner);
  select n.id into v_notice from public.notification n
    where n.kind = 'receipt_queued' and n.payload ->> 'receipt_id' = v_b_id::text;
  perform pg_temp.assert_that(
    public.open_notification(v_notice) ->> 'receipt_id' = v_b_id::text,
    'open_notification devolve o receipt_id');
  raise notice 'PASS: open_notification de um receipt_queued → devolve o receipt_id';
end $$;

-- ============================================================
-- Ciclo de vida
-- ============================================================
do $$
declare
  g jsonb := pg_temp.setup('Passagem', 'RCPTHA', 2);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_racha uuid := (g ->> 'racha')::uuid;
  v_event uuid := (g ->> 'event')::uuid;
  v_payer uuid := pg_temp.p(g, 1);
  v_heir uuid := pg_temp.p(g, 2);
  v_id uuid;
  v_err text;
begin
  perform pg_temp.attend(v_event, v_payer, 'confirmed');
  v_id := pg_temp.reading(v_event, v_payer);
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.err(format('select public.transfer_ownership(%L, %L)', v_racha, v_heir));
  perform pg_temp.assert_that(v_err = 'receipt_pending', 'Passagem com leitura: ' || v_err);

  perform pg_temp.settle(v_id, pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_amount());
  perform pg_temp.as_(v_owner);
  v_err := pg_temp.err(format('select public.transfer_ownership(%L, %L)', v_racha, v_heir));
  perform pg_temp.assert_that(v_err = 'receipt_pending', 'Passagem com fila: ' || v_err);

  perform pg_temp.assert_that(pg_temp.decide(v_id, 'not_received') = 'ok', 'decide antes');
  v_err := pg_temp.err(format('select public.transfer_ownership(%L, %L)', v_racha, v_heir));
  perform pg_temp.assert_that(v_err = 'ok', 'Passagem depois de decidir: ' || v_err);
  raise notice 'PASS: Passagem com comprovante em leitura ou na fila → receipt_pending';
end $$;

do $$
declare
  g jsonb := pg_temp.setup('Apaga', 'RCPTHB', 1);
  g_two jsonb := pg_temp.setup('Apaga Outro', 'RCPTHC', 0);
  v_me uuid := pg_temp.p(g, 1);
  v_queued uuid;
  v_mark bigint;
  v_req net.http_request_queue;
  v_err text;
begin
  perform pg_temp.member((g_two ->> 'racha')::uuid, v_me, 'PLAYER');
  perform pg_temp.attend((g ->> 'event')::uuid, v_me, 'confirmed');
  perform pg_temp.attend((g_two ->> 'event')::uuid, v_me, 'confirmed');
  perform pg_temp.settle(pg_temp.reading((g ->> 'event')::uuid, v_me),
    pg_temp.extraction(pg_temp.e2e()), pg_temp.checks_ok());
  v_queued := pg_temp.queued((g_two ->> 'event')::uuid, v_me);

  v_mark := pg_temp.queue_mark();
  perform pg_temp.as_(v_me);
  perform public.delete_my_account();

  perform pg_temp.assert_that(
    (select count(*) = 2
       and bool_and(r.image_deleted_at is not null
         and not r.extraction ?| array['payer_name', 'recipient_name', 'recipient_key',
           'recipient_document_masked', 'recipient_institution']
         and r.extraction ? 'amount_cents' and r.extraction ? 'e2e_normalized')
     from public.payment_receipt r where r.profile_id = v_me),
    'linhas da pessoa limpas');
  select * into v_req from pg_temp.read_requests(v_mark);
  perform pg_temp.assert_that(
    v_req.method = 'POST'
      and v_req.headers ->> 'x-receipt-secret' = 'segredo-de-teste'
      and convert_from(v_req.body, 'UTF8')::jsonb = jsonb_build_object('purge_profile_id', v_me)
      and v_req.timeout_milliseconds = 60000,
    'pedido de purge: ' || coalesce(row_to_json(v_req)::text, 'nenhum'));
  perform pg_temp.assert_that((select count(*) from pg_temp.read_requests(v_mark)) = 1,
    'um pedido de purge');
  raise notice 'PASS: delete_my_account → linhas da pessoa limpas e request_receipt_purge chamado';

  perform pg_temp.assert_that(
    (select count(*) = 1 and bool_and(n.payload ->> 'player_name' = 'Conta apagada')
     from public.notification n
     where n.kind = 'receipt_queued' and n.payload ->> 'receipt_id' = v_queued::text),
    'Aviso receipt_queued com o nome anonimizado');
  raise notice 'PASS: delete_my_account → player_name do receipt_queued vira Conta apagada';

  perform pg_temp.as_((g_two ->> 'owner')::uuid);
  perform pg_temp.assert_that(
    public.get_receipt(v_queued) ->> 'object_path' is null, 'sem a imagem');
  v_err := pg_temp.decide(v_queued, 'paid');
  perform pg_temp.assert_that(v_err = 'ok', 'decide depois de apagar a conta: ' || v_err);
  raise notice 'PASS: a fila de quem apagou a conta continua decidível, sem a imagem';
end $$;

do $$
declare
  g jsonb := pg_temp.setup('Some', 'RCPTHD', 1);
  v_e2e text := pg_temp.e2e();
  v_id uuid;
begin
  perform pg_temp.attend((g ->> 'event')::uuid, pg_temp.p(g, 1), 'confirmed');
  v_id := pg_temp.reading((g ->> 'event')::uuid, pg_temp.p(g, 1));
  perform pg_temp.settle(v_id, pg_temp.extraction(v_e2e), pg_temp.checks_ok());
  delete from public.racha where id = (g ->> 'racha')::uuid;
  perform pg_temp.assert_that(
    not exists (select 1 from public.payment_receipt r where r.id = v_id)
      and exists (select 1 from public.receipt_fingerprint f
                  where f.e2e_normalized = v_e2e and f.first_receipt_id = v_id),
    'registro do ID depois de apagar o Racha');
  raise notice 'PASS: Racha apagado → receipt_fingerprint continua';
end $$;

do $$
declare
  g jsonb := pg_temp.setup('Limpa', 'RCPTHE', 2);
  v_event uuid := (g ->> 'event')::uuid;
  v_a uuid := pg_temp.p(g, 1);
  v_b uuid := pg_temp.p(g, 2);
  v_e2e text := pg_temp.e2e();
  v_a_id uuid;
  v_b_id uuid;
  v_path text;
  v_at timestamptz;
  v_old text;
  v_new text;
  v_mark bigint;
  v_req net.http_request_queue;
begin
  perform pg_temp.attend(v_event, v_a, 'confirmed');
  perform pg_temp.attend(v_event, v_b, 'confirmed');
  v_a_id := pg_temp.reading(v_event, v_a);
  perform pg_temp.settle(v_a_id, pg_temp.extraction(v_e2e), pg_temp.checks_ok());
  v_b_id := pg_temp.queued(v_event, v_b);
  select r.object_path into v_path from public.payment_receipt r where r.id = v_a_id;

  perform pg_temp.as_service();
  perform public.scrub_receipts(array[v_path]);
  select r.image_deleted_at into v_at from public.payment_receipt r where r.id = v_a_id;
  perform pg_temp.assert_that(
    v_at is not null
      and (select r.extraction = pg_temp.extraction(v_e2e) - array[
             'payer_name', 'recipient_name', 'recipient_key',
             'recipient_document_masked', 'recipient_institution']
           from public.payment_receipt r where r.id = v_a_id),
    'linha limpa');
  perform pg_temp.assert_that(
    (select r.image_deleted_at is null and r.extraction ? 'payer_name'
     from public.payment_receipt r where r.id = v_b_id),
    'a outra linha fica');
  perform public.scrub_receipts(array[v_path]);
  perform pg_temp.assert_that(
    (select r.image_deleted_at = v_at from public.payment_receipt r where r.id = v_a_id),
    'limpar de novo não muda a data');
  perform pg_temp.as_((g ->> 'owner')::uuid);
  perform pg_temp.assert_that(
    public.get_receipt(v_a_id) ->> 'object_path' is null
      and public.get_receipt(v_a_id) ->> 'image_deleted_at' is not null,
    'get_receipt sem a imagem');
  raise notice 'PASS: scrub_receipts com um caminho → image_deleted_at e sem os campos pessoais';

  -- A limpeza diária parte do bucket: só o objeto com mais de 30 dias.
  v_old := pg_temp.object(pg_temp.new_path(v_a));
  v_new := pg_temp.object(pg_temp.new_path(v_a));
  update storage.objects set created_at = now() - interval '31 days'
    where bucket_id = 'receipts' and name = v_old;
  v_mark := pg_temp.queue_mark();
  perform private.request_receipt_sweep();
  select * into v_req from pg_temp.read_requests(v_mark);
  perform pg_temp.assert_that(
    v_req.method = 'POST'
      and v_req.headers ->> 'x-receipt-secret' = 'segredo-de-teste'
      and convert_from(v_req.body, 'UTF8')::jsonb -> 'sweep' ? v_old
      and not convert_from(v_req.body, 'UTF8')::jsonb -> 'sweep' ? v_new
      and v_req.timeout_milliseconds = 60000,
    'pedido de limpeza: ' || coalesce(row_to_json(v_req)::text, 'nenhum'));
  perform pg_temp.assert_that(
    (select j.command = 'select private.request_receipt_sweep()'
     from cron.job j where j.jobname = 'sweep-receipts'),
    'cron diário da limpeza');
  raise notice 'PASS: request_receipt_sweep manda os objetos com mais de 30 dias, pelo cron diário';
end $$;

-- ============================================================
-- Permissões da decisão, da leitura e da limpeza
-- ============================================================
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['public.decide_receipt(uuid, text)', 'public.get_receipt(uuid)'] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and has_function_privilege('authenticated', v_fn, 'execute'),
      'só authenticated executa ' || v_fn
    );
  end loop;
  perform pg_temp.assert_that(
    not has_function_privilege('anon', 'public.scrub_receipts(text[])', 'execute')
      and not has_function_privilege('authenticated', 'public.scrub_receipts(text[])', 'execute')
      and has_function_privilege('service_role', 'public.scrub_receipts(text[])', 'execute'),
    'só service_role executa scrub_receipts'
  );
  foreach v_fn in array array[
    'private.scrub_receipt(uuid)',
    'private.request_receipt_sweep()',
    'private.request_receipt_purge(uuid)'
  ] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and not has_function_privilege('authenticated', v_fn, 'execute'),
      'ninguém do app executa ' || v_fn
    );
  end loop;
  raise notice 'PASS: permissões da decisão, da leitura e da limpeza';
end $$;

rollback;
