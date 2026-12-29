-- Goleiro com Time gravado no rodízio antes da 1ª Partida (critério 21 da spec de 28/12/2026, regra 8.3):
-- chegada, saída e Bolinhas não o mudam de Time, ele aparece na fila do gol e pode ir para o outro lado.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/event_queue_goalkeepers.sql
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

-- Goleiro gravado no Time, como fica depois de salvar a ordem
create function pg_temp.put(p_event uuid, p_label text, p_team integer) returns void
language plpgsql as $$
begin
  update public.event_sort set queue_edited_after_match = 0 where event_id = p_event;
  update public.event_sort_goalkeeper k
  set team_id = (select t.id from public.event_sort_team t where t.event_id = p_event and t.team_number = p_team),
    queue_order = null
  where k.event_id = p_event and k.person_id = pg_temp.g(p_event, p_label);
  perform private.event_match_compact_goalkeeper_queue(p_event);
end $$;

-- fila do gol que a tela lista: 'G1.1 G2.2' (goleiro.posição)
create function pg_temp.listed(p_event uuid) returns text
language sql as $$
  select coalesce(string_agg(g.label || '.' || (x.v ->> 'queue_order'), ' ' order by x.o), '')
  from jsonb_array_elements(public.get_event_match(p_event) -> 'goalkeeper_queue') with ordinality as x(v, o)
  join pg_temp.gk g on g.event_id = p_event and g.person_id = (x.v #>> '{person,person_id}')::uuid
$$;

create function pg_temp.eq(p_got text, p_expected text, p_msg text) returns void
language plpgsql as $$
begin
  perform pg_temp.assert_that(p_got is not distinct from p_expected,
    format('%s: esperado "%s", veio "%s"', p_msg, p_expected, p_got));
end $$;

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

create function pg_temp.team(p_event uuid, p_number integer) returns uuid
language sql as $$ select id from public.event_sort_team where event_id = p_event and team_number = p_number $$;

create function pg_temp.leave_team(p_event uuid, p_number integer, p_count integer) returns void
language plpgsql as $$
declare
  v_person uuid;
begin
  for v_person in
    select p.person_id from public.event_sort_team_player p
    where p.team_id = pg_temp.team(p_event, p_number) and p.left_at is null limit p_count
  loop
    perform private.event_sort_close_player(p_event, v_person, null);
  end loop;
end $$;

-- ============================================================
-- 1. Um goleiro só no segundo lado: nada o tira do Time (21)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('um', 4, 1);
begin
  perform pg_temp.put(v_e, 'G1', 2);
  perform pg_temp.eq(pg_temp.next(v_e), 'T1:- T2:G1', '(21) gravado no segundo lado');
  perform pg_temp.eq(pg_temp.listed(v_e), 'G1.1', '(21) aparece na fila do gol');
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.is_(v_e, 'T2:G1 |', '(21) chegada que forma Time');
  perform pg_temp.leave_team(v_e, 1, 1);
  perform pg_temp.is_(v_e, 'T2:G1 |', '(21) saída de um jogador');
  perform public.draw_event_bolinhas(v_e, pg_temp.team(v_e, 4), pg_temp.team(v_e, 1));
  perform pg_temp.is_(v_e, 'T2:G1 |', '(21) Bolinhas');
  perform pg_temp.start(v_e, 'T2:G1 |', '(21) Iniciar sem escolher', null, 'G1');

  v_e := pg_temp.fx('um-lado', 4, 1);
  perform pg_temp.put(v_e, 'G1', 2);
  perform pg_temp.start(v_e, 'T1:G1 |', '(21) para o primeiro lado', 'G1');
  v_e := pg_temp.fx('um-lado-2', 4, 1);
  perform pg_temp.put(v_e, 'G1', 1);
  perform pg_temp.start(v_e, 'T2:G1 |', '(21) para o segundo lado', null, 'G1');

  v_e := pg_temp.fx('um-dois', 4, 1);
  perform pg_temp.put(v_e, 'G1', 1);
  perform pg_temp.eq(
    pg_temp.err(format('select public.start_event_match(%1$L, %2$L, %2$L)', v_e, pg_temp.g(v_e, 'G1'))),
    'invalid_goalkeeper', '(21) o mesmo goleiro nos dois lados');
  raise notice 'PASS (21): um goleiro só';
end $$;

-- ============================================================
-- 2. Chega o segundo goleiro: cada um num lado, e a troca funciona (21)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('seg', 4, 1);
begin
  perform pg_temp.put(v_e, 'G1', 2);
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G2');
  perform pg_temp.is_(v_e, 'T2:G1 | G2', '(21) o segundo espera na fila');
  perform pg_temp.eq(pg_temp.next(v_e), 'T1:G2 T2:G1', '(21) cada um num lado');
  perform pg_temp.eq(pg_temp.listed(v_e), 'G1.1 G2.2', '(21) os dois na fila do gol');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', '(21) o gravado vai para o outro lado', 'G1');

  v_e := pg_temp.fx('seg-2', 4, 1);
  perform pg_temp.put(v_e, 'G1', 2);
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G2');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', '(21) o da fila vai para o outro lado', null, 'G2');

  v_e := pg_temp.fx('seg-3', 5, 3);
  perform pg_temp.put(v_e, 'G1', 1);
  perform pg_temp.put(v_e, 'G2', 2);
  perform pg_temp.eq(pg_temp.listed(v_e), 'G1.1 G2.2 G3.3', '(21) dois gravados e um na fila');
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G4');
  perform pg_temp.is_(v_e, 'T1:G1 T2:G2 | G3 G4', '(21) quem espera não anda');
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 | G3 G4', '(21) dois gravados trocam de lado', 'G2');

  v_e := pg_temp.fx('seg-4', 5, 3);
  perform pg_temp.put(v_e, 'G1', 1);
  perform pg_temp.put(v_e, 'G2', 2);
  perform pg_temp.start(v_e, 'T1:G3 T2:G1 | G2', '(21) um da fila e um do outro lado', 'G3', 'G1');
  raise notice 'PASS (21): segundo goleiro e troca de lado';
end $$;

-- ============================================================
-- 3. O número de goleiros alcança o de Times, ou deixa de alcançar (21)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('alcanca', 3, 1);
begin
  perform pg_temp.put(v_e, 'G1', 2);
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G2');
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G3');
  perform pg_temp.is_(v_e, 'T1:G2 T2:G1 T3:G3 |', '(21) alcança: G1 fica no Time');
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G3'), null);
  perform pg_temp.is_(v_e, 'T1:G2 T2:G1 |', '(21) deixa de alcançar: os dois ficam');
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G2'), null);
  perform pg_temp.is_(v_e, 'T2:G1 |', '(21) sai o do outro lado');
  -- o Time dele deixa a fila: volta a esperar e assume pela ordem, como hoje
  perform pg_temp.leave_team(v_e, 2, 3);
  perform pg_temp.is_(v_e, '| G1', '(21) o Time dele acabou');
  raise notice 'PASS (21): número de goleiros muda';
end $$;

-- ============================================================
-- 4. Descartada não conta; com a Partida aberta ou depois da 1ª, continua recusado (21)
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('depois', 4, 2);
  v_m uuid;
begin
  perform pg_temp.put(v_e, 'G1', 2);
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 |', '(21) 1ª');
  select m.id into v_m from public.event_match m where m.event_id = v_e and m.status = 'open';
  perform pg_temp.eq(pg_temp.listed(v_e), '', '(21) Partida aberta: só quem espera');
  perform pg_temp.eq(
    pg_temp.err(format('select public.swap_event_match_goalkeeper(%L, %L, %L)', v_m, pg_temp.team(v_e, 1), pg_temp.g(v_e, 'G1'))),
    'invalid_goalkeeper', '(21) Partida aberta: o do outro gol é recusado');
  perform public.discard_event_match(v_m);
  perform pg_temp.is_(v_e, 'T2:G1 | G2', '(21) descarte devolve o Time gravado');
  perform pg_temp.eq(pg_temp.listed(v_e), 'G1.1 G2.2', '(21) descartada não conta');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', '(21) troca depois do descarte', 'G1');
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G2 |', '(21) 1ª encerrada');
  perform pg_temp.eq(pg_temp.listed(v_e), '', '(21) entre Partidas: só quem espera');
  perform pg_temp.eq(
    pg_temp.err(format('select public.start_event_match(%L, %L)', v_e, pg_temp.g(v_e, 'G2'))),
    'invalid_goalkeeper', '(21) entre Partidas: o do outro lado é recusado');
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G3');
  perform pg_temp.is_(v_e, 'T1:G1 T3:G2 | G3', '(21) chegada entre Partidas');
  perform pg_temp.eq(
    pg_temp.err(format('select public.start_event_match(%L, %L)', v_e, pg_temp.g(v_e, 'G2'))),
    'invalid_goalkeeper', '(21) entre Partidas, depois de uma chegada');
  raise notice 'PASS (21): descartada, aberta e entre Partidas';
end $$;

-- Um goleiro por Time: a fila do gol segue só com quem sobra
do $$
declare
  v_e uuid := pg_temp.fx('cada', 3, 4);
begin
  perform pg_temp.eq(pg_temp.listed(v_e), 'G4.1', '(21) um por Time: só a sobra');
  perform pg_temp.eq(
    pg_temp.err(format('select public.start_event_match(%L, %L)', v_e, pg_temp.g(v_e, 'G2'))),
    'invalid_goalkeeper', '(21) um por Time: o do outro Time é recusado');
  raise notice 'PASS (21): um goleiro por Time';
end $$;

-- ============================================================
-- 5. Sem ordem salva, chegada e saída dão o mesmo resultado de antes desta mudança
-- ============================================================
do $$
declare
  v_e uuid;
  v_case record;
begin
  for v_case in select * from (values
    ('G1', '| G2 G3', 'T1:G2 T2:G3'), ('G2', '| G1 G3', 'T1:G1 T2:G3'), ('G3', '| G1 G2', 'T1:G1 T2:G2')
  ) as c(who, state, sides) loop
    v_e := pg_temp.fx('sem ' || v_case.who, 3, 3);
    perform private.event_sort_close_player(v_e, pg_temp.g(v_e, v_case.who), null);
    perform pg_temp.is_(v_e, v_case.state, 'sem ordem salva, sai ' || v_case.who);
    perform pg_temp.eq(pg_temp.next(v_e), v_case.sides, 'sem ordem salva, sai ' || v_case.who);
  end loop;

  v_e := pg_temp.fx('sem-time', 3, 3);
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.is_(v_e, '| G1 G2 G3', 'sem ordem salva, chegada que forma Time');

  v_e := pg_temp.fx('sem-entre', 4, 3);
  perform public.start_event_match(v_e);
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G3 | G2', 'sem ordem salva, 1ª encerrada');
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.is_(v_e, '| G1 G3 G2', 'sem ordem salva, chegada entre Partidas');
  perform pg_temp.eq(pg_temp.next(v_e), 'T1:G1 T3:G3', 'sem ordem salva, chegada entre Partidas');
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G1'), null);
  perform pg_temp.is_(v_e, '| G3 G2', 'sem ordem salva, saída entre Partidas');
  raise notice 'PASS: sem ordem salva, tudo como antes';
end $$;

rollback;
