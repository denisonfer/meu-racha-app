-- Caixa do goleiro isento (regra 7.4, spec de 23/12/2026): quem pagou como Linha e virou goleiro
-- isento mantém o pagamento no histórico, fora da Meta e do Crédito, até voltar para a Linha.
-- O que o goleiro pagou antes de existir a isenção continua valendo (regra 7.2).
alter table public.event_payment_fact
  add column paid_as_goalkeeper boolean not null default false;

update public.event_payment_fact f
set paid_as_goalkeeper = true
from public.event e
where e.id = f.event_id
  and f.paid_marked_at is not null
  and private.is_payment_exempt(e, private.event_member_plays_as(e.id, f.profile_id));

create function private.is_payment_fact_ignored(p_fact public.event_payment_fact)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not p_fact.paid_as_goalkeeper
    and coalesce(private.is_member_payment_exempt(p_fact.event_id, p_fact.profile_id), false);
$$;

revoke execute on function private.is_payment_fact_ignored(public.event_payment_fact) from public, anon, authenticated;

create or replace function private.count_present_payers(p_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (
    (
      select count(*)::integer
      from public.event_payment_fact f
      where f.event_id = p_event_id
        and f.did_attend
        and (
          f.paid_marked_at is not null
          or coalesce(f.cash_paid_amount, 0) + coalesce(f.credit_applied_amount, 0) > 0
          or f.monthly_coverage_month is not null
        )
        and not private.is_payment_fact_ignored(f)
    )
    + (
      select count(*)::integer
      from public.event_guest g
      where g.event_id = p_event_id
        and g.did_attend
        and g.is_paid
    )
  );
$$;

create or replace function private.settle_member_fact(p_event event, p_fact event_payment_fact, p_present_payers integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_kind text;
  v_meta_met boolean;
begin
  v_prefix := private.settlement_op_prefix(
    p_fact.event_id, p_fact.profile_id, p_fact.payment_cycle_id
  );

  if private.settlement_consumed(
    p_fact.event_id, p_fact.profile_id, p_fact.payment_cycle_id
  ) then
    raise exception 'credit_already_used';
  end if;

  perform private.clear_settlement_entries(
    p_fact.event_id, p_fact.profile_id, p_fact.payment_cycle_id
  );

  -- mensal / veio / sem diária marcada / goleiro isento → só limpa settle anterior
  if p_fact.monthly_coverage_month is not null
     or p_fact.paid_marked_at is null
     or p_fact.did_attend
     or private.is_payment_fact_ignored(p_fact) then
    return;
  end if;

  v_meta_met := p_event.payer_target is not null
    and p_present_payers >= p_event.payer_target;

  if p_fact.had_slot_since_payment then
    if not v_meta_met then
      return;
    end if;
    v_kind := 'absence_daily';
  else
    v_kind := 'waitlist_daily';
  end if;

  if p_fact.cash_paid_amount > 0 then
    perform private.insert_credit_entry(
      p_event.racha_id,
      p_fact.profile_id,
      p_fact.event_id,
      v_prefix || ':grant',
      v_kind,
      p_fact.cash_paid_amount,
      now() + interval '6 months',
      null
    );
  end if;

  if p_fact.credit_applied_amount > 0 then
    perform private.restore_credit_applies(
      p_event.racha_id,
      p_fact.profile_id,
      p_fact.event_id,
      v_prefix || ':restore'
    );
  end if;
end $$;

create or replace function public.get_payment(p_event_id uuid)
returns TABLE(daily_price integer, credit_available integer, credit_balance integer, amount_due integer, is_paid boolean, is_waitlisted boolean, is_owner boolean, recipient_name text, pix_key text, pix_key_type text, receipt_block_reason text, receipt_id uuid, receipt_status text, receipts_left_today integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event public.event%rowtype;
  v_status public.attendance_status;
  v_daily integer;
  v_credit integer;
  v_balance integer;
  v_shows_key boolean;
  v_is_exempt boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;

  select ea.status into v_status from public.event_attendance ea
    where ea.event_id = p_event_id
      and ea.profile_id = v_uid
      and ea.status in ('confirmed', 'waitlisted');

  if v_status is null or public.my_racha_role(v_event.racha_id) is null then
    raise exception 'not_in_event';
  end if;

  -- quem virou goleiro isento continua vendo o que já pagou ou enviou, sem poder enviar de novo
  v_is_exempt := coalesce(private.is_member_payment_exempt(p_event_id, v_uid), false);
  if v_is_exempt and not exists (
    select 1 from public.event_payment_fact f
    where f.event_id = p_event_id and f.profile_id = v_uid and f.paid_marked_at is not null
  ) and not exists (
    select 1 from public.payment_receipt r
    where r.event_id = p_event_id and r.profile_id = v_uid
  ) then
    raise exception 'payment_exempt';
  end if;

  -- Evento grátis tem price nulo, e least() ignora nulo: sem o coalesce o Crédito viraria o saldo.
  v_daily := case when v_event.is_paid and not v_is_exempt then coalesce(v_event.price, 0) else 0 end;
  v_balance := private.credit_balance(v_event.racha_id, v_uid);
  v_credit := least(v_balance, v_daily);
  v_shows_key := v_event.is_paid and not v_is_exempt and v_event.status <> 'finished' and v_event.pix_key is not null;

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
      case when v_is_exempt then 'payment_exempt' else private.receipt_block_reason(p_event_id, v_uid) end,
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
end $$;
