-- QA da fatia 1 (goleiro): Foco da revisão 2, 3 e 5, em cenários que o goalkeeper.sql não cobre.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/goalkeeper_qa.sql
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

create function pg_temp.mk_racha(
  p_code text, p_owner uuid, p_limit smallint, p_weekday smallint default null
) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.racha (
    name, invite_code, place, weekday, kickoff_time, is_paid, price, monthly_price,
    spot_limit, payer_target, outfield_per_team)
  values ('Prova ' || p_code, p_code, 'Quadra Gol', p_weekday, case when p_weekday is null then null else '19:00' end::time,
    true, 50, 100, p_limit, 2, 3)
  returning id into v_id;
  insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
  values (v_id, p_owner, 'OWNER', 'OUTFIELD', 'ANY', 3);
  return v_id;
end $$;

create function pg_temp.mk_member(
  p_racha uuid, p_profile uuid, p_plays_as public.plays_as, p_role public.member_role default 'PLAYER'
) returns void
language plpgsql as $$
begin
  if p_plays_as = 'GOALKEEPER' then
    insert into public.member (racha_id, profile_id, role, plays_as)
    values (p_racha, p_profile, p_role, 'GOALKEEPER');
  else
    insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
    values (p_racha, p_profile, p_role, 'OUTFIELD', 'ANY', 3);
  end if;
end $$;

create function pg_temp.mk_event(
  p_racha uuid, p_status public.event_status, p_goalkeeper_pays boolean,
  p_limit smallint default null, p_starts_on date default current_date + 14,
  p_conductor uuid default null
) returns uuid
language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.event (
    racha_id, starts_on, starts_at, place, status, conductor_id,
    is_paid, price, payer_target, spot_limit, reminder_lead_hours,
    outfield_per_team, game_mode, max_consecutive_wins, tie_rule,
    tie_return_order, consider_position, match_duration_min, goalkeeper_pays)
  select r.id, p_starts_on, time '19:00', 'Quadra Gol', p_status, p_conductor,
    true, 50, 2, p_limit, r.reminder_lead_hours,
    r.outfield_per_team, r.game_mode, r.max_consecutive_wins, r.tie_rule,
    r.tie_return_order, r.consider_position, r.match_duration_min, p_goalkeeper_pays
  from public.racha r where r.id = p_racha
  returning id into v_id;
  return v_id;
end $$;

create function pg_temp.status_of(p_event uuid, p_profile uuid) returns text
language sql as $$
  select status::text from public.event_attendance where event_id = p_event and profile_id = p_profile;
$$;

-- ============================================================
-- Foco 2: fila com goleiros e linha misturados, sair goleiro não promove, sair linha promove só um
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Qa1');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Qa1 ' || i) from generate_series(1, 7) i);
  v_gk uuid[] := array(select pg_temp.mk_user('Goleiro Qa1 ' || i) from generate_series(1, 2) i);
  v_racha uuid; v_event uuid; v_i integer;
begin
  v_racha := pg_temp.mk_racha('ZZQAAA', v_owner, 6::smallint);
  for v_i in 1..7 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  for v_i in 1..2 loop perform pg_temp.mk_member(v_racha, v_gk[v_i], 'GOALKEEPER'); end loop;
  v_event := pg_temp.mk_event(v_racha, 'upcoming', false, 6::smallint);
  -- 6 de linha (dono + 5) confirmados, 2 goleiros, fila com 2 de linha
  perform pg_temp.as_(v_owner); perform public.confirm_attendance(v_event);
  for v_i in 1..5 loop perform pg_temp.as_(v_line[v_i]); perform public.confirm_attendance(v_event); end loop;
  for v_i in 1..2 loop perform pg_temp.as_(v_gk[v_i]); perform public.confirm_attendance(v_event); end loop;
  perform pg_temp.as_(v_line[6]); perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_line[7]); perform public.confirm_attendance(v_event);
  -- now() é igual na transação toda; sem isso o desempate por profile_id é aleatório
  update public.event_attendance set waitlisted_at = now() - interval '2 minutes'
  where event_id = v_event and profile_id = v_line[6];
  update public.event_attendance set waitlisted_at = now() - interval '1 minute'
  where event_id = v_event and profile_id = v_line[7];
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[6]) = 'waitlisted'
    and pg_temp.status_of(v_event, v_line[7]) = 'waitlisted', 'fila montada com 2 de linha');

  perform pg_temp.as_(v_gk[1]); perform public.cancel_attendance(v_event);
  perform pg_temp.as_(v_gk[2]); perform public.cancel_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[6]) = 'waitlisted'
    and pg_temp.status_of(v_event, v_line[7]) = 'waitlisted', 'cancelar dois goleiros não promove ninguém');

  perform pg_temp.as_(v_line[1]); perform public.cancel_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[6]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[7]) = 'waitlisted'
    and private.event_occupancy(v_event) = 6, 'cancelar uma linha promove exatamente um, o primeiro da fila');
  -- goleiro que volta depois de cancelar confirma direto, a fila não muda
  perform pg_temp.as_(v_gk[1]); perform public.confirm_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_gk[1]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[7]) = 'waitlisted', 'goleiro que reconfirma entra direto');
  raise notice 'PASS: Foco 2 fila mista';
end $$;

-- ============================================================
-- Foco 3: goleiro isento com pagamento antigo e com Crédito: não paga de novo, não consome Crédito
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Qa2');
  v_gk_old uuid := pg_temp.mk_user('Goleiro Qa2 antigo');
  v_gk_new uuid := pg_temp.mk_user('Goleiro Qa2 novo');
  v_racha uuid; v_event uuid; v_src uuid; v_bal_old integer; v_bal_new integer;
begin
  v_racha := pg_temp.mk_racha('ZZQAAB', v_owner, null::smallint);
  perform pg_temp.mk_member(v_racha, v_gk_old, 'GOALKEEPER');
  perform pg_temp.mk_member(v_racha, v_gk_new, 'GOALKEEPER');
  v_event := pg_temp.mk_event(v_racha, 'active', true, null::smallint, current_date, v_owner);
  perform pg_temp.as_(v_owner); perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_gk_old); perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_gk_new); perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_gk_old, null, true); -- pagamento de antes da fatia
  update public.event set goalkeeper_pays = false where id = v_event; -- depois da migração

  -- Crédito nos dois, de outro Evento
  v_src := pg_temp.mk_event(v_racha, 'upcoming', false, null::smallint, current_date + 30);
  insert into public.racha_credit_entry (racha_id, profile_id, source_event_id, operation_key, entry_kind, amount_delta)
  values (v_racha, v_gk_old, v_src, 'qa:old', 'cancel_daily', 50), (v_racha, v_gk_new, v_src, 'qa:new', 'cancel_daily', 50);

  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, true)', v_event, v_gk_old))
    = 'payment_exempt', 'goleiro com pagamento antigo não paga de novo');
  perform pg_temp.assert_that(pg_temp.err(format('select public.set_attendance_paid(%L, %L, null, true)', v_event, v_gk_new))
    = 'payment_exempt', 'goleiro isento com Crédito não paga');
  perform pg_temp.as_(v_gk_old);
  -- desde a posição por Racha (23/12/2026), quem já pagou continua vendo o pagamento
  perform pg_temp.assert_that((select p.is_paid and p.amount_due = 0 and p.receipt_block_reason = 'payment_exempt'
    from public.get_payment(v_event) p), 'goleiro isento com pagamento antigo só vê o que já pagou');
  perform pg_temp.as_(v_gk_new);
  perform pg_temp.assert_that(pg_temp.err(format('select * from public.get_payment(%L)', v_event)) = 'payment_exempt',
    'Pagar some para goleiro isento com Crédito');
  v_bal_old := private.credit_balance(v_racha, v_gk_old);
  v_bal_new := private.credit_balance(v_racha, v_gk_new);
  perform pg_temp.assert_that(v_bal_old = 50 + 0 and v_bal_new = 50, 'Crédito intacto');
  raise notice 'PASS: Foco 3 nao paga de novo nem consome Crédito (saldos % e %)', v_bal_old, v_bal_new;
end $$;

-- ============================================================
-- Foco 5: transição com vários goleiros: a fila sobe só até o limite, na ordem
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Qa3');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Qa3 ' || i) from generate_series(1, 6) i);
  v_gk uuid[] := array(select pg_temp.mk_user('Goleiro Qa3 ' || i) from generate_series(1, 4) i);
  v_racha uuid; v_event uuid; v_i integer;
  v_profile_id uuid; v_racha_id uuid; v_starts_on date; v_event_id uuid;
begin
  v_racha := pg_temp.mk_racha('ZZQAAC', v_owner, 6::smallint);
  for v_i in 1..6 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  for v_i in 1..4 loop perform pg_temp.mk_member(v_racha, v_gk[v_i], 'GOALKEEPER'); end loop;
  v_event := pg_temp.mk_event(v_racha, 'upcoming', false, 6::smallint);
  -- antes: dono, 2 de linha e 3 goleiros = 6 cheios; fila: goleiro, 4 de linha
  insert into public.event_attendance (event_id, profile_id, status)
  select v_event, p, 'confirmed' from unnest(array[v_owner, v_line[1], v_line[2], v_gk[1], v_gk[2], v_gk[3]]) p;
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (v_event, v_gk[4], 'waitlisted', now() - interval '5 minutes'),
         (v_event, v_line[3], 'waitlisted', now() - interval '4 minutes'),
         (v_event, v_line[4], 'waitlisted', now() - interval '3 minutes'),
         (v_event, v_line[5], 'waitlisted', now() - interval '2 minutes'),
         (v_event, v_line[6], 'waitlisted', now() - interval '1 minute');

  -- mesmo bloco da migração 20261217110000 (copiado)
  perform pg_temp.as_(null);
  for v_event_id, v_racha_id, v_starts_on in
    select distinct e.id, e.racha_id, e.starts_on
    from public.event e
    join public.event_attendance ea on ea.event_id = e.id and ea.status = 'waitlisted'
    join public.member m on m.racha_id = e.racha_id and m.profile_id = ea.profile_id
    where e.id = v_event and e.status = 'upcoming' and m.plays_as = 'GOALKEEPER'
  loop
    for v_profile_id in
      update public.event_attendance ea set status = 'confirmed', waitlisted_at = null
      from public.member m
      where ea.event_id = v_event_id and ea.status = 'waitlisted'
        and m.racha_id = v_racha_id and m.profile_id = ea.profile_id and m.plays_as = 'GOALKEEPER'
      returning ea.profile_id
    loop
      perform private.sync_monthly_coverage_for_member(v_event_id, v_profile_id);
      perform private.mark_paid_fact_had_slot(v_event_id, v_profile_id);
      perform private.notify(array[v_profile_id], 'waitlist_promoted', v_racha_id, v_event_id, null,
        jsonb_build_object('event_date', to_char(v_starts_on, 'YYYY-MM-DD')));
    end loop;
    perform private.promote_waitlist_for_event(v_event_id);
  end loop;

  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_gk[4]) = 'confirmed', 'goleiro da fila confirmado');
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[3]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[4]) = 'confirmed' and pg_temp.status_of(v_event, v_line[5]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[6]) = 'waitlisted', 'sobem 3 (as vagas liberadas), o 4o segue na fila');
  perform pg_temp.assert_that(private.event_occupancy(v_event) = 6, 'Evento no limite, não acima');
  perform pg_temp.assert_that(not exists (
    select 1 from public.event_attendance ea join public.member m on m.racha_id = v_racha and m.profile_id = ea.profile_id
    where ea.event_id = v_event and ea.status = 'waitlisted' and m.plays_as = 'GOALKEEPER'), 'nenhum goleiro na fila');
  raise notice 'PASS: Foco 5 transição com vários goleiros';
end $$;

rollback;
