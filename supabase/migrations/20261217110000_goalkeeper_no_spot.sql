-- Vagas só de linha: o goleiro (plays_as = 'GOALKEEPER' no member do Racha ou no event_guest)
-- nunca ocupa vaga do Limite, nunca entra na Lista de espera e sair não promove ninguém.
-- A ocupação continua sendo a única fonte da conta; cartões, Presença e a validação de
-- reduzir o limite herdam daqui.

create or replace function private.event_confirmed_count(p_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.event_attendance ea
  join public.event e on e.id = ea.event_id
  where ea.event_id = p_event_id
    and ea.status = 'confirmed'
    and not exists (
      select 1 from public.member m
      where m.racha_id = e.racha_id and m.profile_id = ea.profile_id
        and m.plays_as = 'GOALKEEPER'
    );
$$;

create or replace function private.event_occupancy(p_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select private.event_confirmed_count(p_event_id)
    + (select count(*)::integer from public.event_guest g
       where g.event_id = p_event_id and g.left_at is null and g.plays_as = 'OUTFIELD');
$$;

create or replace function private.try_confirm_member(p_event_id uuid, p_profile_id uuid)
 RETURNS attendance_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event%rowtype;
  v_has_slot boolean;
  v_is_keeper boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;

  perform private.promote_waitlist_for_event(p_event_id);

  select exists (
    select 1 from public.member m
    where m.racha_id = v_event.racha_id and m.profile_id = p_profile_id
      and m.plays_as = 'GOALKEEPER'
  ) into v_is_keeper;

  -- Goleiro não disputa vaga: confirma direto, mesmo com teto cheio ou fila.
  v_has_slot := v_is_keeper
    or v_event.spot_limit is null
    or private.event_occupancy(p_event_id) < v_event.spot_limit;

  if v_has_slot then
    insert into public.event_attendance (event_id, profile_id, status)
    values (p_event_id, p_profile_id, 'confirmed')
    on conflict (event_id, profile_id) do update set
      status = 'confirmed',
      waitlisted_at = null;
    perform private.sync_monthly_coverage_for_member(p_event_id, p_profile_id);
    perform private.mark_paid_fact_had_slot(p_event_id, p_profile_id);
    return 'confirmed'::public.attendance_status;
  end if;

  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (p_event_id, p_profile_id, 'waitlisted', now())
  on conflict (event_id, profile_id) do update set
    status = 'waitlisted',
    waitlisted_at = coalesce(event_attendance.waitlisted_at, now());

  return 'waitlisted'::public.attendance_status;
end $function$;

create or replace function public.add_guest(p_event_id uuid, p_display_name text, p_plays_as plays_as, p_primary_position "position", p_secondary_position "position", p_stars smallint, p_is_super_star boolean, p_primary_position_detail position_detail DEFAULT NULL::position_detail, p_secondary_position_detail position_detail DEFAULT NULL::position_detail)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event;
  v_guest_id uuid;
  v_stars smallint;
  v_super boolean;
  v_primary_detail public.position_detail;
  v_secondary_detail public.position_detail;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_open_attendance_event(v_event);

  if not coalesce(public.my_racha_role(v_event.racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;
  -- depois do Sorteio, Avulso novo só entra por Inclusão
  perform private.assert_no_confirmed_sort(p_event_id);

  perform private.promote_waitlist_for_event(p_event_id);

  if p_plays_as = 'OUTFIELD' then
    if private.event_has_waitlist(p_event_id) then
      raise exception 'spot_limit';
    end if;

    if v_event.spot_limit is not null
       and private.event_occupancy(p_event_id) >= v_event.spot_limit then
      raise exception 'spot_limit';
    end if;
  end if;

  if p_plays_as = 'GOALKEEPER' then
    v_stars := null;
    v_super := false;
  else
    v_stars := p_stars;
    v_super := coalesce(p_is_super_star, false);
  end if;

  if p_plays_as = 'OUTFIELD' and v_event.outfield_per_team >= 8 then
    if (p_primary_position in ('DEFENDER', 'MIDFIELDER') and p_primary_position_detail is null)
       or (p_secondary_position in ('DEFENDER', 'MIDFIELDER') and p_secondary_position_detail is null) then
      raise exception 'position_detail_required';
    end if;
    if not (private.position_detail_fits(p_primary_position, p_primary_position_detail)
            and private.position_detail_fits(p_secondary_position, p_secondary_position_detail)) then
      raise exception 'position_detail_mismatch';
    end if;
    v_primary_detail := p_primary_position_detail;
    v_secondary_detail := p_secondary_position_detail;
  end if;

  insert into public.event_guest (
    event_id, display_name, plays_as, primary_position, secondary_position, stars, is_super_star,
    did_attend, primary_position_detail, secondary_position_detail
  ) values (
    p_event_id, btrim(p_display_name), p_plays_as, p_primary_position, p_secondary_position,
    v_stars, v_super, true, v_primary_detail, v_secondary_detail
  ) returning id into v_guest_id;

  return v_guest_id;
end $function$;

create or replace function public.include_event_sort_guest(p_event_id uuid, p_display_name text, p_plays_as plays_as, p_primary_position "position", p_secondary_position "position", p_stars smallint, p_is_super_star boolean, p_primary_position_detail position_detail DEFAULT NULL::position_detail, p_secondary_position_detail position_detail DEFAULT NULL::position_detail)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event;
  v_guest public.event_guest%rowtype;
  v_stars smallint;
  v_super boolean;
  v_primary_detail public.position_detail;
  v_secondary_detail public.position_detail;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  perform private.assert_event_sort_operable(v_event);

  if p_plays_as = 'OUTFIELD'
     and v_event.spot_limit is not null
     and private.event_occupancy(p_event_id) >= v_event.spot_limit then
    raise exception 'spot_limit';
  end if;

  if p_plays_as = 'GOALKEEPER' then
    v_stars := null;
    v_super := false;
  else
    v_stars := p_stars;
    v_super := coalesce(p_is_super_star, false);
  end if;

  if p_plays_as = 'OUTFIELD' and v_event.outfield_per_team >= 8 then
    if (p_primary_position in ('DEFENDER', 'MIDFIELDER') and p_primary_position_detail is null)
       or (p_secondary_position in ('DEFENDER', 'MIDFIELDER') and p_secondary_position_detail is null) then
      raise exception 'position_detail_required';
    end if;
    if not (private.position_detail_fits(p_primary_position, p_primary_position_detail)
            and private.position_detail_fits(p_secondary_position, p_secondary_position_detail)) then
      raise exception 'position_detail_mismatch';
    end if;
    v_primary_detail := p_primary_position_detail;
    v_secondary_detail := p_secondary_position_detail;
  end if;

  insert into public.event_guest (
    event_id, display_name, plays_as, primary_position, secondary_position, stars, is_super_star,
    did_attend, primary_position_detail, secondary_position_detail
  ) values (
    p_event_id, btrim(p_display_name), p_plays_as, p_primary_position, p_secondary_position,
    v_stars, v_super, true, v_primary_detail, v_secondary_detail
  ) returning * into v_guest;

  perform private.assert_no_position_detail_pending(p_event_id, jsonb_build_array(jsonb_build_object(
    'kind', 'guest', 'id', v_guest.id, 'plays_as', v_guest.plays_as,
    'main', v_guest.primary_position, 'main_detail', v_guest.primary_position_detail
  )));

  perform private.event_sort_place_player(
    p_event_id, null, v_guest.id, v_guest.plays_as, v_guest.stars,
    v_guest.is_super_star, v_guest.primary_position, v_guest.secondary_position,
    'inclusion'
  );

  return private.event_sort_published_json(p_event_id);
end $function$;

create or replace function public.include_event_sort_member(p_event_id uuid, p_profile_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event;
  v_member public.member%rowtype;
  v_att public.event_attendance%rowtype;
  v_holds_spot boolean := false;
  v_teams_before jsonb;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  perform private.assert_event_sort_operable(v_event);

  select * into v_member from public.member m
  where m.racha_id = v_event.racha_id and m.profile_id = p_profile_id and m.is_active;
  if not found then
    raise exception 'not_member';
  end if;

  select * into v_att from public.event_attendance ea
  where ea.event_id = p_event_id and ea.profile_id = p_profile_id
  for update;
  if found and v_att.status = 'left' then
    raise exception 'use_return';
  end if;
  if found and v_att.status = 'confirmed' then
    if exists (
      select 1 from public.event_sort_team_player tp
      where tp.event_id = p_event_id and tp.person_id = p_profile_id
    ) or exists (
      select 1 from public.event_sort_goalkeeper k
      where k.event_id = p_event_id and k.person_id = p_profile_id
    ) then
      raise exception 'already_participating';
    end if;
    v_holds_spot := true;
  end if;

  perform private.assert_no_position_detail_pending(p_event_id, jsonb_build_array(jsonb_build_object(
    'kind', 'member', 'id', v_member.profile_id, 'plays_as', v_member.plays_as,
    'main', v_member.primary_position, 'main_detail', v_member.primary_position_detail
  )));

  if not v_holds_spot then
    if v_member.plays_as = 'OUTFIELD'
       and v_event.spot_limit is not null
       and private.event_occupancy(p_event_id) >= v_event.spot_limit then
      raise exception 'spot_limit';
    end if;

    insert into public.event_attendance (event_id, profile_id, status)
    values (p_event_id, p_profile_id, 'confirmed')
    on conflict (event_id, profile_id) do update set status = 'confirmed', waitlisted_at = null;
    perform private.sync_monthly_coverage_for_member(p_event_id, p_profile_id);
    perform private.mark_paid_fact_had_slot(p_event_id, p_profile_id);
  end if;

  perform private.set_member_attended(p_event_id, p_profile_id, true);

  -- Antes de colocar: o rebalanceio do gol pode mudar o Time de outra pessoa.
  v_teams_before := private.sort_team_snapshot(p_event_id);
  perform private.event_sort_place_player(
    p_event_id, p_profile_id, null, v_member.plays_as, v_member.stars,
    v_member.is_super_star, v_member.primary_position, v_member.secondary_position,
    'inclusion'
  );
  perform private.notify_sort_team_changes(p_event_id, v_teams_before);

  return private.event_sort_published_json(p_event_id);
end $function$;

create or replace function public.return_event_sort_player(p_event_id uuid, p_profile_id uuid DEFAULT NULL::uuid, p_guest_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event;
  v_member public.member%rowtype;
  v_att public.event_attendance%rowtype;
  v_guest public.event_guest%rowtype;
  v_teams_before jsonb;
begin
  if (p_profile_id is null) = (p_guest_id is null) then
    raise exception 'not_allowed';
  end if;

  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  perform private.assert_event_sort_operable(v_event);

  if p_profile_id is not null then
    select * into v_att from public.event_attendance ea
    where ea.event_id = p_event_id and ea.profile_id = p_profile_id
    for update;
    if not found or v_att.status <> 'left' then
      raise exception 'not_left';
    end if;
    select * into v_member from public.member m
    where m.racha_id = v_event.racha_id and m.profile_id = p_profile_id and m.is_active;
    if not found then
      raise exception 'not_member';
    end if;
    if v_member.plays_as = 'OUTFIELD' and not exists (
      select 1 from public.event_sort_team_player p
      where p.event_id = p_event_id and p.person_id = p_profile_id
    ) then
      raise exception 'not_left';
    end if;
  else
    select * into v_guest from public.event_guest g
    where g.id = p_guest_id and g.event_id = p_event_id
    for update;
    if not found or v_guest.left_at is null then
      raise exception 'not_left';
    end if;
  end if;

  if v_event.spot_limit is not null
     and coalesce(v_member.plays_as, v_guest.plays_as) = 'OUTFIELD'
     and private.event_occupancy(p_event_id) >= v_event.spot_limit then
    raise exception 'spot_limit';
  end if;

  -- A volta de Avulso também rebalanceia o gol; a foto pega os dois caminhos.
  v_teams_before := private.sort_team_snapshot(p_event_id);
  if p_profile_id is not null then
    update public.event_attendance ea set status = 'confirmed', waitlisted_at = null
    where ea.event_id = p_event_id and ea.profile_id = p_profile_id;
    perform private.sync_monthly_coverage_for_member(p_event_id, p_profile_id);
    perform private.mark_paid_fact_had_slot(p_event_id, p_profile_id);
    perform private.event_sort_place_player(
      p_event_id, p_profile_id, null, v_member.plays_as, v_member.stars,
      v_member.is_super_star, v_member.primary_position, v_member.secondary_position,
      'return'
    );
  else
    update public.event_guest g set left_at = null where g.id = p_guest_id;
    perform private.event_sort_place_player(
      p_event_id, null, p_guest_id, v_guest.plays_as, v_guest.stars,
      v_guest.is_super_star, v_guest.primary_position, v_guest.secondary_position,
      'return'
    );
  end if;
  perform private.notify_sort_team_changes(p_event_id, v_teams_before);

  return private.event_sort_published_json(p_event_id);
end $function$;

-- Transição: em Evento upcoming, goleiro na fila vira confirmado e a fila sobe até preencher
-- as vagas que os goleiros confirmados deixaram (a ocupação passa a contar só linha). Evento
-- active não tem fila (regra 7.3).
do $$
declare
  v_event_id uuid;
  v_profile_id uuid;
  v_racha_id uuid;
  v_starts_on date;
begin
  for v_event_id, v_racha_id, v_starts_on in
    select distinct e.id, e.racha_id, e.starts_on
    from public.event e
    join public.event_attendance ea on ea.event_id = e.id and ea.status = 'waitlisted'
    join public.member m on m.racha_id = e.racha_id and m.profile_id = ea.profile_id
    where e.status = 'upcoming' and m.plays_as = 'GOALKEEPER'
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

  -- Goleiro já confirmado também libera vaga: a fila sobe em todo Evento upcoming que tem fila.
  for v_event_id in
    select distinct e.id
    from public.event e
    join public.event_attendance ea on ea.event_id = e.id and ea.status = 'waitlisted'
    where e.status = 'upcoming'
  loop
    perform private.promote_waitlist_for_event(v_event_id);
  end loop;
end $$;
