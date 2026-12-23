-- Posição por Racha, T3: Editar Membro (critérios 6 a 16, 21 a 24 e 28 da spec de 23/12/2026).
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/position_per_racha_edit.sql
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

create function pg_temp.id(j jsonb, k text, i integer default null) returns uuid
language sql as $$
  select case when i is null then (j ->> k)::uuid else (j -> k ->> (i - 1))::uuid end;
$$;

-- Evento pago, o Dono conduz e não joga. p_line de linha e p_gk goleiros confirmados com "veio";
-- p_absent de linha e p_gk_absent goleiros confirmados sem "veio"; p_idle Membros sem Presença.
create function pg_temp.fx(
  p_tag text, p_line integer, p_gk integer, p_limit smallint default null,
  p_goalkeeper_pays boolean default false, p_per_team smallint default 3,
  p_absent integer default 0, p_gk_absent integer default 0, p_idle integer default 0
) returns jsonb
language plpgsql as $$
declare
  v_owner uuid := gen_random_uuid();
  v_line uuid[] := array(select gen_random_uuid() from generate_series(1, p_line));
  v_gk uuid[] := array(select gen_random_uuid() from generate_series(1, p_gk));
  v_absent uuid[] := array(select gen_random_uuid() from generate_series(1, p_absent));
  v_gk_absent uuid[] := array(select gen_random_uuid() from generate_series(1, p_gk_absent));
  v_idle uuid[] := array(select gen_random_uuid() from generate_series(1, p_idle));
  v_racha uuid;
  v_event uuid;
begin
  insert into auth.users (id, raw_user_meta_data)
  select u, jsonb_build_object('display_name', 'Pessoa Prova', 'birth_date', '1990-01-01',
    'terms_accepted', true)
  from unnest(v_owner || v_line || v_gk || v_absent || v_gk_absent || v_idle) u;

  insert into public.racha (name, invite_code, place, is_paid, price, monthly_price, payer_target, outfield_per_team)
  values ('Prova ' || p_tag, translate(upper(substr(md5(p_tag), 1, 6)), '01', 'ZY'), 'Quadra', true, 20, 60, 1, p_per_team)
  returning id into v_racha;

  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_racha, v_owner, 'OWNER', 'OUTFIELD', 'ANY', 3);
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, secondary_position,
    primary_position_detail, secondary_position_detail, stars)
  select v_racha, u, 'PLAYER', 'OUTFIELD', 'DEFENDER', 'MIDFIELDER',
    case when p_per_team >= 8 then 'LEFT_BACK'::public.position_detail end,
    case when p_per_team >= 8 then 'DEFENSIVE_MID'::public.position_detail end, 2
  from unnest(v_line || v_absent || v_idle) u;
  insert into public.member (racha_id, profile_id, role, plays_as)
  select v_racha, u, 'PLAYER', 'GOALKEEPER' from unnest(v_gk || v_gk_absent) u;

  insert into public.event (
    racha_id, starts_on, starts_at, place, status, spot_limit, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order,
    consider_position, match_duration_min, is_paid, price, payer_target, goalkeeper_pays)
  select r.id, current_date + 14, time '19:00', 'Quadra', 'upcoming', p_limit, r.reminder_lead_hours,
    p_per_team, r.game_mode, r.max_consecutive_wins, r.tie_rule, r.tie_return_order, false, r.match_duration_min,
    true, 20, 1, p_goalkeeper_pays
  from public.racha r where r.id = v_racha
  returning id into v_event;

  insert into public.event_attendance (event_id, profile_id, status, did_attend)
  select v_event, u, 'confirmed', true from unnest(v_line || v_gk) u;
  insert into public.event_attendance (event_id, profile_id, status)
  select v_event, u, 'confirmed' from unnest(v_absent || v_gk_absent) u;

  perform pg_temp.as_(v_owner);
  perform public.assume_event_conduction(v_event);
  return jsonb_build_object('owner', v_owner, 'racha', v_racha, 'event', v_event, 'line', to_jsonb(v_line),
    'gk', to_jsonb(v_gk), 'absent', to_jsonb(v_absent), 'gk_absent', to_jsonb(v_gk_absent), 'idle', to_jsonb(v_idle));
end $$;

create function pg_temp.sort_(j jsonb) returns void
language plpgsql as $$
begin
  perform pg_temp.as_(pg_temp.id(j, 'owner'));
  perform public.confirm_event_sort(pg_temp.id(j, 'event'),
    (public.prepare_event_sort(pg_temp.id(j, 'event')) ->> 'version')::integer);
end $$;

create function pg_temp.att(j jsonb, p_profile uuid) returns public.event_attendance
language sql as $$
  select ea from public.event_attendance ea
  where ea.event_id = pg_temp.id(j, 'event') and ea.profile_id = p_profile;
$$;

create function pg_temp.fact(j jsonb, p_profile uuid) returns public.event_payment_fact
language sql as $$
  select f from public.event_payment_fact f
  where f.event_id = pg_temp.id(j, 'event') and f.profile_id = p_profile;
$$;

create function pg_temp.pass(j jsonb, p_profile uuid) returns void
language sql as $$
  insert into public.racha_monthly_pass (racha_id, profile_id, year_month)
  select e.racha_id, p_profile, private.event_civil_year_month(e.starts_on, e.starts_at)
  from public.event e where e.id = pg_temp.id(j, 'event');
$$;

-- só o Onde joga: Gol, ou Linha com TODAS
create function pg_temp.plays(j jsonb, p_profile uuid, p_plays_as public.plays_as) returns jsonb
language sql as $$
  select public.update_member(pg_temp.id(j, 'racha'), p_profile, p_plays_as => p_plays_as,
    p_primary_position => case when p_plays_as = 'OUTFIELD' then 'ANY'::public.position end);
$$;

create function pg_temp.mem(j jsonb, p_profile uuid) returns public.member
language sql as $$
  select m from public.member m where m.racha_id = pg_temp.id(j, 'racha') and m.profile_id = p_profile;
$$;

create function pg_temp.wait(j jsonb, p_profile uuid, p_ago interval) returns void
language sql as $$
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (pg_temp.id(j, 'event'), p_profile, 'waitlisted', now() - p_ago);
$$;

create function pg_temp.notices(j jsonb, p_profile uuid, p_kind text) returns integer
language sql as $$
  select count(*)::integer from public.notification n
  where n.racha_id = pg_temp.id(j, 'racha') and n.recipient_id = p_profile and n.kind = p_kind;
$$;

-- ============================================================
-- 6 e 11: lotado, Gol → Linha vai para a fila e perde o "veio"
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edlotado', 10, 3, 10::smallint, p_idle => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_g1 uuid := pg_temp.id(j, 'gk', 1);
  v_g2 uuid := pg_temp.id(j, 'gk', 2);
  v_w uuid := pg_temp.id(j, 'idle', 1);
  r jsonb;
begin
  perform pg_temp.wait(j, v_w, '1 hour');
  perform pg_temp.pass(j, v_g2);

  r := pg_temp.plays(j, v_g1, 'OUTFIELD');
  perform pg_temp.assert_that(r = '{"previous_status": "confirmed", "new_status": "waitlisted", "teams_published": false}'::jsonb,
    '6: o retorno diz o que aconteceu');
  perform pg_temp.assert_that((pg_temp.att(j, v_g1)).status = 'waitlisted' and private.event_occupancy(v_e) = 10,
    '6: vai para a Lista de espera');
  perform pg_temp.assert_that(not (pg_temp.att(j, v_g1)).did_attend and (pg_temp.att(j, v_g1)).arrived_at is null,
    '11: o "veio" e a chegada saem');
  perform pg_temp.plays(j, v_g2, 'OUTFIELD');
  perform pg_temp.assert_that(private.my_waitlist_position(v_e, v_g2) = 1 and private.my_waitlist_position(v_e, v_w) = 2
    and private.my_waitlist_position(v_e, v_g1) = 3, '6: Mensalista primeiro; depois, a hora em que entrou na fila');

  perform public.set_attendance_for_member(v_e, pg_temp.id(j, 'line', 1), 'cancelled');
  perform pg_temp.assert_that((pg_temp.att(j, v_g2)).status = 'confirmed' and not (pg_temp.att(j, v_g2)).did_attend
    and (pg_temp.fact(j, v_g2)).monthly_coverage_month is not null, '11: ganhou vaga, sem "veio", e o mês cobre');
  perform public.set_attendance_attended(v_e, v_g2, null, true);
  perform pg_temp.assert_that((pg_temp.att(j, v_g2)).arrived_at is not null, '11: marcado de novo, com hora nova');
  raise notice 'PASS: Gol para Linha com Evento lotado (critérios 6 e 11)';
end $$;

-- ============================================================
-- 7 e 10: a última vaga; "veio" e hora de chegada permanecem
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edultima', 9, 2, 10::smallint);
  v_e uuid := pg_temp.id(j, 'event');
  v_g uuid := pg_temp.id(j, 'gk', 1);
  v_l uuid := pg_temp.id(j, 'line', 1);
  v_arrived timestamptz := (pg_temp.att(j, v_g)).arrived_at;
  r jsonb;
begin
  r := pg_temp.plays(j, v_g, 'OUTFIELD');
  perform pg_temp.assert_that(r ->> 'new_status' = 'confirmed' and private.event_occupancy(v_e) = 10, '7: fica com a 10ª vaga');
  perform pg_temp.assert_that((pg_temp.att(j, v_g)).did_attend and (pg_temp.att(j, v_g)).arrived_at = v_arrived,
    '10: "veio" e hora de chegada permanecem');
  perform pg_temp.assert_that(pg_temp.notices(j, v_g, 'attendance_changed') = 0, '13: sem mudança na Presença, sem Notificação');

  v_arrived := (pg_temp.att(j, v_l)).arrived_at;
  r := public.update_member(pg_temp.id(j, 'racha'), v_l, p_plays_as => 'OUTFIELD',
    p_primary_position => 'FORWARD', p_secondary_position => 'DEFENDER');
  perform pg_temp.assert_that(r ->> 'new_status' = 'confirmed' and (pg_temp.att(j, v_l)).arrived_at = v_arrived
    and (pg_temp.mem(j, v_l)).primary_position = 'FORWARD' and (pg_temp.mem(j, v_l)).stars = 2,
    '10: trocar só a Posição não mexe na Presença nem nas Estrelas');
  raise notice 'PASS: última vaga e Presença preservada (critérios 7 e 10)';
end $$;

-- ============================================================
-- 8, 9 e 13: Linha → Gol e as Notificações
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edgol', 10, 2, 10::smallint, p_idle => 3);
  v_e uuid := pg_temp.id(j, 'event');
  v_l uuid := pg_temp.id(j, 'line', 1);
  v_l2 uuid := pg_temp.id(j, 'line', 2);
  v_w1 uuid := pg_temp.id(j, 'idle', 1);
  v_w2 uuid := pg_temp.id(j, 'idle', 2);
  v_w3 uuid := pg_temp.id(j, 'idle', 3);
  v_at timestamptz;
  v_count integer;
  r jsonb;
begin
  perform pg_temp.wait(j, v_w1, '3 hours');
  perform pg_temp.wait(j, v_w2, '2 hours');
  perform pg_temp.wait(j, v_w3, '1 hour');

  r := pg_temp.plays(j, v_l, 'GOALKEEPER');
  perform pg_temp.assert_that(r ->> 'previous_status' = 'confirmed' and r ->> 'new_status' = 'confirmed'
    and (pg_temp.att(j, v_l)).did_attend, '8: continua confirmado');
  perform pg_temp.assert_that((pg_temp.att(j, v_w1)).status = 'confirmed' and (pg_temp.att(j, v_w2)).status = 'waitlisted'
    and private.event_occupancy(v_e) = 10, '8: sobe só o próximo da fila');
  perform pg_temp.assert_that(pg_temp.notices(j, v_w1, 'waitlist_promoted') = 1 and pg_temp.notices(j, v_w1, 'attendance_changed') = 0
    and pg_temp.notices(j, v_l, 'attendance_changed') = 0, '8 e 13: quem subiu recebe uma; quem ficou confirmado, nenhuma');

  -- a mesma edição de novo
  select count(*) into v_count from public.notification where racha_id = pg_temp.id(j, 'racha');
  v_at := (pg_temp.att(j, v_w2)).waitlisted_at;
  perform pg_temp.plays(j, v_l, 'GOALKEEPER');
  perform pg_temp.assert_that((select count(*) from public.notification where racha_id = pg_temp.id(j, 'racha')) = v_count
    and (pg_temp.att(j, v_w2)).status = 'waitlisted' and (pg_temp.att(j, v_w2)).waitlisted_at = v_at,
    'repetir a edição não muda fila, hora nem Avisos');

  -- na fila, editado por outra pessoa
  r := pg_temp.plays(j, v_w2, 'GOALKEEPER');
  perform pg_temp.assert_that(r ->> 'previous_status' = 'waitlisted' and r ->> 'new_status' = 'confirmed'
    and private.event_occupancy(v_e) = 10 and (pg_temp.att(j, v_w3)).status = 'waitlisted', '9: confirmado como goleiro, vagas iguais');
  perform pg_temp.assert_that((select n.payload = jsonb_build_object('event_date', to_char(current_date + 14, 'YYYY-MM-DD'), 'status', 'confirmed')
      and n.event_id = v_e and n.actor_id = pg_temp.id(j, 'owner')
    from public.notification n where n.recipient_id = v_w2 and n.kind = 'attendance_changed'), '13: Notificação de confirmado');

  -- na fila, editando a si mesmo
  perform pg_temp.as_(v_w3);
  r := pg_temp.plays(j, v_w3, 'GOALKEEPER');
  perform pg_temp.assert_that(r ->> 'new_status' = 'confirmed' and pg_temp.notices(j, v_w3, 'attendance_changed') = 0,
    '13: quem edita a si mesmo não recebe');

  -- volta para a Linha com o Evento lotado: o lugar na fila é novo
  r := pg_temp.plays(j, v_w3, 'OUTFIELD');
  perform pg_temp.assert_that(r ->> 'new_status' = 'waitlisted' and (pg_temp.att(j, v_w3)).waitlisted_at = now(),
    'Linha → Gol → Linha não recupera o lugar na fila');
  perform pg_temp.as_(pg_temp.id(j, 'owner'));
  perform pg_temp.plays(j, v_w2, 'OUTFIELD');
  perform pg_temp.assert_that((select count(*) from public.notification n where n.recipient_id = v_w2
    and n.kind = 'attendance_changed' and n.payload ->> 'status' = 'waitlisted') = 1, '13: Notificação de Lista de espera');
  raise notice 'PASS: Linha para Gol e Notificações (critérios 8, 9 e 13)';
end $$;

-- ============================================================
-- 12: a Proposta fica desatualizada
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edproposta', 9, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_version integer;
begin
  v_version := (public.prepare_event_sort(v_e) ->> 'version')::integer;
  perform pg_temp.plays(j, pg_temp.id(j, 'line', 1), 'OUTFIELD');
  perform pg_temp.assert_that(pg_temp.err(format('select public.confirm_event_sort(%L, %s)', v_e, v_version)) = 'roster_changed',
    '12: Proposta antiga não pode ser confirmada');
  v_version := (public.prepare_event_sort(v_e) ->> 'version')::integer;
  perform pg_temp.assert_that(pg_temp.err(format('select public.confirm_event_sort(%L, %s)', v_e, v_version)) = 'ok', '12: re-sorteada, confirma');
  raise notice 'PASS: Proposta desatualizada (critério 12)';
end $$;

-- ============================================================
-- 16 e 21: Times publicados não mudam; o próximo Evento muda
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edpublicado', 9, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_g uuid := pg_temp.id(j, 'gk', 1);
  v_next uuid;
  r jsonb;
begin
  perform pg_temp.sort_(j);
  r := pg_temp.plays(j, v_g, 'OUTFIELD');
  perform pg_temp.assert_that(r = '{"previous_status": null, "new_status": null, "teams_published": true}'::jsonb,
    '21: sem Evento afetado, e os Times já saíram');
  perform pg_temp.assert_that(private.event_member_plays_as(v_e, v_g) = 'GOALKEEPER'
    and exists (select 1 from public.event_sort_goalkeeper where event_id = v_e and person_id = v_g), '16: o publicado não muda');

  insert into public.event (
    racha_id, starts_on, starts_at, place, status, reminder_lead_hours, outfield_per_team, game_mode,
    max_consecutive_wins, tie_rule, tie_return_order, consider_position, match_duration_min)
  select e.racha_id, e.starts_on + 7, e.starts_at, e.place, 'upcoming', e.reminder_lead_hours, e.outfield_per_team, e.game_mode,
    e.max_consecutive_wins, e.tie_rule, e.tie_return_order, e.consider_position, e.match_duration_min
  from public.event e where e.id = v_e returning id into v_next;
  insert into public.event_attendance (event_id, profile_id, status) values (v_next, v_g, 'confirmed');
  perform pg_temp.assert_that(private.event_occupancy(v_next) = 1, '16: o outro Evento usa Linha');
  r := pg_temp.plays(j, v_g, 'GOALKEEPER');
  perform pg_temp.assert_that(r ->> 'new_status' = 'confirmed' and private.event_occupancy(v_next) = 0
    and private.event_occupancy(v_e) = 9, '16: a edição mexe só no Evento sem Sorteio confirmado');
  raise notice 'PASS: Evento publicado preservado (critérios 16 e 21)';
end $$;

-- ============================================================
-- 14: formulário aberto não desfaz a mudança de outra pessoa
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edformulario', 6, 1);
  v_r uuid := pg_temp.id(j, 'racha');
  v_l uuid := pg_temp.id(j, 'line', 1);
  v_admin uuid := pg_temp.id(j, 'line', 2);
begin
  perform public.update_member(v_r, v_admin, p_role => 'ADMIN');
  perform pg_temp.assert_that((pg_temp.mem(j, v_admin)).stars = 2 and (pg_temp.mem(j, v_admin)).role = 'ADMIN', '14: só o Cargo muda');
  perform pg_temp.as_(v_l);
  perform pg_temp.plays(j, v_l, 'GOALKEEPER');
  perform pg_temp.as_(v_admin);
  perform public.update_member(v_r, v_l, p_stars => 5::smallint);
  perform pg_temp.assert_that((pg_temp.mem(j, v_l)).plays_as = 'GOALKEEPER' and (pg_temp.mem(j, v_l)).stars is null,
    '14: continua goleiro, sem Estrelas');
  raise notice 'PASS: dois formulários abertos (critério 14)';
end $$;

-- ============================================================
-- 15: subdivisão pelo tamanho do Racha
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edsub', 7, 1, p_per_team => 8::smallint);
  v_r uuid := pg_temp.id(j, 'racha');
  v_l uuid := pg_temp.id(j, 'line', 1);
begin
  perform pg_temp.assert_that(pg_temp.err(format('select public.update_member(%L, %L, p_plays_as => ''OUTFIELD'', p_primary_position => ''MIDFIELDER'', p_secondary_position => ''FORWARD'')', v_r, v_l))
    = 'position_detail_required', '15: em Racha de 8 a 10, a Posição que mudou exige subdivisão');
  perform pg_temp.assert_that(pg_temp.err(format('select public.update_member(%L, %L, p_plays_as => ''OUTFIELD'', p_primary_position => ''MIDFIELDER'', p_secondary_position => ''FORWARD'', p_primary_position_detail => ''LEFT_BACK'')', v_r, v_l))
    = 'position_detail_mismatch', '15: subdivisão de outra Posição');
  perform public.update_member(v_r, v_l, p_plays_as => 'OUTFIELD', p_primary_position => 'DEFENDER', p_secondary_position => 'FORWARD');
  perform pg_temp.assert_that((pg_temp.mem(j, v_l)).primary_position_detail = 'LEFT_BACK' and (pg_temp.mem(j, v_l)).secondary_position_detail is null,
    '15: a Posição que não mudou mantém a subdivisão');
  -- quem está pendente ainda tem Cargo e Estrelas editados
  update public.member set primary_position_detail = null where racha_id = v_r and profile_id = v_l;
  perform public.update_member(v_r, v_l, p_stars => 4::smallint);
  perform pg_temp.assert_that((pg_temp.mem(j, v_l)).stars = 4, '15: pendente continua editável');
  raise notice 'PASS: subdivisão em Racha de 8 a 10 (critério 15)';
end $$;

do $$
declare
  s jsonb := pg_temp.fx('edsubsete', 7, 1, p_per_team => 7::smallint);
  v_r uuid := pg_temp.id(s, 'racha');
  v_e uuid := pg_temp.id(s, 'event');
  v_s uuid := pg_temp.id(s, 'line', 1);
  c text;
begin
  update public.event set outfield_per_team = 8 where id = v_e;
  perform public.update_member(v_r, v_s, p_plays_as => 'OUTFIELD', p_primary_position => 'DEFENDER',
    p_secondary_position => 'FORWARD', p_primary_position_detail => 'LEFT_BACK');
  perform pg_temp.plays(s, v_s, 'OUTFIELD');
  perform public.update_member(v_r, v_s, p_plays_as => 'OUTFIELD', p_primary_position => 'DEFENDER', p_secondary_position => 'FORWARD');
  perform pg_temp.assert_that((select l.primary_layer is null from public.list_event_attendance(v_e) l where l.profile_id = v_s),
    '15: Racha de 7 não pede; no Evento de 8 aparece pendente');
  perform public.set_member_position_details(v_r, v_s, 'CENTER_BACK', null);
  perform public.update_member(v_r, v_s, p_plays_as => 'OUTFIELD', p_primary_position => 'DEFENDER', p_secondary_position => 'FORWARD');
  perform pg_temp.assert_that((pg_temp.mem(s, v_s)).primary_position_detail = 'CENTER_BACK',
    '15: salvar a mesma Posição não apaga o que a folha da Presença completou');

  foreach c in array array[
    'p_plays_as => ''GOALKEEPER'', p_primary_position => ''ANY''',
    'p_plays_as => ''OUTFIELD''',
    'p_plays_as => ''OUTFIELD'', p_primary_position => ''DEFENDER''',
    'p_plays_as => ''OUTFIELD'', p_primary_position => ''DEFENDER'', p_secondary_position => ''DEFENDER''',
    'p_plays_as => ''OUTFIELD'', p_primary_position => ''ANY'', p_secondary_position => ''FORWARD''',
    'p_plays_as => ''OUTFIELD'', p_primary_position => ''DEFENDER'', p_secondary_position => ''ANY''',
    'p_primary_position => ''ANY'''
  ] loop
    perform pg_temp.assert_that(pg_temp.err(format('select public.update_member(%L, %L, %s)', v_r, v_s, c)) = 'position_invalid',
      'forma recusada: ' || c);
  end loop;
  raise notice 'PASS: subdivisão em Racha de 3 a 7 e forma da Posição (critério 15)';
end $$;

-- ============================================================
-- 22, 23 e 24: a última avaliação
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('ednota', 6, 1);
  v_r uuid := pg_temp.id(j, 'racha');
  v_l uuid := pg_temp.id(j, 'line', 1);
  v_g uuid := pg_temp.id(j, 'gk', 1);
begin
  perform public.update_member(v_r, v_l, p_stars => 1::smallint);
  perform pg_temp.plays(j, v_l, 'GOALKEEPER');
  perform pg_temp.assert_that((pg_temp.mem(j, v_l)).stars is null and not (pg_temp.mem(j, v_l)).is_super_star, '22: no Gol, sem Estrelas');
  perform pg_temp.plays(j, v_l, 'GOALKEEPER');
  perform pg_temp.plays(j, v_l, 'OUTFIELD');
  perform pg_temp.assert_that((pg_temp.mem(j, v_l)).stars = 1 and not (pg_temp.mem(j, v_l)).is_super_star, '22: recupera 1 Estrela');

  perform public.update_member(v_r, v_l, p_stars => 5::smallint, p_super_star => true);
  perform pg_temp.plays(j, v_l, 'GOALKEEPER');
  perform pg_temp.plays(j, v_l, 'OUTFIELD');
  perform pg_temp.assert_that((pg_temp.mem(j, v_l)).stars = 5 and (pg_temp.mem(j, v_l)).is_super_star, '23: nota e Super Estrela voltam juntas');

  perform pg_temp.plays(j, v_g, 'OUTFIELD');
  perform pg_temp.assert_that((pg_temp.mem(j, v_g)).stars = 3 and not (pg_temp.mem(j, v_g)).is_super_star, '24: nunca avaliado começa com 3');

  perform pg_temp.plays(j, v_g, 'GOALKEEPER');
  perform public.update_member(v_r, v_g, p_stars => 4::smallint, p_plays_as => 'OUTFIELD', p_primary_position => 'ANY');
  perform pg_temp.assert_that((pg_temp.mem(j, v_g)).stars = 4, 'a nota enviada junto vale mais que a guardada');
  raise notice 'PASS: última avaliação (critérios 22, 23 e 24)';
end $$;

-- ============================================================
-- 28: goleiro pagante que cai na fila tem o Crédito garantido
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edfila', 8, 2, 8::smallint, true);
  v_e uuid := pg_temp.id(j, 'event');
  v_g uuid := pg_temp.id(j, 'gk', 1);
begin
  update public.event set payer_target = 50 where id = v_e;
  perform public.set_attendance_paid(v_e, v_g, null, true);
  perform pg_temp.plays(j, v_g, 'OUTFIELD');
  perform pg_temp.assert_that((pg_temp.att(j, v_g)).status = 'waitlisted' and not (pg_temp.fact(j, v_g)).had_slot_since_payment
    and not (pg_temp.fact(j, v_g)).did_attend, '28: na fila, sem vaga desde o pagamento');
  perform pg_temp.sort_(j);
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that((select sum(c.amount_delta) from public.racha_credit_entry c
    where c.source_event_id = v_e and c.profile_id = v_g and c.entry_kind = 'waitlist_daily') = 20, '28: Crédito sem depender da Meta');
  raise notice 'PASS: goleiro pagante que cai na fila (critério 28)';
end $$;

-- 25 a 27 pela edição: o mês e a diária acompanham
do $$
declare
  j jsonb := pg_temp.fx('edcaixa', 8, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_m uuid := pg_temp.id(j, 'line', 1);
  v_d uuid := pg_temp.id(j, 'line', 2);
begin
  perform pg_temp.pass(j, v_m);
  perform private.sync_monthly_coverage_for_member(v_e, v_m);
  perform public.set_attendance_paid(v_e, v_d, null, true);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 2, 'preparo: mês e diária na Meta');
  perform pg_temp.plays(j, v_m, 'GOALKEEPER');
  perform pg_temp.plays(j, v_d, 'GOALKEEPER');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 0 and (pg_temp.fact(j, v_m)).monthly_coverage_month is null
    and (pg_temp.fact(j, v_d)).cash_paid_amount = 20, '25 e 26: fora da Meta, diária no histórico');
  perform pg_temp.plays(j, v_m, 'OUTFIELD');
  perform pg_temp.plays(j, v_d, 'OUTFIELD');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 2 and (pg_temp.fact(j, v_m)).monthly_coverage_month is not null,
    '25 a 27: de volta à Linha, tudo volta a contar');
  raise notice 'PASS: Linha → Gol → Linha com mês e diária (critérios 25 a 27)';
end $$;

-- ============================================================
-- Permissões por Cargo
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('edpermissao', 6, 1);
  v_r uuid := pg_temp.id(j, 'racha');
  v_o uuid := pg_temp.id(j, 'owner');
  v_admin uuid := pg_temp.id(j, 'line', 1);
  v_p uuid := pg_temp.id(j, 'line', 2);
  v_other uuid := pg_temp.id(j, 'line', 3);
  v_call text := 'select public.update_member(%L, %L, %s)';
  c text;
begin
  perform public.update_member(v_r, v_admin, p_role => 'ADMIN');
  perform pg_temp.assert_that(pg_temp.notices(j, v_admin, 'role_changed') = 1, 'Cargo mudado avisa');

  perform pg_temp.as_(v_p);
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_p, 'p_plays_as => ''GOALKEEPER''')) = 'ok', 'Jogador edita a própria posição');
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_other, 'p_plays_as => ''GOALKEEPER''')) = 'not_allowed', 'Jogador não edita a de outro');
  foreach c in array array['p_stars => 5::smallint', 'p_super_star => true', 'p_role => ''PLAYER'''] loop
    perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_p, c)) = 'not_allowed', 'Jogador só muda a posição: ' || c);
  end loop;

  perform pg_temp.as_(v_admin);
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_o, 'p_plays_as => ''GOALKEEPER''')) = 'ok', 'Admin edita a posição do Dono');
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_admin, 'p_plays_as => ''GOALKEEPER''')) = 'ok', 'Admin edita a própria posição');
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_admin, 'p_stars => 5::smallint, p_plays_as => ''OUTFIELD'', p_primary_position => ''ANY''')) = 'not_allowed',
    'Admin não aproveita a volta do Gol para mudar as próprias Estrelas');
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_admin, 'p_plays_as => ''OUTFIELD'', p_primary_position => ''ANY''')) = 'ok'
    and (pg_temp.mem(j, v_admin)).stars = 2, 'Admin volta com a nota guardada');
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_other, 'p_role => ''ADMIN''')) = 'not_allowed', 'Cargo segue só do Dono');

  perform pg_temp.as_(gen_random_uuid());
  perform pg_temp.assert_that(pg_temp.err(format(v_call, v_r, v_other, 'p_plays_as => ''GOALKEEPER''')) = 'not_allowed', 'quem é de fora não edita');

  perform pg_temp.assert_that((select count(*) = 1 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')
      and not has_function_privilege('anon', p.oid, 'execute') and p.prosecdef and p.proconfig @> array['search_path=""'])
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'update_member'), 'uma assinatura só, grants e search_path');
  perform pg_temp.assert_that(not has_column_privilege('authenticated', 'public.member', 'plays_as', 'update'),
    'o app não escreve em member direto');
  raise notice 'PASS: permissões por Cargo';
end $$;

rollback;
