-- O app só relê a Partida quando o seq do aviso sobe. Quem muda o retrato da Partida precisa subir.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/event_swap_seq.sql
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

create function pg_temp.next(p_event uuid) returns text
language sql as $$
  select string_agg('T' || (x ->> 'team_number') || ':' || coalesce(
    (select g.label from pg_temp.gk g where g.event_id = p_event
       and g.person_id = (x #>> '{goalkeeper,person_id}')::uuid), '-'), ' ' order by o)
  from (select public.get_event_match(p_event) -> 'next_match' as n) m
  cross join lateral (values (1, m.n -> 'home'), (2, m.n -> 'away')) as s(o, x)
$$;

create function pg_temp.team(p_event uuid, p_number integer) returns uuid
language sql as $$ select id from public.event_sort_team where event_id = p_event and team_number = p_number $$;

create function pg_temp.one(p_event uuid, p_number integer) returns uuid
language sql as $$
  select p.person_id from public.event_sort_team_player p
  where p.team_id = pg_temp.team(p_event, p_number) and p.left_at is null limit 1
$$;

-- Roda p_sql e confere se o retrato mudou, se o seq subiu e se o aviso levou o seq do retrato
create function pg_temp.check_(p_event uuid, p_sql text, p_changes boolean, p_msg text) returns void
language plpgsql as $$
declare
  v_before jsonb := public.get_event_match(p_event);
  v_after jsonb;
  v_sent bigint;
begin
  delete from realtime.messages where topic = 'event:' || p_event;
  execute p_sql;
  v_after := public.get_event_match(p_event);
  perform pg_temp.assert_that(
    ((v_before - 'seq' - 'server_now') is distinct from (v_after - 'seq' - 'server_now')) = p_changes,
    p_msg || ': mudança do retrato diferente do esperado');
  perform pg_temp.assert_that(
    ((v_after ->> 'seq')::bigint > (v_before ->> 'seq')::bigint) = p_changes,
    format('%s: seq %s -> %s', p_msg, v_before ->> 'seq', v_after ->> 'seq'));
  select max((m.payload ->> 'seq')::bigint) into v_sent
  from realtime.messages m where m.topic = 'event:' || p_event and m.event = 'match_changed';
  perform pg_temp.assert_that(v_sent = (v_after ->> 'seq')::bigint,
    format('%s: aviso com seq %s, retrato com %s', p_msg, v_sent, v_after ->> 'seq'));
end $$;

do $$
declare
  v_e uuid := pg_temp.fx('sq-gol', 4, 3);
begin
  perform pg_temp.check_(v_e, format('select public.swap_event_sort_goalkeepers_confirmed(%L, %L, %L)',
    v_e, pg_temp.g(v_e, 'G1'), pg_temp.g(v_e, 'G3')), true, 'goleiros, antes da 1ª');
  perform pg_temp.assert_that(pg_temp.next(v_e) = 'T1:G3 T2:G2', 'próximo confronto com o goleiro novo');

  perform public.start_event_match(v_e);
  perform public.add_event_match_goal(m.id, 'gol', m.home_team_id, pg_temp.one(v_e, 1), null, false),
    public.finish_event_match(m.id)
  from public.event_match m where m.event_id = v_e and m.status = 'open';
  perform pg_temp.check_(v_e, format('select public.swap_event_sort_goalkeepers_confirmed(%L, %L, %L)',
    v_e, pg_temp.g(v_e, 'G1'), pg_temp.g(v_e, 'G3')), true, 'goleiros, entre Partidas');
  raise notice 'PASS: troca de goleiros sobe o seq';
end $$;

do $$
declare
  v_e uuid := pg_temp.fx('sq-bol', 4, 0);
begin
  perform private.event_sort_close_player(v_e, pg_temp.one(v_e, 1), null);
  perform pg_temp.check_(v_e, format('select public.draw_event_bolinhas(%L, %L, %L)',
    v_e, pg_temp.team(v_e, 4), pg_temp.team(v_e, 1)), true, 'Bolinhas que completam o Time');
  raise notice 'PASS: Bolinhas sobem o seq';
end $$;

-- Troca um por um: nenhum Time muda de tamanho, e o retrato não traz o elenco de quem não joga
do $$
declare
  v_e uuid := pg_temp.fx('sq-jog', 4, 3);
begin
  perform private.event_sort_close_player(v_e, pg_temp.one(v_e, 4), null);
  perform pg_temp.check_(v_e, format('select public.swap_event_sort_players_confirmed(%L, %L, %L, %L, %L)',
    v_e, pg_temp.one(v_e, 1), pg_temp.team(v_e, 1), pg_temp.one(v_e, 4), pg_temp.team(v_e, 4)),
    false, 'jogadores');
  raise notice 'PASS: troca de jogadores não muda o retrato';
end $$;

rollback;
