-- Cartões do Evento sem Limite mostram o total de confirmados com goleiro. confirmed_count segue
-- só linha (é a ocupação); confirmed_total é todo confirmado: Membro confirmado + Avulso ativo.

create or replace function private.event_confirmed_total(p_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*)::integer from public.event_attendance ea
          where ea.event_id = p_event_id and ea.status = 'confirmed')
    + (select count(*)::integer from public.event_guest g
       where g.event_id = p_event_id and g.left_at is null);
$$;
revoke execute on function private.event_confirmed_total(uuid)
  from public, anon, authenticated;

drop function public.list_open_events(uuid);
create function public.list_open_events(p_racha_id uuid)
returns table (
  id uuid, status event_status, starts_on date, starts_at time without time zone, place text,
  is_paid boolean, price integer, spot_limit smallint, payer_target integer,
  outfield_per_team smallint, conductor_id uuid, conductor_name text, confirmed_count integer,
  confirmed_total integer, my_status text, my_queue_position integer, sort_confirmed boolean,
  match_state text, match_home_score integer, match_away_score integer,
  next_home_team_number integer, next_away_team_number integer,
  pix_key text, pix_key_type text, pix_key_holder text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_role public.member_role := public.my_racha_role(p_racha_id);
  v_sees_key boolean := coalesce(v_role in ('OWNER', 'ADMIN'), false);
begin
  if v_role is null then
    raise exception 'not_member';
  end if;

  return query
    select e.id, e.status, e.starts_on, e.starts_at, e.place, e.is_paid, e.price,
      e.spot_limit, e.payer_target, e.outfield_per_team, e.conductor_id, p.display_name,
      private.event_occupancy(e.id),
      private.event_confirmed_total(e.id),
      ea.status::text,
      case when ea.status = 'waitlisted' then private.my_waitlist_position(e.id, v_uid) else null end,
      private.event_sort_confirmed(e.id),
      card.match_state, card.match_home_score, card.match_away_score,
      card.next_home_team_number, card.next_away_team_number,
      case when v_sees_key then e.pix_key end,
      case when v_sees_key then e.pix_key_type end,
      case when v_sees_key then e.pix_key_holder end
    from public.event e
    left join public.profile p on p.id = e.conductor_id
    left join public.event_attendance ea
      on ea.event_id = e.id and ea.profile_id = v_uid
    left join lateral private.event_match_list_fields(e.id) card on true
    where e.racha_id = p_racha_id
      and e.status in ('upcoming', 'active')
    order by
      case e.status when 'active' then 0 else 1 end,
      e.starts_on,
      e.starts_at,
      e.id;
end $function$;

revoke execute on function public.list_open_events(uuid) from public, anon;
grant execute on function public.list_open_events(uuid) to authenticated;

drop function public.list_my_racha_events();
create function public.list_my_racha_events()
returns table (
  racha_id uuid, id uuid, status event_status, starts_on date, starts_at time without time zone,
  place text, confirmed_count integer, confirmed_total integer, spot_limit smallint,
  my_status text, my_queue_position integer, sort_confirmed boolean, match_state text,
  match_home_score integer, match_away_score integer, next_home_team_number integer,
  next_away_team_number integer
)
language sql
stable
security definer
set search_path = ''
as $function$
  select m.racha_id, selected.id, selected.status, selected.starts_on,
    selected.starts_at, selected.place,
    private.event_occupancy(selected.id), private.event_confirmed_total(selected.id),
    selected.spot_limit,
    ea.status::text,
    case when ea.status = 'waitlisted'
      then private.my_waitlist_position(selected.id, m.profile_id)
      else null
    end,
    private.event_sort_confirmed(selected.id),
    card.match_state, card.match_home_score, card.match_away_score,
    card.next_home_team_number, card.next_away_team_number
  from public.member m
  join lateral (
    select e.id, e.status, e.starts_on, e.starts_at, e.place, e.spot_limit
    from public.event e
    where e.racha_id = m.racha_id
      and e.status in ('active'::public.event_status, 'upcoming'::public.event_status)
    order by case when e.status = 'active' then 0 else 1 end,
      e.starts_on, e.starts_at, e.id
    limit 1
  ) selected on true
  left join public.event_attendance ea
    on ea.event_id = selected.id and ea.profile_id = m.profile_id
  left join lateral private.event_match_list_fields(selected.id) card on true
  where m.profile_id = (select auth.uid())
    and m.is_active;
$function$;

revoke execute on function public.list_my_racha_events() from public, anon;
grant execute on function public.list_my_racha_events() to authenticated;
