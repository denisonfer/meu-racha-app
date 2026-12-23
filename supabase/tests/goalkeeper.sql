-- Goleiro no caixa e nas vagas (fatia 1): opção "Goleiro paga", vagas só de linha e isenção.
-- Rode com: docker exec -i supabase_db_meu-racha-app psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/goalkeeper.sql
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
    true, 50, 100, p_limit, 2, 5)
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
-- T1: a opção, a cópia no Evento e quem pode mudar (critérios 1, 8, 9)
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol1');
  v_admin uuid := pg_temp.mk_user('Admin Gol1');
  v_player uuid := pg_temp.mk_user('Jogador Gol1');
  v_racha uuid;
  v_recurring uuid;
  v_event uuid;
  v_next uuid;
  v_future date := current_date + 14;
begin
  v_racha := pg_temp.mk_racha('ZZGKAA', v_owner, 10::smallint);
  perform pg_temp.mk_member(v_racha, v_admin, 'OUTFIELD', 'ADMIN');
  perform pg_temp.mk_member(v_racha, v_player, 'OUTFIELD');

  perform pg_temp.assert_that(not (select goalkeeper_pays from public.racha where id = v_racha),
    'Racha novo abre com Goleiro paga desligada');
  raise notice 'PASS: padrão desligado no Racha';

  perform pg_temp.as_(v_player);
  perform pg_temp.assert_that(pg_temp.err(format(
    'select public.update_racha_logistics(%L, ''Quadra Gol'', null, null, null, true, 50, 100, 10::smallint, 2, true)',
    v_racha)) = 'not_allowed', 'Jogador não muda a opção');

  perform pg_temp.as_(v_admin);
  perform public.update_racha_logistics(v_racha, 'Quadra Gol', null, null, null, true, 50, 100, 10::smallint, 2, true);
  perform pg_temp.assert_that((select goalkeeper_pays from public.racha where id = v_racha), 'Admin liga a opção');
  raise notice 'PASS: Admin muda a opção; Jogador não';

  -- nulo mantém; Racha grátis não limpa a opção
  perform public.update_racha_logistics(v_racha, 'Quadra Gol', null, null, null, false, null, null, 10::smallint, null);
  perform pg_temp.assert_that((select goalkeeper_pays from public.racha where id = v_racha),
    'Racha que vira grátis não limpa a opção');
  perform public.update_racha_logistics(v_racha, 'Quadra Gol', null, null, null, true, 50, 100, 10::smallint, 2);
  perform pg_temp.assert_that((select goalkeeper_pays from public.racha where id = v_racha),
    'chamada sem a opção mantém o valor');
  raise notice 'PASS: grátis e chamada antiga não limpam a opção';

  -- o Evento copia na criação; mudar o Racha depois não mexe no Evento aberto
  v_event := public.create_event(v_racha, v_future, time '19:00', 'Quadra Gol', true, 50, 10::smallint, 2);
  perform pg_temp.assert_that((select goalkeeper_pays from public.event where id = v_event), 'Evento novo copia a opção ligada');
  perform public.update_racha_logistics(v_racha, 'Quadra Gol', null, null, null, true, 50, 100, 10::smallint, 2, false);
  perform pg_temp.assert_that((select goalkeeper_pays from public.event where id = v_event),
    'mudar o Racha não altera Evento aberto');
  perform public.update_event(v_event, v_future, time '19:00', 'Quadra Gol', true, 50, 10::smallint, 2);
  perform pg_temp.assert_that((select goalkeeper_pays from public.event where id = v_event),
    'editar o Evento não muda a opção');
  delete from public.event where id = v_event;
  v_event := public.create_event(v_racha, v_future, time '19:00', 'Quadra Gol', true, 50, 10::smallint, 2);
  perform pg_temp.assert_that(not (select goalkeeper_pays from public.event where id = v_event),
    'o próximo Evento vem com o valor novo');
  raise notice 'PASS: Evento copia na criação e não acompanha o Racha';

  -- recorrente criado pelo relógio
  perform pg_temp.as_(null);
  v_recurring := pg_temp.mk_racha('ZZGKAB', v_owner, 10::smallint, 1::smallint);
  update public.racha set goalkeeper_pays = true where id = v_recurring;
  v_next := private.create_next_recurring_event(v_recurring, null, v_future, time '19:00', now());
  perform pg_temp.assert_that(v_next is not null and (select goalkeeper_pays from public.event where id = v_next),
    'Evento recorrente copia a opção');
  raise notice 'PASS: Evento recorrente copia a opção';
end $$;

-- ============================================================
-- T2: vagas só de linha (critérios 2, 3, 4, 5)
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol2');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Gol2 ' || i) from generate_series(1, 10) i);
  v_gk uuid[] := array(select pg_temp.mk_user('Goleiro Gol2 ' || i) from generate_series(1, 3) i);
  v_racha uuid;
  v_event uuid;
  v_guest uuid;
  v_future date := current_date + 14;
  v_i integer;
begin
  v_racha := pg_temp.mk_racha('ZZGKAC', v_owner, 10::smallint);
  for v_i in 1..10 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  for v_i in 1..3 loop perform pg_temp.mk_member(v_racha, v_gk[v_i], 'GOALKEEPER'); end loop;
  v_event := pg_temp.mk_event(v_racha, 'upcoming', false, 10::smallint, v_future);

  -- Dono + 9 de linha = 10 de linha confirmados
  perform pg_temp.as_(v_owner);
  perform public.confirm_attendance(v_event);
  for v_i in 1..9 loop
    perform pg_temp.as_(v_line[v_i]);
    perform public.confirm_attendance(v_event);
  end loop;
  perform pg_temp.assert_that(private.event_occupancy(v_event) = 10, '10 de linha = 10 de 10');

  -- critério 2: goleiro confirma com o teto cheio; a linha 11 vai para a fila
  perform pg_temp.as_(v_gk[1]);
  perform public.confirm_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_gk[1]) = 'confirmed', 'goleiro confirma com teto cheio');
  perform pg_temp.assert_that(private.event_occupancy(v_event) = 10
    and (select confirmed_count from public.list_open_events(v_racha) where id = v_event) = 10
    and (select confirmed_count from public.list_my_racha_events() where id = v_event) = 10,
    'contagem segue 10 de 10 com o goleiro confirmado');
  perform pg_temp.as_(v_line[10]);
  perform public.confirm_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[10]) = 'waitlisted', 'a linha 11 vai para a fila');
  -- com gente na fila o goleiro também confirma direto e não fura a fila
  perform pg_temp.as_(v_gk[2]);
  perform public.confirm_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_gk[2]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[10]) = 'waitlisted', 'goleiro confirma com fila e a fila fica como estava');
  -- o Dono confirma goleiro em nome dele
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_for_member(v_event, v_gk[3], 'confirmed');
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_gk[3]) = 'confirmed', 'Dono confirma goleiro com teto cheio');
  perform pg_temp.assert_that(not exists (
    select 1 from public.event_attendance ea join public.member m
      on m.racha_id = v_racha and m.profile_id = ea.profile_id and m.plays_as = 'GOALKEEPER'
    where ea.event_id = v_event and ea.status = 'waitlisted'), 'a fila nunca recebe goleiro');
  raise notice 'PASS: goleiro confirma direto com teto cheio e com fila (critério 2)';

  -- critério 3: Avulso goleiro entra com teto cheio e fila; o de linha é recusado
  v_guest := public.add_guest(v_event, 'Avulso Gol', 'GOALKEEPER', null, null, null, false);
  perform pg_temp.assert_that(v_guest is not null and private.event_occupancy(v_event) = 10,
    'Avulso goleiro entra e não ocupa vaga');
  perform pg_temp.assert_that(pg_temp.err(format(
    'select public.add_guest(%L, ''Avulso Linha'', ''OUTFIELD'', ''ANY'', null, 3::smallint, false)', v_event
    )) = 'spot_limit', 'Avulso de linha é recusado com teto cheio');
  raise notice 'PASS: Avulso goleiro entra com teto cheio; o de linha não (critério 3)';

  -- critério 4: cancelar goleiro e remover Avulso goleiro não promovem a fila
  perform pg_temp.as_(v_gk[1]);
  perform public.cancel_attendance(v_event);
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_for_member(v_event, v_gk[2], 'cancelled');
  perform public.remove_guest(v_guest);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[10]) = 'waitlisted'
    and private.event_occupancy(v_event) = 10, 'sair goleiro não promove ninguém');
  -- cancelar um de linha promove um
  perform pg_temp.as_(v_line[1]);
  perform public.cancel_attendance(v_event);
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[10]) = 'confirmed', 'cancelar de linha promove a fila');
  raise notice 'PASS: sair goleiro não promove; sair de linha promove (critério 4)';

  -- Volta/Inclusão de goleiro com teto cheio: coberta pelo Sorteio (event_sort*.sql)

  -- critério 5: reduzir o limite para 10 com 10 de linha e goleiros confirmados salva; abaixo disso não
  perform pg_temp.as_(v_gk[1]);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_gk[2]);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_owner);
  perform public.update_event(v_event, v_future, time '19:00', 'Quadra Gol', true, 50, 10::smallint, 2);
  perform pg_temp.assert_that(pg_temp.err(format(
    'select public.update_event(%L, %L, time ''19:00'', ''Quadra Gol'', true, 50, 9::smallint, 2)', v_event, v_future
    )) = 'spot_limit_below_occupancy', 'abaixo da ocupação de linha é recusado');
  raise notice 'PASS: reduzir o limite conta só a linha (critério 5)';
end $$;

-- ============================================================
-- T2: migração, goleiro na fila vira confirmado e a fila sobe (critério 10)
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol3');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Gol3 ' || i) from generate_series(1, 11) i);
  v_gk uuid[] := array(select pg_temp.mk_user('Goleiro Gol3 ' || i) from generate_series(1, 2) i);
  v_racha uuid;
  v_event uuid;
  v_i integer;
  v_profile_id uuid;
  v_racha_id uuid;
  v_starts_on date;
  v_event_id uuid;
begin
  v_racha := pg_temp.mk_racha('ZZGKAD', v_owner, 10::smallint);
  for v_i in 1..11 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  for v_i in 1..2 loop perform pg_temp.mk_member(v_racha, v_gk[v_i], 'GOALKEEPER'); end loop;
  v_event := pg_temp.mk_event(v_racha, 'upcoming', false, 10::smallint);

  -- estado de antes da migração: o goleiro ocupava vaga (8 de linha + g1 + dono = 10 cheios)
  insert into public.event_attendance (event_id, profile_id, status)
  select v_event, p, 'confirmed' from unnest(v_line[1:8] || v_gk[1] || v_owner) p;
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (v_event, v_line[9], 'waitlisted', now() - interval '3 minutes'),
         (v_event, v_gk[2], 'waitlisted', now() - interval '2 minutes'),
         (v_event, v_line[10], 'waitlisted', now() - interval '1 minute');

  -- mesmo bloco da migração 20261217110000 (copiado: ela já rodou neste banco), restrito ao v_event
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
        and m.racha_id = v_racha_id and m.profile_id = ea.profile_id
        and m.plays_as = 'GOALKEEPER'
      returning ea.profile_id
    loop
      perform private.sync_monthly_coverage_for_member(v_event_id, v_profile_id);
      perform private.mark_paid_fact_had_slot(v_event_id, v_profile_id);
      perform private.notify(
        array[v_profile_id], 'waitlist_promoted', v_racha_id, v_event_id, null,
        jsonb_build_object('event_date', to_char(v_starts_on, 'YYYY-MM-DD'))
      );
    end loop;
  end loop;
  for v_event_id in
    select distinct e.id
    from public.event e
    join public.event_attendance ea on ea.event_id = e.id and ea.status = 'waitlisted'
    where e.id = v_event and e.status = 'upcoming'
  loop
    perform private.promote_waitlist_for_event(v_event_id);
  end loop;

  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_gk[2]) = 'confirmed', 'goleiro da fila virou confirmado');
  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[9]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[10]) = 'waitlisted', 'só o primeiro da fila sobe, na ordem');
  perform pg_temp.assert_that(private.event_occupancy(v_event) = 10, 'o Evento não passa do limite');
  perform pg_temp.assert_that(
    (select count(*) from public.notification where event_id = v_event and kind = 'waitlist_promoted'
       and recipient_id in (v_gk[2], v_line[9])) = 2,
    'quem subiu recebe a Notificação de vaga');
  raise notice 'PASS: migração promove a fila com Notificação (critério 10)';
end $$;

-- ============================================================
-- T2b: migração, goleiro já confirmado libera vaga e a fila sobe (achado do Revisor)
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol3b');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Gol3b ' || i) from generate_series(1, 10) i);
  v_gk uuid := pg_temp.mk_user('Goleiro Gol3b');
  v_racha uuid;
  v_event uuid;
  v_i integer;
  v_event_id uuid;
begin
  v_racha := pg_temp.mk_racha('ZZGKAH', v_owner, 10::smallint);
  for v_i in 1..10 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  perform pg_temp.mk_member(v_racha, v_gk, 'GOALKEEPER');
  v_event := pg_temp.mk_event(v_racha, 'upcoming', false, 10::smallint);

  -- antes da migração o goleiro ocupava vaga: 8 de linha + dono + goleiro = 10 cheios, 2 na fila
  insert into public.event_attendance (event_id, profile_id, status)
  select v_event, p, 'confirmed' from unnest(v_line[1:8] || v_gk || v_owner) p;
  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (v_event, v_line[9], 'waitlisted', now() - interval '2 minutes'),
         (v_event, v_line[10], 'waitlisted', now() - interval '1 minute');

  -- segundo laço do bloco da migração 20261217110000, restrito ao v_event
  perform pg_temp.as_(null);
  for v_event_id in
    select distinct e.id
    from public.event e
    join public.event_attendance ea on ea.event_id = e.id and ea.status = 'waitlisted'
    where e.id = v_event and e.status = 'upcoming'
  loop
    perform private.promote_waitlist_for_event(v_event_id);
  end loop;

  perform pg_temp.assert_that(pg_temp.status_of(v_event, v_line[9]) = 'confirmed'
    and pg_temp.status_of(v_event, v_line[10]) = 'waitlisted', 'o primeiro da fila sobe, o segundo fica');
  perform pg_temp.assert_that(private.event_occupancy(v_event) = 10, 'o Evento fica 10/10');
  perform pg_temp.assert_that(
    (select count(*) from public.notification where event_id = v_event and kind = 'waitlist_promoted'
       and recipient_id = v_line[9]) = 1,
    'quem subiu recebe a Notificação de vaga');
  raise notice 'PASS: goleiro confirmado libera vaga e a fila sobe na migração';
end $$;

-- ============================================================
-- Cartões: confirmed_count só linha, confirmed_total com goleiro
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol3c');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Gol3c ' || i) from generate_series(1, 3) i);
  v_gk uuid := pg_temp.mk_user('Goleiro Gol3c');
  v_racha uuid;
  v_event uuid;
  v_i integer;
begin
  v_racha := pg_temp.mk_racha('ZZGKAK', v_owner, null::smallint);
  for v_i in 1..3 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  perform pg_temp.mk_member(v_racha, v_gk, 'GOALKEEPER');
  v_event := pg_temp.mk_event(v_racha, 'upcoming', false, null::smallint);
  insert into public.event_attendance (event_id, profile_id, status)
  select v_event, p, 'confirmed' from unnest(v_line || v_gk || v_owner) p;

  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    (select o.confirmed_count = 4 and o.confirmed_total = 5
     from public.list_open_events(v_racha) o where o.id = v_event),
    'list_open_events: 4 de linha, total 5 com o goleiro');
  perform pg_temp.assert_that(
    (select o.confirmed_count = 4 and o.confirmed_total = 5
     from public.list_my_racha_events() o where o.id = v_event),
    'list_my_racha_events: 4 de linha, total 5 com o goleiro');
  raise notice 'PASS: cartões trazem confirmed_total com goleiro';
end $$;

-- ============================================================
-- T3: caixa isento (critério 6) e opção ligada (critério 7)
-- ============================================================
-- receipt_block_reason recusa antes da isenção se não houver o segredo; no CI o Vault é vazio.
delete from vault.secrets where name = 'receipt_read_url';
select vault.create_secret('http://receipt.test/read-receipt', 'receipt_read_url');

do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol4');
  v_line uuid[] := array(select pg_temp.mk_user('Linha Gol4 ' || i) from generate_series(1, 3) i);
  v_gk uuid := pg_temp.mk_user('Goleiro Gol4');
  v_racha uuid;
  v_event uuid;
  v_guest_gk uuid;
  v_guest_line uuid;
  v_i integer;
  v_ym text;
begin
  v_racha := pg_temp.mk_racha('ZZGKAE', v_owner, null::smallint);
  for v_i in 1..3 loop perform pg_temp.mk_member(v_racha, v_line[v_i], 'OUTFIELD'); end loop;
  perform pg_temp.mk_member(v_racha, v_gk, 'GOALKEEPER');
  v_event := pg_temp.mk_event(v_racha, 'active', false, null::smallint, current_date, v_owner);
  v_ym := private.event_civil_year_month(current_date, time '19:00');

  perform pg_temp.as_(v_owner);
  perform public.confirm_attendance(v_event);
  for v_i in 1..3 loop
    perform pg_temp.as_(v_line[v_i]);
    perform public.confirm_attendance(v_event);
  end loop;
  perform pg_temp.as_(v_gk);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_owner);
  v_guest_gk := public.add_guest(v_event, 'Avulso Gol', 'GOALKEEPER', null, null, null, false);
  v_guest_line := public.add_guest(v_event, 'Avulso Linha', 'OUTFIELD', 'ANY', null, 3::smallint, false);

  -- isento: não marca pagou, não vê Pagar, sem Comprovante
  perform pg_temp.assert_that(pg_temp.err(format(
    'select public.set_attendance_paid(%L, %L, null, true)', v_event, v_gk)) = 'payment_exempt',
    'pagou do goleiro Membro isento dá payment_exempt');
  perform pg_temp.assert_that(pg_temp.err(format(
    'select public.set_attendance_paid(%L, null, %L, true)', v_event, v_guest_gk)) = 'payment_exempt',
    'pagou do Avulso goleiro isento dá payment_exempt');
  perform public.set_attendance_paid(v_event, null, v_guest_line, true);
  perform pg_temp.assert_that((select is_paid from public.event_guest where id = v_guest_line), 'Avulso de linha paga normal');
  perform pg_temp.as_(v_gk);
  perform pg_temp.assert_that(pg_temp.err(format('select * from public.get_payment(%L)', v_event)) = 'payment_exempt',
    'Pagar: goleiro isento recebe payment_exempt');
  perform pg_temp.as_(v_line[1]);
  perform pg_temp.assert_that(pg_temp.err(format('select * from public.get_payment(%L)', v_event)) = 'ok',
    'Pagar segue para a linha');
  perform pg_temp.assert_that(private.receipt_block_reason(v_event, v_gk) = 'payment_exempt',
    'Comprovante: goleiro isento é barrado');
  perform pg_temp.assert_that(private.receipt_block_reason(v_event, v_line[1]) is distinct from 'payment_exempt',
    'Comprovante: linha não é isenta');

  -- a leitura da Presença diz quem é isento
  perform pg_temp.as_(v_owner);
  perform pg_temp.assert_that(
    (select is_payment_exempt from public.list_event_attendance(v_event) where profile_id = v_gk)
    and (select is_payment_exempt from public.list_event_attendance(v_event) where guest_id = v_guest_gk)
    and not (select is_payment_exempt from public.list_event_attendance(v_event) where profile_id = v_line[1])
    and not (select is_payment_exempt from public.list_event_attendance(v_event) where guest_id = v_guest_line),
    'list_event_attendance devolve is_payment_exempt');

  -- Meta: Dono, 1 de linha e o Avulso de linha pagantes presentes; 2 goleiros presentes não contam
  perform public.set_attendance_paid(v_event, v_owner, null, true);
  perform public.set_attendance_paid(v_event, v_line[1], null, true);
  perform public.set_attendance_attended(v_event, v_owner, null, true);
  perform public.set_attendance_attended(v_event, v_line[1], null, true);
  perform public.set_attendance_attended(v_event, v_gk, null, true);
  perform public.set_attendance_attended(v_event, null, v_guest_gk, true);
  perform pg_temp.assert_that(private.count_present_payers(v_event) = 3, 'Meta: goleiros presentes não contam');

  -- Mensalista goleiro em Evento isento: nem quitado nem conta na Meta
  perform public.set_monthly_pass(v_racha, v_gk, v_ym, true);
  perform pg_temp.assert_that(private.count_present_payers(v_event) = 3, 'Mensalista goleiro isento não conta na Meta');
  perform pg_temp.assert_that(
    not (select is_paid_effective from public.list_event_attendance(v_event) where profile_id = v_gk)
    and not private.member_has_event_monthly_pass(v_event, v_gk)
    and not exists (select 1 from public.event_payment_fact where event_id = v_event and profile_id = v_gk),
    'Mensalista goleiro isento não aparece quitado e não ganha cobertura');
  -- ...mas o Mensalista de linha continua cobrindo e contando
  perform public.set_monthly_pass(v_racha, v_line[2], v_ym, true);
  perform public.set_attendance_attended(v_event, v_line[2], null, true);
  perform pg_temp.assert_that(private.count_present_payers(v_event) = 4, 'Mensalista de linha segue na Meta');
  raise notice 'PASS: caixa isento: pagou, Pagar, Comprovante, Meta e Mensalista (critério 6)';

  -- critério 7: ligada, o goleiro paga e conta como os outros (e continua fora das vagas)
  perform public.set_monthly_pass(v_racha, v_gk, v_ym, false);
  update public.event set goalkeeper_pays = true where id = v_event;
  perform pg_temp.assert_that(not (select is_payment_exempt from public.list_event_attendance(v_event) where profile_id = v_gk),
    'ligada: ninguém é isento');
  perform pg_temp.as_(v_gk);
  perform pg_temp.assert_that(pg_temp.err(format('select * from public.get_payment(%L)', v_event)) = 'ok',
    'ligada: o goleiro vê Pagar');
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_gk, null, true);
  perform public.set_attendance_paid(v_event, null, v_guest_gk, true);
  perform pg_temp.assert_that(private.count_present_payers(v_event) = 6, 'ligada: goleiros pagantes presentes contam na Meta');
  perform pg_temp.assert_that(private.event_occupancy(v_event) = 5, 'ligada: goleiro segue fora das vagas');
  raise notice 'PASS: com a opção ligada o goleiro paga e conta, e segue fora das vagas (critério 7)';
end $$;

-- ============================================================
-- T3: pagamento antigo de goleiro segue valendo no encerramento (critérios 7 e 11)
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol5');
  v_line uuid := pg_temp.mk_user('Linha Gol5');
  v_gk uuid := pg_temp.mk_user('Goleiro Gol5 pagou');
  v_gk2 uuid := pg_temp.mk_user('Goleiro Gol5 isento');
  v_racha uuid;
  v_event uuid;
begin
  v_racha := pg_temp.mk_racha('ZZGKAF', v_owner, null::smallint);
  perform pg_temp.mk_member(v_racha, v_line, 'OUTFIELD');
  perform pg_temp.mk_member(v_racha, v_gk, 'GOALKEEPER');
  perform pg_temp.mk_member(v_racha, v_gk2, 'GOALKEEPER');
  -- Evento antes da migração: o goleiro pagava
  v_event := pg_temp.mk_event(v_racha, 'active', true, null::smallint, current_date - 1, v_owner);

  perform pg_temp.as_(v_owner);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_line);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_gk);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_gk2);
  perform public.confirm_attendance(v_event);
  perform pg_temp.as_(v_owner);
  perform public.set_attendance_paid(v_event, v_owner, null, true);
  perform public.set_attendance_paid(v_event, v_line, null, true);
  perform public.set_attendance_paid(v_event, v_gk, null, true);
  perform public.set_attendance_attended(v_event, v_owner, null, true);
  perform public.set_attendance_attended(v_event, v_line, null, true);
  -- g1 pagou e não veio; Meta = 2 atingida

  -- ligada: gera Crédito de falta como qualquer um (critério 7)
  update public.event set status = 'finished', ended_at = now(), ended_by = v_owner, ended_by_system = false
  where id = v_event;
  perform private.settle_event_credits(v_event);
  perform pg_temp.assert_that(exists (
    select 1 from public.racha_credit_entry where source_event_id = v_event and profile_id = v_gk
      and entry_kind = 'absence_daily' and amount_delta = 50), 'ligada: goleiro faltoso gera Crédito');
  raise notice 'PASS: opção ligada gera Crédito de falta para o goleiro (critério 7)';

  -- critério 11: depois da migração a opção está desligada, o pagamento antigo vale como antes
  delete from public.racha_credit_entry where source_event_id = v_event;
  update public.event set goalkeeper_pays = false where id = v_event;
  -- a marca que a migração 20261223110000 deu ao pagamento de goleiro que já existia
  update public.event_payment_fact set paid_as_goalkeeper = true where event_id = v_event and profile_id = v_gk;
  perform private.settle_event_credits(v_event);
  perform pg_temp.assert_that(exists (
    select 1 from public.racha_credit_entry where source_event_id = v_event and profile_id = v_gk
      and entry_kind = 'absence_daily' and amount_delta = 50),
    'pagamento antigo do goleiro gera Crédito no encerramento como antes');
  perform pg_temp.assert_that(private.count_present_payers(v_event) = 2,
    'Meta com pagamento antigo continua igual');
  -- o goleiro isento que nunca pagou não gera nada
  perform pg_temp.assert_that(not exists (
    select 1 from public.racha_credit_entry where source_event_id = v_event and profile_id = v_gk2)
    and not exists (select 1 from public.event_payment_fact where event_id = v_event and profile_id = v_gk2),
    'goleiro isento sem pagamento não gera Crédito nem fato');
  -- e não paga de novo
  perform pg_temp.assert_that(pg_temp.err(format(
    'select public.set_attendance_paid(%L, %L, null, true)', v_event, v_gk2)) = 'payment_exempt',
    'isento não paga depois do encerramento');
  raise notice 'PASS: pagamento antigo de goleiro gera Crédito com a opção desligada (critério 11)';
end $$;

-- ============================================================
-- Evento encerrado existente fica com Goleiro paga ligada (migração 20261217130000)
-- ============================================================
do $$
declare
  v_owner uuid := pg_temp.mk_user('Dono Gol6');
  v_line uuid := pg_temp.mk_user('Linha Gol6');
  v_gk uuid := pg_temp.mk_user('Goleiro Gol6 mensalista');
  v_racha uuid;
  v_closed uuid;
  v_open uuid;
  v_before integer;
  v_ym text := private.event_civil_year_month(current_date - 1, time '19:00');
begin
  v_racha := pg_temp.mk_racha('ZZGKAG', v_owner, null::smallint);
  perform pg_temp.mk_member(v_racha, v_line, 'OUTFIELD');
  perform pg_temp.mk_member(v_racha, v_gk, 'GOALKEEPER');

  -- antes da fatia: o goleiro Mensalista tinha cobertura e contava na Meta
  v_closed := pg_temp.mk_event(v_racha, 'active', true, null::smallint, current_date - 1, v_owner);
  perform pg_temp.as_(v_owner);
  perform public.confirm_attendance(v_closed);
  perform pg_temp.as_(v_line);
  perform public.confirm_attendance(v_closed);
  perform pg_temp.as_(v_gk);
  perform public.confirm_attendance(v_closed);
  perform pg_temp.as_(v_owner);
  perform public.set_monthly_pass(v_racha, v_gk, v_ym, true);
  perform public.set_attendance_paid(v_closed, v_line, null, true);
  perform public.set_attendance_attended(v_closed, v_line, null, true);
  perform public.set_attendance_attended(v_closed, v_gk, null, true);
  v_before := private.count_present_payers(v_closed);
  perform pg_temp.assert_that(v_before = 2, 'antes: linha pagante e goleiro Mensalista contam');
  update public.event set status = 'finished', ended_at = now(), ended_by = v_owner, ended_by_system = false
  where id = v_closed;

  -- estado de antes da migração: coluna nova nasce desligada em tudo
  update public.event set goalkeeper_pays = false where id = v_closed;
  v_open := pg_temp.mk_event(v_racha, 'upcoming', false);

  -- mesmo UPDATE da migração 20261217130000 (copiado: ela já rodou neste banco)
  update public.event set goalkeeper_pays = true
  where status = 'finished' and not goalkeeper_pays and racha_id = v_racha;

  perform pg_temp.assert_that((select goalkeeper_pays from public.event where id = v_closed),
    'Evento encerrado existente fica com Goleiro paga ligada');
  perform pg_temp.assert_that(not (select goalkeeper_pays from public.event where id = v_open),
    'Evento aberto segue desligado');

  -- reabrir o acerto do encerrado não muda a Meta do goleiro Mensalista
  perform public.set_attendance_paid(v_closed, v_line, null, false);
  perform public.set_attendance_paid(v_closed, v_line, null, true);
  perform pg_temp.assert_that(private.count_present_payers(v_closed) = v_before,
    'reabrir o acerto não muda a Meta com goleiro Mensalista');
  perform pg_temp.assert_that(not private.is_member_payment_exempt(v_closed, v_gk),
    'goleiro não é isento no Evento encerrado');
  raise notice 'PASS: Evento encerrado existente mantém a regra de antes';
end $$;

rollback;
