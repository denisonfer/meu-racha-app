-- Posição só de hoje (ADR 0045; critérios da spec de 29/12/2026 entre parênteses).
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/event_today_position.sql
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
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), true);
end $$;

-- Ids crescentes: sem Ordem de chegada, o motor lê o elenco por id, e a ordem do teste é a da lista.
create sequence pg_temp.person_seq;
create table pg_temp.who (event_id uuid, tag text, id uuid);

create function pg_temp.new_person(p_name text) returns uuid
language plpgsql as $$
declare
  v_id uuid := ('0a0a0a0a-0000-4000-8000-' || lpad(nextval('pg_temp.person_seq')::text, 12, '0'))::uuid;
begin
  insert into auth.users (id, raw_user_meta_data)
  values (v_id, jsonb_build_object('display_name', p_name, 'birth_date', '1990-01-01', 'terms_accepted', true));
  return v_id;
end $$;

-- D, M, F e A (Todas); de 8 a 10 na linha, CB, LB, RB, DM e AM
create function pg_temp.zone(p text) returns public.position
language sql as $$
  select case when p in ('D', 'CB', 'LB', 'RB') then 'DEFENDER' when p in ('M', 'DM', 'AM') then 'MIDFIELDER'
    when p = 'F' then 'FORWARD' when p = 'A' then 'ANY' end::public.position
$$;
create function pg_temp.det(p text) returns public.position_detail
language sql as $$
  select case p when 'CB' then 'CENTER_BACK' when 'LB' then 'LEFT_BACK' when 'RB' then 'RIGHT_BACK'
    when 'DM' then 'DEFENSIVE_MID' when 'AM' then 'ATTACKING_MID' end::public.position_detail
$$;

-- p_specs e p_guests: 'principal/secundária' de cada um, na ordem de chegada, todos com "veio".
-- O Dono conduz e, como o Admin, não joga.
create function pg_temp.fx(
  p_specs text[], p_per_team integer default 5, p_gk integer default 0, p_arrival boolean default false,
  p_guests text[] default '{}', p_position boolean default true, p_conductor boolean default true
) returns uuid
language plpgsql as $$
declare
  v_owner uuid := pg_temp.new_person('Dono Hoje');
  v_admin uuid := pg_temp.new_person('Admin Hoje');
  v_out uuid := pg_temp.new_person('Fora Hoje');
  v_racha uuid;
  v_event uuid;
  v_id uuid;
  s text;
  i integer;
begin
  insert into public.racha (name, invite_code, place, spot_limit, outfield_per_team)
  values ('Prova Hoje', translate(upper(substr(md5(v_owner::text), 1, 6)), '01', 'ZY'), 'Quadra', 50, p_per_team)
  returning id into v_racha;
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_racha, v_owner, 'OWNER', 'OUTFIELD', 'ANY', 3), (v_racha, v_admin, 'ADMIN', 'OUTFIELD', 'ANY', 3);
  insert into public.event (
    racha_id, starts_on, starts_at, place, status, spot_limit, reminder_lead_hours, outfield_per_team,
    game_mode, max_consecutive_wins, tie_rule, tie_return_order, consider_position, match_duration_min,
    sort_by_arrival, conductor_id
  ) values (
    v_racha, current_date + 14, time '19:00', 'Quadra', 'upcoming', 50, 24, p_per_team,
    'WINNER_STAYS', 2, 'BOTH_OUT', 'TEAM_ORDER', p_position, 10, p_arrival, case when p_conductor then v_owner end
  ) returning id into v_event;
  insert into pg_temp.who values (v_event, 'owner', v_owner), (v_event, 'admin', v_admin), (v_event, 'out', v_out);

  i := 0;
  foreach s in array p_specs loop
    i := i + 1;
    v_id := pg_temp.new_person('Linha ' || chr(64 + i));
    insert into public.member (racha_id, profile_id, role, plays_as, primary_position, secondary_position,
      primary_position_detail, secondary_position_detail, stars)
    values (v_racha, v_id, 'PLAYER', 'OUTFIELD', pg_temp.zone(split_part(s, '/', 1)), pg_temp.zone(split_part(s, '/', 2)),
      pg_temp.det(split_part(s, '/', 1)), pg_temp.det(split_part(s, '/', 2)), 1 + i % 5);
    insert into public.event_attendance (event_id, profile_id, status, did_attend) values (v_event, v_id, 'confirmed', true);
    insert into pg_temp.who values (v_event, 'l' || i, v_id);
  end loop;
  for i in 1..p_gk loop
    v_id := pg_temp.new_person('Goleiro ' || chr(64 + i));
    insert into public.member (racha_id, profile_id, role, plays_as) values (v_racha, v_id, 'PLAYER', 'GOALKEEPER');
    insert into public.event_attendance (event_id, profile_id, status, did_attend) values (v_event, v_id, 'confirmed', true);
    insert into pg_temp.who values (v_event, 'k' || i, v_id);
  end loop;
  i := 0;
  foreach s in array p_guests loop
    i := i + 1;
    v_id := ('0a0a0a0a-0000-4000-8000-' || lpad(nextval('pg_temp.person_seq')::text, 12, '0'))::uuid;
    insert into public.event_guest (id, event_id, display_name, plays_as, primary_position, secondary_position,
      primary_position_detail, secondary_position_detail, stars, did_attend)
    values (v_id, v_event, 'Avulso ' || chr(64 + i), 'OUTFIELD', pg_temp.zone(split_part(s, '/', 1)),
      pg_temp.zone(split_part(s, '/', 2)), pg_temp.det(split_part(s, '/', 1)), pg_temp.det(split_part(s, '/', 2)), 3, true);
    insert into pg_temp.who values (v_event, 'g' || i, v_id);
  end loop;

  perform pg_temp.as_(v_owner);
  return v_event;
end $$;

create function pg_temp.p(p_event uuid, p_tag text) returns uuid
language sql as $$ select id from pg_temp.who where event_id = p_event and tag = p_tag $$;

create function pg_temp.sort_row(p_event uuid) returns public.event_sort
language sql as $$ select s from public.event_sort s where s.event_id = p_event $$;

create function pg_temp.ver(p_event uuid) returns integer
language sql as $$ select version from public.event_sort where event_id = p_event $$;

-- [{person_id, position, detail}] a partir de 'l1:F', 'g1:DM'...
create function pg_temp.choices(p_event uuid, variadic p text[]) returns jsonb
language sql as $$
  select jsonb_agg(jsonb_build_object('person_id', pg_temp.p(p_event, split_part(c, ':', 1)),
    'position', pg_temp.zone(split_part(c, ':', 2)), 'detail', pg_temp.det(split_part(c, ':', 2))))
  from unnest(p) c
$$;

create function pg_temp.apply_(p_event uuid, variadic p text[]) returns jsonb
language sql as $$
  select public.apply_event_today_positions(p_event, pg_temp.ver(p_event), pg_temp.choices(p_event, variadic p))
$$;

create function pg_temp.apply_err(p_event uuid, p_choices jsonb, p_version integer default null) returns text
language sql as $$
  select pg_temp.err(format('select public.apply_event_today_positions(%L, %L, %L)', p_event,
    coalesce(p_version, pg_temp.ver(p_event)), p_choices))
$$;

create function pg_temp.clear_err(p_event uuid, p_person uuid) returns text
language sql as $$
  select pg_temp.err(format('select public.clear_event_today_position(%L, %L)', p_event, p_person))
$$;

create function pg_temp.swap(p_event uuid, p_a uuid, p_b uuid) returns jsonb
language sql as $$ select public.swap_event_sort_players(p_event, pg_temp.ver(p_event), p_a, p_b) $$;

-- o jogador dentro do JSON dos Times, no rascunho ou no publicado
create function pg_temp.pl(r jsonb, p_id uuid) returns jsonb
language sql as $$
  select x from jsonb_array_elements(r -> 'teams') t, jsonb_array_elements(t -> 'players') x
  where coalesce(x ->> 'profile_id', x ->> 'guest_id')::uuid = p_id
$$;

create function pg_temp.used(x jsonb) returns text
language sql as $$ select coalesce(x ->> 'today_layer', x ->> 'primary_layer') $$;

-- pessoa -> posição usada, de todo mundo nos Times
create function pg_temp.layers(r jsonb) returns jsonb
language sql as $$
  select jsonb_object_agg(coalesce(x ->> 'profile_id', x ->> 'guest_id'), pg_temp.used(x))
  from jsonb_array_elements(r -> 'teams') t, jsonb_array_elements(t -> 'players') x
$$;

create function pg_temp.inc_team(p_event uuid) returns uuid
language sql as $$
  select t.id from public.event_sort_team t join public.event_sort s on s.event_id = t.event_id
  where t.event_id = p_event and s.mode = 'normal' and s.leftover_ids <> '{}'
  order by t.team_number desc limit 1
$$;

-- quantos por posição nos Times completos, ou nos 2 Times menores
create function pg_temp.counts(p_event uuid, r jsonb) returns jsonb
language sql as $$
  select jsonb_object_agg(l, n) from (
    select pg_temp.used(x) as l, count(*) as n
    from jsonb_array_elements(r -> 'teams') t, jsonb_array_elements(t -> 'players') x
    where (t ->> 'team_id')::uuid is distinct from pg_temp.inc_team(p_event)
    group by 1
  ) c
$$;

-- os dois conjuntos de pessoas, os goleiros por Time e a fila do gol: o que aplicar e desfazer não mudam
create function pg_temp.fixed(p_event uuid) returns jsonb
language sql as $$
  select jsonb_build_object(
    'completos', (select jsonb_agg(p.person_id order by p.person_id) from public.event_sort_team_player p
      where p.event_id = p_event and p.team_id is distinct from pg_temp.inc_team(p_event)),
    'incompleto', (select jsonb_agg(p.person_id order by p.person_id) from public.event_sort_team_player p
      where p.event_id = p_event and p.team_id = pg_temp.inc_team(p_event)),
    'gol', (select jsonb_object_agg(t.team_number, k.person_id) from public.event_sort_goalkeeper k
      join public.event_sort_team t on t.id = k.team_id where k.event_id = p_event),
    'fila', (select jsonb_agg(k.person_id order by k.queue_order) from public.event_sort_goalkeeper k
      where k.event_id = p_event and k.team_id is null))
$$;

-- maior diferença entre os Times completos na contagem de uma mesma posição usada
create function pg_temp.spread(p_event uuid, r jsonb) returns bigint
language sql as $$
  select max(hi - lo) from (
    select max(n) as hi, min(n) as lo from (
      select l.layer, t ->> 'team_id' as team_id,
        (select count(*) from jsonb_array_elements(t -> 'players') x where pg_temp.used(x) = l.layer) as n
      from jsonb_array_elements(r -> 'teams') t, (values ('DEFENDER'), ('MIDFIELDER'), ('FORWARD')) l(layer)
      where (t ->> 'team_id')::uuid is distinct from pg_temp.inc_team(p_event)
    ) c group by layer
  ) d
$$;

create function pg_temp.any_of(p_event uuid, p_incomplete boolean, p_n integer default 1) returns uuid
language sql as $$
  select p.person_id from public.event_sort_team_player p
  where p.event_id = p_event and (p.team_id is not distinct from pg_temp.inc_team(p_event)) = p_incomplete
  order by p.person_id offset p_n - 1 limit 1
$$;

create function pg_temp.of_team(p_event uuid, p_number integer) returns uuid
language sql as $$
  select p.person_id from public.event_sort_team_player p join public.event_sort_team t on t.id = p.team_id
  where p.event_id = p_event and t.team_number = p_number and p.left_at is null order by p.person_id limit 1
$$;

create function pg_temp.tag(p_event uuid, p_id uuid) returns text
language sql as $$ select tag from pg_temp.who where event_id = p_event and id = p_id $$;

-- a posição de hoje gravada na Presença ou no Avulso
create function pg_temp.choice(p_event uuid, p_id uuid) returns text
language sql as $$
  select concat_ws('/', c.today_position, c.today_position_detail) from (
    select profile_id as id, today_position, today_position_detail from public.event_attendance where event_id = p_event
    union all
    select id, today_position, today_position_detail from public.event_guest where event_id = p_event
  ) c where c.id = p_id
$$;

create function pg_temp.state(p_event uuid) returns jsonb
language sql as $$
  select jsonb_build_object(
    'players', (select jsonb_agg(to_jsonb(p) order by p.id) from public.event_sort_team_player p where p.event_id = p_event),
    'gks', (select jsonb_agg(to_jsonb(k) order by k.id) from public.event_sort_goalkeeper k where k.event_id = p_event),
    'swaps', (select count(*) from public.event_sort_swap w where w.event_id = p_event),
    'sort', (select to_jsonb(s) from public.event_sort s where s.event_id = p_event))
$$;

create function pg_temp.member_row(p_event uuid, p_id uuid) returns jsonb
language sql as $$
  select to_jsonb(m) from public.member m join public.event e on e.racha_id = m.racha_id
  where e.id = p_event and m.profile_id = p_id
$$;

create function pg_temp.choices_of(r jsonb) returns text[]
language sql as $$
  select array(select x ->> 'person_id' from jsonb_array_elements(r -> 'today_choices') x order by 1)
$$;

create function pg_temp.att(p_event uuid, p_id uuid) returns jsonb
language sql as $$
  select to_jsonb(l) from public.list_event_attendance(p_event) l where coalesce(l.profile_id, l.guest_id) = p_id
$$;

create function pg_temp.confirm_(p_event uuid) returns jsonb
language sql as $$ select public.confirm_event_sort(p_event, pg_temp.ver(p_event)) $$;

-- ============================================================
-- Sorteio comum: a posição que o Sorteio usou
-- ============================================================
do $$
declare
  v_e uuid;
  r jsonb;
  v_order integer;
begin
  -- (16) 6/4/0 já é divisível: o Sorteio não olha a formação e não leva ninguém para o ataque
  v_e := pg_temp.fx(array['D/F', 'D/F', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D']);
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 6, "MIDFIELDER": 4}'
    and pg_temp.pl(r, pg_temp.p(v_e, 'l1')) ->> 'today_position' is null
    and pg_temp.pl(r, pg_temp.p(v_e, 'l1')) ->> 'secondary_layer' = 'FORWARD', '(16) rascunho sai 6/4/0');
  r := pg_temp.apply_(v_e, 'l1:F', 'l2:F');
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 4, "MIDFIELDER": 4, "FORWARD": 2}',
    '(16) aplicar os dois dá 4/4/2');

  -- (30) 5/4/1 nos dois sentidos da ordem
  for v_order in 1..2 loop
    v_e := pg_temp.fx(case v_order
      when 1 then array['F/M', 'D/F', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D']
      else array['F/D', 'D/F', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D'] end, p_arrival => true);
    r := public.prepare_event_sort(v_e);
    perform pg_temp.assert_that(pg_temp.counts(v_e, r) = case v_order
      when 1 then '{"DEFENDER": 4, "MIDFIELDER": 4, "FORWARD": 2}'::jsonb
      else '{"DEFENDER": 6, "MIDFIELDER": 4}'::jsonb end, '(30) ordem ' || v_order || ': ' || pg_temp.counts(v_e, r));
    perform pg_temp.assert_that(pg_temp.pl(r, pg_temp.p(v_e, case v_order when 1 then 'l2' else 'l1' end)) ->> 'today_position'
      = case v_order when 1 then 'FORWARD' else 'DEFENDER' end
      and (select count(*) from public.event_sort_team_player where event_id = v_e and today_position is not null) = 1
      and r -> 'today_choices' = '[]', '(30) só quem mudou tem today_position, sem today_choices');
  end loop;
  -- (30) a mesma gente, com o do ataque por último
  v_e := pg_temp.fx(array['D/F', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/D'], p_arrival => true);
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 4, "MIDFIELDER": 4, "FORWARD": 2}', '(30) ordem inversa');

  -- (43) 8 na linha: contagens pares, ninguém se move; aplicar em dois laterais cobre os volantes
  v_e := pg_temp.fx(array['CB/AM', 'CB/AM', 'CB/AM', 'CB/AM', 'LB/AM', 'LB/AM', 'RB/DM', 'RB/DM', 'RB/AM', 'RB/AM',
    'AM/CB', 'AM/CB', 'AM/CB', 'AM/CB', 'F/AM', 'F/AM'], 8);
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.counts(v_e, r)
    = '{"CENTER_BACK": 4, "LEFT_BACK": 2, "RIGHT_BACK": 4, "ATTACKING_MID": 4, "FORWARD": 2}', '(43) o Sorteio não move ninguém');
  r := pg_temp.apply_(v_e, 'l7:DM', 'l8:DM');
  perform pg_temp.assert_that(pg_temp.counts(v_e, r)
    = '{"CENTER_BACK": 4, "LEFT_BACK": 2, "RIGHT_BACK": 2, "DEFENSIVE_MID": 2, "ATTACKING_MID": 4, "FORWARD": 2}'
    and pg_temp.pl(r, pg_temp.p(v_e, 'l7')) @> '{"today_position": "MIDFIELDER", "today_layer": "DEFENSIVE_MID", "primary_layer": "RIGHT_BACK"}'
    and r -> 'today_choices' @> jsonb_build_array(jsonb_build_object('person_id', pg_temp.p(v_e, 'l7'),
      'position', 'MIDFIELDER', 'layer', 'DEFENSIVE_MID', 'is_primary', false)), '(24, 43) dois volantes de hoje');
  -- escolher a subdivisão principal também é "mantido na posição"; outra da mesma zona, não
  r := pg_temp.apply_(v_e, 'l1:CB', 'l2:LB');
  perform pg_temp.assert_that(
    (select jsonb_object_agg(x ->> 'person_id', x -> 'is_primary') from jsonb_array_elements(r -> 'today_choices') x)
      @> jsonb_build_object(pg_temp.p(v_e, 'l1'), true, pg_temp.p(v_e, 'l2'), false)
    and pg_temp.pl(r, pg_temp.p(v_e, 'l1')) ->> 'today_layer' is null
    and pg_temp.pl(r, pg_temp.p(v_e, 'l2')) ->> 'today_layer' = 'LEFT_BACK', '(33) principal comparada pela subdivisão');

  v_e := pg_temp.fx(array['CB/AM', 'CB/AM', 'CB/AM', 'CB/AM', 'LB/AM', 'LB/AM', 'RB/DM', 'RB/AM', 'RB/AM', 'DM/CB',
    'AM/CB', 'AM/CB', 'AM/CB', 'AM/CB', 'F/AM', 'F/AM'], 8);
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.pl(r, pg_temp.p(v_e, 'l7')) @> '{"today_position": "MIDFIELDER", "today_layer": "DEFENSIVE_MID"}'
    and r -> 'today_choices' = '[]', '(30, 43) lateral movido sozinho aparece como volante');
  raise notice 'PASS: posição usada pelo Sorteio comum (16, 24, 30, 33, 43)';
end $$;

-- ============================================================
-- Sortear sem Condutor
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array_fill('D/M'::text, array[10]), p_conductor => false);
  v_owner uuid := pg_temp.p(v_e, 'owner');
  v_admin uuid := pg_temp.p(v_e, 'admin');
  v_sql text := format('select public.start_event_sort(%L)', v_e);
  v_way text;
  r jsonb;
begin
  perform pg_temp.assert_that(pg_temp.err(format('select public.prepare_event_sort(%L)', v_e)) = 'not_conductor',
    '(5) prepare_event_sort sem Condutor continua recusado');
  perform pg_temp.as_(pg_temp.p(v_e, 'l1'));
  perform pg_temp.assert_that(pg_temp.err(v_sql) = 'not_allowed', '(31) Jogador não sorteia');
  perform pg_temp.as_(pg_temp.p(v_e, 'out'));
  perform pg_temp.assert_that(pg_temp.err(v_sql) = 'not_allowed', '(31) gente de fora não sorteia');
  perform pg_temp.as_(v_admin);
  r := public.start_event_sort(v_e);
  perform pg_temp.assert_that(r ->> 'state' = 'ready' and (select conductor_id from public.event where id = v_e) = v_admin,
    '(1, 2) Admin sorteia e conduz');
  perform pg_temp.assert_that(public.start_event_sort(v_e) ->> 'state' = 'ready', '(1) quem já conduz também sorteia');
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(pg_temp.err(v_sql) = 'not_conductor'
    and (select conductor_id from public.event where id = v_e) = v_admin, '(5) há outro Condutor');
  perform pg_temp.assert_that(pg_temp.err(format('select public.get_event_sort_proposal(%L)', v_e)) = 'not_conductor',
    '(5) quem não conduz não lê o rascunho');

  v_e := pg_temp.fx(array_fill('D/M'::text, array[5]), p_conductor => false);
  perform pg_temp.assert_that(pg_temp.err(format('select public.start_event_sort(%L)', v_e)) = 'not_enough_players'
    and (select conductor_id from public.event where id = v_e) is null, '(3) menos de 6: ninguém assume');
  v_e := pg_temp.fx(array_fill('D/M'::text, array[16]), 8, p_conductor => false);
  perform pg_temp.assert_that(pg_temp.err(format('select public.start_event_sort(%L)', v_e)) = 'position_detail_pending'
    and (select conductor_id from public.event where id = v_e) is null, '(3) posição pendente: ninguém assume');

  -- (36) o Condutor sai de cena e as posições de hoje continuam
  foreach v_way in array array['rebaixado', 'expulso', 'saiu'] loop
    v_e := pg_temp.fx(array['D/F', 'D/M', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D'], p_conductor => false);
    v_owner := pg_temp.p(v_e, 'owner');
    v_admin := pg_temp.p(v_e, 'admin');
    perform pg_temp.as_(v_admin);
    perform public.start_event_sort(v_e);
    perform pg_temp.apply_(v_e, 'l1:F');
    if v_way = 'saiu' then
      perform public.leave_racha((select racha_id from public.event where id = v_e));
    end if;
    perform pg_temp.as_(v_owner);
    if v_way = 'rebaixado' then
      perform public.update_member((select racha_id from public.event where id = v_e), v_admin, null, null, 'PLAYER');
    elsif v_way = 'expulso' then
      perform public.expel_member((select racha_id from public.event where id = v_e), v_admin);
    end if;
    perform pg_temp.assert_that((select conductor_id from public.event where id = v_e) is null, '(36) sem Condutor: ' || v_way);
    r := public.start_event_sort(v_e);
    perform pg_temp.assert_that(pg_temp.choices_of(r) = array[pg_temp.p(v_e, 'l1')::text]
      and pg_temp.pl(r, pg_temp.p(v_e, 'l1')) ->> 'today_layer' = 'FORWARD', '(36) os ajustes vêm para quem assume: ' || v_way);
  end loop;
  raise notice 'PASS: start_event_sort (1, 2, 3, 5, 31, 36)';
end $$;

-- ============================================================
-- Aplicar e desfazer: o que não muda
-- ============================================================
do $$
declare
  v_arrival boolean;
  v_gk integer;
  v_e uuid;
  v_fixed jsonb;
  v_in uuid;
  v_out uuid;
  v_before jsonb;
  v_member jsonb;
  v_ver integer;
  r jsonb;
  i integer;
  v_tag text;
begin
  -- 13 de linha, 2 completos e 3 no incompleto. Com 4 goleiros, um por Time e um na fila; com 2, só fila.
  foreach v_arrival in array array[false, true] loop
    foreach v_gk in array array[4, 2] loop
      v_e := pg_temp.fx(array['D/F', 'D/M', 'M/D', 'F/D', 'D/M', 'M/F', 'D/F', 'M/D', 'D/M', 'M/D', 'D/M', 'F/M', 'M/D'],
        5, v_gk, v_arrival);
      perform public.prepare_event_sort(v_e);
      -- incompleto e gol mexidos à mão
      v_in := pg_temp.any_of(v_e, false);
      v_out := pg_temp.any_of(v_e, true);
      perform pg_temp.swap(v_e, v_in, v_out);
      perform public.swap_event_sort_goalkeepers(v_e, pg_temp.ver(v_e), pg_temp.p(v_e, 'k1'), pg_temp.p(v_e, 'k2'));
      v_fixed := pg_temp.fixed(v_e);
      perform pg_temp.assert_that(jsonb_array_length(v_fixed -> 'incompleto') = 3
        and jsonb_array_length(v_fixed -> 'completos') = 10, 'preparo: 10 nos completos e 3 fora');
      for i in 1..20 loop
        v_tag := 'l' || (1 + i % 13);
        v_ver := pg_temp.ver(v_e);
        v_member := pg_temp.member_row(v_e, pg_temp.p(v_e, v_tag));
        v_before := pg_temp.layers(public.get_event_sort_proposal(v_e));
        r := pg_temp.apply_(v_e, v_tag || ':' || (array['D', 'M', 'F'])[1 + i % 3]);
        perform pg_temp.assert_that(pg_temp.fixed(v_e) = v_fixed and r ->> 'state' = 'ready'
          and (r ->> 'version')::integer = v_ver + 1, format('(25, 38, 42) aplicar, ordem %s, %s goleiros, rodada %s', v_arrival, v_gk, i));
        perform pg_temp.assert_that(pg_temp.used(pg_temp.pl(r, pg_temp.p(v_e, v_tag)))
            = pg_temp.zone((array['D', 'M', 'F'])[1 + i % 3])::text
          and pg_temp.layers(r) - pg_temp.p(v_e, v_tag)::text = v_before - pg_temp.p(v_e, v_tag)::text
          and pg_temp.spread(v_e, r) <= 1
          and pg_temp.member_row(v_e, pg_temp.p(v_e, v_tag)) = v_member, '(24) só a escolhida muda de posição, e o cadastro não');

        v_before := pg_temp.layers(r);
        r := public.clear_event_today_position(v_e, pg_temp.p(v_e, v_tag));
        perform pg_temp.assert_that(pg_temp.fixed(v_e) = v_fixed and r ->> 'state' = 'ready'
          and (r ->> 'version')::integer = v_ver + 2, format('(25, 26, 42) desfazer, ordem %s, %s goleiros, rodada %s', v_arrival, v_gk, i));
        perform pg_temp.assert_that(pg_temp.layers(r) - pg_temp.p(v_e, v_tag)::text = v_before - pg_temp.p(v_e, v_tag)::text
          and pg_temp.used(pg_temp.pl(r, pg_temp.p(v_e, v_tag))) in (
            pg_temp.pl(r, pg_temp.p(v_e, v_tag)) ->> 'primary_layer', pg_temp.pl(r, pg_temp.p(v_e, v_tag)) ->> 'secondary_layer')
          and pg_temp.spread(v_e, r) <= 1
          and r -> 'today_choices' = '[]' and pg_temp.choice(v_e, pg_temp.p(v_e, v_tag)) = '', '(26) volta ao cadastro, os outros ficam');
      end loop;
    end loop;
  end loop;
  raise notice 'PASS: aplicar e desfazer mantêm conjuntos e goleiros (24, 25, 26, 38, 42)';
end $$;

-- ============================================================
-- Trocas à mão: leftover_edited e has_complete_swap
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array['D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M'], 5, 3, true,
    array['D/M', 'M/D', 'F/M']);
  v_in uuid;
  v_out uuid;
  r jsonb;
begin
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(r @> '{"leftover_edited": false, "has_complete_swap": false}', '(45) sem troca, os dois falsos');
  perform public.swap_event_sort_goalkeepers(v_e, pg_temp.ver(v_e), pg_temp.p(v_e, 'k1'), pg_temp.p(v_e, 'k2'));
  v_out := pg_temp.any_of(v_e, false);
  v_in := pg_temp.any_of(v_e, true);
  r := pg_temp.swap(v_e, v_out, v_in);
  perform pg_temp.assert_that(r @> '{"leftover_edited": true, "has_complete_swap": false, "swap_count": 1}',
    '(45) troca com o incompleto e de goleiros não contam como entre completos');
  r := pg_temp.apply_(v_e, 'l9:M');
  perform pg_temp.assert_that(r @> '{"leftover_edited": true, "has_complete_swap": false, "swap_count": 0}'
    and pg_temp.fixed(v_e) -> 'incompleto' ? v_out::text and pg_temp.fixed(v_e) -> 'completos' ? v_in::text,
    '(34) quem foi para o incompleto continua nele');

  -- o incompleto leva a posição de hoje ao ser trocado com um completo
  r := pg_temp.apply_(v_e, pg_temp.tag(v_e, v_out) || ':F');
  r := pg_temp.swap(v_e, v_out, pg_temp.any_of(v_e, false));
  perform pg_temp.assert_that(pg_temp.pl(r, v_out) ->> 'today_layer' = 'FORWARD', '(35) a troca leva a posição de hoje');

  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(r @> '{"leftover_edited": false, "has_complete_swap": false, "swap_count": 0}', '(34) sortear de novo zera');
  r := pg_temp.swap(v_e, pg_temp.of_team(v_e, 1), pg_temp.of_team(v_e, 2));
  perform pg_temp.assert_that(r @> '{"leftover_edited": false, "has_complete_swap": true}', '(45) troca só entre completos');
  r := pg_temp.apply_(v_e, 'l9:D');
  perform pg_temp.assert_that(r @> '{"leftover_edited": false, "has_complete_swap": false}', '(45) aplicar apaga a troca');

  -- remover Avulso muda a contagem dos Times, não o incompleto. Pela ordem de chegada, os três
  -- Avulsos estão no incompleto.
  perform pg_temp.assert_that(pg_temp.fixed(v_e) -> 'incompleto' ? pg_temp.p(v_e, 'g3')::text, 'preparo: Avulso no incompleto');
  perform public.remove_guest(pg_temp.p(v_e, 'g3'));
  r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(r @> '{"state": "stale", "leftover_edited": false}', '(34) Avulso removido do incompleto');

  v_e := pg_temp.fx(array['D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M', 'D/M', 'M/D', 'M/F'], 5, 0, false,
    array['D/M']);
  loop
    perform public.prepare_event_sort(v_e);
    exit when pg_temp.fixed(v_e) -> 'completos' ? pg_temp.p(v_e, 'g1')::text;
  end loop;
  perform public.remove_guest(pg_temp.p(v_e, 'g1'));
  r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(r @> '{"state": "stale", "leftover_edited": false}', '(34) Avulso removido de um completo');
  raise notice 'PASS: leftover_edited e has_complete_swap (34, 35, 45)';
end $$;

-- ============================================================
-- 4 contra 4 e incompleto
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array['M/F', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'F/M']);
  v_a uuid := pg_temp.p(v_e, 'l1');
  v_inc uuid;
  v_fixed jsonb;
  r jsonb;
begin
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(r ->> 'mode' = 'split' and pg_temp.pl(r, v_a) ->> 'today_position' = 'FORWARD'
    and r -> 'today_choices' = '[]', '(30) secundária usada também nos Times menores');
  r := pg_temp.apply_(v_e, 'l2:M');
  perform pg_temp.assert_that(pg_temp.pl(r, v_a) ->> 'today_position' = 'FORWARD'
    and pg_temp.pl(r, pg_temp.p(v_e, 'l2')) ->> 'today_position' = 'MIDFIELDER'
    and jsonb_array_length(pg_temp.fixed(v_e) -> 'completos') = 8 and r ->> 'mode' = 'split', '(39) as mesmas 8, e A não muda');
  r := pg_temp.swap(v_e, pg_temp.of_team(v_e, 1), pg_temp.of_team(v_e, 2));
  perform pg_temp.assert_that(r @> '{"has_complete_swap": true, "leftover_edited": false}', '(45) troca nos Times menores conta');

  v_e := pg_temp.fx(array['D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M', 'D/M'], 5, 0, true);
  r := public.prepare_event_sort(v_e);
  v_inc := pg_temp.p(v_e, 'l11');
  v_fixed := pg_temp.fixed(v_e);
  r := pg_temp.apply_(v_e, 'l11:F');
  perform pg_temp.assert_that(pg_temp.fixed(v_e) = v_fixed and v_fixed -> 'incompleto' ? v_inc::text
    and pg_temp.pl(r, v_inc) ->> 'today_layer' = 'FORWARD', '(39) no incompleto a posição muda e a pessoa fica');
  raise notice 'PASS: Times menores e incompleto (30, 39, 45)';
end $$;

-- ============================================================
-- Devolver à principal, sortear de novo, desfazer
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array['D/F', 'D/F', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M', 'F/M']);
  v_1 uuid := pg_temp.p(v_e, 'l1');
  v_2 uuid := pg_temp.p(v_e, 'l2');
  v_before jsonb;
  v_state jsonb;
  r jsonb;
begin
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 2, "MIDFIELDER": 4, "FORWARD": 4}'
    and pg_temp.used(pg_temp.pl(r, v_1)) = 'FORWARD', '(33) preparo: sai 2/4/4');
  v_before := pg_temp.layers(r);
  r := pg_temp.apply_(v_e, 'l1:D');
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 3, "MIDFIELDER": 4, "FORWARD": 3}'
    and pg_temp.layers(r) - v_1::text = v_before - v_1::text
    and r -> 'today_choices' = jsonb_build_array(jsonb_build_object('person_id', v_1, 'position', 'DEFENDER',
      'layer', 'DEFENDER', 'is_primary', true))
    and pg_temp.pl(r, v_1) -> 'today_position' = 'null', '(33) fica na principal e ninguém se move no lugar');
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.used(pg_temp.pl(r, v_1)) = 'DEFENDER' and pg_temp.used(pg_temp.pl(r, v_2)) = 'FORWARD'
    and pg_temp.choices_of(r) = array[v_1::text], '(37) a escolha fica e a secundária dos demais volta a valer');

  -- (26, 33) desfazer quem foi mantido, com outra escolha no meio
  r := pg_temp.apply_(v_e, 'l3:M');
  v_before := pg_temp.layers(r);
  r := public.clear_event_today_position(v_e, v_1);
  perform pg_temp.assert_that(r ->> 'state' = 'ready' and pg_temp.layers(r) - v_1::text = v_before - v_1::text
    and pg_temp.choices_of(r) = array[pg_temp.p(v_e, 'l3')::text], '(26, 33) as demais posições de hoje ficam');

  v_state := pg_temp.state(v_e);
  r := public.clear_event_today_position(v_e, v_1);
  perform pg_temp.assert_that(pg_temp.state(v_e) = v_state and r ->> 'state' = 'ready', '(26) sem posição de hoje: nada muda');

  -- rascunho desatualizado: só apaga
  perform public.set_attendance_attended(v_e, pg_temp.p(v_e, 'l3'), null, false);
  r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(r ->> 'state' = 'stale' and pg_temp.choices_of(r) = array[pg_temp.p(v_e, 'l3')::text],
    '(26, 27) sem "veio", a escolha continua na leitura');
  v_state := pg_temp.state(v_e);
  r := public.clear_event_today_position(v_e, pg_temp.p(v_e, 'l3'));
  perform pg_temp.assert_that(r ->> 'state' = 'stale' and r -> 'today_choices' = '[]' and pg_temp.state(v_e) = v_state
    and pg_temp.choice(v_e, pg_temp.p(v_e, 'l3')) = '', '(26) desatualizado: só apaga');
  perform public.set_attendance_attended(v_e, pg_temp.p(v_e, 'l3'), null, true);
  perform pg_temp.assert_that(public.get_event_sort_proposal(v_e) ->> 'state' = 'stale', '(26) e o rascunho não volta a valer sozinho');

  -- (41) duas faltas, aplica uma
  v_e := pg_temp.fx(array['D/F', 'D/F', 'D/M', 'D/M', 'D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D']);
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 8, "MIDFIELDER": 2}', '(41) preparo');
  r := pg_temp.apply_(v_e, 'l1:F', 'l2:F');
  perform pg_temp.assert_that(pg_temp.counts(v_e, r) = '{"DEFENDER": 6, "MIDFIELDER": 2, "FORWARD": 2}', '(41) a outra falta fica igual');
  -- (22) duas escolhas em posições diferentes, uma versão só
  perform public.prepare_event_sort(v_e);
  r := pg_temp.apply_(v_e, 'l3:M', 'l4:F');
  perform pg_temp.assert_that((r ->> 'version')::integer = 4 and pg_temp.used(pg_temp.pl(r, pg_temp.p(v_e, 'l3'))) = 'MIDFIELDER'
    and pg_temp.used(pg_temp.pl(r, pg_temp.p(v_e, 'l4'))) = 'FORWARD', '(22) um Sorteio para as duas');
  raise notice 'PASS: manter na principal, sortear de novo e desfazer (22, 26, 27, 33, 37, 41)';
end $$;

-- ============================================================
-- Quando a escolha cai e quando fica
-- ============================================================
do $$
declare
  v_e uuid;
  v_racha uuid;
  v_1 uuid;
  v_way text;
  v_state jsonb;
  r jsonb;
begin
  foreach v_way in array array['cancelou', 'admin cancelou', 'fila', 'goleiro', 'posição', 'secundária'] loop
    v_e := pg_temp.fx(array['D/F', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M']);
    v_1 := pg_temp.p(v_e, 'l1');
    v_racha := (select racha_id from public.event where id = v_e);
    perform public.prepare_event_sort(v_e);
    perform pg_temp.apply_(v_e, 'l1:M');
    perform pg_temp.assert_that(pg_temp.choice(v_e, v_1) = 'MIDFIELDER', '(27) preparo: ' || v_way);
    case v_way
      when 'cancelou' then
        perform pg_temp.as_(v_1);
        perform public.cancel_attendance(v_e);
      when 'admin cancelou' then perform public.set_attendance_for_member(v_e, v_1, 'cancelled');
      when 'fila' then
        -- cancelou, outra pessoa ficou com a última vaga e ele voltou: fila
        update public.event set spot_limit = 10 where id = v_e;
        perform public.set_attendance_for_member(v_e, v_1, 'cancelled');
        perform public.set_attendance_for_member(v_e, pg_temp.p(v_e, 'admin'), 'confirmed');
        perform public.set_attendance_for_member(v_e, v_1, 'confirmed');
        perform pg_temp.assert_that((select status from public.event_attendance where event_id = v_e and profile_id = v_1)
          = 'waitlisted', '(27) preparo: foi para a fila');
      when 'goleiro' then perform public.update_member(v_racha, v_1, null, null, null, 'GOALKEEPER');
      when 'posição' then perform public.update_member(v_racha, v_1, null, null, null, 'OUTFIELD', 'FORWARD', 'DEFENDER');
      else perform public.update_member(v_racha, v_1, null, null, null, 'OUTFIELD', 'DEFENDER', 'MIDFIELDER');
    end case;
    perform pg_temp.assert_that(pg_temp.choice(v_e, v_1) = '', '(27) a escolha cai: ' || v_way);
    perform pg_temp.as_(pg_temp.p(v_e, 'owner'));
    perform pg_temp.assert_that(public.get_event_sort_proposal(v_e) @> '{"state": "stale", "today_choices": []}',
      '(27) e o rascunho fica desatualizado: ' || v_way);
  end loop;

  v_e := pg_temp.fx(array_cat(array['RB/DM'], array_fill('CB/AM'::text, array[15])), 8);
  v_1 := pg_temp.p(v_e, 'l1');
  v_racha := (select racha_id from public.event where id = v_e);
  perform public.prepare_event_sort(v_e);
  perform pg_temp.apply_(v_e, 'l1:DM');
  perform pg_temp.assert_that(pg_temp.choice(v_e, v_1) = 'MIDFIELDER/DEFENSIVE_MID', '(27) preparo: subdivisão');
  perform public.update_member(v_racha, v_1, null, null, null, 'OUTFIELD', 'DEFENDER', 'MIDFIELDER', 'LEFT_BACK', 'DEFENSIVE_MID');
  perform pg_temp.assert_that(pg_temp.choice(v_e, v_1) = '', '(27) a escolha cai com a subdivisão');

  v_e := pg_temp.fx(array['D/F', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M']);
  v_1 := pg_temp.p(v_e, 'l1');
  v_racha := (select racha_id from public.event where id = v_e);
  perform public.prepare_event_sort(v_e);
  perform pg_temp.apply_(v_e, 'l1:M');
  perform public.set_attendance_attended(v_e, v_1, null, false);
  perform public.set_attendance_attended(v_e, v_1, null, true);
  perform pg_temp.assert_that(public.get_event_sort_proposal(v_e) ->> 'state' = 'ready', '(27) desmarcar e marcar: volta a valer');
  perform public.update_member(v_racha, v_1, 5::smallint, true, 'ADMIN');
  perform pg_temp.as_(pg_temp.p(v_e, 'admin'));
  perform public.assume_event_conduction(v_e);
  r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(pg_temp.choice(v_e, v_1) = 'MIDFIELDER' and pg_temp.choices_of(r) = array[v_1::text],
    '(27) "veio", Condutor, Estrelas e Cargo não derrubam');

  -- sorteou sem ele: a escolha segue na Lista, e desfazer só apaga, sem mexer em Times nem trocas
  perform public.set_attendance_attended(v_e, v_1, null, false);
  perform public.prepare_event_sort(v_e);
  r := pg_temp.swap(v_e, pg_temp.of_team(v_e, 1), pg_temp.of_team(v_e, 2));
  perform pg_temp.assert_that(pg_temp.choices_of(r) = array[v_1::text] and pg_temp.pl(r, v_1) is null,
    '(26) preparo: fora dos Times, com a escolha na leitura');
  v_state := pg_temp.state(v_e);
  r := public.clear_event_today_position(v_e, v_1);
  perform pg_temp.assert_that(r @> '{"state": "ready", "swap_count": 1, "today_choices": []}'
    and pg_temp.state(v_e) = v_state and pg_temp.choice(v_e, v_1) = '', '(26) desfazer de quem ficou fora do Sorteio só apaga');

  -- saiu do Racha com posição de hoje
  perform pg_temp.apply_(v_e, 'l2:F');
  perform pg_temp.as_(pg_temp.p(v_e, 'owner'));
  perform public.expel_member(v_racha, pg_temp.p(v_e, 'l2'));
  perform public.assume_event_conduction(v_e);
  perform pg_temp.assert_that(public.get_event_sort_proposal(v_e) @> '{"state": "stale", "today_choices": []}'
    and public.prepare_event_sort(v_e) ->> 'state' = 'ready', '(27) quem saiu do Racha leva a escolha embora');
  raise notice 'PASS: quando a posição de hoje cai (27)';
end $$;

-- ============================================================
-- Permissão, recusas e rascunho que volta a valer
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array['D/F', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D', 'F/M', 'F/M'], 5, 2);
  v_1 uuid := pg_temp.p(v_e, 'l1');
  v_ok jsonb := pg_temp.choices(v_e, 'l1:F');
  v_state jsonb;
  v_ver integer;
  v_who text;
  v_bad jsonb;
  v_notes bigint;
  r jsonb;
begin
  perform pg_temp.assert_that(pg_temp.apply_err(v_e, v_ok, 1) = 'no_proposal', '(31) sem rascunho');
  perform public.prepare_event_sort(v_e);
  select count(*) into v_notes from public.notification;
  v_state := pg_temp.state(v_e);
  foreach v_who in array array['l1', 'admin', 'out'] loop
    perform pg_temp.as_(pg_temp.p(v_e, v_who));
    perform pg_temp.assert_that(pg_temp.apply_err(v_e, v_ok) = case v_who when 'out' then 'not_member' else 'not_conductor' end
      and pg_temp.clear_err(v_e, v_1) = case v_who when 'out' then 'not_member' else 'not_conductor' end, '(31) recusa: ' || v_who);
  end loop;
  perform pg_temp.as_(pg_temp.p(v_e, 'owner'));

  foreach v_bad in array array[
    null, '[]', '{}', '"x"', '[1]', '[{}]',
    v_ok || v_ok,
    pg_temp.choices(v_e, 'k1:F'),
    pg_temp.choices(v_e, 'admin:F'),
    pg_temp.choices(v_e, 'l1:A'),
    v_ok || pg_temp.choices(v_e, 'l2:A'),
    jsonb_build_array(jsonb_build_object('person_id', v_1)),
    jsonb_build_array(jsonb_build_object('person_id', v_1, 'position', 'GOLEIRO')),
    jsonb_build_array(jsonb_build_object('person_id', 'x', 'position', 'FORWARD')),
    jsonb_build_array(jsonb_build_object('person_id', v_1, 'position', 'DEFENDER', 'detail', 'DEFENSIVE_MID')),
    jsonb_build_array(jsonb_build_object('person_id', v_1, 'position', 'FORWARD', 'detail', 'CENTER_BACK'))
  ]::jsonb[] loop
    perform pg_temp.assert_that(pg_temp.apply_err(v_e, v_bad) = 'invalid_today_position',
      format('(31) %s: %s', v_bad, pg_temp.apply_err(v_e, v_bad)));
  end loop;
  perform pg_temp.assert_that(pg_temp.apply_err(v_e, v_ok, pg_temp.ver(v_e) - 1) = 'proposal_outdated', '(7) versão velha');
  perform pg_temp.assert_that(pg_temp.clear_err(v_e, pg_temp.p(v_e, 'admin')) = 'player_not_found'
    and pg_temp.clear_err(v_e, null) = 'player_not_found', '(31) desfazer de quem não está confirmado');
  perform pg_temp.assert_that(pg_temp.state(v_e) = v_state and pg_temp.choice(v_e, v_1) = '', '(31) recusa não muda nada');

  -- (48) Avulso por engano
  v_ver := pg_temp.ver(v_e);
  insert into public.event_guest (id, event_id, display_name, plays_as, primary_position, stars, did_attend)
  values ('0a0a0a0a-0000-4000-9000-000000000001', v_e, 'Avulso Engano', 'OUTFIELD', 'ANY', 3, true);
  perform pg_temp.assert_that(public.get_event_sort_proposal(v_e) ->> 'state' = 'stale'
    and pg_temp.apply_err(v_e, v_ok) = 'roster_changed', '(7, 48) chegou mais um');
  perform public.remove_guest('0a0a0a0a-0000-4000-9000-000000000001');
  r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(r ->> 'state' = 'ready' and (r ->> 'version')::integer = v_ver, '(48) o rascunho volta a valer');

  -- (46) antes de confirmar, a Presença não mostra a posição de hoje nem ao Condutor
  perform pg_temp.apply_(v_e, 'l1:F');
  foreach v_who in array array['owner', 'admin', 'l1'] loop
    perform pg_temp.as_(pg_temp.p(v_e, v_who));
    perform pg_temp.assert_that(pg_temp.att(v_e, v_1) ? 'today_position'
      and pg_temp.att(v_e, v_1) @> '{"today_position": null, "today_layer": null, "primary_position": "DEFENDER"}',
      '(46) Presença sem posição de hoje para ' || v_who);
    perform pg_temp.assert_that(public.get_event_sort(v_e) ->> 'state' = 'none', '(6) nada publicado para ' || v_who);
  end loop;
  perform pg_temp.assert_that((select count(*) from public.notification) = v_notes, '(46) ninguém recebe Notificação');

  -- (40) "Considerar Posição" desligado
  v_e := pg_temp.fx(array_fill('D/F'::text, array[10]), p_position => false);
  r := public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.apply_err(v_e, pg_temp.choices(v_e, 'l1:F')) = 'invalid_today_position'
    and r -> 'today_choices' = '[]' and pg_temp.pl(r, pg_temp.p(v_e, 'l1')) -> 'today_position' = 'null', '(40) sem ajuste livre');

  -- 8 na linha sem subdivisão
  v_e := pg_temp.fx(array_fill('CB/AM'::text, array[16]), 8);
  perform public.prepare_event_sort(v_e);
  perform pg_temp.assert_that(pg_temp.apply_err(v_e, pg_temp.choices(v_e, 'l1:M')) = 'invalid_today_position', '(31) falta a subdivisão');

  foreach v_who in array array['start_event_sort(uuid)', 'apply_event_today_positions(uuid,integer,jsonb)',
    'clear_event_today_position(uuid,uuid)', 'prepare_event_sort(uuid)', 'list_event_attendance(uuid)'] loop
    perform pg_temp.assert_that(has_function_privilege('authenticated', 'public.' || v_who, 'execute')
      and not has_function_privilege('anon', 'public.' || v_who, 'execute'), '(31) grants de ' || v_who);
  end loop;
  perform pg_temp.assert_that(not exists (
    select 1 from pg_proc p where p.pronamespace = 'private'::regnamespace
      and p.proname in ('event_sort_generate', 'event_sort_incomplete_team', 'event_member_position', 'sort_teams',
        'clear_today_position_of_attendance', 'clear_today_position_of_member')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))),
    '(31) funções privadas fechadas');
  perform pg_temp.assert_that(not exists (
    select 1 from unnest(array['event_attendance', 'event_guest', 'event_sort_team_player']) t, unnest(array['anon', 'authenticated']) u
    where has_table_privilege(u, 'public.' || t, 'select')
      or has_any_column_privilege(u, 'public.' || t, 'select')), '(46) as tabelas não são lidas fora das funções');
  raise notice 'PASS: permissão, recusas e volta do rascunho (6, 7, 31, 40, 46, 48)';
end $$;

-- ============================================================
-- Depois de confirmar
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array['D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'F/M', 'F/M'], 3, 0, true);
  v_racha uuid := (select racha_id from public.event where id = v_e);
  v_1 uuid := pg_temp.p(v_e, 'l1');
  v_keep uuid := pg_temp.p(v_e, 'l2');
  v_new uuid;
  v_match uuid;
  v_t3 uuid;
  v_donor uuid;
  v_next uuid;
  r jsonb;
begin
  -- 3 por Time: dois completos e dois no incompleto (l7 e l8). Todos ganham posição de hoje, menos l2.
  perform public.prepare_event_sort(v_e);
  perform pg_temp.apply_(v_e, 'l1:F', 'l2:D', 'l3:F', 'l4:F', 'l5:F', 'l6:F', 'l7:D', 'l8:D');
  r := pg_temp.confirm_(v_e);
  perform pg_temp.assert_that(private.event_sort_proposal_json(v_e) -> 'today_choices' = '[]'
    and pg_temp.clear_err(v_e, v_1) = 'already_confirmed'
    and pg_temp.apply_err(v_e, pg_temp.choices(v_e, 'l1:M')) = 'already_confirmed', '(33) confirmado: sem Desfazer');

  perform public.update_member(v_racha, v_1, null, null, null, 'OUTFIELD', 'MIDFIELDER', 'DEFENDER');
  perform pg_temp.as_(pg_temp.p(v_e, 'l5'));
  perform pg_temp.assert_that(pg_temp.pl(public.get_event_sort(v_e), v_1)
      @> '{"today_position": "FORWARD", "today_layer": "FORWARD", "primary_position": "DEFENDER"}'
    and pg_temp.att(v_e, v_1) @> '{"today_position": "FORWARD", "today_layer": "FORWARD", "primary_position": "DEFENDER"}'
    and pg_temp.att(v_e, v_keep) @> '{"today_position": null, "primary_position": "DEFENDER"}',
    '(28) Jogador vê a posição de hoje, e editar o Membro não a muda');
  perform pg_temp.as_(pg_temp.p(v_e, 'owner'));

  -- troca
  v_t3 := pg_temp.inc_team(v_e);
  r := public.swap_event_sort_players_confirmed(v_e, v_1,
    (select team_id from public.event_sort_team_player where event_id = v_e and person_id = v_1 and left_at is null),
    pg_temp.p(v_e, 'l7'), v_t3);
  perform pg_temp.assert_that(pg_temp.pl(r, v_1) ->> 'today_layer' = 'FORWARD'
    and pg_temp.pl(r, pg_temp.p(v_e, 'l7')) ->> 'today_layer' = 'DEFENDER', '(35) troca mantém');

  -- Saída e Volta
  perform public.leave_event_sort(v_e, v_1);
  perform pg_temp.assert_that(pg_temp.att(v_e, v_1) ->> 'today_layer' = 'FORWARD', '(35) quem saiu continua com ela na Presença');
  r := public.return_event_sort_player(v_e, v_1);
  perform pg_temp.assert_that(pg_temp.pl(r, v_1) ->> 'today_layer' = 'FORWARD', '(35) a Volta mantém');

  -- Partida: o Reforço vem do Time da fila com a posição de hoje
  r := public.start_event_match(v_e);
  v_match := (select id from public.event_match where event_id = v_e and status = 'open');
  perform pg_temp.assert_that(exists (
    select 1 from jsonb_array_elements(public.get_event_match(v_e) -> 'reinforcement_donors') d, jsonb_array_elements(d -> 'outfield') o
    where o #>> '{person,person_id}' = v_1::text and o ->> 'primary_position' = 'FORWARD'), '(35) o Reforço mostra a posição de hoje');
  v_donor := (select person_id from public.event_sort_team_player p join public.event_sort_team t on t.id = p.team_id
    where p.event_id = v_e and p.left_at is null and t.queue_order = 1 and p.person_id <> v_keep limit 1);
  perform public.reinforce_event_match(v_match, v_donor, null, v_t3, v_1);
  perform pg_temp.assert_that(pg_temp.pl(public.get_event_sort(v_e), v_1) ->> 'today_layer' = 'FORWARD', '(35) o Reforço mantém');
  perform public.finish_event_match(v_match);

  -- Bolinhas: o Time com vaga recebe quem está em outro
  perform public.leave_event_sort(v_e, v_keep);
  select t.id into v_t3 from public.event_sort_team t where t.event_id = v_e and t.queue_order is not null
    and (select count(*) from public.event_sort_team_player p where p.team_id = t.id and p.left_at is null) = 3
  order by t.queue_order limit 1;
  select t.id into v_new from public.event_sort_team t where t.event_id = v_e and t.queue_order is not null
    and (select count(*) from public.event_sort_team_player p where p.team_id = t.id and p.left_at is null) = 2
  order by t.queue_order limit 1;
  select p.person_id into v_next from public.event_sort_team_player p
  where p.team_id = v_t3 and p.left_at is null and p.today_position is not null limit 1;
  r := public.draw_event_bolinhas(v_e, v_t3, v_new, array[v_next]);
  perform pg_temp.assert_that(exists (
    select 1 from public.event_sort_team_player p where p.team_id = v_new and p.person_id = v_next and p.left_at is null
      and p.today_position is not distinct from (select o.today_position from public.event_sort_team_player o
        where o.team_id = v_t3 and o.person_id = v_next order by o.entered_at desc limit 1)
      and p.today_position is not null), '(35) Bolinhas mantêm');

  -- Inclusão: vem com o cadastro
  v_next := pg_temp.new_person('Novo Incluso');
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, secondary_position, stars)
  values (v_racha, v_next, 'PLAYER', 'OUTFIELD', 'DEFENDER', 'FORWARD', 3);
  r := public.include_event_sort_member(v_e, v_next);
  perform pg_temp.assert_that(pg_temp.pl(r, v_next) @> '{"today_position": null, "today_layer": null, "primary_layer": "DEFENDER"}',
    '(35) Inclusão vem com a posição do cadastro');

  -- (29) o Evento seguinte
  insert into public.event (racha_id, starts_on, starts_at, place, status, spot_limit, reminder_lead_hours, outfield_per_team,
    game_mode, max_consecutive_wins, tie_rule, tie_return_order, consider_position, match_duration_min, conductor_id)
  select racha_id, starts_on + 7, starts_at, place, 'upcoming', spot_limit, reminder_lead_hours, outfield_per_team,
    game_mode, max_consecutive_wins, tie_rule, tie_return_order, true, match_duration_min, conductor_id
  from public.event where id = v_e returning id into v_next;
  insert into public.event_attendance (event_id, profile_id, status, did_attend)
  select v_next, w.id, 'confirmed', true from pg_temp.who w where w.event_id = v_e and w.tag like 'l%';
  r := public.prepare_event_sort(v_next);
  perform pg_temp.assert_that(r -> 'today_choices' = '[]' and not exists (
    select 1 from public.event_attendance where event_id = v_next and today_position is not null), '(29) o Evento seguinte usa o cadastro');
  raise notice 'PASS: depois de confirmar (28, 29, 33, 35)';
end $$;

-- ============================================================
-- Avulso
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array['D/M', 'D/M', 'D/M', 'D/M', 'M/D', 'M/D', 'M/D', 'M/D'], 5, 0, false, array['F/M', 'F/M']);
  v_g uuid := pg_temp.p(v_e, 'g1');
  r jsonb;
begin
  perform public.prepare_event_sort(v_e);
  r := pg_temp.apply_(v_e, 'g1:D');
  perform pg_temp.assert_that(pg_temp.pl(r, v_g) ->> 'today_layer' = 'DEFENDER' and pg_temp.choices_of(r) = array[v_g::text]
    and (select primary_position from public.event_guest where id = v_g) = 'FORWARD', '(32) aplicar em Avulso');
  perform pg_temp.assert_that(pg_temp.att(v_e, v_g) @> '{"today_position": null, "today_layer": null}',
    '(46) Avulso: Presença sem posição de hoje antes de confirmar');
  r := public.clear_event_today_position(v_e, v_g);
  perform pg_temp.assert_that(r ->> 'state' = 'ready' and r -> 'today_choices' = '[]' and pg_temp.choice(v_e, v_g) = '', '(32) desfazer');
  perform pg_temp.apply_(v_e, 'g1:D', 'g2:M');
  perform public.remove_guest(pg_temp.p(v_e, 'g2'));
  r := public.get_event_sort_proposal(v_e);
  perform pg_temp.assert_that(r ->> 'state' = 'stale' and pg_temp.choices_of(r) = array[v_g::text], '(32) removido: a escolha some');
  perform public.prepare_event_sort(v_e);
  perform pg_temp.confirm_(v_e);
  perform pg_temp.as_(pg_temp.p(v_e, 'l1'));
  perform pg_temp.assert_that(pg_temp.att(v_e, v_g) @> '{"today_position": "DEFENDER", "today_layer": "DEFENDER", "primary_position": "FORWARD"}',
    '(28, 32) confirmado, todos veem na Presença');
  perform pg_temp.as_(pg_temp.p(v_e, 'owner'));
  perform public.leave_event_sort(v_e, null, v_g);
  r := public.return_event_sort_player(v_e, null, v_g);
  perform pg_temp.assert_that(pg_temp.pl(r, v_g) ->> 'today_layer' = 'DEFENDER', '(32, 35) a Volta do Avulso mantém');
  raise notice 'PASS: Avulso (28, 32, 35)';
end $$;

-- ============================================================
-- Publicação e restrições
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx(array_fill('D/M'::text, array[9]), p_guests => array['D/M']);
  v_done uuid := pg_temp.fx(array_fill('D/M'::text, array[10]));
  v_before jsonb;
  v_t text;
begin
  perform pg_temp.as_(pg_temp.p(v_e, 'owner'));
  perform public.prepare_event_sort(v_e);
  perform pg_temp.as_(pg_temp.p(v_done, 'owner'));
  perform public.prepare_event_sort(v_done);
  perform pg_temp.confirm_(v_done);
  v_before := pg_temp.state(v_done);
  -- a mesma instrução da migration
  update public.event_sort set signature = '' where status = 'draft';
  perform pg_temp.assert_that(pg_temp.state(v_done) = v_before, '(publicação) Sorteio confirmado continua igual');
  perform pg_temp.as_(pg_temp.p(v_e, 'owner'));
  perform pg_temp.assert_that(public.get_event_sort_proposal(v_e) ->> 'state' = 'stale'
    and public.prepare_event_sort(v_e) ->> 'state' = 'ready', '(publicação) rascunho aberto fica desatualizado até sortear de novo');

  foreach v_t in array array['event_attendance', 'event_guest', 'event_sort_team_player'] loop
    perform pg_temp.assert_that(
      pg_temp.err(format('update public.%I set today_position = ''ANY'' where event_id = %L', v_t, v_e)) like '%today_position%'
      and pg_temp.err(format('update public.%I set today_position_detail = ''CENTER_BACK'' where event_id = %L', v_t, v_e)) like '%today_position%'
      and pg_temp.err(format('update public.%I set today_position = ''FORWARD'', today_position_detail = ''CENTER_BACK'' where event_id = %L', v_t, v_e))
        like '%today_position%', 'restrição em ' || v_t);
  end loop;
  raise notice 'PASS: publicação e restrições';
end $$;

rollback;
