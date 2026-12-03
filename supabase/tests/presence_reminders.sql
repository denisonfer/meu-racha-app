-- Lembretes Pro: Lembrete de Presença pelo cron, Cobrar presença e as leituras.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < supabase/tests/presence_reminders.sql
begin;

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

-- O cron não tem sessão: com ela ligada, notify tiraria a pessoa logada.
create function pg_temp.as_nobody() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.person(p_name text) returns uuid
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
  return v_id;
end $$;

-- Racha com Dono e N jogadores de linha. p_tag só com letras (entra no nome).
create function pg_temp.group(p_tag text, p_code text, p_players integer)
returns jsonb
language plpgsql as $$
declare
  v_owner uuid;
  v_racha uuid;
  v_players uuid[] := '{}';
  v_i integer;
  v_pid uuid;
begin
  v_owner := pg_temp.person('Dono ' || p_tag);
  insert into public.racha (name, invite_code, place)
  values ('Racha ' || p_tag, p_code, 'Quadra ' || p_tag)
  returning id into v_racha;
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_racha, v_owner, 'OWNER', 'OUTFIELD', 'ANY', 3);
  for v_i in 1..p_players loop
    v_pid := pg_temp.person('Jogador ' || p_tag || ' ' || chr(64 + v_i));
    insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
    values (v_racha, v_pid, 'PLAYER', 'OUTFIELD', 'ANY', 3);
    v_players := v_players || v_pid;
  end loop;
  return jsonb_build_object('owner', v_owner, 'racha', v_racha, 'players', to_jsonb(v_players));
end $$;

-- Grava a validade do Plano como a Edge Function faria.
create function pg_temp.pro(p uuid, p_until timestamptz) returns void
language sql as $$
  insert into public.subscription (
    profile_id, expires_at, product_id, store, is_trial, will_renew, is_sandbox, sync_source
  ) values (p, p_until, 'pro', 'PLAY_STORE', false, true, true, 'app')
  on conflict (profile_id) do update set expires_at = excluded.expires_at
$$;

-- Jogador N (1..) do grupo.
create function pg_temp.p(g jsonb, n integer) returns uuid
language sql as $$ select (g -> 'players' ->> (n - 1))::uuid $$;

-- Hoje + p_day dias, às p_hour em Brasília. Cada cenário usa um dia próprio,
-- 10 dias longe dos outros, para os vencimentos não se cruzarem.
create function pg_temp.local_at(p_day integer, p_hour integer) returns timestamptz
language sql as $$
  select (date_trunc('day', now() at time zone 'America/Sao_Paulo')
    + make_interval(days => p_day, hours => p_hour)) at time zone 'America/Sao_Paulo'
$$;

-- Evento upcoming direto na tabela (update_event recusa data passada).
create function pg_temp.event_at(p_racha uuid, p_starts timestamptz) returns uuid
language sql as $$
  insert into public.event (
    racha_id, starts_on, starts_at, place, reminder_lead_hours, outfield_per_team,
    game_mode, max_consecutive_wins, tie_rule, tie_return_order, consider_position
  )
  select r.id,
    (p_starts at time zone 'America/Sao_Paulo')::date,
    (p_starts at time zone 'America/Sao_Paulo')::time,
    'Arena', 24, r.outfield_per_team, r.game_mode, r.max_consecutive_wins,
    r.tie_rule, r.tie_return_order, r.consider_position
  from public.racha r where r.id = p_racha
  returning id
$$;

create function pg_temp.starts(p_event uuid) returns timestamptz
language sql as $$
  select (e.starts_on + e.starts_at) at time zone 'America/Sao_Paulo'
  from public.event e where e.id = p_event
$$;

create function pg_temp.cron(p_as_of timestamptz) returns integer
language plpgsql as $$
begin
  perform pg_temp.as_nobody();
  return private.send_due_presence_reminders(p_as_of);
end $$;

-- Lembretes/cobranças do Evento; p_who nulo conta todos.
create function pg_temp.got(p_who uuid, p_event uuid) returns integer
language sql as $$
  select count(*)::integer from public.notification n
  where n.kind = 'presence_reminder' and n.event_id = p_event
    and (p_who is null or n.recipient_id = p_who)
$$;

create function pg_temp.nudge(p_event uuid) returns text
language sql as $$
  select pg_temp.err(format('select public.nudge_event_presence(%L)', p_event))
$$;

create function pg_temp.attend(p_event uuid, p_who uuid, p_status public.attendance_status)
returns void
language sql as $$
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (p_event, p_who, p_status, case when p_status = 'waitlisted' then now() end)
$$;

-- Eventos que já estão no banco local não entram nas contas do cron.
update public.event set reminder_sent_until = 'infinity' where status = 'upcoming';

-- ============================================================
-- Lembrete: 24h, destinatários, payload e sem repetir
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Basico', 'LPRAAB', 8);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(10, 20));
  v_due timestamptz := pg_temp.local_at(10, 20) - interval '24 hours';
  v_n public.notification;
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  perform pg_temp.attend(v_ev, pg_temp.p(g, 3), 'confirmed');
  perform pg_temp.attend(v_ev, pg_temp.p(g, 4), 'waitlisted');
  perform pg_temp.attend(v_ev, pg_temp.p(g, 5), 'cancelled');
  perform pg_temp.attend(v_ev, pg_temp.p(g, 6), 'left');
  update public.member set is_active = false where profile_id = pg_temp.p(g, 7);
  update public.profile set anonymized_at = now() where id = pg_temp.p(g, 8);

  perform pg_temp.assert_that(
    (select reminder_hours from public.racha where id = (g ->> 'racha')::uuid) = '{24}',
    'o Racha nasce com {24}'
  );
  perform pg_temp.assert_that(pg_temp.cron(v_due - interval '1 minute') = 0, 'antes do vencimento nada sai');
  perform pg_temp.assert_that(pg_temp.cron(v_due + interval '1 minute') = 1, '24h: um Evento com aviso');
  perform pg_temp.assert_that(
    pg_temp.got(pg_temp.p(g, 1), v_ev) = 1 and pg_temp.got(pg_temp.p(g, 2), v_ev) = 1,
    'cada pendente recebe um'
  );
  perform pg_temp.assert_that(pg_temp.got((g ->> 'owner')::uuid, v_ev) = 0, 'o Dono não recebe');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 3), v_ev) = 0, 'quem confirmou não recebe');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 4), v_ev) = 0, 'lista de espera não recebe');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 5), v_ev) = 0, 'quem cancelou não recebe');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 6), v_ev) = 0, 'quem saiu da lista não recebe');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 7), v_ev) = 0, 'quem saiu do Racha não recebe');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 8), v_ev) = 0, 'Perfil anonimizado não recebe');
  perform pg_temp.assert_that(pg_temp.got(null, v_ev) = 2, 'só os dois pendentes');

  select * into v_n from public.notification n
    where n.kind = 'presence_reminder' and n.event_id = v_ev limit 1;
  perform pg_temp.assert_that(
    v_n.actor_id is null and v_n.actor_name is null,
    'o aviso do cron não tem autor'
  );
  perform pg_temp.assert_that(
    v_n.payload = jsonb_build_object(
      'event_date', to_char(pg_temp.local_at(10, 20) at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
      'event_time', '20:00',
      'place', 'Arena'
    ),
    'payload como o de event_created'
  );
  perform pg_temp.assert_that(
    (select reminder_sent_until from public.event where id = v_ev) = v_due,
    'reminder_sent_until vai para o vencimento enviado'
  );
  perform pg_temp.assert_that(pg_temp.cron(v_due + interval '2 minutes') = 0, 'a segunda chamada não envia');
  perform pg_temp.assert_that(pg_temp.got(null, v_ev) = 2, 'nada repetido');
  raise notice 'PASS: Lembrete de 24h';
end $$;

-- ============================================================
-- Lembrete: Evento criado 30h antes, com os três horários
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Trinta', 'LPRAAC', 1);
  v_start timestamptz := pg_temp.local_at(20, 20);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, v_start);
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.racha set reminder_hours = '{12,24,48}' where id = (g ->> 'racha')::uuid;
  update public.event set reminder_sent_until = v_start - interval '30 hours' where id = v_ev;

  perform pg_temp.assert_that(pg_temp.cron(v_start - interval '48 hours' + interval '1 minute') = 0, 'o de 48h não cabia');
  perform pg_temp.assert_that(pg_temp.cron(v_start - interval '24 hours' + interval '1 minute') = 1, 'o de 24h sai');
  perform pg_temp.assert_that(pg_temp.cron(v_start - interval '12 hours' + interval '1 minute') = 1, 'o de 12h sai');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 2, '24h e 12h, nunca o de 48h');
  raise notice 'PASS: Evento criado 30h antes';
end $$;

-- ============================================================
-- Lembrete: 24h já enviado, cron 30 min depois do vencimento de 12h
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Doze', 'LPRAAD', 1);
  v_start timestamptz := pg_temp.local_at(30, 20);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, v_start);
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.racha set reminder_hours = '{12,24,48}' where id = (g ->> 'racha')::uuid;
  update public.event set reminder_sent_until = v_start - interval '24 hours' where id = v_ev;

  perform pg_temp.assert_that(pg_temp.cron(v_start - interval '12 hours' + interval '30 minutes') = 1, 'o de 12h sai atrasado 30 min');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 1, 'um aviso só');
  raise notice 'PASS: 12h depois do 24h';
end $$;

-- ============================================================
-- Lembrete: vencido há mais de 1h é descartado
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Hora', 'LPRAAE', 1);
  v_start timestamptz := pg_temp.local_at(40, 20);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, v_start);
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.racha set reminder_hours = '{12,24,48}' where id = (g ->> 'racha')::uuid;
  update public.event set reminder_sent_until = v_start - interval '72 hours' where id = v_ev;

  perform pg_temp.assert_that(pg_temp.cron(v_start - interval '24 hours' + interval '61 minutes') = 0, '1h01 depois: descartado');
  perform pg_temp.assert_that(pg_temp.cron(v_start - interval '24 hours' + interval '60 minutes') = 1, '1h em ponto ainda sai');
  raise notice 'PASS: regra de 1h';
end $$;

-- ============================================================
-- Lembrete: ajuste menor que 3h não repete
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Ajuste', 'LPRAAF', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(50, 20));
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, 'o de 24h sai');

  update public.event set starts_at = starts_at + interval '30 minutes' where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 0, 'adiar 30 min não repete');

  update public.event set starts_at = starts_at - interval '60 minutes' where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 0, 'antecipar 30 min não repete');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 1, 'um aviso só');
  raise notice 'PASS: ajuste menor';
end $$;

-- ============================================================
-- Lembrete: 2h59 não rearma; 3h para frente e para trás rearmam
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Rearma', 'LPRAAG', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(60, 12));
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, 'o de 24h sai');

  update public.event set starts_at = starts_at + interval '2 hours 59 minutes' where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 0, '2h59 não rearma');

  update public.event set starts_at = starts_at + interval '3 hours' where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, '3h para frente rearma');

  update public.event set starts_at = starts_at - interval '3 hours' where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, '3h para trás rearma');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 3, 'três avisos');
  raise notice 'PASS: rearme de 3h';
end $$;

-- ============================================================
-- Lembrete: Evento active, depois do início e Dono Free
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Ativo', 'LPRAAH', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(70, 20));
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.event set status = 'active', conductor_id = (g ->> 'owner')::uuid where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 0, 'Evento active: nada');
  perform pg_temp.assert_that(pg_temp.got(null, v_ev) = 0, 'Evento active: nenhum aviso');
  raise notice 'PASS: Evento active';
end $$;

do $$
declare
  g jsonb := pg_temp.group('Iniciado', 'LPRAAJ', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(80, 20));
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.racha set reminder_hours = '{12,24,48}' where id = (g ->> 'racha')::uuid;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) + interval '1 minute') = 0, 'depois do início: nada');
  perform pg_temp.assert_that(pg_temp.got(null, v_ev) = 0, 'depois do início: nenhum aviso');
  raise notice 'PASS: depois do início';
end $$;

do $$
declare
  g jsonb := pg_temp.group('Gratis', 'LPRAAK', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(90, 20));
  v_until timestamptz;
begin
  select reminder_sent_until into v_until from public.event where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 0, 'Dono Free: nada');
  perform pg_temp.assert_that(pg_temp.got(null, v_ev) = 0, 'Dono Free: nenhum aviso');
  perform pg_temp.assert_that(
    (select reminder_sent_until from public.event where id = v_ev) = v_until,
    'Dono Free: o Evento não é tratado'
  );
  raise notice 'PASS: Dono Free';
end $$;

-- ============================================================
-- Lembrete: Passagem para Dono Free e depois para Dono Pro
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Passagem', 'LPRAAL', 2);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(100, 20));
begin
  perform pg_temp.pro(v_owner, now() + interval '30 days');
  perform pg_temp.pro(pg_temp.p(g, 2), now() + interval '30 days');
  update public.racha set reminder_hours = '{12,24,48}' where id = (g ->> 'racha')::uuid;

  perform pg_temp.as_(v_owner);
  perform public.transfer_ownership((g ->> 'racha')::uuid, pg_temp.p(g, 1));
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '48 hours' + interval '1 minute') = 0, 'Dono Free depois da Passagem: nada');

  perform pg_temp.as_(pg_temp.p(g, 1));
  perform public.transfer_ownership((g ->> 'racha')::uuid, pg_temp.p(g, 2));
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, 'Dono Pro de novo: volta a enviar');
  perform pg_temp.assert_that(
    pg_temp.got(v_owner, v_ev) = 1 and pg_temp.got(pg_temp.p(g, 1), v_ev) = 1
      and pg_temp.got(pg_temp.p(g, 2), v_ev) = 0,
    'o de 24h vai aos dois ex-Donos pendentes, não ao Dono novo'
  );
  raise notice 'PASS: Passagem';
end $$;

-- ============================================================
-- Foco 1: vencimento no dia anterior, no horário de Brasília
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Cedo', 'LPRAAM', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(110, 8));
  v_eve date := (pg_temp.local_at(109, 0) at time zone 'America/Sao_Paulo')::date;
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.racha set reminder_hours = '{12}' where id = (g ->> 'racha')::uuid;

  perform pg_temp.assert_that(
    pg_temp.cron((v_eve + time '20:05') at time zone 'UTC') = 0,
    'às 20h05 UTC (17h05 em Brasília) ainda não vence'
  );
  perform pg_temp.assert_that(
    pg_temp.cron((v_eve + time '20:05') at time zone 'America/Sao_Paulo') = 1,
    'Evento às 08h, {12}: sai às 20h05 do dia anterior em Brasília'
  );
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 1, 'o pendente recebe');
  raise notice 'PASS: vencimento no dia anterior';
end $$;

-- ============================================================
-- Foco 2: troca de {24} para {12} depois do envio de 24h
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Troca', 'LPRAAN', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(120, 20));
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, 'o de 24h sai');

  perform pg_temp.as_((g ->> 'owner')::uuid);
  perform public.set_racha_reminder_hours((g ->> 'racha')::uuid, '{12}');
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '12 hours' + interval '5 minutes') = 1, 'depois da troca, o de 12h sai');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 2, '24h e 12h');
  raise notice 'PASS: troca de horários';
end $$;

-- ============================================================
-- Foco 3: Evento apagado antes da chamada do cron
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Apagado', 'LPRAAP', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(130, 20));
  v_due timestamptz := pg_temp.local_at(130, 20) - interval '24 hours';
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  delete from public.event where id = v_ev;
  perform pg_temp.assert_that(pg_temp.cron(v_due + interval '1 minute') = 0, 'Evento apagado: o cron devolve 0');
  perform pg_temp.assert_that(pg_temp.got(null, v_ev) = 0, 'Evento apagado: nenhum aviso');
  raise notice 'PASS: Evento apagado';
end $$;

-- ============================================================
-- Foco 4: Membro que entra depois do envio de 48h recebe o de 24h
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Novato', 'LPRAAQ', 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(140, 20));
  v_new uuid := pg_temp.person('Novato Tardio');
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.racha set reminder_hours = '{12,24,48}' where id = (g ->> 'racha')::uuid;
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '48 hours' + interval '1 minute') = 1, 'o de 48h sai');

  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values ((g ->> 'racha')::uuid, v_new, 'PLAYER', 'OUTFIELD', 'ANY', 3);
  perform pg_temp.assert_that(pg_temp.cron(pg_temp.starts(v_ev) - interval '24 hours' + interval '1 minute') = 1, 'o de 24h sai');
  perform pg_temp.assert_that(pg_temp.got(v_new, v_ev) = 1, 'o Membro novo recebe o de 24h');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 1), v_ev) = 2, 'o antigo recebe 48h e 24h');
  raise notice 'PASS: Membro novo';
end $$;

-- ============================================================
-- Cobrar presença: Free, Dono pendente recebe, cota 1
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Cobra', 'LPRAAR', 2);
  v_admin uuid := pg_temp.p(g, 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(150, 20));
  v_n public.notification;
begin
  update public.member set role = 'ADMIN' where profile_id = v_admin;

  perform pg_temp.as_(v_admin);
  perform pg_temp.assert_that(public.nudge_event_presence(v_ev) = 0, 'Free: a primeira passa e restam 0');
  perform pg_temp.assert_that(pg_temp.got((g ->> 'owner')::uuid, v_ev) = 1, 'o Dono pendente recebe a cobrança do Admin');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 2), v_ev) = 1, 'o Jogador pendente recebe');
  perform pg_temp.assert_that(pg_temp.got(v_admin, v_ev) = 0, 'quem toca não recebe');

  select * into v_n from public.notification n
    where n.event_id = v_ev and n.recipient_id = (g ->> 'owner')::uuid;
  perform pg_temp.assert_that(
    v_n.actor_id = v_admin and v_n.actor_name = 'Jogador Cobra A',
    'a cobrança tem autor'
  );
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'nudge_limit_reached', 'Free: a segunda recusa');
  perform pg_temp.assert_that(
    (select presence_nudges_used from public.event where id = v_ev) = 1,
    'uma cobrança usada'
  );
  raise notice 'PASS: Cobrar presença no Free';
end $$;

-- ============================================================
-- Cobrar presença: Pro, cota 3, get_presence_nudge e data mudada
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Cota', 'LPRAAS', 4);
  v_admin uuid := pg_temp.p(g, 1);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(160, 20));
  v_r record;
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  update public.member set role = 'ADMIN' where profile_id = v_admin;
  perform pg_temp.attend(v_ev, (g ->> 'owner')::uuid, 'confirmed');

  perform pg_temp.as_(v_admin);
  perform pg_temp.assert_that(public.nudge_event_presence(v_ev) = 2, 'Pro: 1ª cobrança, restam 2');
  select * into v_r from public.get_presence_nudge(v_ev);
  perform pg_temp.assert_that(
    v_r.nudges_left = 2 and v_r.nudges_limit = 3 and v_r.pending_count = 3,
    'get_presence_nudge: 2 de 3, 3 pendentes sem quem pergunta'
  );

  perform pg_temp.as_(pg_temp.p(g, 2));
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.get_presence_nudge(%L)', v_ev)) = 'not_allowed',
    'Jogador não lê get_presence_nudge'
  );
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'not_allowed', 'Jogador não cobra');

  perform pg_temp.as_(v_admin);
  perform pg_temp.assert_that(public.nudge_event_presence(v_ev) = 1, 'Pro: 2ª, restam 1');
  perform pg_temp.assert_that(public.nudge_event_presence(v_ev) = 0, 'Pro: 3ª, restam 0');
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'nudge_limit_reached', 'Pro: a 4ª recusa');
  perform pg_temp.assert_that(pg_temp.got(pg_temp.p(g, 2), v_ev) = 3, 'o pendente recebe as 3');
  perform pg_temp.assert_that(pg_temp.got((g ->> 'owner')::uuid, v_ev) = 0, 'o Dono confirmado não recebe');

  update public.event set starts_on = starts_on + 1 where id = v_ev;
  perform pg_temp.assert_that(
    (select presence_nudges_used from public.event where id = v_ev) = 3,
    'mudar a data não zera as cobranças'
  );
  raise notice 'PASS: Cobrar presença no Pro';
end $$;

-- ============================================================
-- Cobrar presença: o Pro acaba depois de 2 cobranças
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Acaba', 'LPRAAT', 2);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(170, 20));
  v_r record;
begin
  perform pg_temp.pro(v_owner, now() + interval '30 days');
  perform pg_temp.as_(v_owner);
  perform public.nudge_event_presence(v_ev);
  perform public.nudge_event_presence(v_ev);
  perform pg_temp.pro(v_owner, now());

  select * into v_r from public.get_presence_nudge(v_ev);
  perform pg_temp.assert_that(
    v_r.nudges_left = 0 and v_r.nudges_limit = 1 and v_r.pending_count = 2,
    'Pro acabou depois de 2: restam 0 de 1'
  );
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'nudge_limit_reached', 'e a cobrança recusa');
  raise notice 'PASS: Pro acaba';
end $$;

-- ============================================================
-- Cobrar presença: ninguém a cobrar, Jogador e Escolha de horários
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Ninguem', 'LPRAAU', 2);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_admin uuid := pg_temp.p(g, 1);
  v_player uuid := pg_temp.p(g, 2);
  v_racha uuid := (g ->> 'racha')::uuid;
  v_ev uuid := pg_temp.event_at(v_racha, pg_temp.local_at(180, 20));
begin
  update public.member set role = 'ADMIN' where profile_id = v_admin;
  perform pg_temp.attend(v_ev, v_owner, 'confirmed');
  perform pg_temp.attend(v_ev, v_player, 'confirmed');

  perform pg_temp.as_(v_admin);
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'nobody_to_nudge', 'o único pendente é quem toca');
  perform pg_temp.assert_that(
    (select pending_count from public.get_presence_nudge(v_ev)) = 0,
    'pending_count sem quem pergunta'
  );

  perform pg_temp.attend(v_ev, v_admin, 'cancelled');
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'nobody_to_nudge', 'sem pendentes');
  perform pg_temp.assert_that(
    (select presence_nudges_used from public.event where id = v_ev) = 0,
    'sem pendentes não gasta cota'
  );

  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.set_racha_reminder_hours(%L, %L)', v_racha, '{12,24}')) = 'invalid_reminder_hours',
    '{12,24} é recusado'
  );
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.set_racha_reminder_hours(%L, null)', v_racha)) = 'invalid_reminder_hours',
    'nulo é recusado'
  );
  perform pg_temp.assert_that(
    pg_temp.err(format('update public.racha set reminder_hours = %L where id = %L', '{24,12}', v_racha)) <> 'ok',
    'o check recusa valor fora da lista'
  );
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.set_racha_reminder_hours(%L, %L)', v_racha, '{12,24,48}')) = 'ok',
    'o Dono Free grava'
  );

  perform pg_temp.as_(v_player);
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.set_racha_reminder_hours(%L, %L)', v_racha, '{12}')) = 'not_allowed',
    'Jogador não grava'
  );

  perform pg_temp.as_(v_admin);
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.set_racha_reminder_hours(%L, %L)', v_racha, '{48}')) = 'ok',
    'Admin grava'
  );
  perform pg_temp.assert_that(
    (select reminder_hours from public.racha where id = v_racha) = '{48}',
    'a escolha ficou gravada'
  );
  raise notice 'PASS: ninguém a cobrar e escolha de horários';
end $$;

-- ============================================================
-- Cobrar presença: depois do início e Evento active
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Comecou', 'LPRAAV', 1);
  v_owner uuid := (g ->> 'owner')::uuid;
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, date_trunc('minute', now()) - interval '1 hour');
begin
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'event_started', 'depois do início recusa');
  update public.event set status = 'active', conductor_id = v_owner where id = v_ev;
  perform pg_temp.assert_that(pg_temp.nudge(v_ev) = 'event_not_upcoming', 'Evento active recusa');
  perform pg_temp.assert_that(
    (select presence_nudges_used from public.event where id = v_ev) = 0,
    'nada gasto'
  );
  raise notice 'PASS: depois do início e active';
end $$;

-- ============================================================
-- Lembrete sem destinatários: não conta, mas o vencimento é tratado
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Todos', 'LPRAAY', 2);
  v_ev uuid := pg_temp.event_at((g ->> 'racha')::uuid, pg_temp.local_at(190, 20));
  v_due timestamptz := pg_temp.local_at(190, 20) - interval '24 hours';
begin
  perform pg_temp.pro((g ->> 'owner')::uuid, now() + interval '30 days');
  perform pg_temp.attend(v_ev, pg_temp.p(g, 1), 'confirmed');
  perform pg_temp.attend(v_ev, pg_temp.p(g, 2), 'confirmed');

  perform pg_temp.assert_that(pg_temp.cron(v_due + interval '1 minute') = 0, 'sem pendentes fora o Dono: o cron devolve 0');
  perform pg_temp.assert_that(
    not exists (select 1 from public.notification n where n.event_id = v_ev),
    'sem pendentes: nenhum aviso'
  );
  perform pg_temp.assert_that(
    (select reminder_sent_until from public.event where id = v_ev) = v_due,
    'sem pendentes: reminder_sent_until avança para o vencimento'
  );
  raise notice 'PASS: Lembrete sem destinatários';
end $$;

-- ============================================================
-- Cobrar presença: Evento inexistente
-- ============================================================
do $$
declare
  g jsonb := pg_temp.group('Inexistente', 'LPRAAZ', 1);
begin
  perform pg_temp.as_((g ->> 'owner')::uuid);
  perform pg_temp.assert_that(pg_temp.nudge(gen_random_uuid()) = 'not_allowed', 'cobrar Evento inexistente: not_allowed');
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.get_presence_nudge(%L)', gen_random_uuid())) = 'not_allowed',
    'ler Evento inexistente: not_allowed'
  );
  raise notice 'PASS: Evento inexistente';
end $$;

-- ============================================================
-- owner_is_pro e permissões
-- ============================================================
do $$
declare
  g_pro jsonb := pg_temp.group('Campo', 'LPRAAW', 1);
  g_free jsonb := pg_temp.group('Campofree', 'LPRAAX', 1);
  v_out uuid := pg_temp.person('Pessoa De Fora');
  v_fn text;
begin
  perform pg_temp.pro((g_pro ->> 'owner')::uuid, now() + interval '30 days');

  perform pg_temp.as_(v_out);
  perform pg_temp.assert_that(
    (select public.owner_is_pro(r) from public.racha r where r.id = (g_pro ->> 'racha')::uuid) is null,
    'owner_is_pro é nulo para quem não é Membro'
  );
  perform pg_temp.as_(pg_temp.p(g_pro, 1));
  perform pg_temp.assert_that(
    (select public.owner_is_pro(r) from public.racha r where r.id = (g_pro ->> 'racha')::uuid),
    'owner_is_pro verdadeiro com Dono Pro'
  );
  perform pg_temp.as_(pg_temp.p(g_free, 1));
  perform pg_temp.assert_that(
    (select public.owner_is_pro(r) from public.racha r where r.id = (g_free ->> 'racha')::uuid) = false,
    'owner_is_pro falso com Dono Free'
  );

  foreach v_fn in array array[
    'private.rearm_presence_reminder()',
    'private.presence_pending_ids(uuid, boolean, uuid)',
    'private.presence_nudge_limit(uuid)',
    'private.presence_reminder_payload(uuid)',
    'private.presence_due_at(public.event, smallint[], timestamptz)',
    'private.send_due_presence_reminders(timestamptz)'
  ] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and not has_function_privilege('authenticated', v_fn, 'execute'),
      'anon e authenticated não executam ' || v_fn
    );
  end loop;

  foreach v_fn in array array[
    'public.set_racha_reminder_hours(uuid, smallint[])',
    'public.nudge_event_presence(uuid)',
    'public.get_presence_nudge(uuid)',
    'public.owner_is_pro(public.racha)'
  ] loop
    perform pg_temp.assert_that(
      not has_function_privilege('anon', v_fn, 'execute')
        and has_function_privilege('authenticated', v_fn, 'execute'),
      'só authenticated executa ' || v_fn
    );
  end loop;

  perform pg_temp.assert_that(
    exists (
      select 1 from cron.job
      where jobname = 'send-presence-reminders' and schedule = '*/5 * * * *'
    ),
    'o cron roda a cada 5 minutos'
  );
  raise notice 'PASS: owner_is_pro e permissões';
end $$;

rollback;
