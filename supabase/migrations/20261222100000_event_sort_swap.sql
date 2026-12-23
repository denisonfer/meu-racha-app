-- Troca manual no rascunho do Sorteio (ADR 0042): registro das trocas de linha, recálculo do
-- Balance e a RPC. Os Times do rascunho são recriados ao re-sortear, e as trocas caem com eles.

create table public.event_sort_swap (
  -- crescente sob a trava do Evento: é a ordem das trocas, sem depender do relógio
  id bigint generated always as identity primary key,
  event_id uuid not null,
  profile_id_a uuid references public.profile (id),
  guest_id_a uuid references public.event_guest (id) on delete cascade,
  team_a_id uuid not null,
  profile_id_b uuid references public.profile (id),
  guest_id_b uuid references public.event_guest (id) on delete cascade,
  team_b_id uuid not null,
  -- nulo: troca feita no rascunho. Senão, a última Partida (0 se nenhuma) vista com a trava.
  -- A hora não serve para isso: now() é de antes de esperar a trava.
  after_match_number integer check (after_match_number >= 0),
  created_by uuid not null references public.profile (id),
  created_at timestamptz not null default clock_timestamp(),
  constraint event_sort_swap_team_a_fk foreign key (team_a_id, event_id)
    references public.event_sort_team (id, event_id) on delete cascade,
  constraint event_sort_swap_team_b_fk foreign key (team_b_id, event_id)
    references public.event_sort_team (id, event_id) on delete cascade,
  constraint event_sort_swap_teams_differ check (team_a_id <> team_b_id),
  constraint event_sort_swap_person_a_xor check ((profile_id_a is null) <> (guest_id_a is null)),
  constraint event_sort_swap_person_b_xor check ((profile_id_b is null) <> (guest_id_b is null))
);
create index event_sort_swap_event on public.event_sort_swap (event_id, id);

comment on column public.event_sort_swap.team_a_id is 'Time de onde A saiu; A foi para team_b_id.';

alter table public.event_sort_swap enable row level security;
revoke all on public.event_sort_swap from public, anon, authenticated;

-- A conta do fim da sort_teams, refeita a partir dos retratos. O incompleto fica fora no modo
-- normal; no split os dois grupos entram, mesmo menores que o Time.
create function private.event_sort_recompute_balance(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mode text;
  v_line integer;
  v_diff integer;
  v_super_diff integer;
  v_min_sup integer;
  v_balance record;
  v_warning jsonb := '[]'::jsonb;
begin
  select s.mode, e.outfield_per_team into v_mode, v_line
  from public.event_sort s join public.event e on e.id = s.event_id
  where s.event_id = p_event_id;

  select max(x.stars) - min(x.stars), max(x.supers) - min(x.supers), min(x.supers)
    into v_diff, v_super_diff, v_min_sup
  from (
    select sum(p.stars_snapshot)::integer as stars,
      (count(*) filter (where p.is_super_star_snapshot))::integer as supers
    from public.event_sort_team_player p
    where p.event_id = p_event_id and p.left_at is null
    group by p.team_id
    having v_mode = 'split' or count(*) = v_line
  ) x;
  select * into v_balance from private.sort_balance(v_diff, v_line, v_super_diff);

  if v_super_diff >= 2 then
    -- mesma ordem de pessoas que o prepare_event_sort entrega à sort_teams
    select coalesce(jsonb_agg(jsonb_build_object(
      'team_index', x.team_number - 1, 'player_ids', x.ids
    ) order by x.team_number), '[]'::jsonb) into v_warning
    from (
      select t.team_number,
        jsonb_agg(p.person_id order by (r.e ->> 'arrived_at')::timestamptz nulls first, p.person_id)
          filter (where p.is_super_star_snapshot) as ids
      from public.event_sort_team_player p
      join public.event_sort_team t on t.id = p.team_id
      join jsonb_array_elements(private.event_sort_roster(p_event_id)) as r(e)
        on (r.e ->> 'id')::uuid = p.person_id
      where p.event_id = p_event_id and p.left_at is null
      group by t.team_number
      having (v_mode = 'split' or count(*) = v_line)
        and count(*) filter (where p.is_super_star_snapshot) - v_min_sup >= 2
    ) x;
  end if;

  update public.event_sort s set
    balance_score = v_balance.score,
    balance_label = v_balance.label,
    balance_diff = v_diff,
    super_diff = v_super_diff,
    capped_by_super = v_balance.capped,
    super_warning = v_warning
  where s.event_id = p_event_id;
end $$;

revoke execute on function private.event_sort_recompute_balance(uuid) from public, anon, authenticated;

-- Quem está fora do Time em que o Sorteio o colocou: a origem é o Time da primeira troca da pessoa.
create function private.event_sort_swapped_json(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    private.event_match_person_json(o.profile_id, o.guest_id)
      || jsonb_build_object('from_team_number', t.team_number)
    order by o.id, o.side
  ), '[]'::jsonb)
  from (
    select distinct on (coalesce(s.profile_id, s.guest_id)) s.*
    from public.event_sort_swap w
    cross join lateral (values
      (w.id, 1, w.profile_id_a, w.guest_id_a, w.team_a_id),
      (w.id, 2, w.profile_id_b, w.guest_id_b, w.team_b_id)
    ) as s(id, side, profile_id, guest_id, team_id)
    where w.event_id = p_event_id
    order by coalesce(s.profile_id, s.guest_id), s.id
  ) o
  join public.event_sort_team t on t.id = o.team_id
  join public.event_sort_team_player p
    on p.event_id = p_event_id and p.person_id = coalesce(o.profile_id, o.guest_id)
    and p.left_at is null and p.team_id <> o.team_id;
$$;

revoke execute on function private.event_sort_swapped_json(uuid) from public, anon, authenticated;

-- Corpo de 20261003190000, com swap_count e swapped.
create or replace function private.event_sort_proposal_json(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_roster jsonb := private.event_sort_roster(p_event_id);
  v_sort public.event_sort%rowtype;
  v_base jsonb;
  v_line integer;
  v_confirmed integer;
  v_not_attended integer;
  v_swap_count integer;
begin
  select count(*) filter (where e ->> 'plays_as' = 'OUTFIELD')::integer into v_line
  from jsonb_array_elements(v_roster) as e;

  select count(*)::integer, (count(*) filter (where not c.did_attend))::integer
    into v_confirmed, v_not_attended
  from (
    select ea.did_attend
    from public.event_attendance ea
    join public.event e on e.id = ea.event_id
    join public.member m
      on m.racha_id = e.racha_id and m.profile_id = ea.profile_id and m.is_active
    where ea.event_id = p_event_id and ea.status = 'confirmed'
    union all
    select g.did_attend
    from public.event_guest g
    where g.event_id = p_event_id and g.left_at is null
  ) c;

  v_base := jsonb_build_object(
    'event_id', p_event_id,
    'line_count', v_line,
    'goalkeeper_count', jsonb_array_length(v_roster) - v_line,
    'min_line_players', 6,
    'can_sort', v_line >= 6,
    'consider_position', (select e.consider_position from public.event e where e.id = p_event_id),
    'confirmed_count', v_confirmed,
    'not_attended_count', v_not_attended
  );

  select * into v_sort from public.event_sort s where s.event_id = p_event_id;
  if not found then
    return v_base || jsonb_build_object('state', 'none');
  end if;
  select count(*)::integer into v_swap_count
  from public.event_sort_swap w where w.event_id = p_event_id;

  if v_sort.signature <> private.event_sort_signature(p_event_id, v_roster) then
    return v_base || jsonb_build_object('state', 'stale', 'swap_count', v_swap_count);
  end if;

  return v_base || jsonb_build_object(
    'state', 'ready',
    'version', v_sort.version,
    'mode', v_sort.mode,
    'balance', private.event_sort_balance_json(v_sort),
    'super_warning', v_sort.super_warning,
    'teams', private.event_sort_teams_json(p_event_id),
    'goalkeepers_per_team', v_sort.goalkeepers_per_team,
    'goalkeeper_queue', private.event_sort_goalkeeper_queue_json(p_event_id),
    'swap_count', v_swap_count,
    'swapped', private.event_sort_swapped_json(p_event_id)
  );
end $$;

-- Linha nova da pessoa em outro Time, com os retratos da linha que saiu.
create function private.event_sort_enter_team(p_from public.event_sort_team_player, p_team_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.event_sort_team_player (
    event_id, team_id, profile_id, guest_id, stars_snapshot,
    is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
    primary_position_detail_snapshot, secondary_position_detail_snapshot
  ) values (
    p_from.event_id, p_team_id, p_from.profile_id, p_from.guest_id,
    p_from.stars_snapshot, p_from.is_super_star_snapshot, p_from.primary_position_snapshot,
    p_from.secondary_position_snapshot, p_from.primary_position_detail_snapshot,
    p_from.secondary_position_detail_snapshot
  );
$$;

revoke execute on function private.event_sort_enter_team(public.event_sort_team_player, uuid)
  from public, anon, authenticated;

create function public.swap_event_sort_players(
  p_event_id uuid, p_version integer, p_person_a uuid, p_person_b uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_sort public.event_sort%rowtype;
  v_a public.event_sort_team_player%rowtype;
  v_b public.event_sort_team_player%rowtype;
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
  if v_sort.event_id is null then
    raise exception 'no_proposal';
  end if;
  if v_sort.signature <> private.event_sort_signature(p_event_id, private.event_sort_roster(p_event_id)) then
    raise exception 'roster_changed';
  end if;
  if v_sort.version is distinct from p_version then
    raise exception 'proposal_outdated';
  end if;

  select * into v_a from public.event_sort_team_player p
  where p.event_id = p_event_id and p.person_id = p_person_a and p.left_at is null;
  select * into v_b from public.event_sort_team_player p
  where p.event_id = p_event_id and p.person_id = p_person_b and p.left_at is null;
  if v_a.id is null or v_b.id is null then
    raise exception 'player_not_found';
  end if;
  if v_a.team_id = v_b.team_id then
    raise exception 'same_team';
  end if;

  -- tira os dois antes de inserir: mover um por vez passaria do limite do Time (team_full)
  delete from public.event_sort_team_player p where p.id in (v_a.id, v_b.id);
  perform private.event_sort_enter_team(v_a, v_b.team_id);
  perform private.event_sort_enter_team(v_b, v_a.team_id);

  insert into public.event_sort_swap (
    event_id, profile_id_a, guest_id_a, team_a_id, profile_id_b, guest_id_b, team_b_id, created_by
  ) values (
    p_event_id, v_a.profile_id, v_a.guest_id, v_a.team_id,
    v_b.profile_id, v_b.guest_id, v_b.team_id, (select auth.uid())
  );

  perform private.event_sort_recompute_balance(p_event_id);
  update public.event_sort s set version = s.version + 1 where s.event_id = p_event_id;

  return private.event_sort_proposal_json(p_event_id);
end $$;

revoke execute on function public.swap_event_sort_players(uuid, integer, uuid, uuid) from public, anon;
grant execute on function public.swap_event_sort_players(uuid, integer, uuid, uuid) to authenticated;
