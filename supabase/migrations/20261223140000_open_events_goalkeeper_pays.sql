-- Editar Membro avisa do dinheiro antes de salvar, e "Goleiro paga" é do Evento, que guarda a
-- regra de quando foi criado. O retorno muda, então a função é recriada; o resto do corpo é igual.
drop function public.list_open_events(uuid);

create function public.list_open_events(p_racha_id uuid)
 RETURNS TABLE(id uuid, status event_status, starts_on date, starts_at time without time zone, place text, is_paid boolean, price integer, spot_limit smallint, payer_target integer, outfield_per_team smallint, conductor_id uuid, conductor_name text, confirmed_count integer, confirmed_total integer, my_status text, my_queue_position integer, sort_confirmed boolean, match_state text, match_home_score integer, match_away_score integer, next_home_team_number integer, next_away_team_number integer, pix_key text, pix_key_type text, pix_key_holder text, goalkeeper_pays boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      case when v_sees_key then e.pix_key_holder end,
      e.goalkeeper_pays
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
