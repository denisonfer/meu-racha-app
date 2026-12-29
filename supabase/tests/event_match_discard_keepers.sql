-- Descartar a Partida quando os Times ou os goleiros mudaram durante ela (regra 8.3): o recálculo vale
-- também aqui, senão a próxima Partida não encerra (invalid_goalkeepers). Sem mudança, volta tudo igual.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/event_match_discard_keepers.sql
begin;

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

create function pg_temp.eq(p_got text, p_expected text, p_msg text) returns void
language plpgsql as $$
begin
  perform pg_temp.assert_that(p_got is not distinct from p_expected,
    format('%s: esperado "%s", veio "%s"', p_msg, p_expected, p_got));
end $$;

create function pg_temp.discard(p_event uuid) returns void
language sql as $$
  select public.discard_event_match(m.id) from public.event_match m
  where m.event_id = p_event and m.status = 'open'
$$;

-- Descarta, confere goleiros e tela, e prova que a próxima Partida inicia e encerra
create function pg_temp.discard_and_play(
  p_event uuid, p_state text, p_next text, p_after text, p_msg text
) returns void
language plpgsql as $$
begin
  perform pg_temp.discard(p_event);
  perform pg_temp.is_(p_event, p_state, p_msg || ', descartada');
  perform pg_temp.eq(pg_temp.next(p_event), p_next, p_msg || ', próximo confronto');
  perform public.start_event_match(p_event);
  perform pg_temp.finish(p_event, 'home', p_after, p_msg || ', encerrada');
end $$;

create function pg_temp.set_order(p_event uuid, p_numbers integer[]) returns void
language sql as $$
  select public.set_event_queue_order(p_event,
    (select array_agg(t.id order by t.queue_order) from public.event_sort_team t
     where t.event_id = p_event and t.queue_order is not null),
    (select array_agg(pg_temp.team(p_event, u.n) order by u.o) from unnest(p_numbers) with ordinality as u(n, o)))
$$;

-- ============================================================
-- 1. Time novo: um goleiro por Time vira rodízio, ou a sobra assume
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('dk-novo', 3, 3);
begin
  perform public.start_event_match(v_e);
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.discard_and_play(v_e, '| G1 G2 G3', 'T1:G1 T2:G2', 'T1:G1 T3:G3 | G2', 'Time novo');

  v_e := pg_temp.fx('dk-novo-ordem', 3, 3);
  perform pg_temp.set_order(v_e, array[3, 2, 1]);
  perform public.start_event_match(v_e);
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.discard_and_play(v_e, 'T3:G3 T2:G2 | G1', 'T3:G3 T2:G2', 'T3:G3 T1:G1 | G2',
    'Time novo depois de ordem salva');

  v_e := pg_temp.fx('dk-sobra', 3, 4);
  perform public.start_event_match(v_e);
  perform pg_temp.arrive(v_e, 'OUTFIELD');
  perform pg_temp.discard_and_play(v_e, 'T1:G1 T2:G2 T3:G3 T4:G4 |', 'T1:G1 T2:G2',
    'T1:G1 T3:G3 T4:G4 T2:G2 |', 'a sobra assume o Time novo');
  raise notice 'PASS: Time novo';
end $$;

-- ============================================================
-- 2. Time que esvaziou: esperando ou em campo
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('dk-vazio', 4, 3);
begin
  perform public.start_event_match(v_e);
  perform pg_temp.leave_team(v_e, 4, 3);
  perform pg_temp.discard_and_play(v_e, 'T1:G1 T2:G2 T3:G3 |', 'T1:G1 T2:G2',
    'T1:G1 T3:G3 T2:G2 |', 'Time que esperava esvaziou');

  v_e := pg_temp.fx('dk-vazio-campo', 3, 3);
  perform public.start_event_match(v_e);
  perform pg_temp.leave_team(v_e, 1, 3);
  perform pg_temp.discard_and_play(v_e, 'T2:G2 T3:G3 | G1', 'T2:G2 T3:G3',
    'T2:G2 T3:G3 | G1', 'Time em campo esvaziou');
  raise notice 'PASS: Time que esvaziou';
end $$;

-- ============================================================
-- 3. Goleiro que saiu ou chegou
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('dk-saiu', 4, 3);
begin
  perform public.start_event_match(v_e);
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G2'), null);
  perform pg_temp.discard_and_play(v_e, '| G1 G3', 'T1:G1 T2:G3', 'T1:G1 T3:G3 |', 'goleiro em campo saiu');

  v_e := pg_temp.fx('dk-saiu-time', 3, 3);
  perform public.start_event_match(v_e);
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G2'), null);
  perform pg_temp.discard_and_play(v_e, '| G1 G3', 'T1:G1 T2:G3', 'T1:G1 T3:G3 |',
    'com um por Time, goleiro saiu');

  v_e := pg_temp.fx('dk-chegou', 4, 3);
  perform public.start_event_match(v_e);
  perform pg_temp.arrive(v_e, 'GOALKEEPER', 'G4');
  perform pg_temp.discard_and_play(v_e, 'T1:G1 T2:G2 T3:G3 T4:G4 |', 'T1:G1 T2:G2',
    'T1:G1 T3:G3 T4:G4 T2:G2 |', 'goleiro chegou e alcançou os Times');
  raise notice 'PASS: goleiro saiu ou chegou';
end $$;

-- ============================================================
-- 4. Sem mudança de Times nem de goleiros: Times, fila, goleiros e sequência iguais aos de antes
-- ============================================================
create function pg_temp.same_after_discard(p_event uuid, p_msg text, p_during text default null) returns void
language plpgsql as $$
declare
  v_before jsonb := private.event_match_queue_before_json(p_event);
begin
  perform public.start_event_match(p_event);
  if p_during is not null then
    execute p_during using p_event;
  end if;
  perform pg_temp.discard(p_event);
  perform pg_temp.assert_that(private.event_match_queue_before_json(p_event) = v_before,
    format('%s: antes %s, depois %s', p_msg, v_before, private.event_match_queue_before_json(p_event)));
end $$;

do $$
declare
  v_e uuid := pg_temp.fx('dk-igual', 4, 3);
begin
  perform pg_temp.same_after_discard(v_e, 'rodízio, 1ª Partida');
  perform public.start_event_match(v_e);
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G3 | G2', 'rodízio, 1ª encerrada');
  -- goleiro com Time gravado e sem ordem salva: o recálculo aqui o devolveria à fila do gol
  perform pg_temp.same_after_discard(v_e, 'rodízio, entre Partidas');
  perform pg_temp.same_after_discard(v_e, 'troca de goleiro na Partida', $q$
    select public.swap_event_match_goalkeeper(m.id, m.home_team_id, pg_temp.g($1, 'G2'))
    from public.event_match m where m.event_id = $1 and m.status = 'open' $q$);
  perform pg_temp.same_after_discard(v_e, 'saiu jogador e o Time continua',
    'select pg_temp.leave_team($1, 4, 1)');
  perform pg_temp.set_order(v_e, array[4, 1, 2, 3]);
  perform pg_temp.same_after_discard(v_e, 'rodízio, ordem salva');

  v_e := pg_temp.fx('dk-igual-time', 3, 4);
  perform pg_temp.same_after_discard(v_e, 'um por Time');
  perform pg_temp.set_order(v_e, array[3, 1, 2]);
  perform pg_temp.same_after_discard(v_e, 'um por Time, ordem salva');

  v_e := pg_temp.fx('dk-igual-um', 4, 1);
  perform pg_temp.set_order(v_e, array[2, 1, 3, 4]);
  perform pg_temp.same_after_discard(v_e, 'um goleiro só, ordem salva');
  raise notice 'PASS: sem mudança, tudo igual';
end $$;

rollback;
