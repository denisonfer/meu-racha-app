begin;

create function pg_temp.assert_that(p_ok boolean, p_msg text) returns void
language plpgsql as $$
begin
  if not coalesce(p_ok, false) then
    raise exception 'FAIL: %', p_msg;
  end if;
end $$;

create function pg_temp.err(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end $$;

create function pg_temp.as_(p uuid) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), true);
end $$;

create function pg_temp.mk_user(p_name text) returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, raw_user_meta_data)
  values (v_id, jsonb_build_object(
    'display_name', translate(p_name, '0123456789', 'abcdefghij'), 'birth_date', '1990-01-01', 'plays_as', 'OUTFIELD',
    'primary_position', 'ANY', 'terms_accepted', true));
  return v_id;
end $$;

-- T1. O Admin consegue organizar a Presença, mas só o Dono edita o motor.
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Chegada');
  v_admin uuid := pg_temp.mk_user('Admin Chegada');
  v_racha uuid;
  v_event uuid;
  v_next uuid;
  v_guest uuid;
  v_at timestamptz;
  v_other uuid;
  v_role text;
  v_table text;
begin
  foreach v_role in array array['authenticated', 'anon'] loop
    perform pg_temp.assert_that(not has_function_privilege(v_role, 'private.stamp_arrived_at()', 'execute')
      and not has_column_privilege(v_role, 'public.event', 'sort_by_arrival', 'update'),
      'cliente sem acesso ao gatilho ou à edição da cópia no Evento');
    foreach v_table in array array['event_attendance','event_guest'] loop
      perform pg_temp.assert_that(not has_column_privilege(v_role, v_table, 'arrived_at', 'insert,update')
        and (select relrowsecurity from pg_class where oid = v_table::regclass), 'escrita fechada em ' || v_table);
    end loop;
  end loop;
  perform pg_temp.assert_that(not has_function_privilege('anon', 'public.create_racha'::regproc, 'execute'),
    'anon não cria Racha');

  perform pg_temp.as_(v_owner);
  set local role authenticated;
  select id into v_racha from public.create_racha('Teste Chegada', 5::smallint, 'WINNER_STAYS',
    2::smallint, 'BOTH_OUT', 'TEAM_ORDER', false, 'Quadra', 10::smallint, p_plays_as => 'OUTFIELD', p_primary_position => 'ANY');
  v_event := public.create_event(v_racha, current_date + 1, '19:00', 'Quadra', true, 50, null, 2);
  reset role;
  perform pg_temp.assert_that((select sort_by_arrival from public.racha where id = v_racha)
    and (select sort_by_arrival from public.event where id = v_event), 'padrão ligado');
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_racha, v_admin, 'ADMIN', 'OUTFIELD', 'ANY', 3);
  perform pg_temp.as_(v_admin);
  set local role authenticated;
  update public.racha set sort_by_arrival = false where id = v_racha;
  perform pg_temp.assert_that(not found, 'RLS barra edição do Admin');
  perform pg_temp.as_(v_owner);
  update public.racha set sort_by_arrival = false where id = v_racha;
  perform pg_temp.assert_that(found, 'Dono edita o motor');
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_admin);
  perform public.set_attendance_attended(v_event, v_owner, null, true);
  perform public.set_attendance_paid(v_event, v_owner, null, true);
  v_guest := public.add_guest(v_event, 'Avulso Gol', 'GOALKEEPER', null, null, null, false);
  reset role;
  perform pg_temp.assert_that((select sort_by_arrival from public.event where id = v_event),
    'o Evento mantém a configuração anterior');
  select arrived_at into v_at from public.event_attendance where event_id = v_event;
  perform pg_temp.assert_that(not has_function_privilege('anon', 'public.list_event_attendance(uuid)', 'execute')
    and has_function_privilege('authenticated', 'public.list_event_attendance(uuid)', 'execute'),
    'Presença restrita a autenticados');
  perform pg_temp.assert_that((select count(*) = 2 and bool_and(a.did_attend and a.present_payer_count = 1
    and case when a.profile_id = v_owner then a.arrived_at = v_at and not a.is_payment_exempt
             when a.guest_id = v_guest then a.arrived_at = (select arrived_at from public.event_guest where id = v_guest)
               and a.is_payment_exempt else false end)
    from public.list_event_attendance(v_event) a), 'hora, isenção do goleiro e contagem na Presença');
  perform pg_temp.assert_that(v_at >= transaction_timestamp()
    and (select arrived_at > v_at from public.event_guest where id = v_guest), 'Avulso nasce com hora após Membro');
  update public.event_attendance set arrived_at = 'epoch' where event_id = v_event;
  update public.event_attendance set status = status where event_id = v_event;
  perform pg_temp.assert_that((select arrived_at = v_at from public.event_attendance where event_id = v_event),
    'escrita de hora e outra edição não mudam o toque');
  perform public.set_attendance_attended(v_event, v_owner, null, false);
  perform public.set_attendance_attended(v_event, null, v_guest, false);
  update public.event_guest set arrived_at = 'epoch' where id = v_guest;
  perform pg_temp.assert_that((select arrived_at is null from public.event_attendance where event_id = v_event)
    and (select arrived_at is null from public.event_guest where id = v_guest), 'desmarcar limpa ambas as horas');

  perform pg_temp.assert_that((select count(*) = 2 and bool_and(not did_attend and arrived_at is null)
    from public.list_event_attendance(v_event)), 'Membro e Avulso sem veio na leitura');
  -- Isola os checks do gatilho que normalmente corrigiria a tentativa.
  foreach v_table in array array['event_attendance','event_guest'] loop
    execute format('alter table public.%I disable trigger stamp_arrived_at', v_table);
    perform pg_temp.assert_that(pg_temp.err(format(
      'update public.%I set arrived_at = now() where event_id = %L', v_table, v_event))
      like '%arrived_at_requires_did_attend%', 'check de hora sem veio em ' || v_table);
    execute format('alter table public.%I enable trigger stamp_arrived_at', v_table);
  end loop;
  perform public.set_attendance_attended(v_event, v_owner, null, true);
  perform public.set_attendance_attended(v_event, null, v_guest, true);
  perform pg_temp.assert_that((select arrived_at > v_at from public.event_attendance where event_id = v_event)
    and (select arrived_at > v_at from public.event_guest where id = v_guest), 'remarcar dá nova hora');
  perform public.set_attendance_attended(v_event, v_owner, null, false);
  perform public.set_attendance_attended(v_event, null, v_guest, false);
  perform pg_temp.as_(v_owner);
  update public.event set status = 'active', conductor_id = v_owner where id = v_event;
  set local role authenticated;
  perform pg_temp.assert_that(pg_temp.err(format(
    'update public.racha set sort_by_arrival = true where id = %L', v_racha)) = 'event_active',
    'Evento ativo trava o motor inclusive para o Dono');
  reset role;
  update public.event set status = 'finished', ended_at = now(), ended_by = v_owner where id = v_event;
  perform public.set_attendance_attended(v_event, v_owner, null, true);
  perform public.set_attendance_attended(v_event, null, v_guest, true);
  perform pg_temp.assert_that((select did_attend and arrived_at is null from public.event_attendance where event_id = v_event)
    and (select did_attend and arrived_at is null from public.event_guest where id = v_guest),
    'conferência após encerrar não cria chegada');

  perform pg_temp.assert_that((select count(*) = 2 and bool_and(did_attend and arrived_at is null)
    from public.list_event_attendance(v_event)), 'conferência sem hora na leitura');
  raise notice 'PASS: Presença com e sem hora, isenção e contagem';
  update public.racha set weekday = 1, kickoff_time = '19:00', goalkeeper_pays = true where id = v_racha;
  v_next := private.create_next_recurring_event(v_racha, v_event, current_date + 1, '19:00', now());
  perform pg_temp.assert_that((select not sort_by_arrival and goalkeeper_pays from public.event where id = v_next),
    'recorrência copia as duas opções');
  perform pg_temp.as_(v_admin);
  select id into v_other from public.create_racha('Teste Manual', 5::smallint, 'WINNER_STAYS',
    2::smallint, 'BOTH_OUT', 'TEAM_ORDER', false, 'Quadra', p_sort_by_arrival => false, p_plays_as => 'OUTFIELD', p_primary_position => 'ANY');
  v_next := public.create_event(v_other, current_date + 2, '19:00', 'Quadra', false, null, null, null);
  perform pg_temp.assert_that((select not sort_by_arrival from public.event where id = v_next),
    'criação manual copia falso');
  raise notice 'PASS: motor, permissões, cópia, hora de Membro e Avulso e conferência';
end $$;

-- T2. Sementes distintas precisam permitir os dois lados para os goleiros elegíveis.
do $$
declare
  v_g uuid[] := array(select gen_random_uuid() from generate_series(1, 4));
  v_line jsonb;
  v_result jsonb;
  v_gk jsonb;
  v_first boolean := false;
  v_second boolean := false;
  v_case record;
begin
  perform pg_temp.assert_that(not has_function_privilege('authenticated', 'private.sort_teams'::regproc, 'execute')
    and not has_function_privilege('anon', 'private.sort_teams'::regproc, 'execute'), 'motor fechado e sem sobrecarga');
  for v_case in select * from (values (9,2), (9,3), (10,3), (13,3), (13,4), (20,3)) as c(n,k) loop
    select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'stars', 3)) into v_line
    from generate_series(1, v_case.n);
    for i in 1..12 loop
      v_result := private.sort_teams(v_line, v_g[1:v_case.k], 5, false, p_seed => i / 20.0, p_sort_by_arrival => true);
      v_gk := v_result -> 'goalkeepers';
      if v_case.n = 9 then
        perform pg_temp.assert_that(v_result ->> 'mode' = 'split'
          and jsonb_array_length(v_result #> '{teams,0,player_ids}') = 5
          and jsonb_array_length(v_result #> '{teams,1,player_ids}') = 4, 'split 5 e 4');
      end if;
      if v_case.n <> 13 then
        perform pg_temp.assert_that(v_result -> 'leftovers' = '[]'::jsonb, 'sem sobras');
      end if;
      if v_case.n = 20 then
        perform pg_temp.assert_that(v_gk ->> 'per_team' = 'false' and v_gk -> 'queue' = to_jsonb(v_g[1:3]),
          'rodízio pela chegada');
      else
        perform pg_temp.assert_that(v_gk ->> 'per_team' = 'true'
          and v_gk -> 'by_team' @> to_jsonb(v_g[1:2]), 'primeiros goleiros nos completos');
        if v_case.n = 13 then
          perform pg_temp.assert_that(v_gk #>> '{by_team,2}' = v_g[3]::text
            and v_gk -> 'queue' = to_jsonb(v_g[4:v_case.k]), 'terceiro no incompleto e quarto na fila');
          if v_case.k = 3 then
            v_first := v_first or v_gk #>> '{by_team,0}' = v_g[1]::text;
            v_second := v_second or v_gk #>> '{by_team,0}' = v_g[2]::text;
          end if;
        else
          perform pg_temp.assert_that(v_gk -> 'queue' = to_jsonb(v_g[3:v_case.k]), 'fila no split e sem sobras');
        end if;
      end if;
    end loop;
  end loop;
  perform pg_temp.assert_that(v_first and v_second, 'os dois goleiros podem pegar o Time 1');
  raise notice 'PASS: split, Times exatos, incompleto, goleiro extra e rodízio';
end $$;

do $$
declare
  v_owner uuid;
  v_extra uuid;
  v_racha uuid;
  v_event uuid;
  v_line uuid[];
  v_gk uuid[];
  v_proposal jsonb;
  v_left uuid[];
  v_first uuid[];
  v_changed boolean;
  v_at timestamptz;
  v_tied uuid[];
  v_enabled boolean;
begin
  foreach v_enabled in array array[false, true] loop
    v_owner := pg_temp.mk_user('Dono Sorteio');
    perform pg_temp.as_(v_owner);
    select id into v_racha from public.create_racha('Teste Sorteio', 5::smallint, 'WINNER_STAYS',
      2::smallint, 'BOTH_OUT', 'TEAM_ORDER', false, 'Quadra', p_sort_by_arrival => v_enabled, p_plays_as => 'OUTFIELD', p_primary_position => 'ANY');
    v_event := public.create_event(v_racha, current_date + 1, '19:00', 'Quadra', false, null, null, null);
    perform public.assume_event_conduction(v_event);
    perform public.confirm_attendance(v_event);
    perform public.set_attendance_attended(v_event, v_owner, null, true);
    v_line := array[v_owner];
    v_gk := '{}';
    for i in 2..13 loop
      v_line := array_append(v_line, public.add_guest(v_event, 'Linha ' || chr(64 + i),
        'OUTFIELD', 'ANY', null, 3::smallint, false));
    end loop;
    for i in 1..4 loop
      v_gk := array_append(v_gk, public.add_guest(v_event, 'Goleiro ' || chr(64 + i),
        'GOALKEEPER', null, null, null, false));
    end loop;
    perform pg_temp.assert_that((select bool_and((x ? 'arrived_at') = v_enabled)
      from jsonb_array_elements(private.event_sort_roster(v_event)) x), 'hora no elenco só com a chave ligada');
    v_changed := false;
    for i in 1..5 loop
      perform setseed(i / 10.0);
      v_proposal := public.prepare_event_sort(v_event);
      select leftover_ids into v_left from public.event_sort where event_id = v_event;
      if i = 1 then v_first := v_left; end if;
      v_changed := v_changed or not (v_left @> v_first);
      perform pg_temp.assert_that(cardinality(v_left) = 3, 'três sobras persistidas');
      if v_enabled then
        perform pg_temp.assert_that(v_left = v_line[11:13], 'últimos três no incompleto');
        perform pg_temp.assert_that(v_proposal #>> '{teams,2,goalkeeper,guest_id}' = v_gk[3]::text
          and v_proposal #>> '{goalkeeper_queue,0,guest_id}' = v_gk[4]::text, 'RPC ordena o gol');
      end if;
    end loop;
    perform pg_temp.assert_that(v_changed = not v_enabled, 'só desligada muda o grupo das sobras');
    perform public.set_attendance_attended(v_event, v_owner, null, false);
    perform public.set_attendance_attended(v_event, v_owner, null, true);
    if not v_enabled then
      perform pg_temp.assert_that(public.get_event_sort_proposal(v_event) ->> 'state' = 'ready',
        'desligada ignora o novo horário do mesmo elenco');
      continue;
    end if;
    perform pg_temp.assert_that(public.get_event_sort_proposal(v_event) ->> 'state' = 'stale'
      and pg_temp.err(format('select public.confirm_event_sort(%L, %s)', v_event, v_proposal ->> 'version'))
        = 'roster_changed', 'remarcar invalida a prévia e impede confirmar');
    perform public.prepare_event_sort(v_event);
    perform pg_temp.assert_that((select leftover_ids = v_line[12:13] || v_owner from public.event_sort
      where event_id = v_event), 'remarcado vai ao fim');

    v_extra := public.add_guest(v_event, 'Outra Linha', 'OUTFIELD', 'ANY', null, 3::smallint, false);
    perform pg_temp.assert_that(public.get_event_sort_proposal(v_event) ->> 'state' = 'stale', 'nova chegada invalida');
    perform public.prepare_event_sort(v_event);
    perform pg_temp.assert_that((select leftover_ids = v_line[12:13] || v_owner || v_extra
      from public.event_sort where event_id = v_event), 'quatro últimas chegadas após re-sortear');

    -- Simula legado e empate no corte sem permitir hora manual em produção.
    alter table public.event_guest disable trigger stamp_arrived_at;
    update public.event_guest set arrived_at = null where id = v_extra;
    alter table public.event_guest enable trigger stamp_arrived_at;
    update public.event_guest set arrived_at = now() where id = v_extra;
    perform public.prepare_event_sort(v_event);
    perform pg_temp.assert_that((select leftover_ids = v_line[11:13] || v_owner from public.event_sort
      where event_id = v_event), 'legado sem hora precede os demais mesmo após edição');
    alter table public.event_guest disable trigger stamp_arrived_at;
    update public.event_guest set arrived_at = now() + interval '1 day' where id = any(v_line[2:6]);
    alter table public.event_guest enable trigger stamp_arrived_at;
    select array_agg(x order by x) into v_tied from unnest(v_line[2:6]) x;
    v_proposal := public.prepare_event_sort(v_event);
    perform pg_temp.assert_that((select leftover_ids = v_tied[2:5] from public.event_sort where event_id = v_event),
      'desempate por ID');
    perform public.confirm_event_sort(v_event, (v_proposal ->> 'version')::integer);
    select arrived_at into v_at from public.event_attendance where event_id = v_event and profile_id = v_owner;
    perform public.leave_event_sort(v_event, v_owner);
    perform public.return_event_sort_player(v_event, v_owner);
    perform pg_temp.assert_that((select arrived_at = v_at from public.event_attendance
      where event_id = v_event and profile_id = v_owner), 'Volta preserva hora');
    perform public.include_event_sort_guest(v_event, 'Inclusao', 'OUTFIELD', 'ANY', null, 3::smallint, false);
    perform pg_temp.assert_that((select arrived_at > v_at from public.event_guest
      where event_id = v_event and display_name = 'Inclusao'), 'Inclusão durante o jogo grava hora');
  end loop;
  raise notice 'PASS: re-sorteio, rascunho, empate, Inclusão e Volta';
end $$;

rollback;
