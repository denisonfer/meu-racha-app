-- Troca manual depois de confirmado (ADR 0042), só sem Partida aberta: linha, com histórico e
-- nota para todos, e goleiros. O Balance gravado continua sendo o do Sorteio.

-- Corpo de 20261005120000, com swap_count e last_swap.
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
            'plays_as', m.plays_as, 'did_attend', ea.did_attend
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
            'plays_as', g.plays_as, 'did_attend', g.did_attend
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

-- Guardas comuns às duas trocas; devolve o Evento já com a trava.
create function private.lock_event_for_swap(p_event_id uuid)
returns public.event
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  perform private.assert_event_sort_operable(v_event);
  if exists (
    select 1 from public.event_match m where m.event_id = p_event_id and m.status = 'open'
  ) then
    raise exception 'match_open';
  end if;
  return v_event;
end $$;

revoke execute on function private.lock_event_for_swap(uuid) from public, anon, authenticated;

-- p_team_a e p_team_b: o Time em que o app viu cada pessoa.
create function public.swap_event_sort_players_confirmed(
  p_event_id uuid, p_person_a uuid, p_team_a uuid, p_person_b uuid, p_team_b uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.event_sort_team_player%rowtype;
  v_b public.event_sort_team_player%rowtype;
  v_teams_before jsonb;
begin
  perform private.lock_event_for_swap(p_event_id);

  select * into v_a from public.event_sort_team_player p
  where p.event_id = p_event_id and p.person_id = p_person_a and p.team_id = p_team_a and p.left_at is null;
  select * into v_b from public.event_sort_team_player p
  where p.event_id = p_event_id and p.person_id = p_person_b and p.team_id = p_team_b and p.left_at is null;
  if v_a.id is null or v_b.id is null then
    raise exception 'player_not_found';
  end if;
  if v_a.team_id = v_b.team_id then
    raise exception 'same_team';
  end if;

  v_teams_before := private.sort_team_snapshot(p_event_id);

  -- fecha os dois antes de inserir (team_full). Hora de depois da trava: now() pode ser
  -- anterior ao entered_at gravado por quem passou na frente.
  update public.event_sort_team_player p set left_at = clock_timestamp()
  where p.id in (v_a.id, v_b.id);
  perform private.event_sort_enter_team(v_a, v_b.team_id);
  perform private.event_sort_enter_team(v_b, v_a.team_id);

  insert into public.event_sort_swap (
    event_id, profile_id_a, guest_id_a, team_a_id, profile_id_b, guest_id_b, team_b_id,
    after_match_number, created_by
  ) values (
    p_event_id, v_a.profile_id, v_a.guest_id, v_a.team_id,
    v_b.profile_id, v_b.guest_id, v_b.team_id,
    (select coalesce(max(m.number), 0) from public.event_match m where m.event_id = p_event_id),
    (select auth.uid())
  );

  perform private.notify_sort_team_changes(p_event_id, v_teams_before);
  perform private.event_match_notify(p_event_id);
  return private.event_sort_published_json(p_event_id);
end $$;

create function public.swap_event_sort_goalkeepers_confirmed(
  p_event_id uuid, p_goalkeeper_a uuid, p_goalkeeper_b uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_teams_before jsonb;
begin
  perform private.lock_event_for_swap(p_event_id);

  if (
    select count(*) from public.event_sort_goalkeeper k
    where k.event_id = p_event_id and k.person_id in (p_goalkeeper_a, p_goalkeeper_b)
  ) <> 2 then
    raise exception 'goalkeeper_not_found';
  end if;

  v_teams_before := private.sort_team_snapshot(p_event_id);

  -- uma instrução só: as chaves únicas adiáveis conferem no fim dela
  update public.event_sort_goalkeeper k set
    team_id = o.team_id,
    queue_order = o.queue_order
  from public.event_sort_goalkeeper o
  where k.event_id = p_event_id and o.event_id = p_event_id
    and ((k.person_id = p_goalkeeper_a and o.person_id = p_goalkeeper_b)
      or (k.person_id = p_goalkeeper_b and o.person_id = p_goalkeeper_a));

  -- no rodízio ninguém é avisado, mas entre Partidas o próximo confronto já tem goleiro com Time
  if private.event_match_per_team(p_event_id) then
    perform private.notify_sort_team_changes(p_event_id, v_teams_before);
  end if;
  perform private.event_match_notify(p_event_id);
  return private.event_sort_published_json(p_event_id);
end $$;

revoke execute on function public.swap_event_sort_players_confirmed(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.swap_event_sort_players_confirmed(uuid, uuid, uuid, uuid, uuid) to authenticated;
revoke execute on function public.swap_event_sort_goalkeepers_confirmed(uuid, uuid, uuid) from public, anon;
grant execute on function public.swap_event_sort_goalkeepers_confirmed(uuid, uuid, uuid) to authenticated;
