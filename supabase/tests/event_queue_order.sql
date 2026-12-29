-- Ordem da fila e confronto à mão (spec de 28/12/2026, ADR 0044). O número entre parênteses é o critério.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/event_queue_order.sql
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

-- Evento confirmado com Times completos de 3. G1, G2... são os goleiros na ordem inicial da fila
-- do gol (ou do Time, quando cada um tem o seu).
create table pg_temp.gk (event_id uuid, person_id uuid, label text);

create function pg_temp.fx(
  p_tag text, p_teams integer, p_gk integer, p_mode public.game_mode default 'WINNER_STAYS',
  p_tie public.tie_rule default 'BOTH_OUT'
) returns uuid
language plpgsql as $$
declare
  v_owner uuid := pg_temp.person('Dono Rodizio', 'OUTFIELD');
  v_racha uuid;
  v_event uuid;
  v_id uuid;
  i integer;
begin
  insert into public.racha (name, invite_code, place, spot_limit, outfield_per_team)
  values ('Prova Ordem ' || p_tag, translate(upper(substr(md5('ord' || p_tag), 1, 6)), '01', 'ZY'), 'Quadra Rodizio', 50, 3)
  returning id into v_racha;
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_racha, v_owner, 'OWNER', 'OUTFIELD', 'ANY', 3);
  insert into public.event (
    racha_id, starts_on, starts_at, place, status, spot_limit, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order,
    consider_position, match_duration_min, sort_by_arrival, conductor_id
  ) values (
    v_racha, current_date + 14, time '19:00', 'Quadra Rodizio', 'upcoming', 50, 24,
    3, p_mode, 2, p_tie, 'TEAM_ORDER', false, 10, false, v_owner
  ) returning id into v_event;
  for i in 1..p_teams * 3 + p_gk loop
    v_id := pg_temp.person('Pessoa Rodizio', case when i <= p_gk then 'GOALKEEPER' else 'OUTFIELD' end::public.plays_as);
    insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
    select v_racha, v_id, 'PLAYER', case when i <= p_gk then 'GOALKEEPER' else 'OUTFIELD' end::public.plays_as,
      case when i > p_gk then 'ANY'::public.position end, case when i > p_gk then 3 end;
    insert into public.event_attendance (event_id, profile_id, status, did_attend)
    values (v_event, v_id, 'confirmed', true);
  end loop;
  perform pg_temp.as_(v_owner);
  perform public.confirm_event_sort(v_event, (public.prepare_event_sort(v_event) ->> 'version')::integer);
  insert into pg_temp.gk
  select v_event, k.person_id, 'G' || row_number() over (order by t.team_number, k.queue_order)
  from public.event_sort_goalkeeper k left join public.event_sort_team t on t.id = k.team_id
  where k.event_id = v_event;
  return v_event;
end $$;

create function pg_temp.g(p_event uuid, p_label text) returns uuid
language sql as $$ select person_id from pg_temp.gk where event_id = p_event and label = p_label $$;

-- 'T1:G1 T3:G3 | G2': goleiro de cada Time, na ordem da fila de Times, e a fila do gol
create function pg_temp.st(p_event uuid) returns text
language sql as $$
  select concat_ws(' ',
    (select string_agg('T' || t.team_number || ':' || g.label, ' ' order by t.queue_order)
     from public.event_sort_goalkeeper k
     join public.event_sort_team t on t.id = k.team_id
     join pg_temp.gk g on g.event_id = p_event and g.person_id = k.person_id
     where k.event_id = p_event),
    '|',
    (select string_agg(g.label, ' ' order by k.queue_order)
     from public.event_sort_goalkeeper k
     join pg_temp.gk g on g.event_id = p_event and g.person_id = k.person_id
     where k.event_id = p_event and k.team_id is null))
$$;

-- os dois lados que a tela mostra antes do Iniciar
create function pg_temp.next(p_event uuid) returns text
language sql as $$
  select string_agg('T' || (x ->> 'team_number') || ':' || coalesce(
    (select g.label from pg_temp.gk g where g.event_id = p_event
       and g.person_id = (x #>> '{goalkeeper,person_id}')::uuid), '-'), ' ' order by o)
  from (select public.get_event_match(p_event) -> 'next_match' as n) m
  cross join lateral (values (1, m.n -> 'home'), (2, m.n -> 'away')) as s(o, x)
$$;

create function pg_temp.is_(p_event uuid, p_expected text, p_msg text) returns void
language plpgsql as $$
begin
  perform pg_temp.assert_that(pg_temp.st(p_event) = p_expected,
    format('%s: esperado "%s", veio "%s"', p_msg, p_expected, pg_temp.st(p_event)));
end $$;

-- Inicia e confere a tela antes, o elenco da Partida e a fila do gol depois
create function pg_temp.start(
  p_event uuid, p_expected text, p_msg text, p_home text default null, p_away text default null
) returns void
language plpgsql as $$
declare
  v_sides text := rtrim(split_part(p_expected, '|', 1));
  v_lineup text;
begin
  if p_home is null and p_away is null then
    perform pg_temp.assert_that(pg_temp.next(p_event) = v_sides,
      format('%s, tela antes do Iniciar: esperado "%s", veio "%s"', p_msg, v_sides, pg_temp.next(p_event)));
  end if;
  perform public.start_event_match(p_event, pg_temp.g(p_event, p_home), pg_temp.g(p_event, p_away));
  select string_agg('T' || t.team_number || ':' || g.label, ' ' order by t.queue_order) into v_lineup
  from public.event_match m
  join public.event_match_lineup l on l.match_id = m.id and l.role = 'GOALKEEPER'
  join public.event_sort_team t on t.id = l.team_id
  join pg_temp.gk g on g.event_id = p_event and g.person_id = l.person_id
  where m.event_id = p_event and m.status = 'open';
  perform pg_temp.assert_that(v_lineup = v_sides,
    format('%s, elenco: esperado "%s", veio "%s"', p_msg, v_sides, v_lineup));
  perform pg_temp.is_(p_event, p_expected, p_msg || ', Partida aberta');
end $$;

-- Encerra com vitória de 'home', de 'away' ou empate
create function pg_temp.finish(p_event uuid, p_result text, p_expected text, p_msg text) returns void
language plpgsql as $$
declare
  v_match public.event_match;
  v_team uuid;
begin
  select * into v_match from public.event_match m where m.event_id = p_event and m.status = 'open';
  if p_result <> 'draw' then
    v_team := case p_result when 'home' then v_match.home_team_id else v_match.away_team_id end;
    perform public.add_event_match_goal(v_match.id, 'gol-' || v_match.number, v_team,
      (select p.person_id from public.event_sort_team_player p where p.team_id = v_team and p.left_at is null limit 1),
      null, false);
  end if;
  perform public.finish_event_match(v_match.id);
  perform pg_temp.is_(p_event, p_expected, p_msg);
end $$;

create function pg_temp.eq(p_got text, p_expected text, p_msg text) returns void
language plpgsql as $$
begin
  perform pg_temp.assert_that(p_got is not distinct from p_expected,
    format('%s: esperado "%s", veio "%s"', p_msg, p_expected, p_got));
end $$;

create function pg_temp.team(p_event uuid, p_number integer) returns uuid
language sql as $$ select id from public.event_sort_team where event_id = p_event and team_number = p_number $$;

-- fila de Times: '1 2 3 4'
create function pg_temp.q(p_event uuid) returns text
language sql as $$
  select string_agg(team_number::text, ' ' order by queue_order)
  from public.event_sort_team where event_id = p_event and queue_order is not null
$$;

create function pg_temp.ids(p_event uuid, p_numbers text) returns uuid[]
language sql as $$
  select array_agg(pg_temp.team(p_event, x::integer) order by o)
  from unnest(string_to_array(p_numbers, ' ')) with ordinality as u(x, o)
$$;

-- salva a ordem a partir da atual e confere a fila
create function pg_temp.ord(p_event uuid, p_order text, p_msg text) returns jsonb
language plpgsql as $$
declare
  v_json jsonb;
begin
  v_json := public.set_event_queue_order(p_event, pg_temp.ids(p_event, pg_temp.q(p_event)), pg_temp.ids(p_event, p_order));
  perform pg_temp.eq(pg_temp.q(p_event), p_order, p_msg || ', fila');
  perform pg_temp.assert_that((v_json ->> 'queue_edited')::boolean, p_msg || ', nota na resposta');
  return v_json;
end $$;

create function pg_temp.ord_err(p_event uuid, p_expected text, p_order text) returns text
language sql as $$
  select pg_temp.err(format('select public.set_event_queue_order(%L, %L, %L)',
    p_event, pg_temp.ids(p_event, p_expected), pg_temp.ids(p_event, p_order)))
$$;

create function pg_temp.fin(p_event uuid, p_result text, p_queue text, p_msg text) returns void
language plpgsql as $$
declare
  v_match public.event_match;
  v_team uuid;
begin
  select * into v_match from public.event_match m where m.event_id = p_event and m.status = 'open';
  if p_result <> 'draw' then
    v_team := case p_result when 'home' then v_match.home_team_id else v_match.away_team_id end;
    perform public.add_event_match_goal(v_match.id, 'gol-' || v_match.number, v_team,
      (select p.person_id from public.event_sort_team_player p where p.team_id = v_team and p.left_at is null limit 1),
      null, false);
  end if;
  perform public.finish_event_match(v_match.id);
  perform pg_temp.eq(pg_temp.q(p_event), p_queue, p_msg);
end $$;

create function pg_temp.open_match(p_event uuid) returns uuid
language sql as $$ select id from public.event_match where event_id = p_event and status = 'open' $$;

-- 'desafiante/revanche' da próxima, como a tela lê
create function pg_temp.nx(p_event uuid) returns text
language sql as $$
  select coalesce((select 'T' || t.team_number from public.event_sort_team t
      where t.id = (n ->> 'challenger_team_id')::uuid), '-') || '/' || (n ->> 'is_rematch')
  from (select public.get_event_match(p_event) -> 'next_match' as n) x
$$;

create function pg_temp.streak(p_event uuid, p_number integer) returns text
language sql as $$ select win_streak::text from public.event_sort_team where event_id = p_event and team_number = p_number $$;

create function pg_temp.arrive(p_event uuid, p_plays public.plays_as, p_label text default null) returns uuid
language plpgsql as $$
declare
  v_id uuid := pg_temp.person('Atrasado', p_plays);
begin
  if p_label is not null then
    insert into pg_temp.gk values (p_event, v_id, p_label);
  end if;
  perform private.event_sort_place_player(p_event, v_id, null, p_plays, 3::smallint, false,
    case when p_plays = 'OUTFIELD' then 'ANY'::public.position end, null, null, null);
  return v_id;
end $$;

create function pg_temp.leave_one(p_event uuid, p_number integer) returns void
language sql as $$
  select private.event_sort_close_player(p_event, (
    select p.person_id from public.event_sort_team_player p
    where p.team_id = pg_temp.team(p_event, p_number) and p.left_at is null limit 1), null)
$$;

-- ============================================================
-- 1. Ordem livre, e o app volta a calcular a partir dela (1, 2, 3, 4)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('livre', 4, 0);
begin
  perform pg_temp.ord(v_e, '4 2 3 1', '(1) o 4 no lugar do 1');
  perform pg_temp.eq(pg_temp.next(v_e), 'T4:- T2:-', '(1) próximo confronto');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '4 3 1 2', '(3) a fila segue o Modo de Jogo');
  perform pg_temp.ord(v_e, '3 1 2 4', '(2) tira o vencedor');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'away', '1 2 4 3', '(3) depois de tirar o vencedor');
  perform pg_temp.leave_one(v_e, 3);
  perform pg_temp.ord(v_e, '3 1 2 4', '(1) Time incompleto no confronto');

  v_e := pg_temp.fx('rot3', 3, 0, 'ROTATION');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '3 1 2', '(4) depois de 1x2');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '2 1 3', '(4) depois de 3x1');
  perform pg_temp.ord(v_e, '2 3 1', '(4) confronto 2x3');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '1 2 3', '(4) o 1 volta depois de esperar');
  raise notice 'PASS (1, 2, 3, 4): ordem livre';
end $$;

-- ============================================================
-- 2. Rodízio: goleiros só na fila do gol, antes da 1ª Partida (5, 6)
-- ============================================================
do $$
declare
  v_e uuid;
  v_case record;
begin
  for v_case in select * from (values
    ('4 2 3 1', 'T4:G1 T2:G2'), -- entra um no primeiro lado
    ('1 4 3 2', 'T1:G1 T4:G2'), -- entra um no segundo lado
    ('4 1 2 3', 'T4:G2 T1:G1'), -- quem continua muda de lado
    ('2 4 1 3', 'T2:G2 T4:G1'),
    ('3 4 1 2', 'T3:G1 T4:G2'), -- entram dois
    ('2 1 3 4', 'T2:G2 T1:G1'), -- só trocam de lado (9)
    ('1 2 4 3', 'T1:G1 T2:G2')  -- muda só quem espera
  ) as c(new_order, sides) loop
    v_e := pg_temp.fx('fila ' || v_case.new_order, 4, 3);
    perform pg_temp.ord(v_e, v_case.new_order, '(5, 6) na fila, ' || v_case.new_order);
    perform pg_temp.eq(pg_temp.next(v_e), v_case.sides, '(5, 6) na fila, ' || v_case.new_order);
    perform pg_temp.assert_that(pg_temp.st(v_e) in ('| G1 G2 G3', '| G2 G1 G3'), '(5) G3 segue esperando');
    -- chegada e saída depois de salvar
    perform pg_temp.arrive(v_e, 'OUTFIELD');
    perform pg_temp.leave_one(v_e, 3);
    perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G4');
    perform pg_temp.eq(pg_temp.next(v_e), v_case.sides, '(5, 6) depois de chegada e saída, ' || v_case.new_order);
    perform pg_temp.start(v_e, v_case.sides || ' | G3 G4', '(5, 6) Iniciar, ' || v_case.new_order);
  end loop;

  -- a troca de lado da regra 8.3 segue valendo
  v_e := pg_temp.fx('fila-lado', 4, 3);
  perform pg_temp.ord(v_e, '4 1 2 3', '(5) troca de lado');
  perform pg_temp.start(v_e, 'T4:G1 T1:G2 | G3', '(5) G1 no primeiro lado', 'G1');
  raise notice 'PASS (5, 6): goleiros só na fila';
end $$;

-- ============================================================
-- 3. Rodízio: goleiros com Time gravado, entre Partidas (5, 6)
-- ============================================================
do $$
declare
  v_e uuid;
  v_case record;
begin
  -- depois da 1ª: fila 1 3 4 2 e T1:G1 T3:G3 | G2
  for v_case in select * from (values
    ('4 3 1 2', 'T4:G1 T3:G3'),
    ('1 2 3 4', 'T1:G1 T2:G3'),
    ('4 1 3 2', 'T4:G3 T1:G1'),
    ('3 4 1 2', 'T3:G3 T4:G1'),
    ('2 4 1 3', 'T2:G1 T4:G3'),
    ('3 1 4 2', 'T3:G3 T1:G1'),
    ('1 3 2 4', 'T1:G1 T3:G3')
  ) as c(new_order, sides) loop
    v_e := pg_temp.fx('gravado ' || v_case.new_order, 4, 3);
    perform public.start_event_match(v_e);
    perform pg_temp.fin(v_e, 'home', '1 3 4 2', 'preparo');
    perform pg_temp.ord(v_e, v_case.new_order, '(5, 6) gravado, ' || v_case.new_order);
    perform pg_temp.is_(v_e, v_case.sides || ' | G2', '(5, 6) gravado, ' || v_case.new_order);
    perform pg_temp.arrive(v_e, 'OUTFIELD');
    perform pg_temp.is_(v_e, v_case.sides || ' | G2', '(5, 6) gravado, depois de chegada, ' || v_case.new_order);
    perform pg_temp.start(v_e, v_case.sides || ' | G2', '(5, 6) gravado, Iniciar, ' || v_case.new_order);
  end loop;

  -- entre Partidas, o goleiro do outro lado continua recusado (21)
  v_e := pg_temp.fx('gravado-lado', 4, 3);
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '1 3 4 2', 'preparo');
  perform pg_temp.ord(v_e, '4 1 3 2', '(21) entre Partidas');
  perform pg_temp.eq(pg_temp.err(format('select public.start_event_match(%L, %L)', v_e, pg_temp.g(v_e, 'G1'))),
    'invalid_goalkeeper', '(21) entre Partidas, o do outro lado');

  -- um lado gravado e o outro só na fila: o goleiro gravado saiu do Evento
  for v_case in select * from (values
    ('4 3 1 2', 'T4:G2 T3:G3'), ('4 1 3 2', 'T4:G3 T1:G2'), ('3 4 1 2', 'T3:G3 T4:G2'),
    ('1 4 3 2', 'T1:G2 T4:G3'), ('2 4 1 3', 'T2:G2 T4:G3'), ('3 1 4 2', 'T3:G3 T1:G2')
  ) as c(new_order, sides) loop
    v_e := pg_temp.fx('misto ' || v_case.new_order, 4, 3);
    perform public.start_event_match(v_e);
    perform pg_temp.fin(v_e, 'home', '1 3 4 2', 'preparo');
    perform pg_temp.ord(v_e, '1 3 2 4', 'preparo do misto');
    perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G1'), null);
    perform pg_temp.is_(v_e, 'T3:G3 | G2', 'preparo do misto');
    perform pg_temp.ord(v_e, v_case.new_order, '(5, 6) misto, ' || v_case.new_order);
    perform pg_temp.start(v_e, v_case.sides || ' |', '(5, 6) misto, ' || v_case.new_order);
  end loop;
  raise notice 'PASS (5, 6): goleiros com Time gravado';
end $$;

-- ============================================================
-- 4. Rodízio com um goleiro só (21)
-- ============================================================
do $$
declare
  v_e uuid;
  v_case record;
begin
  for v_case in select * from (values
    ('4 2 3 1', 'T4:G1 T2:-', 'T4:G1'),
    ('1 4 3 2', 'T1:G1 T4:-', 'T1:G1'),
    ('4 1 2 3', 'T4:- T1:G1', 'T1:G1'),
    ('2 4 1 3', 'T2:- T4:G1', 'T4:G1'),
    ('3 4 1 2', 'T3:G1 T4:-', 'T3:G1'),
    ('2 1 3 4', 'T2:- T1:G1', 'T1:G1')
  ) as c(new_order, sides, bound) loop
    v_e := pg_temp.fx('um ' || v_case.new_order, 4, 1);
    perform pg_temp.ord(v_e, v_case.new_order, '(21) um goleiro, ' || v_case.new_order);
    perform pg_temp.eq(pg_temp.next(v_e), v_case.sides, '(21) um goleiro, ' || v_case.new_order);
    perform pg_temp.assert_that(jsonb_array_length(public.get_event_match(v_e) -> 'goalkeeper_queue') = 1,
      '(21) aparece na fila do gol');
    perform pg_temp.arrive(v_e, 'OUTFIELD');
    perform pg_temp.leave_one(v_e, 3);
    perform public.draw_event_bolinhas(v_e, pg_temp.team(v_e, 5), pg_temp.team(v_e, 3));
    perform pg_temp.eq(pg_temp.next(v_e), v_case.sides, '(21) depois de chegada, saída e Bolinhas, ' || v_case.new_order);
    perform public.start_event_match(v_e);
    perform pg_temp.is_(v_e, v_case.bound || ' |', '(21) Iniciar, ' || v_case.new_order);
  end loop;

  v_e := pg_temp.fx('um-outro', 4, 1);
  perform pg_temp.ord(v_e, '4 1 2 3', '(21) outro lado');
  perform pg_temp.start(v_e, 'T4:G1 |', '(21) o Condutor o põe no outro lado', 'G1');

  v_e := pg_temp.fx('um-chega', 4, 1);
  perform pg_temp.ord(v_e, '4 1 2 3', '(21) chega o segundo');
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G2');
  perform pg_temp.eq(pg_temp.next(v_e), 'T4:G2 T1:G1', '(21) cada um num lado');
  perform pg_temp.ord(v_e, '1 3 2 4', '(21) nova ordem com um gravado e um na fila');
  perform pg_temp.eq(pg_temp.next(v_e), 'T1:G1 T3:G2', '(21) nova ordem, goleiros');
  perform pg_temp.start(v_e, 'T1:G2 T3:G1 |', '(21) troca de lado', 'G2');

  -- entre Partidas, um goleiro só
  v_e := pg_temp.fx('um-entre', 4, 1);
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '1 3 4 2', 'preparo');
  perform pg_temp.ord(v_e, '3 1 4 2', '(21) entre Partidas');
  perform pg_temp.is_(v_e, 'T1:G1 |', '(21) segue no Time 1');

  -- o número de goleiros alcança o de Times depois de salvar, e deixa de alcançar
  v_e := pg_temp.fx('um-alcanca', 3, 1);
  perform pg_temp.ord(v_e, '3 1 2', '(21) alcança');
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G2');
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G3');
  perform pg_temp.is_(v_e, 'T3:G2 T1:G1 T2:G3 |', '(21) alcança: G1 fica no Time');
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G3'), null);
  perform pg_temp.is_(v_e, 'T3:G2 T1:G1 |', '(21) deixa de alcançar: ficam nos Times');
  raise notice 'PASS (21): um goleiro só';
end $$;

-- ============================================================
-- 5. Um goleiro por Time (7)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('cada', 4, 5);
begin
  perform pg_temp.ord(v_e, '4 2 3 1', '(7) um por Time');
  perform pg_temp.is_(v_e, 'T4:G4 T2:G2 T3:G3 T1:G1 | G5', '(7) o goleiro vai com o Time');
  perform pg_temp.eq(pg_temp.next(v_e), 'T4:G4 T2:G2', '(7) próximo confronto');
  -- passa a rodízio: os dois do confronto seguem nos Times
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G5'), null);
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G1'), null);
  perform pg_temp.is_(v_e, 'T4:G4 T2:G2 | G3', '(7) deixa de alcançar');

  -- o descarte devolve um goleiro por Time quando já há um Time a mais: salvar não pode falhar
  v_e := pg_temp.fx('cada-descarte', 3, 3);
  perform public.start_event_match(v_e);
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform public.discard_event_match(pg_temp.open_match(v_e));
  perform pg_temp.ord(v_e, '3 2 1 4', '(5) goleiro gravado em quem esperava');
  perform pg_temp.is_(v_e, '| G1 G2 G3', '(5) herda o de quem saiu');
  perform pg_temp.eq(pg_temp.next(v_e), 'T3:G1 T2:G2', '(5) próximo confronto');
  raise notice 'PASS (7): um goleiro por Time';
end $$;

-- ============================================================
-- 6. Sequência de vitórias (8) e trocar o 1º com o 2º (9)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('seq', 4, 3, 'MAX_WINS');
begin
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '1 3 4 2', 'preparo');
  perform pg_temp.eq(pg_temp.nx(v_e), 'T3/false', 'preparo');
  perform pg_temp.ord(v_e, '3 1 4 2', '(9) troca 1º com 2º');
  perform pg_temp.eq(pg_temp.streak(v_e, 1), '1', '(9) sequência');
  perform pg_temp.eq(pg_temp.nx(v_e), 'T3/false', '(9) desafiante');
  perform pg_temp.is_(v_e, 'T3:G3 T1:G1 | G2', '(9) goleiros');
  perform pg_temp.ord(v_e, '1 4 3 2', '(8) o vencedor continua');
  perform pg_temp.eq(pg_temp.streak(v_e, 1), '1', '(8) quem continua não perde');
  perform pg_temp.ord(v_e, '3 4 1 2', '(8) o vencedor sai');
  perform pg_temp.eq(pg_temp.streak(v_e, 1), '0', '(8) zera');
  perform pg_temp.ord(v_e, '1 3 4 2', '(8) o vencedor volta');
  perform pg_temp.eq(pg_temp.streak(v_e, 1), '0', '(8) não volta');

  v_e := pg_temp.fx('rev-lado', 4, 0, 'WINNER_STAYS', 'BOTH_STAY');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '1 2 3 4', 'preparo');
  perform pg_temp.ord(v_e, '2 1 4 3', '(9) revanche com lados trocados');
  perform pg_temp.eq(pg_temp.nx(v_e), '-/true', '(9) segue revanche');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '4 3 1 2', '(9) revanche empatada: saem os dois');
  raise notice 'PASS (8, 9): sequência e troca de lado';
end $$;

-- ============================================================
-- 7. Desafiante (10, 11) e revanche (12)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('des', 5, 0, 'WINNER_STAYS', 'CHALLENGER_WINS');
begin
  -- 1x2, vence o 1: fila 1 3 4 5 2
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '1 3 4 5 2', 'preparo');
  perform pg_temp.ord(v_e, '4 1 3 5 2', '(10) um jogou a última');
  perform pg_temp.eq(pg_temp.nx(v_e), 'T4/false', '(10) desafiante é o que não jogou');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '4 3 5 2 1', '(10) no empate fica o desafiante');
  perform pg_temp.ord(v_e, '5 2 4 3 1', '(11) nenhum jogou a última');
  perform pg_temp.eq(pg_temp.nx(v_e), '-/false', '(11) sem desafiante');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '4 3 1 2 5', '(11) no empate saem os dois');

  v_e := pg_temp.fx('des-dois', 4, 0, 'WINNER_STAYS', 'CHALLENGER_WINS');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '1 3 4 2', 'preparo');
  perform pg_temp.ord(v_e, '2 1 3 4', '(11) os dois jogaram a última');
  perform pg_temp.eq(pg_temp.nx(v_e), '-/false', '(11) os dois: sem desafiante');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '3 4 1 2', '(11) os dois: no empate saem os dois');

  v_e := pg_temp.fx('rev', 4, 0, 'WINNER_STAYS', 'BOTH_STAY');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '1 2 3 4', 'preparo');
  perform pg_temp.eq(pg_temp.nx(v_e), '-/true', 'preparo: seria revanche');
  perform pg_temp.ord(v_e, '1 3 2 4', '(12) confronto mudado');
  perform pg_temp.eq(pg_temp.nx(v_e), 'T3/false', '(12) o aviso some');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '1 3 2 4', '(12) empate: ficam os dois');
  perform pg_temp.eq(split_part(pg_temp.nx(v_e), '/', 2), 'true', '(12) e vira revanche');

  v_e := pg_temp.fx('rev-volta', 4, 0, 'WINNER_STAYS', 'BOTH_STAY');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'draw', '1 2 3 4', 'preparo');
  perform pg_temp.ord(v_e, '1 3 2 4', '(12) desfaz a revanche');
  perform pg_temp.ord(v_e, '1 2 3 4', '(12) salva o confronto original de volta');
  perform pg_temp.eq(pg_temp.nx(v_e), '-/false', '(12) a revanche não volta');
  raise notice 'PASS (10, 11, 12): desafiante e revanche';
end $$;

-- ============================================================
-- 8. Descartar volta à ordem salva (13)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('desc', 4, 3, 'MAX_WINS');
begin
  perform pg_temp.ord(v_e, '4 1 2 3', '(13) antes da 1ª');
  perform public.start_event_match(v_e, pg_temp.g(v_e, 'G3'));
  perform public.discard_event_match(pg_temp.open_match(v_e));
  perform pg_temp.eq(pg_temp.q(v_e), '4 1 2 3', '(13) ordem salva');
  perform pg_temp.eq(pg_temp.next(v_e), 'T4:G2 T1:G1', '(13) goleiros salvos');
  perform public.start_event_match(v_e);
  perform pg_temp.fin(v_e, 'home', '4 2 3 1', 'preparo');
  perform pg_temp.ord(v_e, '3 4 1 2', '(13) entre Partidas');
  perform pg_temp.is_(v_e, 'T3:G3 T4:G2 | G1', '(13) goleiros');
  perform public.start_event_match(v_e);
  perform public.discard_event_match(pg_temp.open_match(v_e));
  perform pg_temp.eq(pg_temp.q(v_e), '3 4 1 2', '(13) ordem salva entre Partidas');
  perform pg_temp.is_(v_e, 'T3:G3 T4:G2 | G1', '(13) goleiros salvos entre Partidas');
  perform pg_temp.eq(pg_temp.streak(v_e, 4), '1', '(13) sequência salva');
  raise notice 'PASS (13): descartar';
end $$;

-- ============================================================
-- 9. Quem e quando (14, 15) e fila que mudou (16)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('perm', 4, 0);
  v_other uuid := pg_temp.fx('perm-outro', 4, 0);
  v_owner uuid;
  v_admin uuid := pg_temp.person('Admin Ordem', 'OUTFIELD');
  v_player uuid;
  v_racha uuid;
begin
  select e.conductor_id, e.racha_id into v_owner, v_racha from public.event e where e.id = v_e;
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_racha, v_admin, 'ADMIN', 'OUTFIELD', 'ANY', 3);
  select m.profile_id into v_player from public.member m where m.racha_id = v_racha and m.role = 'PLAYER' limit 1;

  perform pg_temp.as_(v_admin);
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 1'), 'not_conductor', '(15) Admin que não conduz');
  perform pg_temp.as_(v_player);
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 1'), 'not_conductor', '(15) Jogador');
  perform pg_temp.as_((select e.conductor_id from public.event e where e.id = v_other));
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 1'), 'not_member', '(15) gente de fora');
  perform pg_temp.assert_that(
    not has_function_privilege('anon', 'public.set_event_queue_order(uuid, uuid[], uuid[])', 'execute')
    and has_function_privilege('authenticated', 'public.set_event_queue_order(uuid, uuid[], uuid[])', 'execute')
    and not has_function_privilege('authenticated', 'private.event_match_json(uuid)', 'execute'),
    '(15) permissões de execução');

  perform pg_temp.as_(v_owner);
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3'), 'invalid_queue', '(16) Time faltando');
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 3'), 'invalid_queue', '(16) Time repetido');
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 1 1'), 'invalid_queue', '(16) Time a mais');
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 9'), 'invalid_queue', '(16) Time nulo');
  perform pg_temp.eq(pg_temp.err(format('select public.set_event_queue_order(%L, %L, null)', v_e, pg_temp.ids(v_e, '1 2 3 4'))),
    'invalid_queue', '(16) ordem nula');
  perform pg_temp.eq(pg_temp.err(format('select public.set_event_queue_order(%L, null, %L)', v_e, pg_temp.ids(v_e, '4 2 3 1'))),
    'queue_changed', '(16) ordem esperada nula');
  perform pg_temp.eq(pg_temp.err(format('select public.set_event_queue_order(%L, %L, %L)', v_e, pg_temp.ids(v_e, '1 2 3 4'),
    pg_temp.ids(v_e, '4 2 3') || pg_temp.team(v_other, 1))), 'invalid_queue', '(16) Time de outro Evento');
  perform pg_temp.eq(pg_temp.ord_err(v_e, '2 1 3 4', '4 2 3 1'), 'queue_changed', '(16) ordem velha');

  -- Bolinhas que só muda jogadores não impede; Time novo impede
  perform pg_temp.leave_one(v_e, 1);
  perform public.draw_event_bolinhas(v_e, pg_temp.team(v_e, 4), pg_temp.team(v_e, 1));
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 1'), 'ok', '(16) Bolinhas sem mudar a ordem');
  -- resposta perdida: salvar de novo é recusado, e a ordem já é a salva
  perform pg_temp.eq(pg_temp.ord_err(v_e, '1 2 3 4', '4 2 3 1'), 'queue_changed', '(16) salvar de novo');
  perform pg_temp.eq(pg_temp.q(v_e), '4 2 3 1', '(16) a ordem já é a salva');
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.eq(pg_temp.q(v_e), '4 2 3 1 5', 'preparo: Time novo');
  perform pg_temp.eq(pg_temp.ord_err(v_e, '4 2 3 1', '1 2 3 4'), 'queue_changed', '(16) Time novo');

  perform public.start_event_match(v_e);
  perform pg_temp.eq(pg_temp.ord_err(v_e, '4 2 3 1 5', '1 2 3 4 5'), 'match_open', '(14) Partida aberta');
  perform public.discard_event_match(pg_temp.open_match(v_e));
  update public.event e set status = 'finished', ended_at = now(), ended_by = conductor_id where e.id = v_e;
  perform pg_temp.eq(pg_temp.ord_err(v_e, '4 2 3 1 5', '1 2 3 4 5'), 'event_not_active', '(14) Evento encerrado');

  perform pg_temp.as_((select e.conductor_id from public.event e where e.id = v_other));
  update public.event_sort set status = 'draft', confirmed_at = null, confirmed_by = null where event_id = v_other;
  perform pg_temp.eq(pg_temp.ord_err(v_other, '1 2 3 4', '4 2 3 1'), 'sort_not_confirmed', '(14) Times não confirmados');
  v_other := pg_temp.fx('dois', 2, 0);
  perform pg_temp.eq(pg_temp.ord_err(v_other, '1 2', '2 1'), 'not_enough_teams', '(18) com 2 Times');
  raise notice 'PASS (14, 15, 16, 18): recusas';
end $$;

-- ============================================================
-- 10. Nota, seq e Notificação (16, 17)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('nota', 4, 3, 'MAX_WINS');
  v_owner uuid;
  v_player uuid;
  v_seq bigint;
  v_json jsonb;
  v_notes bigint;
begin
  select e.conductor_id into v_owner from public.event e where e.id = v_e;
  select p.person_id into v_player from public.event_sort_team_player p where p.event_id = v_e limit 1;
  v_json := public.get_event_match(v_e);
  perform pg_temp.eq(v_json ->> 'queue_edited', 'false', '(17) sem nota no começo');
  perform pg_temp.eq(v_json ->> 'game_mode', 'MAX_WINS', '(8) modo de jogo na leitura');
  v_seq := (v_json ->> 'seq')::bigint;

  v_json := public.set_event_queue_order(v_e, pg_temp.ids(v_e, '1 2 3 4'), pg_temp.ids(v_e, '1 2 3 4'));
  perform pg_temp.eq(v_json ->> 'queue_edited', 'false', '(16) ordem igual não grava nota');
  perform pg_temp.eq(v_json ->> 'seq', v_seq::text, '(17) ordem igual não sobe o seq');

  select count(*) into v_notes from public.notification;
  v_json := pg_temp.ord(v_e, '4 2 3 1', '(17) nota');
  perform pg_temp.assert_that((v_json ->> 'seq')::bigint > v_seq, '(17) o seq sobe');
  v_seq := (v_json ->> 'seq')::bigint;
  perform pg_temp.as_(v_player);
  perform pg_temp.eq(public.get_event_match(v_e) ->> 'queue_edited', 'true', '(17) o Jogador vê');
  perform pg_temp.eq(public.get_event_match(v_e) ->> 'seq', v_seq::text, '(17) mesmo seq para todos');
  perform pg_temp.as_(v_owner);
  v_json := pg_temp.ord(v_e, '4 3 2 1', '(17) de novo');
  perform pg_temp.assert_that((v_json ->> 'seq')::bigint > v_seq, '(17) o seq sobe de novo');
  perform pg_temp.eq((select count(*) from public.notification)::text, v_notes::text, '(17) sem Notificação');

  perform pg_temp.eq(public.start_event_match(v_e) ->> 'queue_edited', 'false', '(17) some no Iniciar');
  perform pg_temp.fin(v_e, 'home', '4 2 1 3', 'preparo');
  perform pg_temp.eq(public.get_event_match(v_e) ->> 'queue_edited', 'false', '(17) não volta ao encerrar');
  perform pg_temp.ord(v_e, '1 2 4 3', '(17) entre Partidas');
  perform public.start_event_match(v_e);
  perform pg_temp.eq(public.get_event_match(v_e) ->> 'queue_edited', 'false', '(17) some na 2ª');
  raise notice 'PASS (16, 17): nota e seq';
end $$;

rollback;
