-- Posição por Racha, T4: Solicitação, criação e Perfil (critérios 1 a 5 da spec de 23/12/2026).
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/position_per_racha_join.sql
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

create function pg_temp.new_user() returns uuid
language plpgsql as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, raw_user_meta_data)
  values (v_id, '{"display_name": "Pessoa Nova", "birth_date": "1990-01-01", "terms_accepted": true}');
  return v_id;
end $$;

create function pg_temp.new_racha(p_plays text, p_per_team integer default 5) returns text
language sql as $$
  select format('select id from public.create_racha(''Racha Novo'', %s::smallint, ''WINNER_STAYS'', 2::smallint,
    ''BOTH_OUT'', ''TEAM_ORDER'', false, ''Quadra''%s)', p_per_team, p_plays);
$$;

create function pg_temp.mem(p_racha uuid, p_profile uuid) returns public.member
language sql as $$
  select m from public.member m where m.racha_id = p_racha and m.profile_id = p_profile;
$$;

-- ============================================================
-- 1: Cadastro sem posição
-- ============================================================
do $$
declare
  v_new uuid := pg_temp.new_user();
begin
  perform pg_temp.assert_that(exists (select 1 from public.profile where id = v_new), '1: o Cadastro conclui sem posição');
  perform pg_temp.assert_that(not exists (
    select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = 'profile'
      and c.column_name in ('plays_as', 'primary_position', 'secondary_position')), '1: o Perfil não tem posição');
  perform pg_temp.assert_that(not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosrc ~ '\mv_profile\.(plays_as|primary_position|secondary_position)'),
    '1: nenhuma função lê a posição do Perfil');
  perform pg_temp.as_(v_new);
  perform pg_temp.assert_that(public.get_my_profile_card() is null, '1: sem Racha não há Card nem sigla');
  raise notice 'PASS: Cadastro sem posição (critério 1)';
end $$;

-- ============================================================
-- 2: criar Racha
-- ============================================================
do $$
declare
  v_u uuid := pg_temp.new_user();
  v_big uuid := pg_temp.new_user();
  v_small uuid := pg_temp.new_user();
  v_r uuid;
begin
  perform pg_temp.as_(v_u);
  perform pg_temp.assert_that(pg_temp.err(pg_temp.new_racha('')) = 'position_required', '2: sem Onde joga, recusa');
  perform pg_temp.assert_that(pg_temp.err(pg_temp.new_racha(', p_plays_as => ''GOALKEEPER'', p_primary_position => ''ANY''')) = 'position_invalid',
    '2: Gol não tem Posição');
  execute pg_temp.new_racha(', p_plays_as => ''GOALKEEPER''') into v_r;
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_u)).plays_as = 'GOALKEEPER' and (pg_temp.mem(v_r, v_u)).stars is null
    and (pg_temp.mem(v_r, v_u)).role = 'OWNER', '2: Dono goleiro naquele Racha');

  perform pg_temp.as_(v_big);
  perform pg_temp.assert_that(pg_temp.err(pg_temp.new_racha(', p_plays_as => ''OUTFIELD'', p_primary_position => ''DEFENDER'', p_secondary_position => ''FORWARD''', 8))
    = 'position_detail_required', '2: Racha de 8 a 10 já pede a subdivisão');
  execute pg_temp.new_racha(', p_plays_as => ''OUTFIELD'', p_primary_position => ''DEFENDER'', p_secondary_position => ''FORWARD'', p_primary_position_detail => ''CENTER_BACK''', 8) into v_r;
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_big)).primary_position_detail = 'CENTER_BACK' and (pg_temp.mem(v_r, v_big)).stars = 3, '2: subdivisão gravada');

  perform pg_temp.as_(v_small);
  execute pg_temp.new_racha(', p_plays_as => ''OUTFIELD'', p_primary_position => ''DEFENDER'', p_secondary_position => ''FORWARD'', p_primary_position_detail => ''CENTER_BACK''', 7) into v_r;
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_small)).primary_position_detail is null, '2: Racha de 3 a 7 não guarda subdivisão');
  raise notice 'PASS: criar Racha com a posição (critério 2)';
end $$;

-- ============================================================
-- 3 e RLS: a Solicitação pelo app
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('sopedido', 2, 0, p_per_team => 8::smallint);
  v_r uuid := pg_temp.id(j, 'racha');
  v_o uuid := pg_temp.id(j, 'owner');
  v_u uuid := pg_temp.new_user();
  v_first uuid;
  v_req uuid;
  r record;
begin
  perform pg_temp.as_(v_u);
  execute pg_temp.new_racha(', p_plays_as => ''GOALKEEPER''') into v_first;

  set local role authenticated;
  perform pg_temp.assert_that(pg_temp.err(format('insert into public.join_request (racha_id) values (%L)', v_r)) = 'position_required',
    '3: o pedido exige Onde joga');
  perform pg_temp.assert_that(pg_temp.err(format('insert into public.join_request (racha_id, plays_as) values (%L, ''OUTFIELD'')', v_r)) = 'position_invalid',
    '3: Linha exige Posição');
  perform pg_temp.assert_that(pg_temp.err(format('insert into public.join_request (racha_id, plays_as, primary_position, secondary_position) values (%L, ''OUTFIELD'', ''DEFENDER'', ''FORWARD'')', v_r))
    = 'position_detail_required', '3: Racha de 8 a 10 exige subdivisão');
  perform pg_temp.assert_that(pg_temp.err(format('insert into public.join_request (racha_id, profile_id, plays_as) values (%L, %L, ''GOALKEEPER'')', v_r, v_o))
    like 'permission denied%', 'RLS: ninguém pede em nome de outro');
  insert into public.join_request (racha_id, plays_as, primary_position, secondary_position, primary_position_detail)
  values (v_r, 'OUTFIELD', 'DEFENDER', 'FORWARD', 'RIGHT_BACK') returning id into v_req;
  perform pg_temp.assert_that(pg_temp.err(format('update public.join_request set plays_as = ''GOALKEEPER'' where id = %L', v_req)) like 'permission denied%',
    'RLS: o pedido enviado não é editável');
  perform pg_temp.assert_that((select count(*) from public.join_request where id = v_req) = 1, 'RLS: a pessoa lê o próprio pedido');
  perform pg_temp.as_(pg_temp.id(j, 'line', 1));
  perform pg_temp.assert_that((select count(*) from public.join_request where id = v_req) = 0
    and pg_temp.err(format('select public.list_join_requests(%L)', v_r)) = 'not_allowed', 'RLS: Jogador não lê o pedido dos outros');
  perform pg_temp.as_(v_first);
  perform pg_temp.assert_that((select count(*) from public.join_request where id = v_req) = 0, 'RLS: quem é de fora não lê');

  perform pg_temp.as_(v_o);
  select * into r from public.list_join_requests(v_r);
  perform pg_temp.assert_that(r.id = v_req and r.plays_as = 'OUTFIELD' and r.primary_position = 'DEFENDER'
    and r.secondary_position = 'FORWARD' and r.primary_position_detail = 'RIGHT_BACK' and r.secondary_position_detail is null,
    '3: Dono vê Onde joga, Posição e subdivisão');
  perform public.approve_join_request(v_req, 4::smallint, false);
  reset role;
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_u)).plays_as = 'OUTFIELD' and (pg_temp.mem(v_r, v_u)).primary_position_detail = 'RIGHT_BACK'
    and (pg_temp.mem(v_r, v_u)).stars = 4, '3: a aprovação cria o Membro com esses dados');
  perform pg_temp.assert_that((pg_temp.mem(v_first, v_u)).plays_as = 'GOALKEEPER', '3: o primeiro Racha continua mostrando Gol');
  raise notice 'PASS: Solicitação com a posição e RLS (critério 3)';
end $$;

-- ============================================================
-- 4: pedido de antes desta versão
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('soantigo', 1, 0, p_per_team => 8::smallint);
  v_r uuid := pg_temp.id(j, 'racha');
  v_full uuid := pg_temp.new_user();
  v_missing uuid := pg_temp.new_user();
  v_req uuid;
begin
  -- como a migration deixa o pedido: posição do Perfil e só a subdivisão que ainda combina
  insert into public.join_request (racha_id, profile_id, plays_as, primary_position, secondary_position, primary_position_detail, secondary_position_detail)
  values (v_r, v_full, 'OUTFIELD', 'DEFENDER', 'MIDFIELDER', 'LEFT_BACK', 'ATTACKING_MID'),
         (v_r, v_missing, 'OUTFIELD', 'DEFENDER', 'MIDFIELDER', 'LEFT_BACK', 'ATTACKING_MID');
  update public.join_request set secondary_position_detail = null where racha_id = v_r and profile_id = v_missing;

  select id into v_req from public.join_request where racha_id = v_r and profile_id = v_full;
  perform public.approve_join_request(v_req, 3::smallint, false);
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_full)).secondary_position_detail = 'ATTACKING_MID', '4: pedido completo aprova direto');

  select id into v_req from public.join_request where racha_id = v_r and profile_id = v_missing;
  perform pg_temp.assert_that(pg_temp.err(format('select public.approve_join_request(%L, 3::smallint, false)', v_req)) = 'position_detail_required',
    '4: sem a subdivisão, a aprovação não conclui');
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_missing)).id is null
    and (select status from public.join_request where id = v_req) = 'PENDING', '4: a recusa não grava nada');
  perform pg_temp.assert_that(pg_temp.err(format('select public.approve_join_request(%L, 3::smallint, false, null, ''LEFT_BACK'')', v_req)) = 'position_detail_mismatch',
    '4: subdivisão de outra Posição');
  perform public.approve_join_request(v_req, 3::smallint, false, 'CENTER_BACK', 'DEFENSIVE_MID');
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_missing)).secondary_position_detail = 'DEFENSIVE_MID'
    and (pg_temp.mem(v_r, v_missing)).primary_position_detail = 'LEFT_BACK', '4: quem aprova completa só o que falta');
  raise notice 'PASS: Solicitação antiga completa e sem subdivisão (critério 4)';
end $$;

-- ============================================================
-- 5: saiu e pediu de novo com outra posição
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('sovolta', 2, 0);
  v_r uuid := pg_temp.id(j, 'racha');
  v_o uuid := pg_temp.id(j, 'owner');
  v_l uuid := pg_temp.id(j, 'line', 1);
  v_req uuid;
begin
  perform public.update_member(v_r, v_l, p_stars => 5::smallint, p_super_star => true);
  perform pg_temp.as_(v_l);
  perform public.leave_racha(v_r);
  insert into public.join_request (racha_id, profile_id, plays_as) values (v_r, v_l, 'GOALKEEPER') returning id into v_req;
  perform pg_temp.as_(v_o);
  perform public.approve_join_request(v_req, 3::smallint, false);
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_l)).plays_as = 'GOALKEEPER' and (pg_temp.mem(v_r, v_l)).primary_position is null
    and (pg_temp.mem(v_r, v_l)).stars is null, '5: vale a posição da nova Solicitação');
  perform public.update_member(v_r, v_l, p_plays_as => 'OUTFIELD', p_primary_position => 'ANY');
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_l)).stars = 5 and (pg_temp.mem(v_r, v_l)).is_super_star,
    '5: a reentrada no Gol não apaga a nota guardada');

  -- já goleiro, sai e reentra no Gol: a guardada continua
  perform public.update_member(v_r, v_l, p_plays_as => 'GOALKEEPER');
  perform pg_temp.as_(v_l);
  perform public.leave_racha(v_r);
  insert into public.join_request (racha_id, profile_id, plays_as) values (v_r, v_l, 'GOALKEEPER') returning id into v_req;
  perform pg_temp.as_(v_o);
  perform public.approve_join_request(v_req, null, null);
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_l)).last_outfield_stars = 5 and (pg_temp.mem(v_r, v_l)).last_outfield_super_star,
    '5: de goleiro para goleiro, a guardada continua');

  -- reentra na Linha: vale a nota de quem aprova
  perform pg_temp.as_(v_l);
  perform public.leave_racha(v_r);
  insert into public.join_request (racha_id, profile_id, plays_as, primary_position) values (v_r, v_l, 'OUTFIELD', 'ANY') returning id into v_req;
  perform pg_temp.as_(v_o);
  perform public.approve_join_request(v_req, 2::smallint, false);
  perform pg_temp.assert_that((pg_temp.mem(v_r, v_l)).stars = 2 and not (pg_temp.mem(v_r, v_l)).is_super_star, '5: na Linha vale a nota da aprovação');
  raise notice 'PASS: nova Solicitação com outra posição (critério 5)';
end $$;

-- ============================================================
-- Regra 8.7: Card de quem virou goleiro sai sem sigla; apagar a conta sem as colunas
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('socard', 2, 0);
  v_r uuid := pg_temp.id(j, 'racha');
  v_l uuid := pg_temp.id(j, 'line', 1);
begin
  perform public.update_member(v_r, v_l, p_plays_as => 'GOALKEEPER');
  perform pg_temp.assert_that((select c.primary_position is null and c.plays_as = 'GOALKEEPER'
    from private.racha_member_cards(v_r) c where c.profile_id = v_l), '8.7: Card de quem virou goleiro sem a sigla da Posição');

  perform pg_temp.as_(v_l);
  perform public.delete_my_account();
  perform pg_temp.assert_that((select p.anonymized_at is not null and p.display_name = 'Conta apagada' from public.profile p where p.id = v_l)
    and (pg_temp.mem(v_r, v_l)).last_outfield_stars is null and not (pg_temp.mem(v_r, v_l)).last_outfield_super_star,
    'apagar a conta conclui e limpa a nota guardada');
  raise notice 'PASS: Card sem sigla e conta apagada';
end $$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['create_racha', 'approve_join_request', 'list_join_requests'] loop
    perform pg_temp.assert_that((select count(*) = 1 and bool_and(has_function_privilege('authenticated', p.oid, 'execute')
        and not has_function_privilege('anon', p.oid, 'execute') and p.prosecdef and p.proconfig @> array['search_path=""'])
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v_fn), v_fn || ': uma assinatura, grants e search_path');
  end loop;
  raise notice 'PASS: assinaturas e grants';
end $$;

rollback;
