-- Papel no Evento (ADR 0043): editar o Membro não mexe em Evento com Sorteio confirmado.
-- Nulo significa que ainda vale o Membro; confirmar o Sorteio e a Inclusão gravam o papel.
alter table public.event_attendance add column event_plays_as public.plays_as;

-- A última passagem por pessoa é lida em toda abertura da Presença.
create index event_sort_team_player_event_person
  on public.event_sort_team_player (event_id, person_id);

create function private.event_member_plays_as(p_event_id uuid, p_profile_id uuid)
returns public.plays_as
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(ea.event_plays_as, m.plays_as)
  from public.event e
  join public.member m on m.racha_id = e.racha_id and m.profile_id = p_profile_id
  left join public.event_attendance ea on ea.event_id = e.id and ea.profile_id = p_profile_id
  where e.id = p_event_id;
$$;

-- Onde joga, Posição e Estrelas que valem no Evento. Com o Sorteio confirmado vem da última
-- passagem pelos Times; quem não tem passagem fica só com o papel.
create function private.event_member_position(p_event_id uuid, p_profile_id uuid)
returns table (
  plays_as public.plays_as,
  stars smallint,
  is_super_star boolean,
  primary_position public.position,
  secondary_position public.position,
  primary_position_detail public.position_detail,
  secondary_position_detail public.position_detail
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.plays_as,
    case when r.is_sorted then tp.stars_snapshot else m.stars end,
    case when r.is_sorted then coalesce(tp.is_super_star_snapshot, false) else m.is_super_star end,
    case when r.is_sorted then tp.primary_position_snapshot else m.primary_position end,
    case when r.is_sorted then tp.secondary_position_snapshot else m.secondary_position end,
    case when r.is_sorted then tp.primary_position_detail_snapshot else m.primary_position_detail end,
    case when r.is_sorted then tp.secondary_position_detail_snapshot else m.secondary_position_detail end
  from public.event e
  join public.member m on m.racha_id = e.racha_id and m.profile_id = p_profile_id
  cross join lateral (
    select private.event_member_plays_as(e.id, m.profile_id) as plays_as,
      private.event_sort_confirmed(e.id) as is_sorted
  ) r
  left join lateral (
    select x.*
    from public.event_sort_team_player x
    where x.event_id = e.id and x.person_id = m.profile_id
    order by x.entered_at desc, x.left_at desc nulls first
    limit 1
  ) tp on r.is_sorted and r.plays_as = 'OUTFIELD'
  where e.id = p_event_id;
$$;

-- Quem saiu sem nunca ter tido lugar entra por Inclusão, não pela Volta. O goleiro perde o
-- registro na Saída: o "veio" é o que resta para saber se ele esteve no gol.
create function private.event_sort_needs_inclusion(p_event_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case private.event_member_plays_as(p_event_id, p_profile_id)
    when 'GOALKEEPER' then not ea.did_attend
    else not exists (
      select 1 from public.event_sort_team_player tp
      where tp.event_id = p_event_id and tp.person_id = p_profile_id
    )
  end
  from public.event_attendance ea
  where ea.event_id = p_event_id and ea.profile_id = p_profile_id;
$$;

revoke execute on function private.event_member_plays_as(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.event_member_position(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.event_sort_needs_inclusion(uuid, uuid) from public, anon, authenticated;

-- Legado: Evento que já tinha o Sorteio confirmado. Sem registro no Sorteio vale o Membro, o que
-- é seguro porque até aqui o papel de Membro ativo não mudava.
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
where ea.event_id = e.id and m.profile_id = ea.profile_id;

create or replace function private.event_confirmed_count(p_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.event_attendance ea
  where ea.event_id = p_event_id
    and ea.status = 'confirmed'
    and private.event_member_plays_as(p_event_id, ea.profile_id) is distinct from 'GOALKEEPER';
$$;

-- Com o Sorteio confirmado, quem não tem mais Presença nunca é isento: reentrar no Racha como
-- goleiro não pode mudar o caixa daquele Evento.
create or replace function private.is_member_payment_exempt(p_event_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_payment_exempt(e, private.event_member_plays_as(e.id, p_profile_id))
    and (
      not private.event_sort_confirmed(e.id)
      or exists (
        select 1 from public.event_attendance ea
        where ea.event_id = e.id and ea.profile_id = p_profile_id
      )
    )
  from public.event e
  where e.id = p_event_id;
$$;

create or replace function private.try_confirm_member(p_event_id uuid, p_profile_id uuid)
returns attendance_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event%rowtype;
  v_has_slot boolean;
  v_is_keeper boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;

  perform private.promote_waitlist_for_event(p_event_id);

  v_is_keeper := coalesce(
    private.event_member_plays_as(p_event_id, p_profile_id) = 'GOALKEEPER', false
  );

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
end $$;

drop function private.event_sort_place_player(uuid, uuid, uuid, public.plays_as, smallint, boolean, public.position, public.position, public.event_match_lineup_entry_kind);

create function private.event_sort_place_player(p_event_id uuid, p_profile_id uuid, p_guest_id uuid, p_plays_as plays_as, p_stars smallint, p_super boolean, p_main "position", p_sec "position", p_main_detail position_detail, p_sec_detail position_detail, p_entry event_match_lineup_entry_kind default 'inclusion'::event_match_lineup_entry_kind)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_id uuid;
  v_dest jsonb;
  v_on_field boolean := false;
  v_match_id uuid;
begin
  if p_plays_as = 'GOALKEEPER' then
    insert into public.event_sort_goalkeeper (event_id, queue_order, profile_id, guest_id)
    values (
      p_event_id,
      (select coalesce(max(k.queue_order), 0) + 1 from public.event_sort_goalkeeper k where k.event_id = p_event_id),
      p_profile_id, p_guest_id
    );
  else
    select m.id into v_match_id
    from public.event_match m
    where m.event_id = p_event_id and m.status = 'open';

    v_dest := private.event_sort_arrival_destination(p_event_id);

    if v_dest ->> 'kind' = 'field_draw' then
      select t.id into v_team_id
      from public.event_sort_team t
      where t.event_id = p_event_id and t.queue_order in (1, 2)
      order by random()
      limit 1;
      v_on_field := true;
    elsif v_dest ->> 'kind' = 'field' then
      v_team_id := (v_dest ->> 'team_id')::uuid;
      v_on_field := true;
    elsif v_dest ->> 'kind' = 'queue' then
      v_team_id := (v_dest ->> 'team_id')::uuid;
    else
      insert into public.event_sort_team (event_id, team_number, queue_order)
      select p_event_id, coalesce(max(t.team_number), 0) + 1, coalesce(max(t.queue_order), 0) + 1
      from public.event_sort_team t where t.event_id = p_event_id
      returning id into v_team_id;
    end if;

    insert into public.event_sort_team_player (
      event_id, team_id, profile_id, guest_id, stars_snapshot,
      is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
      primary_position_detail_snapshot, secondary_position_detail_snapshot
    ) values (
      p_event_id, v_team_id, p_profile_id, p_guest_id, p_stars, p_super, p_main, p_sec,
      p_main_detail, p_sec_detail
    );

    -- só quem entra num Time em campo soma elenco da Partida (e Partida jogada)
    if v_on_field and v_match_id is not null then
      insert into public.event_match_lineup (
        event_id, match_id, team_id, profile_id, guest_id, role, entry_kind
      ) values (
        p_event_id, v_match_id, v_team_id, p_profile_id, p_guest_id, 'OUTFIELD', p_entry
      );
    end if;
  end if;

  perform private.event_sort_rebalance_goalkeepers(p_event_id);

  perform private.event_match_touch(m.id)
  from public.event_match m
  where m.event_id = p_event_id and m.status = 'open';
end $$;

revoke execute on function private.event_sort_place_player(uuid, uuid, uuid, public.plays_as, smallint, boolean, public.position, public.position, public.position_detail, public.position_detail, public.event_match_lineup_entry_kind) from public, anon, authenticated;

create or replace function private.event_sort_published_json(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.event%rowtype;
  v_sort public.event_sort%rowtype;
  v_uid uuid := (select auth.uid());
  v_is_conductor boolean;
  v_my_status public.attendance_status;
  v_operable boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;
  select * into v_sort from public.event_sort s
  where s.event_id = p_event_id and s.status = 'confirmed';
  if not found then
    return jsonb_build_object('state', 'none');
  end if;

  v_is_conductor := v_event.conductor_id is not distinct from v_uid;
  v_operable := v_event.status = 'active';
  select ea.status into v_my_status from public.event_attendance ea
  where ea.event_id = p_event_id and ea.profile_id = v_uid;

  return jsonb_build_object(
    'state', 'published',
    'event_id', p_event_id,
    'event_status', v_event.status,
    'conductor_id', v_event.conductor_id,
    'is_conductor', v_is_conductor,
    'confirmed_at', v_sort.confirmed_at,
    'outfield_per_team', v_event.outfield_per_team,
    'mode', v_sort.mode,
    'balance', private.event_sort_balance_json(v_sort),
    'super_warning', v_sort.super_warning,
    'teams', private.event_sort_teams_json(p_event_id),
    'goalkeepers_per_team', v_sort.goalkeepers_per_team,
    'goalkeeper_queue', private.event_sort_goalkeeper_queue_json(p_event_id),
    'viewer', jsonb_build_object(
      'my_status', v_my_status,
      'can_include', v_is_conductor and v_operable,
      'can_return', v_is_conductor and v_operable,
      'can_leave_any', v_is_conductor and v_operable,
      'can_leave_self', coalesce(v_my_status = 'confirmed', false) and v_operable
    ),
    'waiting_for_inclusion', (
      select coalesce(jsonb_agg(w.obj order by w.grp, w.pos, w.name, w.id), '[]'::jsonb)
      from (
        select 0 as grp, private.my_waitlist_position(p_event_id, ea.profile_id) as pos,
          p.display_name as name, ea.profile_id as id,
          jsonb_build_object(
            'profile_id', ea.profile_id,
            'display_name', p.display_name,
            'avatar_path', p.avatar_path,
            'plays_as', m.plays_as,
            'queue_position', private.my_waitlist_position(p_event_id, ea.profile_id),
            'reason', 'waitlisted'
          ) as obj
        from public.event_attendance ea
        join public.profile p on p.id = ea.profile_id
        join public.member m
          on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
        where ea.event_id = p_event_id and ea.status = 'waitlisted'
        union all
        select 1, null::integer, p.display_name, ea.profile_id,
          jsonb_build_object(
            'profile_id', ea.profile_id,
            'display_name', p.display_name,
            'avatar_path', p.avatar_path,
            'plays_as', m.plays_as,
            'queue_position', null,
            'reason', 'not_attended'
          )
        from public.event_attendance ea
        join public.profile p on p.id = ea.profile_id
        join public.member m
          on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
        where ea.event_id = p_event_id and ea.status = 'confirmed'
          and not exists (
            select 1 from public.event_sort_team_player tp
            where tp.event_id = p_event_id and tp.person_id = ea.profile_id
          )
          and not exists (
            select 1 from public.event_sort_goalkeeper k
            where k.event_id = p_event_id and k.person_id = ea.profile_id
          )
      ) w
    ),
    'left', (
      select coalesce(jsonb_agg(x.obj order by x.name, x.id), '[]'::jsonb)
      from (
        select p.display_name as name, ea.profile_id as id,
          jsonb_build_object(
            'kind', 'member', 'profile_id', ea.profile_id, 'guest_id', null,
            'display_name', p.display_name, 'avatar_path', p.avatar_path,
            'plays_as', private.event_member_plays_as(p_event_id, ea.profile_id),
            'did_attend', ea.did_attend,
            'needs_inclusion', private.event_sort_needs_inclusion(p_event_id, ea.profile_id)
          ) as obj
        from public.event_attendance ea
        join public.profile p on p.id = ea.profile_id
        join public.member m
          on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
        where ea.event_id = p_event_id and ea.status = 'left'
        union all
        select g.display_name, g.id,
          jsonb_build_object(
            'kind', 'guest', 'profile_id', null, 'guest_id', g.id,
            'display_name', g.display_name, 'avatar_path', null,
            'plays_as', g.plays_as, 'did_attend', g.did_attend,
            'needs_inclusion', false
          )
        from public.event_guest g
        where g.event_id = p_event_id and g.left_at is not null
      ) x
    ),
    'next_arrival', private.event_sort_arrival_destination(p_event_id),
    'bolinhas_availability', private.event_bolinhas_availability(p_event_id),
    'swap_count', (
      select count(*)::integer from public.event_sort_swap w
      where w.event_id = p_event_id and w.after_match_number is not null
    ),
    -- a nota da troca some quando uma Partida mais nova que ela existe
    'last_swap', (
      select jsonb_build_object(
        'created_at', w.created_at,
        'moved', jsonb_build_array(
          private.event_match_person_json(w.profile_id_a, w.guest_id_a)
            || jsonb_build_object('from_team_number', ta.team_number, 'to_team_number', tb.team_number),
          private.event_match_person_json(w.profile_id_b, w.guest_id_b)
            || jsonb_build_object('from_team_number', tb.team_number, 'to_team_number', ta.team_number)
        )
      )
      from public.event_sort_swap w
      join public.event_sort_team ta on ta.id = w.team_a_id
      join public.event_sort_team tb on tb.id = w.team_b_id
      where w.event_id = p_event_id and w.after_match_number is not null
        and not exists (
          select 1 from public.event_match m
          where m.event_id = p_event_id and m.number > w.after_match_number
        )
      order by w.id desc limit 1
    ),
    -- a nota some quando uma Partida começa depois da Bolinhas
    'last_bolinhas', (
      select jsonb_build_object(
        'giver_team_number', gt.team_number,
        'receiver_team_number', rt.team_number,
        'all_move', lb.all_move,
        'created_at', lb.created_at,
        'moved', (
          select coalesce(jsonb_agg(
            private.event_match_person_json(b.profile_id, b.guest_id)
              || jsonb_build_object('from_team_number', gt.team_number)
            order by b.draw_order
          ), '[]'::jsonb)
          from public.event_bolinhas_ball b
          where b.bolinhas_id = lb.id and b.color = 'blue'
        )
      )
      from (
        select * from public.event_bolinhas x
        where x.event_id = p_event_id
        order by x.created_at desc, x.id desc limit 1
      ) lb
      join public.event_sort_team gt on gt.id = lb.giver_team_id
      join public.event_sort_team rt on rt.id = lb.receiver_team_id
      where lb.created_at > coalesce((
        select max(m.started_at) from public.event_match m where m.event_id = p_event_id
      ), '-infinity'::timestamptz)
    )
  );
end $$;

create or replace function public.confirm_event_sort(p_event_id uuid, p_version integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_sort public.event_sort%rowtype;
  v_roster jsonb;
  v_team record;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);

  select * into v_sort from public.event_sort s where s.event_id = p_event_id;
  if found and v_sort.status = 'confirmed' then
    raise exception 'already_confirmed';
  end if;
  if v_event.status <> 'upcoming' then
    raise exception 'event_not_upcoming';
  end if;
  if not found
     or (select count(*) from public.event_sort_team t where t.event_id = p_event_id) < 2 then
    raise exception 'no_proposal';
  end if;
  v_roster := private.event_sort_roster(p_event_id);
  perform private.assert_no_position_detail_pending(p_event_id, v_roster);
  if v_sort.signature <> private.event_sort_signature(p_event_id, v_roster) then
    raise exception 'roster_changed';
  end if;
  if v_sort.version is distinct from p_version then
    raise exception 'proposal_outdated';
  end if;

  -- toda Presença, dentro ou fora dos Times: quem faltou não vira goleiro depois do jogo
  update public.event_attendance ea set event_plays_as = m.plays_as
  from public.member m
  where ea.event_id = p_event_id and m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id;

  update public.event_sort s set
    status = 'confirmed',
    confirmed_at = now(),
    confirmed_by = (select auth.uid())
  where s.event_id = p_event_id;

  update public.event e set status = 'active' where e.id = p_event_id;

  for v_team in
    select assigned.team_number, array_agg(assigned.profile_id) as recipients
    from (
      select t.team_number, tp.profile_id
      from public.event_sort_team_player tp
      join public.event_sort_team t on t.id = tp.team_id
      where tp.event_id = p_event_id and tp.left_at is null and tp.profile_id is not null
      union all
      select t.team_number, k.profile_id
      from public.event_sort_goalkeeper k
      join public.event_sort_team t on t.id = k.team_id
      where k.event_id = p_event_id and k.profile_id is not null
    ) assigned
    group by assigned.team_number
  loop
    perform private.notify(
      v_team.recipients,
      'sort_confirmed',
      v_event.racha_id,
      p_event_id,
      null,
      jsonb_build_object('team', v_team.team_number)
    );
  end loop;

  return private.event_sort_published_json(p_event_id);
end $$;

create or replace function public.return_event_sort_player(p_event_id uuid, p_profile_id uuid default NULL::uuid, p_guest_id uuid default NULL::uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_position record;
  v_plays_as public.plays_as;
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
    if not exists (
      select 1 from public.member m
      where m.racha_id = v_event.racha_id and m.profile_id = p_profile_id and m.is_active
    ) then
      raise exception 'not_member';
    end if;
    if private.event_sort_needs_inclusion(p_event_id, p_profile_id) then
      raise exception 'not_left';
    end if;
    -- a Volta é com o papel, a Posição e as Estrelas do Sorteio, não com os do Membro
    select * into v_position from private.event_member_position(p_event_id, p_profile_id);
    v_plays_as := v_position.plays_as;
  else
    select * into v_guest from public.event_guest g
    where g.id = p_guest_id and g.event_id = p_event_id
    for update;
    if not found or v_guest.left_at is null then
      raise exception 'not_left';
    end if;
    v_plays_as := v_guest.plays_as;
  end if;

  if v_event.spot_limit is not null
     and v_plays_as = 'OUTFIELD'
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
      p_event_id, p_profile_id, null, v_plays_as, v_position.stars,
      v_position.is_super_star, v_position.primary_position, v_position.secondary_position,
      v_position.primary_position_detail, v_position.secondary_position_detail,
      'return'
    );
  else
    update public.event_guest g set left_at = null where g.id = p_guest_id;
    perform private.event_sort_place_player(
      p_event_id, null, p_guest_id, v_guest.plays_as, v_guest.stars,
      v_guest.is_super_star, v_guest.primary_position, v_guest.secondary_position,
      v_guest.primary_position_detail, v_guest.secondary_position_detail,
      'return'
    );
  end if;
  perform private.notify_sort_team_changes(p_event_id, v_teams_before);

  return private.event_sort_published_json(p_event_id);
end $$;

create or replace function public.include_event_sort_member(p_event_id uuid, p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_member public.member%rowtype;
  v_att public.event_attendance%rowtype;
  v_is_confirmed boolean := false;
  v_event_plays_as public.plays_as;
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
  if found and v_att.status = 'left' and not private.event_sort_needs_inclusion(p_event_id, p_profile_id) then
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
    v_is_confirmed := true;
    v_event_plays_as := private.event_member_plays_as(p_event_id, p_profile_id);
  end if;

  perform private.assert_no_position_detail_pending(p_event_id, jsonb_build_array(jsonb_build_object(
    'kind', 'member', 'id', v_member.profile_id, 'plays_as', v_member.plays_as,
    'main', v_member.primary_position, 'main_detail', v_member.primary_position_detail
  )));

  -- vale o Onde joga do Membro agora; quem já estava confirmado de linha não ocupa vaga nova
  if not v_is_confirmed or v_event_plays_as is distinct from v_member.plays_as then
    if v_member.plays_as = 'OUTFIELD'
       and v_event.spot_limit is not null
       and private.event_occupancy(p_event_id) >= v_event.spot_limit then
      raise exception 'spot_limit';
    end if;

    -- o papel entra antes da cobertura mensal, que depende da isenção
    insert into public.event_attendance (event_id, profile_id, status, event_plays_as)
    values (p_event_id, p_profile_id, 'confirmed', v_member.plays_as)
    on conflict (event_id, profile_id) do update set
      status = 'confirmed', waitlisted_at = null, event_plays_as = excluded.event_plays_as;
    perform private.sync_monthly_coverage_for_member(p_event_id, p_profile_id);
    perform private.mark_paid_fact_had_slot(p_event_id, p_profile_id);
  end if;

  perform private.set_member_attended(p_event_id, p_profile_id, true);

  -- Antes de colocar: o rebalanceio do gol pode mudar o Time de outra pessoa.
  v_teams_before := private.sort_team_snapshot(p_event_id);
  perform private.event_sort_place_player(
    p_event_id, p_profile_id, null, v_member.plays_as, v_member.stars,
    v_member.is_super_star, v_member.primary_position, v_member.secondary_position,
    v_member.primary_position_detail, v_member.secondary_position_detail,
    'inclusion'
  );
  perform private.notify_sort_team_changes(p_event_id, v_teams_before);

  return private.event_sort_published_json(p_event_id);
end $$;

create or replace function public.include_event_sort_guest(p_event_id uuid, p_display_name text, p_plays_as plays_as, p_primary_position "position", p_secondary_position "position", p_stars smallint, p_is_super_star boolean, p_primary_position_detail position_detail default NULL::position_detail, p_secondary_position_detail position_detail default NULL::position_detail)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
    v_guest.primary_position_detail, v_guest.secondary_position_detail,
    'inclusion'
  );

  return private.event_sort_published_json(p_event_id);
end $$;

create or replace function public.list_event_attendance(p_event_id uuid)
returns TABLE(kind text, profile_id uuid, guest_id uuid, status attendance_status, queue_position integer, display_name text, did_attend boolean, is_paid_effective boolean, is_monthly_pass boolean, cash_paid_amount integer, credit_applied_amount integer, plays_as plays_as, stars smallint, is_super_star boolean, avatar_path text, primary_position "position", secondary_position "position", role member_role, credit_balance integer, present_payer_count integer, payer_target integer, event_status event_status, my_credit_balance integer, sort_confirmed boolean, primary_layer text, paid_via_receipt boolean, open_receipt_status text, open_receipt_sent_at timestamp with time zone, receipt_id uuid, receipt_payer_name text, is_payment_exempt boolean, arrived_at timestamp with time zone)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.event%rowtype;
  v_role public.member_role;
  v_year_month text;
  v_uid uuid := (select auth.uid());
  v_present integer;
  v_my_credit integer;
  v_sorted boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;
  if not found then
    raise exception 'not_allowed';
  end if;

  if public.my_racha_role(v_event.racha_id) is null then
    raise exception 'not_member';
  end if;

  v_role := public.my_racha_role(v_event.racha_id);
  v_year_month := private.event_civil_year_month(v_event.starts_on, v_event.starts_at);
  v_present := private.count_present_payers(p_event_id);
  v_my_credit := private.credit_balance(v_event.racha_id, v_uid);
  v_sorted := private.event_sort_confirmed(p_event_id);

  return query
    select
      'member'::text,
      ea.profile_id,
      null::uuid,
      ea.status,
      case when ea.status = 'waitlisted'
        then private.my_waitlist_position(p_event_id, ea.profile_id)
        else null
      end,
      p.display_name,
      ea.did_attend,
      (
        private.member_has_event_monthly_pass(p_event_id, ea.profile_id)
        or coalesce(f.paid_marked_at is not null, false)
        or coalesce(f.monthly_coverage_month = v_year_month, false)
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false)
      ),
      private.member_has_event_monthly_pass(p_event_id, ea.profile_id),
      f.cash_paid_amount,
      f.credit_applied_amount,
      mp.plays_as,
      mp.stars,
      mp.is_super_star,
      p.avatar_path,
      mp.primary_position,
      mp.secondary_position,
      m.role,
      case
        when v_role in ('OWNER', 'ADMIN') then private.credit_balance(v_event.racha_id, ea.profile_id)
        when ea.profile_id = v_uid then v_my_credit
        else null
      end,
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(mp.primary_position, mp.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_member_payment_exempt(p_event_id, ea.profile_id),
      ea.arrived_at
    from public.event_attendance ea
    join public.profile p on p.id = ea.profile_id
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
    cross join lateral private.event_member_position(p_event_id, ea.profile_id) mp
    left join public.event_payment_fact f
      on f.event_id = p_event_id and f.profile_id = ea.profile_id
    left join lateral private.open_receipt(p_event_id, ea.profile_id) o on true
    left join public.payment_receipt rr on rr.id = coalesce(o.id, f.receipt_id)
    where ea.event_id = p_event_id
      and ea.status in ('confirmed', 'waitlisted', 'left')
    union all
    select
      'member'::text,
      ea.profile_id,
      null::uuid,
      ea.status,
      null::integer,
      p.display_name,
      ea.did_attend,
      coalesce(f.paid_marked_at is not null, false)
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false),
      false,
      f.cash_paid_amount,
      f.credit_applied_amount,
      mp.plays_as,
      mp.stars,
      mp.is_super_star,
      p.avatar_path,
      mp.primary_position,
      mp.secondary_position,
      m.role,
      case
        when v_role in ('OWNER', 'ADMIN') then private.credit_balance(v_event.racha_id, ea.profile_id)
        when ea.profile_id = v_uid then v_my_credit
        else null
      end,
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(mp.primary_position, mp.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_member_payment_exempt(p_event_id, ea.profile_id),
      ea.arrived_at
    from public.event_attendance ea
    join public.profile p on p.id = ea.profile_id
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id
    cross join lateral private.event_member_position(p_event_id, ea.profile_id) mp
    left join public.event_payment_fact f
      on f.event_id = p_event_id and f.profile_id = ea.profile_id
    left join lateral private.open_receipt(p_event_id, ea.profile_id) o on true
    left join public.payment_receipt rr on rr.id = coalesce(o.id, f.receipt_id)
    where ea.event_id = p_event_id
      and ea.status = 'cancelled'
      and coalesce(v_role in ('OWNER', 'ADMIN'), false)
    union all
    -- fatos sem attendance (saída/expulsão), só admin
    select
      'member'::text,
      f.profile_id,
      null::uuid,
      null::public.attendance_status,
      null::integer,
      p.display_name,
      f.did_attend,
      (
        f.paid_marked_at is not null
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false)
        or f.monthly_coverage_month is not null
      ),
      coalesce(f.monthly_coverage_month = v_year_month, false),
      f.cash_paid_amount,
      f.credit_applied_amount,
      coalesce(mp.plays_as, 'OUTFIELD'::public.plays_as),
      mp.stars,
      coalesce(mp.is_super_star, false),
      p.avatar_path,
      mp.primary_position,
      mp.secondary_position,
      m.role,
      private.credit_balance(v_event.racha_id, f.profile_id),
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(mp.primary_position, mp.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_member_payment_exempt(p_event_id, f.profile_id),
      null::timestamptz
    from public.event_payment_fact f
    join public.profile p on p.id = f.profile_id
    left join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = f.profile_id
    left join lateral private.event_member_position(p_event_id, f.profile_id) mp on true
    left join lateral private.open_receipt(p_event_id, f.profile_id) o on true
    left join public.payment_receipt rr on rr.id = coalesce(o.id, f.receipt_id)
    where f.event_id = p_event_id
      and coalesce(v_role in ('OWNER', 'ADMIN'), false)
      and not exists (
        select 1 from public.event_attendance ea
        where ea.event_id = p_event_id and ea.profile_id = f.profile_id
      )
    union all
    select
      'guest'::text,
      null::uuid,
      g.id,
      case when g.left_at is null then 'confirmed' else 'left' end::public.attendance_status,
      null::integer,
      g.display_name,
      g.did_attend,
      g.is_paid,
      false,
      case when g.is_paid then v_event.price else null end,
      null::integer,
      g.plays_as,
      g.stars,
      g.is_super_star,
      null::text,
      g.primary_position,
      g.secondary_position,
      null::public.member_role,
      null::integer,
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(g.primary_position, g.primary_position_detail, v_event.outfield_per_team),
      false,
      null::text,
      null::timestamptz,
      null::uuid,
      null::text,
      private.is_payment_exempt(v_event, g.plays_as),
      g.arrived_at
    from public.event_guest g
    where g.event_id = p_event_id
    order by 1, 4 nulls last, 5 nulls last, 6;
end $$;
