-- Troca manual entre Times: rascunho (T1) e depois de confirmado (T2).
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/event_sort_swap.sql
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
end $$;

create function pg_temp.person(p_name text, p_plays public.plays_as) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, raw_user_meta_data)
  values (v_id, jsonb_build_object(
    'display_name', p_name, 'birth_date', '1990-01-01', 'plays_as', p_plays,
    'primary_position', case when p_plays = 'OUTFIELD' then 'ANY' end, 'terms_accepted', true
  ));
  return v_id;
end $$;

-- Evento sorteado pelo prepare_event_sort. O dono conduz e joga na linha; p_guests Avulsos de
-- linha entram além dos p_line. Os p_supers primeiros são Super Estrelas.
create function pg_temp.fx(
  p_tag text, p_line integer, p_gk integer default 0, p_guests integer default 0,
  p_per_team integer default 3, p_supers integer default 0, p_arrival boolean default false,
  p_confirm boolean default false
) returns jsonb
language plpgsql as $$
declare
  v_owner uuid;
  v_admin uuid;
  v_racha uuid;
  v_event uuid;
  v_id uuid;
  v_r jsonb;
  i integer;
begin
  v_owner := pg_temp.person('Dono Troca', 'OUTFIELD');
  v_admin := pg_temp.person('Admin Troca', 'OUTFIELD');
  insert into public.racha (name, invite_code, place, spot_limit, outfield_per_team)
  values ('Prova Troca ' || p_tag, translate(upper(substr(md5(p_tag), 1, 6)), '01', 'ZY'),
    'Quadra Troca', 50, p_per_team)
  returning id into v_racha;
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars, is_super_star)
  values (v_racha, v_owner, 'OWNER', 'OUTFIELD', 'ANY', case when p_supers > 0 then 5 else 3 end, p_supers > 0),
    (v_racha, v_admin, 'ADMIN', 'OUTFIELD', 'ANY', 3, false);
  insert into public.event (
    racha_id, starts_on, starts_at, place, status, spot_limit, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order,
    consider_position, match_duration_min, sort_by_arrival, conductor_id
  ) values (
    v_racha, current_date + 14, time '19:00', 'Quadra Troca', 'upcoming', 50, 24,
    p_per_team, 'WINNER_STAYS', 2, 'BOTH_OUT', 'TEAM_ORDER', false, 10, p_arrival, v_owner
  ) returning id into v_event;
  insert into public.event_attendance (event_id, profile_id, status, did_attend)
  values (v_event, v_owner, 'confirmed', true);

  for i in 2..p_line loop
    v_id := pg_temp.person('Linha ' || chr(64 + i), 'OUTFIELD');
    insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars, is_super_star)
    values (v_racha, v_id, 'PLAYER', 'OUTFIELD', 'ANY',
      case when i <= p_supers then 5 else 1 + i % 4 end, i <= p_supers);
    insert into public.event_attendance (event_id, profile_id, status, did_attend)
    values (v_event, v_id, 'confirmed', true);
  end loop;
  for i in 1..p_gk loop
    v_id := pg_temp.person('Goleiro ' || chr(64 + i), 'GOALKEEPER');
    insert into public.member (racha_id, profile_id, role, plays_as)
    values (v_racha, v_id, 'PLAYER', 'GOALKEEPER');
    insert into public.event_attendance (event_id, profile_id, status, did_attend)
    values (v_event, v_id, 'confirmed', true);
  end loop;
  for i in 1..p_guests loop
    insert into public.event_guest (event_id, display_name, plays_as, primary_position, stars, did_attend)
    values (v_event, 'Avulso ' || chr(64 + i), 'OUTFIELD', 'ANY', 1 + i % 4, true);
  end loop;

  perform pg_temp.as_(v_owner);
  v_r := public.prepare_event_sort(v_event);
  if p_confirm then
    perform public.confirm_event_sort(v_event, (v_r ->> 'version')::integer);
  end if;
  return jsonb_build_object('owner', v_owner, 'admin', v_admin, 'racha', v_racha, 'event', v_event);
end $$;

create function pg_temp.ver(p_event uuid) returns integer
language sql as $$ select s.version from public.event_sort s where s.event_id = p_event $$;

create function pg_temp.team(p_event uuid, p_number integer) returns uuid
language sql as $$
  select t.id from public.event_sort_team t where t.event_id = p_event and t.team_number = p_number
$$;

create function pg_temp.team_of(p_event uuid, p_person uuid) returns integer
language sql as $$
  select t.team_number::integer from public.event_sort_team_player p
  join public.event_sort_team t on t.id = p.team_id
  where p.event_id = p_event and p.person_id = p_person and p.left_at is null
$$;

-- n-ésima pessoa ativa do Time, das Estrelas maiores para as menores; nunca o Condutor
create function pg_temp.pick(p_event uuid, p_number integer, p_n integer default 1, p_kind text default null)
returns uuid
language sql as $$
  select p.person_id from public.event_sort_team_player p
  join public.event e on e.id = p.event_id
  where p.team_id = pg_temp.team(p_event, p_number) and p.left_at is null
    and p.person_id <> e.conductor_id
    and (p_kind is null or (p_kind = 'guest') = (p.guest_id is not null))
  order by p.stars_snapshot desc, p.person_id offset p_n - 1 limit 1
$$;

create function pg_temp.sizes(p_event uuid) returns integer[]
language sql as $$
  select array_agg((
    select count(*)::integer from public.event_sort_team_player p
    where p.team_id = t.id and p.left_at is null
  ) order by t.team_number)
  from public.event_sort_team t where t.event_id = p_event
$$;

create function pg_temp.balance(p_event uuid) returns jsonb
language sql as $$
  select jsonb_build_array(s.balance_score, s.balance_label, s.balance_diff, s.super_diff,
    s.capped_by_super, s.super_warning)
  from public.event_sort s where s.event_id = p_event
$$;

-- elenco inteiro, para provar que uma recusa não mudou nada
create function pg_temp.state(p_event uuid) returns jsonb
language sql as $$
  select jsonb_build_object(
    'players', (select jsonb_agg(to_jsonb(p) order by p.id) from public.event_sort_team_player p where p.event_id = p_event),
    'gks', (select jsonb_agg(to_jsonb(k) order by k.id) from public.event_sort_goalkeeper k where k.event_id = p_event),
    'sort', (select to_jsonb(s) from public.event_sort s where s.event_id = p_event),
    'notes', (select count(*) from public.notification n where n.event_id = p_event),
    'swaps', (select count(*) from public.event_sort_swap w
      join public.event_sort_team t on t.id = w.team_a_id where t.event_id = p_event)
  )
$$;

create function pg_temp.swap(p_event uuid, p_a uuid, p_b uuid) returns jsonb
language sql as $$
  select public.swap_event_sort_players(p_event, pg_temp.ver(p_event), p_a, p_b)
$$;

create function pg_temp.swap_err(p_event uuid, p_version integer, p_a uuid, p_b uuid) returns text
language sql as $$
  select pg_temp.err(format('select public.swap_event_sort_players(%L, %s, %L, %L)', p_event, p_version, p_a, p_b))
$$;

-- ============================================================
-- T1.1 Esquema e grants
-- ============================================================
do $$
begin
  perform pg_temp.assert_that(
    (select c.relrowsecurity from pg_class c where c.oid = 'public.event_sort_swap'::regclass)
    and not has_table_privilege('authenticated', 'public.event_sort_swap', 'select,insert,update,delete')
    and not has_table_privilege('anon', 'public.event_sort_swap', 'select,insert,update,delete'),
    'event_sort_swap com RLS e sem acesso direto');
  perform pg_temp.assert_that(
    has_function_privilege('authenticated', 'public.swap_event_sort_players(uuid,integer,uuid,uuid)', 'execute')
    and not has_function_privilege('anon', 'public.swap_event_sort_players(uuid,integer,uuid,uuid)', 'execute')
    and not has_function_privilege('authenticated', 'private.event_sort_recompute_balance(uuid)', 'execute')
    and not has_function_privilege('anon', 'private.event_sort_recompute_balance(uuid)', 'execute'),
    'grants das funções do rascunho');
  raise notice 'PASS: T1 esquema e grants';
end $$;

-- ============================================================
-- T1.2 Troca entre completos, selo, destaque, trocar de volta e re-sortear
-- ============================================================
do $$
declare
  v jsonb := pg_temp.fx('t1-completos', 9);
  v_e uuid := (v ->> 'event')::uuid;
  v_a uuid := pg_temp.pick(v_e, 1);
  v_b uuid := pg_temp.pick(v_e, 2);
  v_ver integer := pg_temp.ver(v_e);
  v_before jsonb;
  v_r jsonb;
begin
  v_r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that((v_r ->> 'swap_count')::integer = 0 and v_r -> 'swapped' = '[]'::jsonb,
    'sem troca: swap_count 0 e swapped vazio');
  select to_jsonb(p) - array['id', 'team_id', 'entered_at'] into v_before
  from public.event_sort_team_player p where p.event_id = v_e and p.person_id = v_a;

  v_r := pg_temp.swap(v_e, v_a, v_b);
  perform pg_temp.assert_that(
    pg_temp.team_of(v_e, v_a) = 2 and pg_temp.team_of(v_e, v_b) = 1
    and pg_temp.sizes(v_e) = array[3, 3, 3]
    and (v_r ->> 'version')::integer = v_ver + 1 and v_r ->> 'state' = 'ready',
    'dois completos trocam sem team_full e sem mudar tamanho');
  perform pg_temp.assert_that(
    (select to_jsonb(p) - array['id', 'team_id', 'entered_at'] from public.event_sort_team_player p
     where p.event_id = v_e and p.person_id = v_a) = v_before,
    'retratos copiados, rascunho sem linha de histórico');
  perform pg_temp.assert_that(
    (v_r ->> 'swap_count')::integer = 1 and jsonb_array_length(v_r -> 'swapped') = 2
    and (select count(*) from jsonb_array_elements(v_r -> 'swapped') x
         where ((x ->> 'person_id')::uuid, (x ->> 'from_team_number')::integer) in ((v_a, 1), (v_b, 2))
           and x ->> 'display_name' is not null) = 2,
    'swapped traz o Time de origem de cada um');
  perform pg_temp.assert_that(
    not exists (select 1 from public.notification n where n.event_id = v_e), 'rascunho não avisa ninguém');

  v_r := pg_temp.swap(v_e, v_b, v_a);
  perform pg_temp.assert_that(
    (v_r ->> 'swap_count')::integer = 2 and v_r -> 'swapped' = '[]'::jsonb,
    'trocar e destrocar: 2 trocas e nenhum destaque');

  -- cadeia: A vai ao 2 e depois ao 3; a origem continua sendo o Time do Sorteio
  perform pg_temp.swap(v_e, v_a, v_b);
  v_r := pg_temp.swap(v_e, v_a, pg_temp.pick(v_e, 3));
  perform pg_temp.assert_that(
    (v_r ->> 'swap_count')::integer = 4 and jsonb_array_length(v_r -> 'swapped') = 3
    and pg_temp.team_of(v_e, v_a) = 3
    and exists (select 1 from jsonb_array_elements(v_r -> 'swapped') x
      where (x ->> 'person_id')::uuid = v_a and x ->> 'from_team_number' = '1'),
    'cadeia mantém o Time do Sorteio como origem');

  v_r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(
    (v_r ->> 'swap_count')::integer = 0 and v_r -> 'swapped' = '[]'::jsonb
    and not exists (select 1 from public.event_sort_swap w where w.event_id = v_e),
    're-sortear apaga as trocas');
  raise notice 'PASS: T1 troca, selo, destaque e re-sortear';
end $$;

-- ============================================================
-- T1.3 Time incompleto, Avulso e rascunho desatualizado
-- ============================================================
do $$
declare
  v jsonb := pg_temp.fx('t1-incompleto', 5, 0, 3);
  v_e uuid := (v ->> 'event')::uuid;
  v_g uuid;
  v_gn integer;
  v_m uuid;
  v_r jsonb;
begin
  perform pg_temp.assert_that(pg_temp.sizes(v_e) = array[3, 3, 2], 'preparo: 3, 3 e 2');
  perform pg_temp.swap(v_e, pg_temp.pick(v_e, 3), pg_temp.pick(v_e, 1));
  perform pg_temp.assert_that(pg_temp.sizes(v_e) = array[3, 3, 2], 'com o incompleto os tamanhos ficam');

  select p.person_id, t.team_number into v_g, v_gn
  from public.event_sort_team_player p join public.event_sort_team t on t.id = p.team_id
  where p.event_id = v_e and p.guest_id is not null limit 1;
  select p.person_id into v_m
  from public.event_sort_team_player p join public.event_sort_team t on t.id = p.team_id
  where p.event_id = v_e and p.guest_id is null and t.team_number <> v_gn limit 1;
  v_r := pg_temp.swap(v_e, v_g, v_m);
  perform pg_temp.assert_that(pg_temp.team_of(v_e, v_m) = v_gn and (v_r ->> 'swap_count')::integer = 2,
    'Avulso e Membro trocam do mesmo jeito');

  -- quem trocou sai antes de confirmar: remover não pode ser barrado pela troca
  perform public.remove_guest(v_g);
  v_r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(v_r ->> 'state' = 'stale', 'elenco mudou: rascunho desatualizado');
  perform pg_temp.assert_that(
    pg_temp.swap_err(v_e, pg_temp.ver(v_e), pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2)) = 'roster_changed',
    'rascunho desatualizado não troca');
  raise notice 'PASS: T1 incompleto, Avulso e desatualizado';
end $$;

-- ============================================================
-- T1.4 Recálculo do Balance igual ao do prepare, em normal, split e por ordem de chegada
-- ============================================================
do $$
declare
  c record;
  v_e uuid;
  v_before jsonb;
  v_a uuid;
  v_b uuid;
  v_n integer := 0;
begin
  for c in
    select * from (values
      ('normal', 9, 3, 0, false), ('normal', 11, 3, 4, false), ('normal', 11, 3, 4, true),
      ('normal', 13, 4, 7, true), ('split', 7, 5, 0, false), ('split', 8, 5, 4, true),
      ('split', 6, 5, 1, false)
    ) as x(mode, line, per_team, supers, arrival)
  loop
    v_n := v_n + 1;
    v_e := (pg_temp.fx('t1-balance-' || v_n, c.line, 0, 0, c.per_team, c.supers, c.arrival) ->> 'event')::uuid;
    perform pg_temp.assert_that(
      (select s.mode from public.event_sort s where s.event_id = v_e) = c.mode, 'preparo do modo ' || c.mode);
    v_before := pg_temp.balance(v_e);
    perform private.event_sort_recompute_balance(v_e);
    perform pg_temp.assert_that(pg_temp.balance(v_e) = v_before,
      format('recálculo igual ao prepare no caso %s: %s x %s', v_n, v_before, pg_temp.balance(v_e)));
  end loop;

  -- super_warning não vazio também tem de sair igual: concentra as Super Estrelas à mão
  v_e := (pg_temp.fx('t1-super', 9, 0, 0, 3, 3) ->> 'event')::uuid;
  for v_n in 1..2 loop
    select p.person_id into v_a from public.event_sort_team_player p
    where p.event_id = v_e and p.is_super_star_snapshot and p.team_id <> pg_temp.team(v_e, 1) limit 1;
    select p.person_id into v_b from public.event_sort_team_player p
    where p.team_id = pg_temp.team(v_e, 1) and not p.is_super_star_snapshot limit 1;
    v_before := pg_temp.balance(v_e);
    perform pg_temp.swap(v_e, v_a, v_b);
    perform pg_temp.assert_that(pg_temp.balance(v_e) <> v_before, 'o Balance muda depois da troca');
  end loop;
  perform pg_temp.assert_that(
    (select s.super_diff = 3 and s.balance_score <= 74 and jsonb_array_length(s.super_warning) = 1
       and s.super_warning #>> '{0,team_index}' = '0'
       and jsonb_array_length(s.super_warning #> '{0,player_ids}') = 3
     from public.event_sort s where s.event_id = v_e),
    'três Super Estrelas no Time 1: alerta e teto de 74');
  raise notice 'PASS: T1 Balance recalculado';
end $$;

-- ============================================================
-- T1.5 Recusas do rascunho, sem mudar nada
-- ============================================================
do $$
declare
  v jsonb := pg_temp.fx('t1-recusas', 9, 3);
  v_e uuid := (v ->> 'event')::uuid;
  v_a uuid := pg_temp.pick(v_e, 1);
  v_a2 uuid := pg_temp.pick(v_e, 1, 2);
  v_b uuid := pg_temp.pick(v_e, 2);
  v_gk uuid := (select k.person_id from public.event_sort_goalkeeper k where k.event_id = v_e limit 1);
  v_ver integer := pg_temp.ver(v_e);
  v_before jsonb := pg_temp.state(v_e);
begin
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, v_a, v_a2) = 'same_team', 'mesmo Time');
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, v_a, v_a) = 'same_team', 'a mesma pessoa');
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, v_a, v_gk) = 'player_not_found', 'linha com goleiro');
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, gen_random_uuid(), v_b) = 'player_not_found', 'fora do Sorteio');
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, v_a, null) = 'player_not_found', 'pessoa nula');
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver - 1, v_a, v_b) = 'proposal_outdated', 'versão velha');
  perform pg_temp.as_((v ->> 'admin')::uuid);
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, v_a, v_b) = 'not_conductor', 'não Condutor');
  perform pg_temp.as_((v ->> 'owner')::uuid);
  perform pg_temp.assert_that(pg_temp.state(v_e) = v_before, 'recusa não muda nada');

  delete from public.event_sort s where s.event_id = v_e;
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, v_ver, v_a, v_b) = 'no_proposal', 'sem rascunho');
  perform public.confirm_event_sort(v_e, (public.prepare_event_sort(v_e) ->> 'version')::integer);
  perform pg_temp.assert_that(pg_temp.swap_err(v_e, 1, v_a, v_b) = 'already_confirmed', 'já confirmado');
  raise notice 'PASS: T1 recusas';
end $$;

-- T1.6 (QA) Rascunho desatualizado continua informando as trocas: é o que pede a confirmação
do $$
declare
  v_e uuid := (pg_temp.fx('t1-stale-conta', 9) ->> 'event')::uuid;
  v_r jsonb;
begin
  perform pg_temp.swap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2));
  insert into public.event_guest (event_id, display_name, plays_as, primary_position, stars, did_attend)
  values (v_e, 'Avulso Tarde', 'OUTFIELD', 'ANY', 3, true);
  v_r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(v_r ->> 'state' = 'stale' and v_r ->> 'swap_count' = '1',
    'desatualizado mantém a contagem de trocas');
  raise notice 'PASS: T1 contagem no desatualizado';
end $$;

-- ============================================================
-- T2. Depois de confirmado
-- ============================================================
create function pg_temp.cswap_sql(p_event uuid, p_a uuid, p_ta uuid, p_b uuid, p_tb uuid) returns text
language sql as $$
  select format('select public.swap_event_sort_players_confirmed(%L, %L, %L, %L, %L)', p_event, p_a, p_ta, p_b, p_tb)
$$;

create function pg_temp.cswap(p_event uuid, p_a uuid, p_b uuid) returns jsonb
language sql as $$
  select public.swap_event_sort_players_confirmed(p_event,
    p_a, pg_temp.team(p_event, pg_temp.team_of(p_event, p_a)),
    p_b, pg_temp.team(p_event, pg_temp.team_of(p_event, p_b)))
$$;

create function pg_temp.gswap_err(p_event uuid, p_a uuid, p_b uuid) returns text
language sql as $$
  select pg_temp.err(format('select public.swap_event_sort_goalkeepers_confirmed(%L, %L, %L)', p_event, p_a, p_b))
$$;

-- Avisos de mudança de Time da pessoa, na ordem, com o número do Time
create function pg_temp.notes(p_event uuid, p_person uuid) returns integer[]
language sql as $$
  select coalesce(array_agg((n.payload ->> 'team')::integer), '{}')
  from public.notification n
  where n.event_id = p_event and n.recipient_id = p_person and n.kind = 'team_changed'
$$;

create function pg_temp.gk_of(p_event uuid, p_team integer, p_queue integer default null) returns uuid
language sql as $$
  select k.person_id from public.event_sort_goalkeeper k
  left join public.event_sort_team t on t.id = k.team_id
  where k.event_id = p_event
    and case when p_team is null then k.queue_order = p_queue else t.team_number = p_team end
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.swap_event_sort_players_confirmed(uuid,uuid,uuid,uuid,uuid)',
    'public.swap_event_sort_goalkeepers_confirmed(uuid,uuid,uuid)'
  ] loop
    perform pg_temp.assert_that(
      has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'),
      'grants de ' || f);
  end loop;
  raise notice 'PASS: T2 grants';
end $$;

-- T2.1 Linha: histórico, %, contagem, nota, Avisos e corte pela Partida
do $$
declare
  v jsonb := pg_temp.fx('t2-linha', 8, 0, 1);
  v_e uuid := (v ->> 'event')::uuid;
  v_owner uuid := (v ->> 'owner')::uuid;
  v_a uuid;
  v_b uuid;
  v_g uuid;
  v_ta integer;
  v_tb integer;
  v_r jsonb;
  v_balance jsonb;
  v_m uuid;
begin
  -- uma troca no rascunho, que não conta depois de confirmar
  perform pg_temp.swap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2));
  v_r := public.confirm_event_sort(v_e, pg_temp.ver(v_e));
  perform pg_temp.assert_that(
    v_r ->> 'swap_count' = '0' and v_r -> 'last_swap' = 'null'::jsonb, 'troca do rascunho não conta nem vira nota');
  v_balance := pg_temp.balance(v_e);

  v_a := pg_temp.pick(v_e, 1, 1, 'member');
  v_b := pg_temp.pick(v_e, 2, 1, 'member');
  v_r := pg_temp.cswap(v_e, v_a, v_b);
  perform pg_temp.assert_that(
    pg_temp.team_of(v_e, v_a) = 2 and pg_temp.team_of(v_e, v_b) = 1 and pg_temp.sizes(v_e) = array[3, 3, 3]
    and (select count(*) from public.event_sort_team_player p
         where p.event_id = v_e and p.person_id in (v_a, v_b) and p.left_at is not null) = 2,
    'troca com histórico de entrada e saída');
  perform pg_temp.assert_that(pg_temp.balance(v_e) = v_balance, 'o Balance gravado não muda');
  perform pg_temp.assert_that(
    v_r ->> 'state' = 'published' and v_r ->> 'swap_count' = '1'
    and v_r #>> '{last_swap,moved,0,person_id}' = v_a::text
    and v_r #>> '{last_swap,moved,0,from_team_number}' = '1' and v_r #>> '{last_swap,moved,0,to_team_number}' = '2'
    and v_r #>> '{last_swap,moved,1,person_id}' = v_b::text
    and v_r #>> '{last_swap,moved,1,from_team_number}' = '2' and v_r #>> '{last_swap,moved,1,to_team_number}' = '1'
    and v_r #>> '{last_swap,moved,0,display_name}' is not null
    and (v_r #>> '{last_swap,created_at}')::timestamptz is not null,
    'nota com origem e destino');
  perform pg_temp.assert_that(
    pg_temp.notes(v_e, v_a) = array[2] and pg_temp.notes(v_e, v_b) = array[1],
    'os dois recebem o Aviso com o Time novo');

  -- Avulso e Condutor trocam sem receber Aviso
  select p.person_id, t.team_number into v_g, v_ta from public.event_sort_team_player p
  join public.event_sort_team t on t.id = p.team_id
  where p.event_id = v_e and p.guest_id is not null and p.left_at is null;
  v_tb := pg_temp.team_of(v_e, v_owner);
  if v_ta = v_tb then
    v_b := pg_temp.pick(v_e, case when v_ta = 3 then 1 else 3 end, 1, 'member');
    v_r := pg_temp.cswap(v_e, v_owner, v_b);
  end if;
  v_r := pg_temp.cswap(v_e, v_owner, v_g);
  perform pg_temp.assert_that(
    v_r #>> '{last_swap,moved,1,kind}' = 'guest' and v_r #>> '{last_swap,moved,1,guest_id}' = v_g::text
    and pg_temp.notes(v_e, v_owner) = '{}'
    and not exists (select 1 from public.notification n where n.event_id = v_e and n.recipient_id = v_g),
    'Avulso e Condutor não recebem');

  -- Partida aberta recusa; a nota some e não volta quando a Partida acaba
  v_m := (public.start_event_match(v_e) #>> '{match,id}')::uuid;
  perform pg_temp.assert_that(public.get_event_sort(v_e) -> 'last_swap' = 'null'::jsonb, 'nota some com a Partida');
  v_balance := pg_temp.state(v_e);
  perform pg_temp.assert_that(
    pg_temp.err(pg_temp.cswap_sql(v_e, v_a, pg_temp.team(v_e, pg_temp.team_of(v_e, v_a)),
      v_owner, pg_temp.team(v_e, pg_temp.team_of(v_e, v_owner)))) = 'match_open'
    and pg_temp.state(v_e) = v_balance, 'Partida aberta: match_open e nada muda');
  perform public.finish_event_match(v_m);
  v_r := public.get_event_sort(v_e);
  perform pg_temp.assert_that(
    v_r -> 'last_swap' = 'null'::jsonb and (v_r ->> 'swap_count')::integer >= 2, 'depois da Partida só fica a contagem');
  v_r := pg_temp.cswap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2));
  perform pg_temp.assert_that(v_r -> 'last_swap' <> 'null'::jsonb, 'troca entre Partidas volta a ter nota');

  -- todos veem a nota; só o Condutor troca
  perform pg_temp.as_((v ->> 'admin')::uuid);
  perform pg_temp.assert_that(public.get_event_sort(v_e) -> 'last_swap' = v_r -> 'last_swap', 'Membro vê a nota');
  raise notice 'PASS: T2 linha';
end $$;

-- T2.2 Recusas da linha
do $$
declare
  v jsonb := pg_temp.fx('t2-recusas', 9, 3);
  v_e uuid := (v ->> 'event')::uuid;
  v_a uuid := pg_temp.pick(v_e, 1);
  v_a2 uuid := pg_temp.pick(v_e, 1, 2);
  v_b uuid := pg_temp.pick(v_e, 2);
  v_t1 uuid := pg_temp.team(v_e, 1);
  v_t2 uuid := pg_temp.team(v_e, 2);
  v_t3 uuid := pg_temp.team(v_e, 3);
  v_gk uuid := pg_temp.gk_of(v_e, 2);
  v_before jsonb;
begin
  perform pg_temp.assert_that(
    pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_b, v_t2)) = 'sort_not_confirmed'
    and pg_temp.gswap_err(v_e, pg_temp.gk_of(v_e, 1), v_gk) = 'sort_not_confirmed', 'rascunho é recusado');
  perform public.confirm_event_sort(v_e, pg_temp.ver(v_e));
  v_before := pg_temp.state(v_e);
  perform pg_temp.assert_that(pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t3, v_b, v_t2)) = 'player_not_found', 'A fora do Time visto');
  perform pg_temp.assert_that(pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_b, v_t3)) = 'player_not_found', 'B fora do Time visto');
  perform pg_temp.assert_that(pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_b, null)) = 'player_not_found', 'Time nulo');
  perform pg_temp.assert_that(pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_gk, v_t2)) = 'player_not_found', 'linha com goleiro');
  perform pg_temp.assert_that(pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_a2, v_t1)) = 'same_team', 'mesmo Time');
  perform pg_temp.assert_that(pg_temp.gswap_err(v_e, v_gk, v_a) = 'goalkeeper_not_found', 'goleiro com linha');
  perform pg_temp.assert_that(pg_temp.gswap_err(v_e, v_gk, gen_random_uuid()) = 'goalkeeper_not_found', 'goleiro que saiu');
  perform pg_temp.assert_that(pg_temp.gswap_err(v_e, v_gk, v_gk) = 'goalkeeper_not_found', 'o mesmo goleiro');
  perform pg_temp.as_((v ->> 'admin')::uuid);
  perform pg_temp.assert_that(
    pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_b, v_t2)) = 'not_conductor'
    and pg_temp.gswap_err(v_e, pg_temp.gk_of(v_e, 1), v_gk) = 'not_conductor', 'não Condutor');
  perform pg_temp.as_((v ->> 'owner')::uuid);
  perform public.start_event_match(v_e);
  perform pg_temp.assert_that(pg_temp.gswap_err(v_e, pg_temp.gk_of(v_e, 1), v_gk) = 'match_open', 'goleiros com Partida aberta');
  delete from public.event_match m where m.event_id = v_e;
  perform pg_temp.assert_that(pg_temp.state(v_e) = v_before, 'nenhuma recusa muda nada');
  update public.event e set status = 'finished', ended_at = now(), ended_by = conductor_id where e.id = v_e;
  perform pg_temp.assert_that(pg_temp.err(pg_temp.cswap_sql(v_e, v_a, v_t1, v_b, v_t2)) = 'event_not_active', 'Evento encerrado');
  raise notice 'PASS: T2 recusas';
end $$;

-- T2.3 Goleiros: cada Time com o seu, misto e rodízio
do $$
declare
  v_e uuid := (pg_temp.fx('t2-gk-time', 9, 3, 0, 3, 0, false, true) ->> 'event')::uuid;
  v_g1 uuid := pg_temp.gk_of(v_e, 1);
  v_g2 uuid := pg_temp.gk_of(v_e, 2);
  v_q uuid;
  v_r jsonb;
  v_note jsonb;
  v_m uuid;
begin
  v_note := pg_temp.cswap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2)) -> 'last_swap';
  v_r := public.swap_event_sort_goalkeepers_confirmed(v_e, v_g1, v_g2);
  perform pg_temp.assert_that(
    pg_temp.gk_of(v_e, 1) = v_g2 and pg_temp.gk_of(v_e, 2) = v_g1
    and pg_temp.notes(v_e, v_g1) = array[2] and pg_temp.notes(v_e, v_g2) = array[1],
    'cada Time com o seu: trocam e os dois são avisados');
  perform pg_temp.assert_that(
    v_r ->> 'state' = 'published' and v_r ->> 'swap_count' = '1' and v_r -> 'last_swap' = v_note
    and (select count(*) from public.event_sort_swap w where w.event_id = v_e) = 1,
    'troca de goleiros não entra na nota nem na contagem');

  -- misto: 2 Times, 3 goleiros
  v_e := (pg_temp.fx('t2-gk-misto', 6, 3, 0, 3, 0, false, true) ->> 'event')::uuid;
  v_g1 := pg_temp.gk_of(v_e, 1);
  v_g2 := pg_temp.gk_of(v_e, 2);
  v_q := pg_temp.gk_of(v_e, null, 1);
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, v_q, v_g1);
  perform pg_temp.assert_that(
    pg_temp.gk_of(v_e, 1) = v_q and pg_temp.gk_of(v_e, null, 1) = v_g1 and pg_temp.gk_of(v_e, 2) = v_g2
    and pg_temp.notes(v_e, v_q) = array[1] and pg_temp.notes(v_e, v_g1) = '{}' and pg_temp.notes(v_e, v_g2) = '{}',
    'misto: o da fila assume o Time e só ele é avisado');

  -- rodízio: 4 Times, 3 goleiros, antes e depois de uma Partida
  v_e := (pg_temp.fx('t2-gk-rodizio', 12, 3, 0, 3, 0, false, true) ->> 'event')::uuid;
  v_g1 := pg_temp.gk_of(v_e, null, 1);
  v_g2 := pg_temp.gk_of(v_e, null, 2);
  v_q := pg_temp.gk_of(v_e, null, 3);
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, v_g1, v_q);
  perform pg_temp.assert_that(
    pg_temp.gk_of(v_e, null, 1) = v_q and pg_temp.gk_of(v_e, null, 2) = v_g2 and pg_temp.gk_of(v_e, null, 3) = v_g1
    and not exists (select 1 from public.notification n where n.event_id = v_e and n.kind = 'team_changed'),
    'rodízio: trocam de posição e ninguém é avisado');
  v_m := (public.start_event_match(v_e) #>> '{match,id}')::uuid;
  perform public.finish_event_match(v_m);
  -- entre Partidas o rodízio já deixou goleiro nos Times do próximo confronto: continua sem Aviso
  v_g1 := pg_temp.gk_of(v_e, 3);
  v_g2 := pg_temp.gk_of(v_e, 4);
  v_q := pg_temp.gk_of(v_e, null, 1);
  perform pg_temp.assert_that(v_g1 is not null and v_g2 is not null and v_q is not null, 'preparo do rodízio');
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, v_g1, v_g2);
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, v_q, v_g1);
  perform pg_temp.assert_that(
    pg_temp.gk_of(v_e, 3) = v_g2 and pg_temp.gk_of(v_e, 4) = v_q and pg_temp.gk_of(v_e, null, 1) = v_g1
    and not exists (select 1 from public.notification n where n.event_id = v_e and n.kind = 'team_changed'),
    'rodízio entre Partidas: ninguém é avisado');
  raise notice 'PASS: T2 goleiros';
end $$;

-- T2.4 Quem trocou apaga a conta: o registro fica no Perfil anonimizado e não barra a exclusão
do $$
declare
  v_e uuid := (pg_temp.fx('t2-conta', 9, 0, 0, 3, 0, false, true) ->> 'event')::uuid;
  v_owner uuid := (select e.conductor_id from public.event e where e.id = v_e);
  v_a uuid := pg_temp.pick(v_e, 1);
begin
  perform pg_temp.cswap(v_e, v_a, pg_temp.pick(v_e, 2));
  perform pg_temp.as_(v_a);
  perform public.delete_my_account();
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    public.get_event_sort(v_e) #>> '{last_swap,moved,0,display_name}' = 'Conta apagada'
    and public.get_event_sort(v_e) ->> 'swap_count' = '1',
    'conta apagada: a nota perde o nome e a contagem fica');
  raise notice 'PASS: T2 conta apagada';
end $$;

-- T2.5 (QA) Confirmada com o incompleto e na divisão em 2 Times: tamanhos ficam, nos dois sentidos
do $$
declare
  c record;
  v_e uuid;
  v_sizes integer[];
  v_last integer;
begin
  for c in select * from (values ('t2-incompleto', 8, 3, 'normal'), ('t2-split', 7, 5, 'split'))
    as x(tag, line, per_team, mode)
  loop
    v_e := (pg_temp.fx(c.tag, c.line, 0, 0, c.per_team, 0, false, true) ->> 'event')::uuid;
    v_sizes := pg_temp.sizes(v_e);
    v_last := array_length(v_sizes, 1);
    perform pg_temp.assert_that(
      (select s.mode from public.event_sort s where s.event_id = v_e) = c.mode
      and v_sizes[1] > v_sizes[v_last], 'preparo desigual: ' || c.tag);
    perform pg_temp.cswap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, v_last));
    perform pg_temp.cswap(v_e, pg_temp.pick(v_e, v_last), pg_temp.pick(v_e, 1));
    perform pg_temp.assert_that(pg_temp.sizes(v_e) = v_sizes, 'tamanhos ficam: ' || c.tag);
  end loop;
  raise notice 'PASS: T2 incompleto e split confirmados';
end $$;

-- T2.6 (QA) Partida descartada também começou: a nota anterior a ela não volta
do $$
declare
  v_e uuid := (pg_temp.fx('t2-descarte', 9, 0, 0, 3, 0, false, true) ->> 'event')::uuid;
  v_r jsonb;
begin
  perform pg_temp.cswap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2));
  perform public.discard_event_match((public.start_event_match(v_e) #>> '{match,id}')::uuid);
  v_r := public.get_event_sort(v_e);
  perform pg_temp.assert_that(v_r -> 'last_swap' = 'null'::jsonb and v_r ->> 'swap_count' = '1',
    'descarte: nota continua escondida e a contagem fica');
  v_r := pg_temp.cswap(v_e, pg_temp.pick(v_e, 1), pg_temp.pick(v_e, 2));
  perform pg_temp.assert_that(v_r -> 'last_swap' <> 'null'::jsonb and v_r ->> 'swap_count' = '2',
    'troca depois do descarte volta a ter nota');
  raise notice 'PASS: T2 descarte';
end $$;

rollback;
