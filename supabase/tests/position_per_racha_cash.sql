-- Posição por Racha, T2: caixa do goleiro isento (critérios 25 a 30 da spec de 23/12/2026).
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/position_per_racha_cash.sql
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

create function pg_temp.credit(j jsonb, p_profile uuid) returns integer
language sql as $$
  select coalesce(sum(c.amount_delta), 0)::integer from public.racha_credit_entry c
  where c.racha_id = pg_temp.id(j, 'racha') and c.profile_id = p_profile;
$$;

create function pg_temp.receipt(j jsonb, p_profile uuid, p_status text) returns uuid
language sql as $$
  insert into public.payment_receipt (
    racha_id, event_id, profile_id, object_path, expected_amount,
    expected_pix_key, expected_pix_key_type, expected_holder, window_start, window_end, status)
  values (pg_temp.id(j, 'racha'), pg_temp.id(j, 'event'), p_profile, p_profile || '/' || gen_random_uuid() || '.jpg', 20,
    'ana@x.com', 'email', 'Ana Souza', now() - interval '1 day', now() + interval '1 day', p_status)
  returning id;
$$;

-- ============================================================
-- 25: a diária paga sai da Meta e do Crédito, e volta com a Linha
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('cxdiaria', 7, 2, p_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_absent uuid := pg_temp.id(j, 'absent', 1);
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform public.set_attendance_paid(v_e, v_absent, null, true);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, 'preparo: 1 pagante presente');

  perform pg_temp.flip(j, v_p, 'GOALKEEPER');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 0, '25: não conta na Meta');
  perform pg_temp.assert_that((pg_temp.fact(j, v_p)).cash_paid_amount = 20
    and (pg_temp.fact(j, v_p)).paid_marked_at is not null, '25: o Pagamento continua no histórico');
  perform pg_temp.flip(j, v_p, 'OUTFIELD');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, '25: de volta à Linha, volta a contar');

  -- quem faltou virou goleiro antes do Sorteio: sem Crédito por falta
  perform pg_temp.flip(j, v_absent, 'GOALKEEPER');
  perform pg_temp.sort_(j);
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 0, '25: goleiro isento que faltou não gera Crédito');
  -- acerto reaberto depois de mudar o Membro de volta: o papel do Evento é o que vale
  perform pg_temp.flip(j, v_absent, 'OUTFIELD');
  perform private.settle_event_credits(v_e);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 0, '25: reabrir o acerto não muda com a edição do Membro');
  raise notice 'PASS: diária do goleiro isento (critério 25)';
end $$;

-- fila: pagou, não teve vaga e virou goleiro isento; e o acerto anterior é limpo
do $$
declare
  j jsonb := pg_temp.fx('cxlimpa', 7, 2, p_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_absent uuid := pg_temp.id(j, 'absent', 1);
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform public.set_attendance_paid(v_e, v_absent, null, true);
  perform pg_temp.sort_(j);
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 20, 'preparo: a falta de Linha gerou Crédito');
  update public.event_attendance set event_plays_as = 'GOALKEEPER' where event_id = v_e and profile_id = v_absent;
  perform private.settle_event_credits(v_e);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 0, '25: o acerto do isento só limpa o anterior');
  raise notice 'PASS: acerto anterior do isento é limpo (critério 25)';
end $$;

-- ============================================================
-- 26 e 27: Mensalista nos dois sentidos
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('cxmensal', 7, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_g uuid := pg_temp.id(j, 'gk', 1);
  r record;
begin
  perform pg_temp.pass(j, v_p);
  perform pg_temp.pass(j, v_g);
  perform private.sync_monthly_coverage_for_member(v_e, v_p);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, 'preparo: Mensalista de Linha conta');

  -- a Meta não espera a sincronização da cobertura
  perform pg_temp.flip(j, v_p, 'GOALKEEPER');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 0, '26: não conta na Meta');
  perform private.sync_monthly_coverage_for_member(v_e, v_p);
  select * into r from public.list_event_attendance(v_e) l where l.profile_id = v_p;
  perform pg_temp.assert_that(not r.is_paid_effective and not r.is_monthly_pass and r.is_payment_exempt, '26: não aparece quitado');
  perform pg_temp.assert_that(exists (select 1 from public.racha_monthly_pass where profile_id = v_p), '26: o mês continua no Racha');
  perform pg_temp.flip(j, v_p, 'OUTFIELD');
  perform private.sync_monthly_coverage_for_member(v_e, v_p);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, '26: de volta à Linha, o mês volta a cobrir');

  perform pg_temp.flip(j, v_g, 'OUTFIELD');
  perform private.sync_monthly_coverage_for_member(v_e, v_g);
  perform pg_temp.assert_that((pg_temp.fact(j, v_g)).monthly_coverage_month is not null and private.count_present_payers(v_e) = 2,
    '27: goleiro que virou Linha fica coberto pelo mês');
  raise notice 'PASS: Mensalista nos dois sentidos (critérios 26 e 27)';
end $$;

-- ============================================================
-- Pagamento de goleiro anterior à isenção (fatia 1, critério 11)
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('cxlegado', 7, 2, p_goalkeeper_pays => true, p_gk_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_g uuid := pg_temp.id(j, 'gk', 1);
  v_absent uuid := pg_temp.id(j, 'gk_absent', 1);
  v_line uuid := pg_temp.id(j, 'line', 1);
begin
  perform public.set_attendance_paid(v_e, v_g, null, true);
  perform public.set_attendance_paid(v_e, v_absent, null, true);
  perform public.set_attendance_paid(v_e, v_line, null, true);
  update public.event set goalkeeper_pays = false where id = v_e;

  -- mesmo UPDATE da migration 20261223110000 (copiado: ela já rodou neste banco), restrito ao v_e
  update public.event_payment_fact f
  set paid_as_goalkeeper = true
  from public.event e
  where e.id = f.event_id
    and f.paid_marked_at is not null
    and private.is_payment_exempt(e, private.event_member_plays_as(e.id, f.profile_id))
    and e.id = v_e;

  perform pg_temp.assert_that((pg_temp.fact(j, v_g)).paid_as_goalkeeper and not (pg_temp.fact(j, v_line)).paid_as_goalkeeper,
    'legado: marca só o pagamento de goleiro isento');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 2, 'legado: o goleiro que pagou segue na Meta');
  perform pg_temp.sort_(j);
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 20, 'legado: a falta do goleiro que pagou gera Crédito');

  perform public.set_attendance_paid(v_e, v_g, null, false);
  perform pg_temp.assert_that(not coalesce((pg_temp.fact(j, v_g)).paid_as_goalkeeper, false), 'legado: desmarcar o pagou limpa a marca');
  raise notice 'PASS: pagamento de goleiro anterior à isenção (fatia 1, critério 11)';
end $$;

-- ============================================================
-- 25: Evento cancelado gera Crédito também para o isento
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('cxcancela', 7, 2);
  v_p uuid := pg_temp.id(j, 'line', 1);
begin
  perform public.set_attendance_paid(pg_temp.id(j, 'event'), v_p, null, true);
  perform pg_temp.flip(j, v_p, 'GOALKEEPER');
  perform public.cancel_event(pg_temp.id(j, 'event'));
  perform pg_temp.assert_that(pg_temp.credit(j, v_p) = 20, '25: cancelado, a diária paga vira Crédito');
  raise notice 'PASS: Evento cancelado (critério 25)';
end $$;

-- ============================================================
-- Sair e reentrar como goleiro não muda o caixa do Evento publicado
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('cxreentra', 7, 2, p_absent => 1);
  v_e uuid := pg_temp.id(j, 'event');
  v_r uuid := pg_temp.id(j, 'racha');
  v_o uuid := pg_temp.id(j, 'owner');
  v_p uuid := pg_temp.id(j, 'line', 1);
  v_absent uuid := pg_temp.id(j, 'absent', 1);
  v_month uuid := pg_temp.id(j, 'line', 2);
  v_u uuid;
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform public.set_attendance_paid(v_e, v_absent, null, true);
  perform pg_temp.pass(j, v_month);
  perform private.sync_monthly_coverage_for_member(v_e, v_month);
  perform pg_temp.sort_(j);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 2, 'preparo: diária e mês na Meta');

  foreach v_u in array array[v_p, v_absent, v_month] loop
    perform pg_temp.as_(v_u);
    perform public.leave_racha(v_r);
    perform pg_temp.assert_that(private.count_present_payers(v_e) = 2, 'saída sem reentrar: a Meta não muda');
    perform pg_temp.flip(j, v_u, 'GOALKEEPER');
    update public.member set is_active = true where racha_id = v_r and profile_id = v_u;
    perform private.sync_monthly_coverage_for_member(v_e, v_u);
  end loop;
  perform pg_temp.as_(v_o);
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 2, 'reentrada: a Meta não muda');
  perform public.finish_event(v_e, true);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 20, 'reentrada: o Crédito por falta continua');
  perform private.settle_event_credits(v_e);
  perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 20 and pg_temp.credit(j, v_p) = 0, 'reentrada: reabrir o acerto dá o mesmo');
  raise notice 'PASS: sair e reentrar como goleiro não muda o caixa publicado';
end $$;

-- ============================================================
-- Goleiro isento que sai com os Times publicados continua fora do caixa (regra 7.4)
-- ============================================================
do $$
declare
  j jsonb;
  v_e uuid;
  v_r uuid;
  v_p uuid;
  v_absent uuid;
  v_u uuid;
  v_exit text;
begin
  foreach v_exit in array array['saida', 'expulsao', 'reentrada'] loop
    j := pg_temp.fx('cxisento' || v_exit, 7, 2, p_absent => 1);
    v_e := pg_temp.id(j, 'event');
    v_r := pg_temp.id(j, 'racha');
    v_p := pg_temp.id(j, 'line', 1);
    v_absent := pg_temp.id(j, 'absent', 1);
    foreach v_u in array array[v_p, v_absent] loop
      perform public.set_attendance_paid(v_e, v_u, null, true);
      perform pg_temp.flip(j, v_u, 'GOALKEEPER');
    end loop;
    perform pg_temp.sort_(j);
    perform pg_temp.assert_that(private.count_present_payers(v_e) = 0, v_exit || ': preparo, isento fora da Meta');

    foreach v_u in array array[v_p, v_absent] loop
      if v_exit = 'expulsao' then
        perform public.expel_member(v_r, v_u);
      else
        perform pg_temp.as_(v_u);
        perform public.leave_racha(v_r);
        perform pg_temp.as_(pg_temp.id(j, 'owner'));
      end if;
      if v_exit = 'reentrada' then
        perform pg_temp.flip(j, v_u, 'OUTFIELD');
        update public.member set is_active = true where racha_id = v_r and profile_id = v_u;
      end if;
    end loop;
    perform pg_temp.assert_that(not exists (select 1 from public.event_attendance ea
      where ea.event_id = v_e and ea.profile_id in (v_p, v_absent)), v_exit || ': a Presença foi apagada');
    perform pg_temp.assert_that(private.count_present_payers(v_e) = 0, v_exit || ': o isento continua fora da Meta');

    -- a Meta de 1 é batida por outra pessoa: a falta de um pagante de Linha geraria Crédito
    perform public.set_attendance_paid(v_e, pg_temp.id(j, 'line', 2), null, true);
    perform public.finish_event(v_e, true);
    perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, v_exit || ': só a Linha conta na Meta');
    perform pg_temp.assert_that(pg_temp.credit(j, v_absent) = 0 and pg_temp.credit(j, v_p) = 0,
      v_exit || ': sem Crédito para o isento');
  end loop;
  raise notice 'PASS: goleiro isento que sai do Racha continua fora do caixa';
end $$;

-- fato antigo, sem papel gravado e sem Presença: nunca é isento, mesmo com o Membro no Gol
do $$
declare
  j jsonb := pg_temp.fx('cxsempapel', 7, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform pg_temp.sort_(j);
  perform pg_temp.as_(v_p);
  perform public.leave_racha(pg_temp.id(j, 'racha'));
  perform pg_temp.assert_that((pg_temp.fact(j, v_p)).event_plays_as = 'OUTFIELD', 'saída: o papel fica no pagamento');
  update public.event_payment_fact set event_plays_as = null where event_id = v_e and profile_id = v_p;
  perform pg_temp.flip(j, v_p, 'GOALKEEPER');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, 'sem papel gravado: o pagamento continua valendo');
  raise notice 'PASS: pagamento antigo sem papel gravado';
end $$;

-- saiu isento e o Evento foi cancelado: a diária paga vira Crédito. Evento com os Times
-- publicados não se cancela, então a saída aqui é antes do Sorteio
do $$
declare
  j jsonb := pg_temp.fx('cxsaicancela', 7, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_p uuid := pg_temp.id(j, 'line', 1);
begin
  perform public.set_attendance_paid(v_e, v_p, null, true);
  perform pg_temp.flip(j, v_p, 'GOALKEEPER');
  perform pg_temp.as_(v_p);
  perform public.leave_racha(pg_temp.id(j, 'racha'));
  perform pg_temp.as_(pg_temp.id(j, 'owner'));
  perform public.cancel_event(v_e);
  perform pg_temp.assert_that(pg_temp.credit(j, v_p) = 20, 'cancelado: quem saiu isento recebe a diária em Crédito');
  raise notice 'PASS: Evento cancelado depois da saída do isento';
end $$;

-- ============================================================
-- 29 e 30: tela de pagamento e Comprovante
-- ============================================================
do $$
declare
  j jsonb := pg_temp.fx('cxpagar', 9, 2);
  v_e uuid := pg_temp.id(j, 'event');
  v_o uuid := pg_temp.id(j, 'owner');
  v_none uuid := pg_temp.id(j, 'line', 1);
  v_paid uuid := pg_temp.id(j, 'line', 2);
  v_queued uuid := pg_temp.id(j, 'line', 3);
  v_reading uuid := pg_temp.id(j, 'line', 4);
  v_receipt uuid;
  v_u uuid;
  r record;
begin
  update public.event set pix_key = 'ana@x.com', pix_key_type = 'email', pix_key_holder = 'Ana Souza' where id = v_e;
  perform public.set_attendance_paid(v_e, v_paid, null, true);
  v_receipt := pg_temp.receipt(j, v_queued, 'queued');
  foreach v_u in array array[v_none, v_paid, v_queued] loop
    perform pg_temp.flip(j, v_u, 'GOALKEEPER');
  end loop;

  perform pg_temp.as_(v_none);
  perform pg_temp.assert_that(pg_temp.err(format('select public.get_payment(%L)', v_e)) = 'payment_exempt',
    '29: sem pagamento nem Comprovante, não há o que mostrar');
  perform pg_temp.assert_that(private.receipt_block_reason(v_e, v_none) = 'payment_exempt'
    or private.receipt_block_reason(v_e, v_none) = 'receipt_unavailable', '29: Comprovante novo recusado');
  perform pg_temp.as_(v_o);
  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, true)', v_e, v_none)) = 'payment_exempt',
    '29: Pagamento novo recusado');

  perform pg_temp.as_(v_paid);
  select * into r from public.get_payment(v_e);
  perform pg_temp.assert_that(r.is_paid and r.amount_due = 0 and r.receipt_block_reason = 'payment_exempt' and r.pix_key is null,
    '30: quem já pagou vê o pagamento, com valor zero e envio bloqueado');
  perform pg_temp.as_(v_queued);
  select * into r from public.get_payment(v_e);
  perform pg_temp.assert_that(not r.is_paid and r.amount_due = 0 and r.receipt_id = v_receipt and r.receipt_status = 'queued'
    and r.receipt_block_reason = 'payment_exempt', '30: quem enviou continua vendo o Comprovante');

  -- a conferência do Dono termina; o pago aprovado segue o critério 25
  perform pg_temp.as_(v_o);
  perform public.decide_receipt(v_receipt, 'paid');
  perform pg_temp.assert_that((pg_temp.fact(j, v_queued)).paid_marked_at is not null and not (pg_temp.fact(j, v_queued)).paid_as_goalkeeper
    and private.count_present_payers(v_e) = 0, '30: aprovado, mas fora da Meta enquanto goleiro');
  perform pg_temp.flip(j, v_queued, 'OUTFIELD');
  perform pg_temp.assert_that(private.count_present_payers(v_e) = 1, '30: de volta à Linha, conta');

  -- leitura em andamento
  v_receipt := pg_temp.receipt(j, v_reading, 'reading');
  perform pg_temp.flip(j, v_reading, 'GOALKEEPER');
  perform public.settle_receipt(v_receipt, jsonb_build_object('e2e_normalized', 'E' || replace(gen_random_uuid()::text, '-', '')),
    '{"is_unreadable": false, "first_reason": null}');
  perform pg_temp.assert_that((select status from public.payment_receipt where id = v_receipt) in ('approved', 'queued'),
    '30: a leitura termina normalmente');
  raise notice 'PASS: Pagar e Comprovante de quem virou isento (critérios 29 e 30)';
end $$;

do $$
begin
  perform pg_temp.assert_that(not has_function_privilege('authenticated', 'private.is_payment_fact_ignored(public.event_payment_fact)', 'execute'),
    'auxiliar sem execute para o app');
  perform pg_temp.assert_that(has_function_privilege('authenticated', 'public.get_payment(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.get_payment(uuid)', 'execute'), 'get_payment: grants mantidos');
  raise notice 'PASS: grants';
end $$;

rollback;
