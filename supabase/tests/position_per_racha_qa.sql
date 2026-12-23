-- Posição por Racha, QA: casos cruzados que os quatro arquivos position_per_racha_* não cobrem.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/position_per_racha_qa.sql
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

create function pg_temp.money(j jsonb, p_profile uuid) returns text
language sql as $$
  select concat_ws('|', f.cash_paid_amount, f.credit_applied_amount, f.paid_marked_at is not null,
    f.monthly_coverage_month, f.had_slot_since_payment, f.did_attend, f.payment_cycle_id)
  from public.event_payment_fact f
  where f.event_id = pg_temp.id(j, 'event') and f.profile_id = p_profile;
$$;

create function pg_temp.credit(j jsonb, p_profile uuid) returns integer
language sql as $$ select private.credit_balance(pg_temp.id(j, 'racha'), p_profile); $$;

create function pg_temp.grant_(j jsonb, p_profile uuid, p_amount integer) returns void
language sql as $$
  select private.insert_credit_entry(pg_temp.id(j, 'racha'), p_profile, gen_random_uuid(),
    'qa:' || gen_random_uuid(), 'cancel_daily', p_amount, now() + interval '6 months', null);
$$;

create function pg_temp.month_(j jsonb) returns text
language sql as $$
  select private.event_civil_year_month(e.starts_on, e.starts_at)
  from public.event e where e.id = pg_temp.id(j, 'event');
$$;

-- outro Evento do mesmo Racha, ainda sem Sorteio
create function pg_temp.next_event(j jsonb, p_limit smallint) returns uuid
language sql as $$
  insert into public.event (
    racha_id, starts_on, starts_at, place, status, spot_limit, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order,
    consider_position, match_duration_min, is_paid, price, payer_target, goalkeeper_pays)
  select racha_id, starts_on + 7, starts_at, place, 'upcoming', p_limit, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order,
    consider_position, match_duration_min, is_paid, price, payer_target, goalkeeper_pays
  from public.event where id = pg_temp.id(j, 'event')
  returning id;
$$;

-- Presença num Evento publicado e em outro sem Sorteio: a edição só mexe no segundo
do $$
declare
  j jsonb := pg_temp.fx('qadois', 6, 2, 8::smallint, p_idle => 5);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_g uuid := pg_temp.id(j, 'gk', 1);
  v_wait uuid := pg_temp.id(j, 'line', 2);
  v_next uuid;
  v_before jsonb;
  v_after jsonb;
  r jsonb;
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform pg_temp.sort_(j);
  v_next := pg_temp.next_event(j, 6::smallint);
  insert into public.event_attendance (event_id, profile_id, status)
  select v_next, x::uuid, 'confirmed' from jsonb_array_elements_text(j -> 'idle') x;
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at) values
    (v_next, v_p, 'confirmed', null), (v_next, v_g, 'confirmed', null), (v_next, v_wait, 'waitlisted', now());
  select jsonb_agg(to_jsonb(a) order by a.profile_id) into v_before from public.list_event_attendance(v_e) a;

  r := pg_temp.plays(j, v_p, 'GOALKEEPER');
  perform pg_temp.assert_that(r ->> 'previous_status' = 'confirmed' and r ->> 'new_status' = 'confirmed'
    and (r ->> 'teams_published')::boolean, 'dois Eventos: o retorno fala do aberto e avisa dos Times');
  perform pg_temp.assert_that((select status from public.event_attendance where event_id = v_next and profile_id = v_wait) = 'confirmed',
    'dois Eventos: a vaga liberada no aberto sobe a fila');
  r := pg_temp.plays(j, v_g, 'OUTFIELD');
  perform pg_temp.assert_that(r ->> 'new_status' = 'waitlisted', 'dois Eventos: o goleiro cai na fila do aberto');

  select jsonb_agg(to_jsonb(a) order by a.profile_id) into v_after from public.list_event_attendance(v_e) a;
  perform pg_temp.assert_that(v_before = v_after, 'dois Eventos: a Presença do publicado fica idêntica');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1 and private.event_occupancy(v_e) = 6,
    'dois Eventos: Meta e vagas do publicado não mudam');
  raise notice 'PASS: edição com um Evento publicado e outro aberto (16)';
end $$;

-- Linha → Gol → Linha com diária paga, parte em Crédito, e o mês pago no meio do caminho
do $$
declare
  j jsonb := pg_temp.fx('qavolta', 3, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_m uuid := pg_temp.id(j, 'line', 2);
  v_money text;
begin
  perform pg_temp.grant_(j, v_p, 5);
  perform public.set_attendance_paid(v_e, v_p, null, true);
  v_money := pg_temp.money(j, v_p);
  perform pg_temp.assert_that(v_money like '15|5|t|%' and pg_temp.credit(j, v_p) = 0, 'preparo: 15 em dinheiro e 5 em Crédito: ' || v_money);
  perform public.set_monthly_pass(pg_temp.id(j, 'racha'), v_m, pg_temp.month_(j), true);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 2, 'preparo: diária e mês na Meta');

  perform pg_temp.plays(j, v_p, 'GOALKEEPER');
  perform pg_temp.plays(j, v_m, 'GOALKEEPER');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 0 and pg_temp.money(j, v_p) = v_money,
    'no Gol: fora da Meta, com o pagamento intacto');
  perform pg_temp.assert_that(not (select a.is_paid_effective or a.is_monthly_pass from public.list_event_attendance(v_e) a where a.profile_id = v_m),
    '26: Mensalista no Gol não aparece quitado');
  perform pg_temp.assert_that(exists (select 1 from public.racha_monthly_pass where profile_id = v_m), '26: o mês pago continua no Racha');
  -- pagar o mês enquanto está no Gol não toca na diária
  perform public.set_monthly_pass(pg_temp.id(j, 'racha'), v_p, pg_temp.month_(j), true);
  perform pg_temp.assert_that(pg_temp.money(j, v_p) = v_money, 'mês pago no Gol não mexe na diária');

  perform pg_temp.plays(j, v_p, 'OUTFIELD');
  perform pg_temp.plays(j, v_m, 'OUTFIELD');
  perform pg_temp.assert_that(pg_temp.money(j, v_p) = v_money and pg_temp.credit(j, v_p) = 0
    and private.count_present_payers(v_e) = 2, 'de volta à Linha: tudo como antes');
  perform pg_temp.assert_that((pg_temp.fact(j, v_m)).monthly_coverage_month = pg_temp.month_(j)
    and (pg_temp.fact(j, v_m)).did_attend, '26: o mês volta a cobrir e o "veio" fica');

  -- no Gol outra vez, e o Evento é cancelado: dinheiro e Crédito voltam uma vez só
  perform pg_temp.plays(j, v_p, 'GOALKEEPER');
  perform public.cancel_event(v_e);
  perform pg_temp.assert_that(pg_temp.credit(j, v_p) = 20 and pg_temp.credit(j, v_m) = 0, '25: cancelado devolve 15 + 5 uma vez: ' || pg_temp.credit(j, v_p));
  raise notice 'PASS: Linha, Gol e Linha com diária, Crédito e mês (25 e 26)';
end $$;

-- o Dono desmarca o "pagou" do isento: o Crédito usado volta, e na Linha ele deve de novo
do $$
declare
  j jsonb := pg_temp.fx('qadesfaz', 3, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
begin
  perform pg_temp.grant_(j, v_p, 5);
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform pg_temp.plays(j, v_p, 'GOALKEEPER');
  perform public.set_attendance_paid(v_e, v_p, null, false);
  perform pg_temp.assert_that(pg_temp.credit(j, v_p) = 5 and pg_temp.money(j, v_p) is null, 'desmarcar no Gol devolve o Crédito usado');
  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, true)', v_e, v_p)) = 'payment_exempt',
    '29: no Gol não marca de novo');
  perform pg_temp.plays(j, v_p, 'OUTFIELD');
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform pg_temp.assert_that(pg_temp.money(j, v_p) like '15|5|t|%' and private.count_present_payers(v_e) = 1, '27: de volta à Linha, paga normalmente');
  raise notice 'PASS: desmarcar o pagou do isento (27 e 29)';
end $$;

-- goleiro pagante que cai na fila: cancelar dá um Crédito só; terminar também, sem depender da Meta
do $$
declare
  j jsonb := pg_temp.fx('qafila', 6, 2, 6::smallint, true);
  k jsonb := pg_temp.fx('qafil2', 6, 2, 6::smallint, true, p_gk_absent => 1);
  v_g uuid := pg_temp.id(j, 'gk', 1);
  v_k uuid := pg_temp.id(k, 'gk_absent', 1);
begin
  perform pg_temp.as_(pg_temp.id(j, 'owner'));
  perform pg_temp.grant_(j, v_g, 5);
  perform public.set_attendance_paid(pg_temp.id(j, 'event'), v_g, null, true);
  perform pg_temp.assert_that(pg_temp.plays(j, v_g, 'OUTFIELD') ->> 'new_status' = 'waitlisted', 'preparo: goleiro pagante na fila');
  perform public.cancel_event(pg_temp.id(j, 'event'));
  perform pg_temp.assert_that(pg_temp.credit(j, v_g) = 20, '28: cancelado, 15 + 5 uma vez: ' || pg_temp.credit(j, v_g));

  perform pg_temp.as_(pg_temp.id(k, 'owner'));
  update public.event set payer_target = 100 where id = pg_temp.id(k, 'event');
  perform public.set_attendance_paid(pg_temp.id(k, 'event'), v_k, null, true);
  perform pg_temp.assert_that(pg_temp.plays(k, v_k, 'OUTFIELD') ->> 'new_status' = 'waitlisted', 'preparo: o segundo também');
  perform pg_temp.sort_(k);
  perform public.finish_event(pg_temp.id(k, 'event'), true);
  perform pg_temp.assert_that(pg_temp.credit(k, v_k) = 20, '28: terminou sem vaga e sem Meta, 20 de Crédito: ' || pg_temp.credit(k, v_k));
  raise notice 'PASS: goleiro pagante na fila, com cancelamento e com fim (28)';
end $$;

-- a fila: Mensalista que saiu do gol passa à frente de quem espera há mais tempo; os demais, pela hora
do $$
declare
  j jsonb := pg_temp.fx('qaordem', 6, 3, 6::smallint, p_idle => 2);
  v_e uuid := pg_temp.id(j, 'event');
begin
  perform pg_temp.wait(j, pg_temp.id(j, 'idle', 1), '2 hours');
  perform pg_temp.wait(j, pg_temp.id(j, 'idle', 2), '1 hour');
  perform public.set_monthly_pass(pg_temp.id(j, 'racha'), pg_temp.id(j, 'gk', 2), pg_temp.month_(j), true);
  perform pg_temp.plays(j, pg_temp.id(j, 'gk', 1), 'OUTFIELD');
  perform pg_temp.plays(j, pg_temp.id(j, 'gk', 2), 'OUTFIELD');
  perform pg_temp.assert_that((
    select array_agg(a.profile_id order by a.queue_position) from public.list_event_attendance(v_e) a where a.status = 'waitlisted'
  ) = array[pg_temp.id(j, 'gk', 2), pg_temp.id(j, 'idle', 1), pg_temp.id(j, 'idle', 2), pg_temp.id(j, 'gk', 1)],
    '6: Mensalista, depois a hora de entrada na fila');
  -- uma vaga abre: sobe só o Mensalista, com um Aviso
  perform pg_temp.plays(j, pg_temp.id(j, 'line', 1), 'GOALKEEPER');
  perform pg_temp.assert_that((pg_temp.att(j, pg_temp.id(j, 'gk', 2))).status = 'confirmed'
    and pg_temp.notices(j, pg_temp.id(j, 'gk', 2), 'waitlist_promoted') = 1
    and (pg_temp.att(j, pg_temp.id(j, 'idle', 1))).status = 'waitlisted'
    and private.event_occupancy(v_e) = 6, '8: uma vaga, uma promoção, um Aviso');
  raise notice 'PASS: ordem da fila (6 e 8)';
end $$;

-- quem cancelou a Presença: a edição não o traz de volta nem avisa
do $$
declare
  j jsonb := pg_temp.fx('qacancel', 6, 2, 6::smallint);
  v_p uuid := pg_temp.id(j, 'line', 1);
  r jsonb;
begin
  perform public.set_attendance_for_member(pg_temp.id(j, 'event'), v_p, 'cancelled');
  r := pg_temp.plays(j, v_p, 'GOALKEEPER');
  perform pg_temp.assert_that(r ->> 'new_status' is null and (pg_temp.att(j, v_p)).status = 'cancelled'
    and pg_temp.notices(j, v_p, 'attendance_changed') = 0, '13: Presença cancelada fica cancelada');
  raise notice 'PASS: Presença cancelada';
end $$;

-- saída e reentrada pela Solicitação, com o Evento publicado
do $$
declare
  j jsonb := pg_temp.fx('qareent', 6, 2, p_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_r uuid := pg_temp.id(j, 'racha');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_a uuid := pg_temp.id(j, 'absent', 1);
  v_req uuid;
  v_u uuid;
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform public.set_attendance_paid(v_e, v_a, null, true);
  perform pg_temp.sort_(j);
  foreach v_u in array array[v_p, v_a] loop
    perform pg_temp.as_(v_u);
    perform public.leave_racha(v_r);
    insert into public.join_request (racha_id, profile_id, plays_as) values (v_r, v_u, 'GOALKEEPER') returning id into v_req;
    perform pg_temp.as_(pg_temp.id(j, 'owner'));
    perform public.approve_join_request(v_req, null, false);
    perform pg_temp.assert_that((pg_temp.mem(j, v_u)).plays_as = 'GOALKEEPER' and (pg_temp.mem(j, v_u)).last_outfield_stars = 2,
      '5: volta como goleiro, com a nota de Linha guardada');
  end loop;
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, 'reentrada: a Meta não muda');
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that(pg_temp.credit(j, v_a) = 20 and pg_temp.credit(j, v_p) = 0, 'reentrada: Crédito por falta mantido');
  raise notice 'PASS: saída e reentrada como goleiro (5)';
end $$;

-- Avulso goleiro: não ocupa vaga, não paga, e a edição de um Membro não o afeta
do $$
declare
  j jsonb := pg_temp.fx('qaavulso', 6, 1, 6::smallint);
  v_e uuid := pg_temp.id(j, 'event');
  v_guest uuid;
begin
  perform public.add_guest(v_e, 'Avulso Gol', 'GOALKEEPER', null, null, null::smallint, false);
  select id into v_guest from public.event_guest where event_id = v_e;
  perform pg_temp.assert_that(private.event_occupancy(v_e) = 6, 'Avulso goleiro não ocupa vaga');
  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, null, %L, true)', v_e, v_guest)) = 'payment_exempt',
    'Avulso goleiro não paga');
  perform pg_temp.assert_that(pg_temp.plays(j, pg_temp.id(j, 'gk', 1), 'OUTFIELD') ->> 'new_status' = 'waitlisted'
    and (select did_attend is not null and left_at is null from public.event_guest where id = v_guest), 'o Avulso fica como estava');
  raise notice 'PASS: Avulso goleiro';
end $$;

-- Racha que passa de 7 para 8 com Solicitação pendente, e o caminho de volta
do $$
declare
  j jsonb := pg_temp.fx('qacresce', 1, 0, p_per_team => 7::smallint);
  v_r uuid := pg_temp.id(j, 'racha');
  v_u uuid[] := array[gen_random_uuid(), gen_random_uuid()];
  v_req uuid[];
  v_id uuid;
begin
  insert into auth.users (id, raw_user_meta_data)
  select u, jsonb_build_object('display_name', 'Pessoa Prova', 'birth_date', '1990-01-01', 'terms_accepted', true) from unnest(v_u) u;
  insert into public.join_request (racha_id, profile_id, plays_as, primary_position, secondary_position)
  values (v_r, v_u[1], 'OUTFIELD', 'MIDFIELDER', 'FORWARD') returning id into v_id;
  update public.racha set outfield_per_team = 8 where id = v_r;
  perform pg_temp.assert_that(pg_temp.err(format('select public.approve_join_request(%L, 3::smallint, false)', v_id)) = 'position_detail_required',
    '4: o Racha cresceu, falta a subdivisão');
  perform pg_temp.assert_that(pg_temp.err(format('select public.approve_join_request(%L, 3::smallint, false, ''CENTER_BACK'')', v_id)) = 'position_detail_mismatch',
    '4: subdivisão de outra Posição');
  perform public.approve_join_request(v_id, 3::smallint, false, 'ATTACKING_MID');
  perform pg_temp.assert_that((pg_temp.mem(j, v_u[1])).primary_position_detail = 'ATTACKING_MID', '4: aprovado com o que faltava');

  insert into public.join_request (racha_id, profile_id, plays_as, primary_position, secondary_position, primary_position_detail)
  values (v_r, v_u[2], 'OUTFIELD', 'DEFENDER', 'FORWARD', 'LEFT_BACK') returning id into v_id;
  update public.racha set outfield_per_team = 7 where id = v_r;
  perform public.approve_join_request(v_id, 3::smallint, false);
  perform pg_temp.assert_that((pg_temp.mem(j, v_u[2])).primary_position = 'DEFENDER', 'o Racha encolheu: aprova sem pedir nada');
  raise notice 'PASS: Racha que muda de tamanho com Solicitação pendente (4)';
end $$;

-- depois do fim do Evento, virar goleiro não apaga a dívida de quem faltou
do $$
declare
  j jsonb := pg_temp.fx('qafim', 6, 2, p_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_a uuid := pg_temp.id(j, 'absent', 1);
begin
  perform pg_temp.sort_(j);
  perform public.finish_event(v_e, true);
  perform pg_temp.plays(j, v_a, 'GOALKEEPER');
  perform pg_temp.assert_that((select a.plays_as = 'OUTFIELD' and not a.is_payment_exempt from public.list_event_attendance(v_e) a where a.profile_id = v_a),
    '17: encerrado, continua de Linha e devendo');
  perform public.set_attendance_paid(v_e, v_a, null, true);
  perform pg_temp.assert_that((pg_temp.fact(j, v_a)).cash_paid_amount = 20, '17: o Dono ainda marca o "pagou"');
  raise notice 'PASS: Evento encerrado (17)';
end $$;

-- Racha de 7 com Evento de 8: não pede subdivisão, e o Evento mostra a pendência até completar
do $$
declare
  j jsonb := pg_temp.fx('qasete', 3, 0, p_per_team => 8::smallint);
  v_e uuid := pg_temp.id(j, 'event');
  v_r uuid := pg_temp.id(j, 'racha');
  v_p uuid := pg_temp.id(j, 'line', 1);
begin
  update public.racha set outfield_per_team = 7 where id = v_r;
  perform pg_temp.as_(v_p);
  perform public.update_member(v_r, v_p, p_plays_as => 'OUTFIELD', p_primary_position => 'MIDFIELDER', p_secondary_position => 'DEFENDER');
  perform pg_temp.assert_that((select a.primary_layer is null and a.primary_position = 'MIDFIELDER' from public.list_event_attendance(v_e) a where a.profile_id = v_p),
    '15: no Evento de 8 a camada fica pendente');
  perform public.set_member_position_details(v_r, v_p, 'ATTACKING_MID', 'CENTER_BACK');
  perform pg_temp.assert_that((select a.primary_layer = 'ATTACKING_MID' from public.list_event_attendance(v_e) a where a.profile_id = v_p),
    '15: a folha da Presença completa');
  raise notice 'PASS: Racha de 7 com Evento de 8 (15)';
end $$;

-- Times publicados: a Volta usa o Sorteio; a Inclusão usa o Membro de agora e confere a vaga
do $$
declare
  j jsonb := pg_temp.fx('qapubl', 6, 2, 7::smallint, p_gk_absent => 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_o uuid := pg_temp.id(j, 'owner');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_g1 uuid := pg_temp.id(j, 'gk_absent', 1);
  v_g2 uuid := pg_temp.id(j, 'gk_absent', 2);
  r record;
begin
  perform pg_temp.sort_(j);
  perform public.leave_event_sort(v_e, v_p);
  perform pg_temp.plays(j, v_p, 'GOALKEEPER');
  -- 18: dois goleiros que não vieram viram Linha; as vagas não mudam e a Volta não é barrada
  perform pg_temp.plays(j, v_g1, 'OUTFIELD');
  perform pg_temp.plays(j, v_g2, 'OUTFIELD');
  perform pg_temp.assert_that(private.event_occupancy(v_e) = 5, '18: vagas iguais: ' || private.event_occupancy(v_e));
  perform public.return_event_sort_player(v_e, v_p);
  select * into r from public.list_event_attendance(v_e) a where a.profile_id = v_p;
  perform pg_temp.assert_that(r.plays_as = 'OUTFIELD' and r.primary_position = 'DEFENDER' and r.stars = 2 and r.status = 'confirmed',
    '19: volta de Linha, com a Posição e as Estrelas do Sorteio');
  -- 20: Mensalista que era goleiro ocupa a 7ª vaga e o mês passa a cobrir; o próximo é recusado
  perform public.set_monthly_pass(pg_temp.id(j, 'racha'), v_g1, pg_temp.month_(j), true);
  perform pg_temp.assert_that(pg_temp.money(j, v_g1) is null, '20: goleiro no Evento, o mês ainda não cobre');
  perform public.include_event_sort_member(v_e, v_g1);
  perform pg_temp.assert_that((pg_temp.att(j, v_g1)).event_plays_as = 'OUTFIELD' and private.event_occupancy(v_e) = 7
    and (pg_temp.fact(j, v_g1)).monthly_coverage_month is not null and private.count_present_payers(v_e) = 1, '20: Inclusão como Linha, com o mês');
  perform pg_temp.assert_that(pg_temp.err(format('select public.include_event_sort_member(%L, %L)', v_e, v_g2)) = 'spot_limit',
    '20: sem vaga de linha, recusa');
  perform pg_temp.assert_that((pg_temp.att(j, v_g2)).event_plays_as = 'GOALKEEPER', '20: recusada, nada muda');
  raise notice 'PASS: Volta e Inclusão com Times publicados (18 a 20)';
end $$;

rollback;
