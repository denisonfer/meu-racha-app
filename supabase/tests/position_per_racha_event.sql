-- Posição por Racha, T1: o papel no Evento (critérios 16 a 20 da spec de 23/12/2026).
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/position_per_racha_event.sql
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

-- muda o Onde joga do Membro direto na tabela, sem passar por Editar Membro
create function pg_temp.flip(j jsonb, p_profile uuid, p_plays_as public.plays_as) returns void
language sql as $$
  update public.member m set
    plays_as = p_plays_as,
    primary_position = case when p_plays_as = 'OUTFIELD' then 'ANY'::public.position end,
    secondary_position = null, primary_position_detail = null, secondary_position_detail = null,
    stars = case when p_plays_as = 'OUTFIELD' then 5 end, is_super_star = false
  where m.racha_id = pg_temp.id(j, 'racha') and m.profile_id = p_profile;
$$;

create function pg_temp.published_left(j jsonb, p_profile uuid) returns jsonb
language sql as $$
  select x from jsonb_array_elements(private.event_sort_published_json(pg_temp.id(j, 'event')) -> 'left') x
  where x ->> 'profile_id' = p_profile::text;
$$;

-- ============================================================
-- Legado: Sorteio confirmado antes da migration
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('evlegado', 7, 3, p_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_keeper uuid;
  v_keeper_active uuid;
  v_left uuid := pg_temp.id(j, 'line', 1);
  v_active uuid := pg_temp.id(j, 'line', 2);
begin
  perform pg_temp.sort_(j);
  perform public.start_event_match(v_e);
  select l.profile_id into v_keeper from public.event_match_lineup l
  where l.event_id = v_e and l.role = 'GOALKEEPER' and l.left_at is null order by l.profile_id limit 1;
  perform pg_temp.assert_that(v_keeper is not null, 'preparo: há goleiro em campo');
  perform public.leave_event_sort(v_e, v_keeper);
  perform public.leave_event_sort(v_e, v_left);
  select k.profile_id into v_keeper_active from public.event_sort_goalkeeper k where k.event_id = v_e limit 1;

  -- o Membro diz o contrário do Sorteio: quem tem registro vale o registro
  perform pg_temp.flip(j, v_keeper, 'OUTFIELD');
  perform pg_temp.flip(j, v_keeper_active, 'OUTFIELD');
  perform pg_temp.flip(j, v_left, 'GOALKEEPER');
  perform pg_temp.flip(j, v_active, 'GOALKEEPER');
  update public.event_attendance set event_plays_as = null where event_id = v_e;

  -- mesmo bloco da migration 20261223100000 (copiado: ela já rodou neste banco), restrito ao v_e
  update public.event_attendance ea
  set event_plays_as = coalesce(
    (select 'OUTFIELD'::public.plays_as
     from public.event_sort_team_player tp
     where tp.event_id = ea.event_id and tp.person_id = ea.profile_id and tp.left_at is null),
    (select 'GOALKEEPER'::public.plays_as
     from public.event_sort_goalkeeper k
     where k.event_id = ea.event_id and k.person_id = ea.profile_id),
    (select x.plays_as
     from (
       select tp.entered_at, tp.left_at, 'OUTFIELD'::public.plays_as as plays_as
       from public.event_sort_team_player tp
       where tp.event_id = ea.event_id and tp.person_id = ea.profile_id
       union all
       select l.entered_at, l.left_at, l.role::text::public.plays_as
       from public.event_match_lineup l
       where l.event_id = ea.event_id and l.person_id = ea.profile_id
     ) x
     order by x.entered_at desc, x.left_at desc nulls first
     limit 1),
    m.plays_as
  )
  from public.event e
  join public.event_sort s on s.event_id = e.id and s.status = 'confirmed'
  join public.member m on m.racha_id = e.racha_id
  where ea.event_id = e.id and m.profile_id = ea.profile_id and e.id = v_e;

  perform pg_temp.assert_that((pg_temp.att(j, v_active)).event_plays_as = 'OUTFIELD', 'legado: Linha ativo');
  perform pg_temp.assert_that((pg_temp.att(j, v_left)).event_plays_as = 'OUTFIELD', 'legado: Linha que saiu');
  perform pg_temp.assert_that((pg_temp.att(j, v_keeper_active)).event_plays_as = 'GOALKEEPER', 'legado: goleiro ativo');
  perform pg_temp.assert_that((pg_temp.att(j, v_keeper)).event_plays_as = 'GOALKEEPER', 'legado: goleiro que saiu');
  perform pg_temp.assert_that((pg_temp.att(j, pg_temp.id(j, 'absent', 1))).event_plays_as = 'OUTFIELD',
    'legado: confirmado fora dos Times vale o Membro');
  perform pg_temp.assert_that(not exists (
    select 1 from public.event_attendance ea join public.event_sort s on s.event_id = ea.event_id and s.status = 'confirmed'
    where ea.event_plays_as is null), 'nenhuma Presença de Evento com Sorteio confirmado ficou sem papel');
  raise notice 'PASS: legado (critério 16)';
end $$;

-- ============================================================
-- 16, 17, 18: o papel congela ao confirmar; vagas e pagou não mudam
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('evcongela', 9, 2, 10::smallint, p_absent => 1, p_gk_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_line uuid := pg_temp.id(j, 'line', 1);
  v_absent uuid := pg_temp.id(j, 'absent', 1);
  v_gk_absent uuid := pg_temp.id(j, 'gk_absent', 1);
  r record;
begin
  perform pg_temp.assert_that((pg_temp.att(j, v_line)).event_plays_as is null, 'antes de confirmar vale o Membro');
  perform pg_temp.flip(j, v_gk_absent, 'OUTFIELD');
  perform pg_temp.assert_that(private.event_occupancy(v_e) = 11, 'antes de confirmar, a ocupação segue o Membro');
  perform pg_temp.flip(j, v_gk_absent, 'GOALKEEPER');
  perform pg_temp.sort_(j);
  perform pg_temp.assert_that((select count(*) from public.event_attendance where event_id = v_e and event_plays_as is null) = 0,
    'confirmar grava o papel de toda Presença, dentro ou fora dos Times');

  perform pg_temp.flip(j, v_gk_absent, 'OUTFIELD');
  perform pg_temp.assert_that(private.event_occupancy(v_e) = 10, '18: as vagas continuam 10 de 10');
  perform public.leave_event_sort(v_e, v_line);
  perform pg_temp.assert_that(pg_temp.err(format('select public.return_event_sort_player(%L, %L)', v_e, v_line)) = 'ok',
    '18: a Volta de outra pessoa não é barrada');
  raise notice 'PASS: vagas do Evento publicado (critério 18)';

  perform pg_temp.flip(j, v_absent, 'GOALKEEPER');
  perform pg_temp.assert_that(not private.is_member_payment_exempt(v_e, v_absent), '17: não vira isento');
  select * into r from public.list_event_attendance(v_e) l where l.profile_id = v_absent;
  perform pg_temp.assert_that(r.plays_as = 'OUTFIELD' and not r.is_payment_exempt and r.primary_position is null and r.stars is null,
    '17: aparece só como Linha');
  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, true)', v_e, v_absent)) = 'ok',
    '17: o Dono marca o pagou');
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, false)', v_e, v_absent)) = 'ok'
    and pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, true)', v_e, v_absent)) = 'ok',
    '17: também com o Evento encerrado');
  raise notice 'PASS: faltou de Linha continua devendo (critério 17)';
end $$;

-- ============================================================
-- 19: Presença e Volta com os dados do Sorteio
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('evvolta', 10, 2, p_per_team => 8::smallint);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_g uuid := pg_temp.id(j, 'gk', 1);
  v_before public.event_sort_team_player;
  v_after public.event_sort_team_player;
  r record;
begin
  perform pg_temp.sort_(j);
  select * into v_before from public.event_sort_team_player where event_id = v_e and person_id = v_p;
  perform pg_temp.flip(j, v_p, 'GOALKEEPER');
  perform pg_temp.flip(j, v_g, 'OUTFIELD');

  select * into r from public.list_event_attendance(v_e) l where l.profile_id = v_p;
  perform pg_temp.assert_that(r.plays_as = 'OUTFIELD' and r.stars = 2 and r.primary_position = 'DEFENDER'
    and r.secondary_position = 'MIDFIELDER' and r.primary_layer = 'LEFT_BACK', '19: a Presença mostra a Posição do Sorteio');

  perform public.leave_event_sort(v_e, v_p);
  select * into r from public.list_event_attendance(v_e) l where l.profile_id = v_p;
  perform pg_temp.assert_that(r.plays_as = 'OUTFIELD' and r.primary_layer = 'LEFT_BACK', '19: também depois da Saída');
  perform pg_temp.assert_that(pg_temp.published_left(j, v_p) ->> 'plays_as' = 'OUTFIELD'
    and pg_temp.published_left(j, v_p) -> 'needs_inclusion' = 'false'::jsonb, '19: em Saíram, Linha com Volta');
  perform public.return_event_sort_player(v_e, v_p);
  select * into v_after from public.event_sort_team_player where event_id = v_e and person_id = v_p and left_at is null;
  perform pg_temp.assert_that(v_after.stars_snapshot = v_before.stars_snapshot
    and v_after.primary_position_snapshot = 'DEFENDER' and v_after.secondary_position_snapshot = 'MIDFIELDER'
    and v_after.primary_position_detail_snapshot = 'LEFT_BACK' and v_after.secondary_position_detail_snapshot = 'DEFENSIVE_MID',
    '19: volta com Posição, subdivisão e Estrelas do Sorteio');

  perform public.leave_event_sort(v_e, v_g);
  perform public.return_event_sort_player(v_e, v_g);
  perform pg_temp.assert_that(exists (select 1 from public.event_sort_goalkeeper where event_id = v_e and person_id = v_g)
    and not exists (select 1 from public.event_sort_team_player where event_id = v_e and person_id = v_g),
    '19: o goleiro volta como goleiro');
  raise notice 'PASS: Presença e Volta com os dados do Sorteio (critério 19)';
end $$;

-- ============================================================
-- 20: Inclusão usa o Membro de agora
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('evinclui', 7, 2, 8::smallint, p_absent => 1, p_gk_absent => 2, p_idle => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_gk1 uuid := pg_temp.id(j, 'gk_absent', 1);
  v_gk2 uuid := pg_temp.id(j, 'gk_absent', 2);
  v_absent uuid := pg_temp.id(j, 'absent', 1);
begin
  perform pg_temp.pass(j, v_gk1);
  perform pg_temp.pass(j, v_absent);
  perform private.sync_monthly_coverage_for_member(v_e, v_gk1);
  perform private.sync_monthly_coverage_for_member(v_e, v_absent);
  perform pg_temp.sort_(j);
  perform pg_temp.assert_that(private.event_occupancy(v_e) = 8, 'preparo: 8 de 8');
  perform pg_temp.assert_that((pg_temp.fact(j, v_gk1)).event_id is null
    and (pg_temp.fact(j, v_absent)).monthly_coverage_month is not null, 'preparo: o mês cobre só o de linha');

  perform pg_temp.flip(j, v_gk1, 'OUTFIELD');
  perform pg_temp.assert_that(pg_temp.err(format('select public.include_event_sort_member(%L, %L)', v_e, v_gk1)) = 'spot_limit',
    '20: goleiro que virou Linha sem vaga é recusado');
  perform pg_temp.assert_that((pg_temp.att(j, v_gk1)).event_plays_as = 'GOALKEEPER' and not (pg_temp.att(j, v_gk1)).did_attend,
    '20: a recusa não grava nada');

  perform pg_temp.flip(j, v_absent, 'GOALKEEPER');
  perform public.include_event_sort_member(v_e, v_absent);
  perform pg_temp.assert_that((pg_temp.att(j, v_absent)).event_plays_as = 'GOALKEEPER' and private.event_occupancy(v_e) = 7
    and exists (select 1 from public.event_sort_goalkeeper where event_id = v_e and person_id = v_absent),
    '20: Linha que virou goleiro entra no gol e libera a vaga');
  perform pg_temp.assert_that((pg_temp.fact(j, v_absent)).monthly_coverage_month is null, '20: o mês deixa de cobrir');

  perform public.include_event_sort_member(v_e, v_gk1);
  perform pg_temp.assert_that((pg_temp.att(j, v_gk1)).event_plays_as = 'OUTFIELD' and private.event_occupancy(v_e) = 8
    and exists (select 1 from public.event_sort_team_player where event_id = v_e and person_id = v_gk1 and stars_snapshot = 5),
    '20: goleiro que virou Linha entra num Time com a Posição de agora');
  perform pg_temp.assert_that((pg_temp.fact(j, v_gk1)).monthly_coverage_month is not null and (pg_temp.fact(j, v_gk1)).did_attend,
    '20: o mês passa a cobrir');

  -- a mesma pessoa, já nos Times, não muda mais
  perform pg_temp.flip(j, v_gk1, 'GOALKEEPER');
  perform pg_temp.assert_that(private.event_member_plays_as(v_e, v_gk1) = 'OUTFIELD', '20: dali em diante o papel é do Evento');

  -- goleiro sem mudança entra com o Evento lotado
  perform public.include_event_sort_member(v_e, v_gk2);
  perform pg_temp.assert_that(private.event_occupancy(v_e) = 8, '20: goleiro segue sem ocupar vaga');

  -- quem não tinha Presença grava o papel na entrada
  perform pg_temp.flip(j, pg_temp.id(j, 'idle', 1), 'GOALKEEPER');
  perform public.include_event_sort_member(v_e, pg_temp.id(j, 'idle', 1));
  perform pg_temp.assert_that((pg_temp.att(j, pg_temp.id(j, 'idle', 1))).event_plays_as = 'GOALKEEPER',
    '20: sem Presença anterior, o papel é gravado');
  raise notice 'PASS: Inclusão troca o papel nos dois sentidos (critério 20)';
end $$;

-- pagou à mão como goleiro pagante, virou Linha e ganhou vaga na Inclusão
do $$
declare
  j jsonb := pg_temp.fx('evincluipago', 7, 2, null, true, p_gk_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_gk uuid := pg_temp.id(j, 'gk_absent', 1);
begin
  perform pg_temp.sort_(j);
  perform public.set_attendance_paid(v_e, v_gk, null, true);
  update public.event_payment_fact set had_slot_since_payment = false where event_id = v_e and profile_id = v_gk;
  perform pg_temp.flip(j, v_gk, 'OUTFIELD');
  perform public.include_event_sort_member(v_e, v_gk);
  perform pg_temp.assert_that((pg_temp.fact(j, v_gk)).had_slot_since_payment, '20: quem passa a ocupar vaga marca o pagamento com vaga');
  raise notice 'PASS: Inclusão marca o pagamento com vaga (critério 20)';
end $$;

-- confirmou, saiu sem ter tido lugar e chegou depois
do $$
declare
  j jsonb := pg_temp.fx('evsemlugar', 7, 2, 8::smallint, p_absent => 1, p_gk_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_absent uuid := pg_temp.id(j, 'absent', 1);
  v_gk uuid := pg_temp.id(j, 'gk_absent', 1);
  v_placed uuid := pg_temp.id(j, 'line', 1);
begin
  perform pg_temp.sort_(j);
  perform public.leave_event_sort(v_e, v_absent);
  perform public.leave_event_sort(v_e, v_gk);
  perform public.leave_event_sort(v_e, v_placed);
  perform pg_temp.assert_that(pg_temp.published_left(j, v_absent) -> 'needs_inclusion' = 'true'::jsonb
    and pg_temp.published_left(j, v_gk) -> 'needs_inclusion' = 'true'::jsonb
    and pg_temp.published_left(j, v_placed) -> 'needs_inclusion' = 'false'::jsonb, '20: o app sabe qual ação oferecer');
  perform pg_temp.assert_that(pg_temp.err(format('select public.return_event_sort_player(%L, %L)', v_e, v_absent)) = 'not_left'
    and pg_temp.err(format('select public.return_event_sort_player(%L, %L)', v_e, v_gk)) = 'not_left',
    '20: a Volta recusa quem nunca teve lugar');
  perform pg_temp.assert_that(pg_temp.err(format('select public.include_event_sort_member(%L, %L)', v_e, v_placed)) = 'use_return',
    '20: quem teve lugar volta pela Volta');

  perform public.return_event_sort_player(v_e, v_placed);
  perform pg_temp.flip(j, v_gk, 'OUTFIELD');
  perform public.include_event_sort_member(v_e, v_gk);
  perform pg_temp.assert_that((pg_temp.att(j, v_gk)).event_plays_as = 'OUTFIELD' and (pg_temp.att(j, v_gk)).status = 'confirmed'
    and private.event_occupancy(v_e) = 8, '20: entra com o Onde joga de agora');
  perform pg_temp.assert_that(pg_temp.err(format('select public.include_event_sort_member(%L, %L)', v_e, v_absent)) = 'spot_limit',
    '20: a vaga de linha é conferida');
  perform pg_temp.flip(j, v_absent, 'GOALKEEPER');
  perform public.include_event_sort_member(v_e, v_absent);
  perform pg_temp.assert_that((pg_temp.att(j, v_absent)).event_plays_as = 'GOALKEEPER', '20: goleiro não disputa a vaga');
  raise notice 'PASS: quem saiu sem ter tido lugar entra por Inclusão (critério 20)';
end $$;

-- o aviso de Editar Membro lê a regra do Evento, não a do Racha
do $$
declare
  j jsonb := pg_temp.fx('regra', 1, 0);
  v_r uuid := pg_temp.id(j, 'racha');
  v_e uuid := pg_temp.id(j, 'event');
begin
  update public.racha set goalkeeper_pays = true where id = v_r;
  perform pg_temp.as_(pg_temp.id(j, 'line', 1));
  perform pg_temp.assert_that(
    (select not o.goalkeeper_pays from public.list_open_events(v_r) o where o.id = v_e),
    'list_open_events: goalkeeper_pays do Evento, visível ao Jogador');
  raise notice 'PASS: Goleiro paga do Evento em list_open_events';
end $$;

-- os auxiliares não são chamáveis pelo app
do $$
begin
  perform pg_temp.assert_that(not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in ('event_member_plays_as', 'event_member_position', 'event_sort_needs_inclusion', 'event_sort_place_player')
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
  ), 'auxiliares sem execute para o app');
  raise notice 'PASS: auxiliares privados';
end $$;

rollback;
