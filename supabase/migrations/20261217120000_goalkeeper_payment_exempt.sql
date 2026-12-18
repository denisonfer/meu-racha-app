-- Caixa com "Goleiro paga": com a opção desligada no Evento pago, o goleiro (Membro ou Avulso)
-- não paga, não envia Comprovante, não conta na Meta e não gera Crédito por diária. A decisão
-- fica numa função só; quem paga ou paga de novo recebe 'payment_exempt'.
-- Pagamento de goleiro registrado antes (D5) fica como está: nenhuma linha de pagamento ou
-- de Crédito é alterada aqui, e o acerto do encerramento segue lendo o que já foi pago.

create function private.is_payment_exempt(p_event public.event, p_plays_as public.plays_as)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_event.is_paid and not p_event.goalkeeper_pays and p_plays_as = 'GOALKEEPER',
    false
  );
$$;

create function private.is_member_payment_exempt(p_event_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.is_payment_exempt(e, m.plays_as), false)
  from public.event e
  join public.member m on m.racha_id = e.racha_id and m.profile_id = p_profile_id
  where e.id = p_event_id;
$$;

revoke execute on function private.is_payment_exempt(public.event, public.plays_as)
  from public, anon, authenticated;
revoke execute on function private.is_member_payment_exempt(uuid, uuid)
  from public, anon, authenticated;

-- Passe de Mensalista não cobre o goleiro isento: no Evento isento ele não fica quitado
-- nem conta na Meta. A marcação do mês continua existindo no Racha.
create or replace function private.member_has_event_monthly_pass(p_event_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.event e
    join public.racha_monthly_pass mp
      on mp.racha_id = e.racha_id
     and mp.profile_id = p_profile_id
     and mp.year_month = private.event_civil_year_month(e.starts_on, e.starts_at)
    where e.id = p_event_id and e.is_paid
      and not private.is_member_payment_exempt(p_event_id, p_profile_id)
  );
$$;

create or replace function private.count_present_payers(p_event_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (
    (
      select count(*)::integer
      from public.event_payment_fact f
      where f.event_id = p_event_id
        and f.did_attend
        and (
          f.paid_marked_at is not null
          or coalesce(f.cash_paid_amount, 0) + coalesce(f.credit_applied_amount, 0) > 0
          or (
            f.monthly_coverage_month is not null
            and not private.is_member_payment_exempt(p_event_id, f.profile_id)
          )
        )
    )
    + (
      select count(*)::integer
      from public.event_guest g
      where g.event_id = p_event_id
        and g.did_attend
        and g.is_paid
    )
  );
$function$;

create or replace function public.set_attendance_paid(p_event_id uuid, p_profile_id uuid, p_guest_id uuid, p_paid boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event;
  v_attendance public.event_attendance%rowtype;
  v_fact public.event_payment_fact%rowtype;
  v_year_month text;
  v_receipt_id uuid;
  v_amount integer;
begin
  if (p_profile_id is null) = (p_guest_id is null) then
    raise exception 'not_allowed';
  end if;

  v_event := private.lock_event_for_attendance(p_event_id);

  if v_event.status not in ('upcoming', 'active', 'finished') then
    raise exception 'not_allowed';
  end if;

  if not coalesce(public.my_racha_role(v_event.racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;

  if not v_event.is_paid or v_event.price is null then
    raise exception 'not_allowed';
  end if;

  v_year_month := private.event_civil_year_month(v_event.starts_on, v_event.starts_at);

  if p_guest_id is not null then
    if v_event.status <> 'finished' then
      perform private.assert_open_attendance_event(v_event);
    end if;
    if p_paid and exists (
      select 1 from public.event_guest g
      where g.id = p_guest_id and g.event_id = p_event_id
        and private.is_payment_exempt(v_event, g.plays_as)
    ) then
      raise exception 'payment_exempt';
    end if;
    update public.event_guest g set is_paid = p_paid
    where g.id = p_guest_id and g.event_id = p_event_id;
    if not found then
      raise exception 'not_allowed';
    end if;
    if v_event.status = 'finished' then
      perform private.settle_event_credits(p_event_id);
    end if;
    return;
  end if;

  -- Desfazer um pagamento antigo do isento continua permitido.
  if p_paid and private.is_member_payment_exempt(p_event_id, p_profile_id) then
    raise exception 'payment_exempt';
  end if;

  select * into v_attendance from public.event_attendance ea
  where ea.event_id = p_event_id and ea.profile_id = p_profile_id;
  select * into v_fact from public.event_payment_fact f
  where f.event_id = p_event_id and f.profile_id = p_profile_id;

  if v_event.status = 'finished' then
    if v_attendance.profile_id is null and v_fact.profile_id is null then
      raise exception 'not_confirmed';
    end if;
  else
    perform private.assert_open_attendance_event(v_event);
    if v_attendance.profile_id is null
       or v_attendance.status not in ('confirmed', 'waitlisted', 'left') then
      raise exception 'not_confirmed';
    end if;
  end if;

  if private.member_has_event_monthly_pass(p_event_id, p_profile_id)
     or coalesce(v_fact.monthly_coverage_month = v_year_month, false) then
    if not p_paid then
      raise exception 'mensalista_paid';
    end if;
    return;
  end if;

  if not p_paid then
    if v_fact.receipt_id is not null and v_fact.paid_marked_at is not null
       and public.my_racha_role(v_event.racha_id) is distinct from 'OWNER' then
      raise exception 'receipt_paid_locked';
    end if;

    if v_event.status = 'finished'
       and v_fact.payment_cycle_id is not null
       and private.settlement_consumed(
         p_event_id, p_profile_id, v_fact.payment_cycle_id
       ) then
      raise exception 'credit_already_used';
    end if;

    if v_fact.payment_cycle_id is not null then
      perform private.clear_settlement_entries(
        p_event_id, p_profile_id, v_fact.payment_cycle_id
      );
    end if;

    if coalesce(v_fact.credit_applied_amount, 0) > 0 then
      perform private.lock_credit_balance(v_event.racha_id, p_profile_id);
      delete from public.racha_credit_entry c
      where c.racha_id = v_event.racha_id
        and c.profile_id = p_profile_id
        and c.source_event_id = p_event_id
        and c.entry_kind = 'apply';
    end if;

    -- "Desfazer pago" do Dono.
    if v_fact.receipt_id is not null and v_fact.paid_marked_at is not null then
      update public.payment_receipt r set
        status = 'undone', decided_by = (select auth.uid()), decided_at = now()
      where r.id = v_fact.receipt_id
      returning r.expected_amount into v_amount;
      perform private.notify(
        p_recipients => array[p_profile_id],
        p_kind => 'receipt_rejected',
        p_racha_id => v_event.racha_id,
        p_event_id => p_event_id,
        p_join_request_id => null,
        p_payload => jsonb_build_object(
          'receipt_id', v_fact.receipt_id, 'amount_cents', v_amount
        )
      );
    end if;

    delete from public.event_payment_fact f
    where f.event_id = p_event_id and f.profile_id = p_profile_id
      and f.paid_marked_at is not null;

    if v_event.status = 'finished' then
      perform private.settle_event_credits(p_event_id);
    end if;
    return;
  end if;

  -- O "Pagou" à mão sobre o comprovante na fila resolve a fila.
  if v_fact.paid_marked_at is null then
    update public.payment_receipt r set
      status = 'confirmed', decided_by = (select auth.uid()), decided_at = now()
    where r.event_id = p_event_id and r.profile_id = p_profile_id and r.status = 'queued'
    returning r.id into v_receipt_id;
  end if;

  perform private.mark_paid_core(v_event, p_profile_id, v_receipt_id);
end $function$;

create or replace function public.get_payment(p_event_id uuid)
 RETURNS TABLE(daily_price integer, credit_available integer, credit_balance integer, amount_due integer, is_paid boolean, is_waitlisted boolean, is_owner boolean, recipient_name text, pix_key text, pix_key_type text, receipt_block_reason text, receipt_id uuid, receipt_status text, receipts_left_today integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  v_event public.event%rowtype;
  v_status public.attendance_status;
  v_daily integer;
  v_credit integer;
  v_balance integer;
  v_shows_key boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;

  select ea.status into v_status from public.event_attendance ea
    where ea.event_id = p_event_id
      and ea.profile_id = v_uid
      and ea.status in ('confirmed', 'waitlisted');

  if v_status is null or public.my_racha_role(v_event.racha_id) is null then
    raise exception 'not_in_event';
  end if;

  if private.is_member_payment_exempt(p_event_id, v_uid) then
    raise exception 'payment_exempt';
  end if;

  -- Evento grátis tem price nulo, e least() ignora nulo: sem o coalesce o Crédito viraria o saldo.
  v_daily := case when v_event.is_paid then coalesce(v_event.price, 0) else 0 end;
  v_balance := private.credit_balance(v_event.racha_id, v_uid);
  v_credit := least(v_balance, v_daily);
  v_shows_key := v_event.is_paid and v_event.status <> 'finished' and v_event.pix_key is not null;

  return query
    select
      v_daily,
      v_credit,
      v_balance,
      v_daily - v_credit,
      (
        private.member_has_event_monthly_pass(p_event_id, v_uid)
        or coalesce(f.paid_marked_at is not null, false)
        or coalesce(f.monthly_coverage_month
          = private.event_civil_year_month(v_event.starts_on, v_event.starts_at), false)
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false)
      ),
      v_status = 'waitlisted',
      public.my_racha_role(v_event.racha_id) = 'OWNER',
      case when v_shows_key then v_event.pix_key_holder
      else (select p.display_name from public.member m
            join public.profile p on p.id = m.profile_id
            where m.racha_id = v_event.racha_id and m.role = 'OWNER' and m.is_active)
      end,
      case when v_shows_key then v_event.pix_key end,
      case when v_shows_key then v_event.pix_key_type end,
      private.receipt_block_reason(p_event_id, v_uid),
      last.id,
      last.status,
      greatest(private.receipt_daily_limit() - private.receipts_sent_today(v_uid), 0)
    from (select 1) one
    left join public.event_payment_fact f
      on f.event_id = p_event_id and f.profile_id = v_uid
    left join lateral (
      select r.id, r.status from public.payment_receipt r
      where r.event_id = p_event_id and r.profile_id = v_uid
      order by r.created_at desc, r.id desc
      limit 1
    ) last on true;
end $function$;

create or replace function private.receipt_block_reason(p_event_id uuid, p_profile_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_event public.event%rowtype;
  v_fact public.event_payment_fact%rowtype;
begin
  -- receipt_reading = off desliga só pedidos novos de leitura; a limpeza e o purge seguem
  -- pela receipt_read_url (post_read_receipt), por isso o interruptor fica aqui e não lá.
  if not exists (select 1 from vault.secrets s where s.name = 'receipt_read_url')
    or exists (
      select 1 from vault.decrypted_secrets s
      where s.name = 'receipt_reading' and lower(s.decrypted_secret) = 'off'
    ) then
    return 'receipt_unavailable';
  end if;

  select * into v_event from public.event e where e.id = p_event_id;
  if not found or v_event.status not in ('upcoming', 'active') then
    return 'receipt_event_closed';
  end if;
  if not v_event.is_paid then
    return 'receipt_event_free';
  end if;
  -- Antes de Pix e plano: o isento não tem diária, o motivo certo é este.
  if private.is_member_payment_exempt(p_event_id, p_profile_id) then
    return 'payment_exempt';
  end if;

  if v_event.pix_key is null then
    return 'receipt_no_pix_key';
  end if;
  if not private.racha_owner_is_pro(v_event.racha_id) then
    return 'receipt_owner_not_pro';
  end if;

  if not exists (
    select 1 from public.member m
    where m.racha_id = v_event.racha_id and m.profile_id = p_profile_id and m.is_active
  ) or not exists (
    select 1 from public.event_attendance ea
    where ea.event_id = p_event_id and ea.profile_id = p_profile_id
      and ea.status in ('confirmed', 'waitlisted')
  ) then
    return 'receipt_not_in_event';
  end if;

  select * into v_fact from public.event_payment_fact f
    where f.event_id = p_event_id and f.profile_id = p_profile_id;

  if private.member_has_event_monthly_pass(p_event_id, p_profile_id)
    or coalesce(v_fact.monthly_coverage_month
      = private.event_civil_year_month(v_event.starts_on, v_event.starts_at), false)
    or private.receipt_amount_due(v_event, p_profile_id) = 0 then
    return 'receipt_nothing_due';
  end if;

  if v_fact.paid_marked_at is not null
    or coalesce(v_fact.cash_paid_amount + v_fact.credit_applied_amount > 0, false) then
    return 'receipt_already_paid';
  end if;

  if exists (
    select 1 from public.payment_receipt r
    where r.event_id = p_event_id and r.profile_id = p_profile_id
      and r.status in ('reading', 'queued')
  ) then
    return 'receipt_open';
  end if;

  if private.receipts_sent_today(p_profile_id) >= private.receipt_daily_limit() then
    return 'receipt_daily_limit';
  end if;

  return null;
end $function$;

drop function public.list_event_attendance(uuid);

create function public.list_event_attendance(p_event_id uuid)
 RETURNS TABLE(kind text, profile_id uuid, guest_id uuid, status attendance_status, queue_position integer, display_name text, did_attend boolean, is_paid_effective boolean, is_monthly_pass boolean, cash_paid_amount integer, credit_applied_amount integer, plays_as plays_as, stars smallint, is_super_star boolean, avatar_path text, primary_position "position", secondary_position "position", role member_role, credit_balance integer, present_payer_count integer, payer_target integer, event_status event_status, my_credit_balance integer, sort_confirmed boolean, primary_layer text, paid_via_receipt boolean, open_receipt_status text, open_receipt_sent_at timestamp with time zone, receipt_id uuid, receipt_payer_name text, is_payment_exempt boolean)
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
      private.is_payment_exempt(v_event, m.plays_as)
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
      private.is_payment_exempt(v_event, m.plays_as)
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
      private.is_payment_exempt(v_event, coalesce(m.plays_as, 'OUTFIELD'::public.plays_as))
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
      private.is_payment_exempt(v_event, g.plays_as)
    from public.event_guest g
    where g.event_id = p_event_id
    order by 1, 4 nulls last, 5 nulls last, 6;
end $function$;

revoke execute on function public.list_event_attendance(uuid) from public, anon;
grant execute on function public.list_event_attendance(uuid) to authenticated;


-- Eventos abertos: cobertura de Mensalista que só existia por causa do passe sai do goleiro
-- isento. A sincronização só mexe em fato sem pagamento (sem diária paga nem Crédito).
do $$
declare
  v_event_id uuid;
  v_profile_id uuid;
begin
  for v_event_id, v_profile_id in
    select f.event_id, f.profile_id
    from public.event_payment_fact f
    join public.event e on e.id = f.event_id
    where e.status in ('upcoming', 'active')
      and f.monthly_coverage_month is not null
      and private.is_member_payment_exempt(f.event_id, f.profile_id)
  loop
    perform private.sync_monthly_coverage_for_member(v_event_id, v_profile_id);
  end loop;
end $$;
