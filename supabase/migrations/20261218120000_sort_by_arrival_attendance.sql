-- O domínio ordena os confirmados. Mantemos os agrupamentos e a isenção do caixa.
drop function public.list_event_attendance(uuid);

create function public.list_event_attendance(p_event_id uuid)
 RETURNS TABLE(kind text, profile_id uuid, guest_id uuid, status attendance_status, queue_position integer, display_name text, did_attend boolean, is_paid_effective boolean, is_monthly_pass boolean, cash_paid_amount integer, credit_applied_amount integer, plays_as plays_as, stars smallint, is_super_star boolean, avatar_path text, primary_position "position", secondary_position "position", role member_role, credit_balance integer, present_payer_count integer, payer_target integer, event_status event_status, my_credit_balance integer, sort_confirmed boolean, primary_layer text, paid_via_receipt boolean, open_receipt_status text, open_receipt_sent_at timestamp with time zone, receipt_id uuid, receipt_payer_name text, is_payment_exempt boolean, arrived_at timestamptz)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      m.plays_as,
      m.stars,
      m.is_super_star,
      p.avatar_path,
      m.primary_position,
      m.secondary_position,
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
      private.position_layer(m.primary_position, m.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_payment_exempt(v_event, m.plays_as),
      ea.arrived_at
    from public.event_attendance ea
    join public.profile p on p.id = ea.profile_id
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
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
      m.plays_as,
      m.stars,
      m.is_super_star,
      p.avatar_path,
      m.primary_position,
      m.secondary_position,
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
      private.position_layer(m.primary_position, m.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_payment_exempt(v_event, m.plays_as),
      ea.arrived_at
    from public.event_attendance ea
    join public.profile p on p.id = ea.profile_id
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id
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
      coalesce(m.plays_as, 'OUTFIELD'::public.plays_as),
      m.stars,
      coalesce(m.is_super_star, false),
      p.avatar_path,
      m.primary_position,
      m.secondary_position,
      m.role,
      private.credit_balance(v_event.racha_id, f.profile_id),
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(m.primary_position, m.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_payment_exempt(v_event, coalesce(m.plays_as, 'OUTFIELD'::public.plays_as)),
      null::timestamptz
    from public.event_payment_fact f
    join public.profile p on p.id = f.profile_id
    left join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = f.profile_id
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
end $function$;

revoke execute on function public.list_event_attendance(uuid) from public, anon;
grant execute on function public.list_event_attendance(uuid) to authenticated;
