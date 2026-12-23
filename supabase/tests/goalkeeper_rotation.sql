-- Goleiros no rodízio (regra 8.3, ADR 0032) ao longo de várias Partidas: quem sai vai para o fim da
-- fila do gol e o Time que entra recebe o primeiro dela.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/goalkeeper_rotation.sql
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
  values ('Prova Rodizio ' || p_tag, translate(upper(substr(md5('rod' || p_tag), 1, 6)), '01', 'ZY'), 'Quadra Rodizio', 50, 3)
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

-- ============================================================
-- 1. 3 goleiros para 4 Times: vitória de cada lado e empate
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('r43', 4, 3);
begin
  perform pg_temp.is_(v_e, '| G1 G2 G3', 'depois do Sorteio');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', '1ª Partida');
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G3 | G2', 'vitória do primeiro lado');
  perform pg_temp.start(v_e, 'T1:G1 T3:G3 | G2', '2ª Partida');
  perform pg_temp.finish(v_e, 'away', 'T3:G3 T4:G2 | G1', 'vitória do segundo lado');
  perform pg_temp.start(v_e, 'T3:G3 T4:G2 | G1', '3ª Partida');
  perform pg_temp.finish(v_e, 'draw', 'T2:G1 T1:G3 | G2', 'empate: saem os dois');
  perform pg_temp.start(v_e, 'T2:G1 T1:G3 | G2', '4ª Partida');
  perform pg_temp.finish(v_e, 'home', 'T2:G1 T3:G2 | G3', 'vitória depois do empate');
  -- recálculo entre Partidas (chegada ou Saída) não troca quem ia para cada gol
  perform private.event_sort_rebalance_goalkeepers(v_e);
  perform pg_temp.start(v_e, 'T2:G1 T3:G2 | G3', '5ª Partida, depois de um recálculo');
  raise notice 'PASS: 3 goleiros, 4 Times';
end $$;

-- ============================================================
-- 2. 2 goleiros: quem sai volta na hora
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('r32', 3, 2);
begin
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', '2 para 3, 1ª');
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G2 |', '2 para 3, vitória do primeiro lado');
  perform pg_temp.start(v_e, 'T1:G1 T3:G2 |', '2 para 3, 2ª');
  perform pg_temp.finish(v_e, 'away', 'T3:G2 T2:G1 |', '2 para 3, vitória do segundo lado');
  perform pg_temp.start(v_e, 'T3:G2 T2:G1 |', '2 para 3, 3ª');
  perform pg_temp.finish(v_e, 'draw', 'T1:G1 T2:G2 |', '2 para 3, empate');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', '2 para 3, 4ª');

  v_e := pg_temp.fx('r42', 4, 2);
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', '2 para 4, 1ª');
  perform pg_temp.finish(v_e, 'draw', 'T3:G1 T4:G2 |', '2 para 4, empate');
  perform pg_temp.start(v_e, 'T3:G1 T4:G2 |', '2 para 4, 2ª');
  perform pg_temp.finish(v_e, 'away', 'T4:G2 T1:G1 |', '2 para 4, vitória do segundo lado');
  perform pg_temp.start(v_e, 'T4:G2 T1:G1 |', '2 para 4, 3ª');
  raise notice 'PASS: 2 goleiros';
end $$;

-- ============================================================
-- 3. Desafiante, revanche, limite de vitórias e Rotação
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('desafiante', 4, 3, 'WINNER_STAYS', 'CHALLENGER_WINS');
begin
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', 'desafiante, 1ª');
  perform pg_temp.finish(v_e, 'draw', 'T3:G3 T4:G1 | G2', 'empate sem desafiante: saem os dois');
  perform pg_temp.start(v_e, 'T3:G3 T4:G1 | G2', 'desafiante, 2ª');
  perform pg_temp.finish(v_e, 'home', 'T3:G3 T1:G2 | G1', 'T1 entra como desafiante');
  perform pg_temp.start(v_e, 'T3:G3 T1:G2 | G1', 'desafiante, 3ª');
  perform pg_temp.finish(v_e, 'draw', 'T1:G2 T2:G1 | G3', 'empate: o desafiante fica');
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 | G3', 'desafiante, 4ª');

  v_e := pg_temp.fx('revanche', 4, 3, 'WINNER_STAYS', 'BOTH_STAY');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', 'revanche, 1ª');
  perform pg_temp.finish(v_e, 'draw', 'T1:G1 T2:G2 | G3', 'empate: ficam os dois');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', 'revanche');
  perform pg_temp.finish(v_e, 'draw', 'T3:G3 T4:G1 | G2', 'revanche empatada: saem os dois');
  perform pg_temp.start(v_e, 'T3:G3 T4:G1 | G2', 'depois da revanche');

  v_e := pg_temp.fx('maximo', 4, 3, 'MAX_WINS');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', 'limite, 1ª');
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G3 | G2', 'limite, uma vitória');
  perform pg_temp.start(v_e, 'T1:G1 T3:G3 | G2', 'limite, 2ª');
  perform pg_temp.finish(v_e, 'home', 'T4:G2 T2:G1 | G3', 'limite atingido: vencedor sai antes do perdedor');
  perform pg_temp.start(v_e, 'T4:G2 T2:G1 | G3', 'limite, 3ª');

  v_e := pg_temp.fx('rotacao', 4, 3, 'ROTATION');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', 'Rotação, 1ª');
  perform pg_temp.finish(v_e, 'away', 'T3:G3 T4:G1 | G2', 'Rotação: saem os dois');
  perform pg_temp.start(v_e, 'T3:G3 T4:G1 | G2', 'Rotação, 2ª');
  raise notice 'PASS: desafiante, revanche, limite e Rotação';
end $$;

-- ============================================================
-- 4. Goleiros informados à mão: quem perde o gol vai para o fim da fila
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('mao', 4, 3);
begin
  perform pg_temp.start(v_e, 'T1:G3 T2:G2 | G1', 'à mão no primeiro lado, 1ª', 'G3');
  perform pg_temp.finish(v_e, 'home', 'T1:G3 T3:G1 | G2', 'à mão, vitória');
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.start_event_match(%L, %L)', v_e, pg_temp.g(v_e, 'G1'))) = 'invalid_goalkeeper',
    'goleiro que já está com o outro lado é recusado');
  perform pg_temp.start(v_e, 'T1:G3 T3:G2 | G1', 'à mão no segundo lado, 2ª', null, 'G2');
  perform pg_temp.finish(v_e, 'away', 'T3:G2 T4:G1 | G3', 'à mão, 2ª encerrada');
  perform pg_temp.start(v_e, 'T3:G2 T4:G1 | G3', 'à mão, confirmando os mesmos', 'G2', 'G1');

  v_e := pg_temp.fx('mao-fora', 4, 3);
  perform pg_temp.start(v_e, 'T1:G1 T2:G3 | G2', 'à mão só no segundo lado, 1ª', null, 'G3');
  v_e := pg_temp.fx('mao-dois', 4, 3);
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 | G3', 'à mão, os dois lados trocados', 'G2', 'G1');
  v_e := pg_temp.fx('mao-2gk', 3, 2);
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 |', '2 goleiros, o segundo no primeiro lado', 'G2');
  -- G4 só esperava: escolher G3 e G2 não pode mandá-lo para trás de G1, que perdeu o gol
  v_e := pg_temp.fx('mao-4gk', 5, 4);
  perform pg_temp.start(v_e, 'T1:G3 T2:G2 | G4 G1', '4 goleiros, os dois lados à mão', 'G3', 'G2');
  raise notice 'PASS: goleiros informados à mão';
end $$;

-- O escolhido era o previsto para o outro lado: os dois previstos trocam de lado e quem só
-- esperava continua onde estava (decisão do dono, 22/12/2026)
do $$
declare
  v_e uuid := pg_temp.fx('lado', 4, 3);
  v_new uuid;
  v_m uuid;
begin
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 | G3', 'G2 no Time 1', 'G2');
  perform pg_temp.finish(v_e, 'home', 'T1:G2 T3:G3 | G1', 'G2 no Time 1, encerrada');
  perform pg_temp.start(v_e, 'T1:G2 T3:G3 | G1', 'G2 no Time 1, 2ª');

  v_e := pg_temp.fx('lado-sim', 4, 3);
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 | G3', 'G1 no Time 2', null, 'G1');
  perform pg_temp.finish(v_e, 'away', 'T2:G1 T3:G3 | G2', 'G1 no Time 2, encerrada');
  perform pg_temp.start(v_e, 'T2:G1 T3:G3 | G2', 'G1 no Time 2, 2ª');

  v_e := pg_temp.fx('lado-2gk', 3, 2);
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 |', '2 goleiros, G1 no Time 2', null, 'G1');
  perform pg_temp.finish(v_e, 'home', 'T1:G2 T3:G1 |', '2 goleiros, encerrada');
  perform pg_temp.start(v_e, 'T1:G2 T3:G1 |', '2 goleiros, 2ª');

  -- a ordem de quem espera não anda
  v_e := pg_temp.fx('lado-4gk', 5, 4);
  perform pg_temp.start(v_e, 'T1:G2 T2:G1 | G3 G4', '4 goleiros, G2 no Time 1', 'G2');

  -- os dois lados informados: vale o que o Condutor disse nos dois
  v_e := pg_temp.fx('lado-dois', 4, 3);
  perform pg_temp.start(v_e, 'T1:G2 T2:G3 | G1', 'G2 no Time 1 e G3 no Time 2', 'G2', 'G3');
  v_e := pg_temp.fx('lado-dois-sim', 4, 3);
  perform pg_temp.start(v_e, 'T1:G3 T2:G1 | G2', 'G3 no Time 1 e G1 no Time 2', 'G3', 'G1');
  v_e := pg_temp.fx('lado-mesmo', 4, 3);
  perform pg_temp.assert_that(
    pg_temp.err(format('select public.start_event_match(%1$L, %2$L, %2$L)', v_e, pg_temp.g(v_e, 'G2'))) = 'invalid_goalkeeper',
    'o mesmo goleiro nos dois lados é recusado');
  perform pg_temp.is_(v_e, '| G1 G2 G3', 'recusa não muda a fila');

  -- com a Partida rolando e os dois gols vazios, escolher um não põe ninguém no outro gol
  v_e := pg_temp.fx('lado-aberta', 4, 2);
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 |', 'gols vazios, 1ª');
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G1'), null);
  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G2'), null);
  for i in 3..4 loop
    v_new := pg_temp.person('Goleiro Atrasado', 'GOALKEEPER');
    insert into pg_temp.gk values (v_e, v_new, 'G' || i);
    perform private.event_sort_place_player(v_e, v_new, null, 'GOALKEEPER', null, false, null, null, null, null);
  end loop;
  perform pg_temp.is_(v_e, '| G3 G4', 'os que chegaram esperam');
  select m.id into v_m from public.event_match m where m.event_id = v_e and m.status = 'open';
  perform public.swap_event_match_goalkeeper(v_m, (select m.home_team_id from public.event_match m where m.id = v_m), pg_temp.g(v_e, 'G4'));
  perform pg_temp.is_(v_e, 'T1:G4 | G3', 'só o gol escolhido muda');
  raise notice 'PASS: previstos trocam de lado';
end $$;

-- ============================================================
-- 5. Troca de goleiros confirmada e Partida nova
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('troca', 4, 3);
begin
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, pg_temp.g(v_e, 'G1'), pg_temp.g(v_e, 'G3'));
  perform pg_temp.is_(v_e, '| G3 G2 G1', 'troca na fila antes da 1ª');
  perform pg_temp.start(v_e, 'T1:G3 T2:G2 | G1', 'troca, 1ª');
  perform pg_temp.finish(v_e, 'home', 'T1:G3 T3:G1 | G2', 'troca, 1ª encerrada');
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, pg_temp.g(v_e, 'G3'), pg_temp.g(v_e, 'G2'));
  perform pg_temp.start(v_e, 'T1:G2 T3:G1 | G3', 'da fila para o gol, 2ª');
  perform pg_temp.finish(v_e, 'away', 'T3:G1 T4:G3 | G2', 'troca, 2ª encerrada');
  perform public.swap_event_sort_goalkeepers_confirmed(v_e, pg_temp.g(v_e, 'G1'), pg_temp.g(v_e, 'G3'));
  perform pg_temp.start(v_e, 'T3:G3 T4:G1 | G2', 'um gol pelo outro, 3ª');
  raise notice 'PASS: troca confirmada e Partida nova';
end $$;

-- ============================================================
-- 6. Descarte restaura a fila; Saída no gol puxa o primeiro
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('descarte', 4, 3);
  v_m uuid;
begin
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', 'descarte, 1ª');
  perform public.discard_event_match((select m.id from public.event_match m where m.event_id = v_e and m.status = 'open'));
  perform pg_temp.is_(v_e, '| G1 G2 G3', 'descarte da 1ª');
  perform pg_temp.start(v_e, 'T1:G1 T2:G2 | G3', '1ª de novo');
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G3 | G2', '1ª encerrada');
  perform pg_temp.start(v_e, 'T1:G2 T3:G3 | G1', '2ª com goleiro à mão', 'G2');
  select m.id into v_m from public.event_match m where m.event_id = v_e and m.status = 'open';
  perform public.swap_event_match_goalkeeper(v_m, (select m.away_team_id from public.event_match m where m.id = v_m), pg_temp.g(v_e, 'G1'));
  perform pg_temp.is_(v_e, 'T1:G2 T3:G1 | G3', 'troca no meio da Partida');
  perform public.discard_event_match(v_m);
  perform pg_temp.is_(v_e, 'T1:G1 T3:G3 | G2', 'descarte desfaz a escolha e a troca');
  perform pg_temp.start(v_e, 'T1:G1 T3:G3 | G2', '2ª de novo');

  perform private.event_sort_close_player(v_e, pg_temp.g(v_e, 'G1'), null);
  perform pg_temp.is_(v_e, 'T1:G2 T3:G3 |', 'Saída no gol: entra o primeiro da fila');
  perform pg_temp.finish(v_e, 'away', 'T3:G3 T4:G2 |', 'com 2 goleiros, quem sai volta na hora');
  perform pg_temp.start(v_e, 'T3:G3 T4:G2 |', '3ª');
  raise notice 'PASS: descarte e Saída';
end $$;

-- ============================================================
-- 7. Goleiro por Time não muda
-- ============================================================
do $$
declare
  v_e uuid := pg_temp.fx('por-time', 3, 3);
begin
  perform pg_temp.is_(v_e, 'T1:G1 T2:G2 T3:G3 |', 'cada Time com o seu');
  perform public.start_event_match(v_e);
  perform pg_temp.finish(v_e, 'home', 'T1:G1 T3:G3 T2:G2 |', 'o goleiro sai com o Time');
  perform pg_temp.assert_that(pg_temp.next(v_e) = 'T1:G1 T3:G3', 'o Time entra com o seu');
  perform public.start_event_match(v_e);
  perform pg_temp.is_(v_e, 'T1:G1 T3:G3 T2:G2 |', '2ª com goleiro por Time');
  raise notice 'PASS: goleiro por Time';
end $$;

rollback;
