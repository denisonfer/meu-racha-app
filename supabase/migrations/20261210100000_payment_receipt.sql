-- Comprovante com IA (spec 1). O jogador sobe o print do PIX no bucket privado
-- receipts e chama start_receipt; a Edge Function read-receipt lê pela IA e devolve
-- ao banco, que decide.

-- ============================================================
-- Tabelas
-- ============================================================

-- A janela de data do comprovante começa na criação do Evento. Evento anterior a
-- esta migration fica com a hora dela: o PIX feito antes vai para a fila, não passa.
alter table public.event add column created_at timestamptz not null default now();

-- event_id e profile_id sem chave estrangeira, como o event_payment_fact: a linha
-- sobrevive ao Evento apagado e ao Perfil anonimizado.
create table public.payment_receipt (
  id uuid primary key default gen_random_uuid(),
  racha_id uuid not null references public.racha (id) on delete cascade,
  event_id uuid not null,
  profile_id uuid not null,
  object_path text not null unique,
  created_at timestamptz not null default now(),
  expected_amount integer not null,
  expected_pix_key text not null,
  expected_pix_key_type text not null,
  expected_holder text not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  extraction jsonb,
  checks jsonb,
  status text not null check (status in (
    'reading', 'approved', 'unreadable', 'queued', 'confirmed', 'rejected', 'undone'
  )),
  reason text check (reason in (
    'amount', 'date', 'recipient', 'scheduled', 'payer_is_member', 'id_format',
    'id_used', 'changed', 'unreadable_twice', 'read_failed', 'manual_review'
  )),
  decided_by uuid,
  decided_at timestamptz,
  image_deleted_at timestamptz
);

create index payment_receipt_profile_created on public.payment_receipt (profile_id, created_at);
create index payment_receipt_event_profile on public.payment_receipt (event_id, profile_id);
create index payment_receipt_racha_status on public.payment_receipt (racha_id, status);

-- Barra o reúso do ID do PIX em qualquer Racha. Sem dado pessoal e sem chave
-- estrangeira: fica depois de apagar o Evento, o Racha ou a conta.
create table public.receipt_fingerprint (
  e2e_normalized text primary key,
  first_receipt_id uuid not null,
  created_at timestamptz not null default now()
);

alter table public.payment_receipt enable row level security;
alter table public.receipt_fingerprint enable row level security;
revoke all on public.payment_receipt from anon, authenticated;
revoke all on public.receipt_fingerprint from anon, authenticated;

-- Pago de origem comprovante quando não é nulo.
alter table public.event_payment_fact add column receipt_id uuid;

-- ============================================================
-- Bucket receipts
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 5242880, array['image/jpeg']);

-- Em public porque a policy roda como authenticated, que não enxerga private.
create function public.can_read_receipt_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.payment_receipt r
    join public.member m on m.racha_id = r.racha_id
    where r.object_path = p_name
      and m.profile_id = (select auth.uid())
      and m.role = 'OWNER'
      and m.is_active
  );
$$;

revoke execute on function public.can_read_receipt_object(text) from public, anon, authenticated;
grant execute on function public.can_read_receipt_object(text) to authenticated;

-- Sem update nem delete: o print enviado não é trocado nem apagado pelo jogador.
create policy "receipts: cada um grava na própria pasta"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "receipts: cada um lê a própria pasta"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "receipts: o Dono lê os comprovantes do Racha"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'receipts' and public.can_read_receipt_object(name));

-- ============================================================
-- Envio: a regra "pode enviar" e o start_receipt
-- ============================================================

-- Único lugar com o teto de envios do dia.
create function private.receipt_daily_limit()
returns integer
language sql
immutable
set search_path = ''
as $$ select 5 $$;

-- Envios da pessoa no dia civil de São Paulo, em qualquer Evento.
create function private.receipts_sent_today(p_profile_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
  from public.payment_receipt r
  where r.profile_id = p_profile_id
    and r.created_at >= date_trunc('day', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo';
$$;

-- O mesmo amount_due do get_payment.
create function private.receipt_amount_due(p_event public.event, p_profile_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select v.daily - least(private.credit_balance(p_event.racha_id, p_profile_id), v.daily)
  from (
    select case when p_event.is_paid then coalesce(p_event.price, 0) else 0 end as daily
  ) v;
$$;

-- Único lugar da regra "pode enviar": nulo, ou o código da recusa.
create function private.receipt_block_reason(p_event_id uuid, p_profile_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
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
end $$;

-- Chama a Edge Function read-receipt com o corpo do modo (leitura, limpeza ou purge).
-- Volátil: põe um pedido na fila do pg_net. Sem os segredos no Vault, não chama nada.
create function private.post_read_receipt(p_body jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url
  from vault.decrypted_secrets s
  where s.name = 'receipt_read_url';
  select s.decrypted_secret into v_secret
  from vault.decrypted_secrets s
  where s.name = 'receipt_read_secret';
  if v_url is null or v_secret is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-receipt-secret', v_secret),
    body := p_body,
    timeout_milliseconds := 60000
  );
end $$;

create function private.request_receipt_read(p_receipt_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$ select private.post_read_receipt(jsonb_build_object('receipt_id', p_receipt_id)) $$;

create function public.start_receipt(p_event_id uuid, p_object_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_event public.event;
  v_reason text;
  v_id uuid;
begin
  -- A trava do Racha vem antes da regra: dois toques em "Enviar", ou dois aparelhos,
  -- não abrem dois envios nem passam do teto do dia.
  v_event := private.lock_event_for_attendance(p_event_id);

  v_reason := private.receipt_block_reason(p_event_id, v_uid);
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  if (storage.foldername(p_object_path))[1] is distinct from v_uid::text
    or not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'receipts' and o.name = p_object_path
    )
    or exists (select 1 from public.payment_receipt r where r.object_path = p_object_path) then
    raise exception 'receipt_bad_path';
  end if;

  insert into public.payment_receipt (
    racha_id, event_id, profile_id, object_path, expected_amount,
    expected_pix_key, expected_pix_key_type, expected_holder,
    window_start, window_end, status
  ) values (
    v_event.racha_id, p_event_id, v_uid, p_object_path,
    private.receipt_amount_due(v_event, v_uid),
    v_event.pix_key, v_event.pix_key_type, v_event.pix_key_holder,
    v_event.created_at,
    (v_event.starts_on + v_event.starts_at) at time zone 'America/Sao_Paulo' + interval '48 hours',
    'reading'
  )
  returning id into v_id;

  perform private.request_receipt_read(v_id);
  return v_id;
end $$;

revoke execute on function private.receipt_daily_limit() from public, anon, authenticated;
revoke execute on function private.receipts_sent_today(uuid) from public, anon, authenticated;
revoke execute on function private.receipt_amount_due(public.event, uuid)
  from public, anon, authenticated;
revoke execute on function private.receipt_block_reason(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function private.post_read_receipt(jsonb) from public, anon, authenticated;
revoke execute on function private.request_receipt_read(uuid) from public, anon, authenticated;
revoke execute on function public.start_receipt(uuid, text) from public, anon, authenticated;
grant execute on function public.start_receipt(uuid, text) to authenticated;

-- ============================================================
-- get_payment
-- ============================================================

-- Veio de 20261022100000_pix_key_holder.sql. Ganha o estado do envio de comprovante.
drop function public.get_payment(uuid);

create function public.get_payment(p_event_id uuid)
returns table (
  daily_price integer,
  credit_available integer,
  credit_balance integer,
  amount_due integer,
  is_paid boolean,
  is_waitlisted boolean,
  is_owner boolean,
  recipient_name text,
  pix_key text,
  pix_key_type text,
  receipt_block_reason text,
  receipt_id uuid,
  receipt_status text,
  receipts_left_today integer
)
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
begin
  select * into v_event from public.event e where e.id = p_event_id;

  select ea.status into v_status from public.event_attendance ea
    where ea.event_id = p_event_id
      and ea.profile_id = v_uid
      and ea.status in ('confirmed', 'waitlisted');

  if v_status is null or public.my_racha_role(v_event.racha_id) is null then
    raise exception 'not_in_event';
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
end $$;

revoke execute on function public.get_payment(uuid) from public, anon, authenticated;
grant execute on function public.get_payment(uuid) to authenticated;

-- ============================================================
-- Avisos do comprovante
-- ============================================================

alter table public.notification
  drop constraint notification_kind_check,
  add constraint notification_kind_check check (kind in (
    'join_request', 'join_approved', 'join_refused',
    'event_created', 'event_changed', 'event_cancelled',
    'sort_confirmed', 'team_changed', 'role_changed',
    'expelled', 'ownership_transferred', 'conduction_taken',
    'waitlist_promoted', 'credit_created', 'presence_reminder',
    'receipt_queued', 'receipt_rejected'
  ));

-- ============================================================
-- Pago: o núcleo do set_attendance_paid, também usado pelo comprovante
-- ============================================================

-- Grava o pago e aplica o Crédito. Papel, Avulso e Presença ficam com quem chama:
-- sem Presença, grava o pago durável, como o de quem pagou e saiu.
create function private.mark_paid_core(
  p_event public.event,
  p_profile_id uuid,
  p_receipt_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attendance public.event_attendance%rowtype;
  v_fact public.event_payment_fact%rowtype;
  v_apply integer;
  v_cash integer;
  v_cycle uuid;
  v_had_slot boolean;
begin
  select * into v_attendance from public.event_attendance ea
  where ea.event_id = p_event.id and ea.profile_id = p_profile_id;
  select * into v_fact from public.event_payment_fact f
  where f.event_id = p_event.id and f.profile_id = p_profile_id;

  if v_fact.paid_marked_at is null then
    v_cycle := gen_random_uuid();
    v_had_slot := coalesce(v_attendance.status = 'confirmed', false)
      or coalesce(v_fact.had_slot_since_payment, false);

    v_apply := private.apply_credit_fifo(
      p_event.racha_id,
      p_profile_id,
      p_event.id,
      format('mark_paid:%s:apply:%s:%s', p_event.id, p_profile_id, v_cycle),
      p_event.price
    );
    v_cash := p_event.price - v_apply;

    insert into public.event_payment_fact (
      event_id, racha_id, profile_id, event_year_month, daily_amount_snapshot,
      cash_paid_amount, credit_applied_amount, did_attend, paid_marked_at,
      had_slot_since_payment, payment_cycle_id, receipt_id
    ) values (
      p_event.id, p_event.racha_id, p_profile_id,
      private.event_civil_year_month(p_event.starts_on, p_event.starts_at), p_event.price,
      v_cash, v_apply,
      coalesce(v_attendance.did_attend, v_fact.did_attend, false),
      now(),
      v_had_slot,
      v_cycle,
      p_receipt_id
    )
    on conflict (event_id, profile_id) do update set
      daily_amount_snapshot = excluded.daily_amount_snapshot,
      cash_paid_amount = excluded.cash_paid_amount,
      credit_applied_amount = excluded.credit_applied_amount,
      did_attend = excluded.did_attend,
      paid_marked_at = excluded.paid_marked_at,
      had_slot_since_payment = excluded.had_slot_since_payment,
      payment_cycle_id = excluded.payment_cycle_id,
      receipt_id = excluded.receipt_id;
  end if;

  if p_event.status = 'finished' then
    perform private.settle_event_credits(p_event.id);
  end if;
end $$;

-- Veio de 20261003170000_event_sort_after.sql. O pago passa pelo mark_paid_core, o
-- "Pagou" sobre a fila confirma o comprovante, e o pago de origem comprovante só o
-- Dono desfaz.
create or replace function public.set_attendance_paid(
  p_event_id uuid,
  p_profile_id uuid,
  p_guest_id uuid,
  p_paid boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
end $$;

-- ============================================================
-- Conferência: a fila e o settle_receipt
-- ============================================================

-- Os campos que a limpeza dos 30 dias tira da extraction.
create function private.receipt_without_personal(p_extraction jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_extraction - array[
    'payer_name', 'recipient_name', 'recipient_key',
    'recipient_document_masked', 'recipient_institution'
  ];
$$;

-- Põe na fila "Conferir" e avisa o Dono. Quem chama já tem a trava do Racha.
create function private.queue_receipt(p_receipt_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_receipt public.payment_receipt%rowtype;
begin
  update public.payment_receipt r set status = 'queued', reason = p_reason
  where r.id = p_receipt_id
  returning * into v_receipt;

  perform private.notify(
    p_recipients => array(
      select m.profile_id from public.member m
      where m.racha_id = v_receipt.racha_id and m.role = 'OWNER' and m.is_active
    ),
    p_kind => 'receipt_queued',
    p_racha_id => v_receipt.racha_id,
    p_event_id => v_receipt.event_id,
    p_join_request_id => null,
    p_payload => jsonb_build_object(
      'receipt_id', v_receipt.id,
      'player_name', (select p.display_name from public.profile p where p.id = v_receipt.profile_id)
    )
  );
end $$;

-- Chamada pela Edge Function com o que a IA leu e a conferência do domínio.
create function public.settle_receipt(p_receipt_id uuid, p_extraction jsonb, p_checks jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_racha_id uuid;
  v_receipt public.payment_receipt%rowtype;
  v_event public.event%rowtype;
  -- Sem a marca, vale ilegível: não reserva o ID nem marca pago.
  v_unreadable boolean := coalesce((p_checks ->> 'is_unreadable')::boolean, true);
  v_e2e text := nullif(p_extraction ->> 'e2e_normalized', '');
  v_first uuid;
  v_reason text;
begin
  select r.racha_id into v_racha_id from public.payment_receipt r where r.id = p_receipt_id;
  if not found then
    return;
  end if;

  -- A trava do set_attendance_paid, sem o lock_event_for_attendance: o Evento pode
  -- ter sido apagado durante a leitura.
  perform 1 from public.racha r where r.id = v_racha_id for update;

  select * into v_receipt from public.payment_receipt r where r.id = p_receipt_id;
  if not found then
    return;
  end if;

  if not v_unreadable and v_e2e is not null then
    insert into public.receipt_fingerprint (e2e_normalized, first_receipt_id)
    values (v_e2e, p_receipt_id)
    on conflict (e2e_normalized) do nothing;
    select f.first_receipt_id into v_first
    from public.receipt_fingerprint f where f.e2e_normalized = v_e2e;
  end if;

  -- O cron já pôs na fila ou o Dono já decidiu: a resposta tardia só reserva o ID.
  if v_receipt.status <> 'reading' then
    return;
  end if;

  update public.payment_receipt r set
    extraction = case when r.image_deleted_at is null then p_extraction
      else private.receipt_without_personal(p_extraction) end,
    checks = p_checks
  where r.id = p_receipt_id;

  if v_unreadable then
    if exists (
      select 1 from public.payment_receipt r
      where r.event_id = v_receipt.event_id and r.profile_id = v_receipt.profile_id
        and r.id <> p_receipt_id and r.status = 'unreadable'
    ) then
      perform private.queue_receipt(p_receipt_id, 'unreadable_twice');
    else
      update public.payment_receipt r set status = 'unreadable' where r.id = p_receipt_id;
    end if;
    return;
  end if;

  -- Sem ID não há reserva: a leitura legível sem ele nunca aprova.
  -- Sem a chave, a conferência veio malformada: falha fechada, como o is_unreadable.
  v_reason := case
    when not (p_checks ? 'first_reason') then 'manual_review'
    when v_first <> p_receipt_id then 'id_used'
    when v_e2e is null then coalesce(p_checks ->> 'first_reason', 'id_format')
    else p_checks ->> 'first_reason'
  end;

  if v_reason is null then
    select * into v_event from public.event e where e.id = v_receipt.event_id;
    if not found
      or not v_event.is_paid or v_event.price is null
      or not exists (
        select 1 from public.event_attendance ea
        where ea.event_id = v_event.id and ea.profile_id = v_receipt.profile_id
          and ea.status in ('confirmed', 'waitlisted')
      )
      or exists (
        select 1 from public.event_payment_fact f
        where f.event_id = v_event.id and f.profile_id = v_receipt.profile_id
          and (f.paid_marked_at is not null
            or f.cash_paid_amount + f.credit_applied_amount > 0
            or f.monthly_coverage_month
              = private.event_civil_year_month(v_event.starts_on, v_event.starts_at))
      )
      or private.member_has_event_monthly_pass(v_event.id, v_receipt.profile_id)
      or private.receipt_amount_due(v_event, v_receipt.profile_id) <> v_receipt.expected_amount
      or v_event.pix_key is distinct from v_receipt.expected_pix_key
      or v_event.pix_key_type is distinct from v_receipt.expected_pix_key_type
      or v_event.pix_key_holder is distinct from v_receipt.expected_holder then
      v_reason := 'changed';
    end if;
  end if;

  if v_reason is null and exists (
    select 1 from vault.decrypted_secrets s
    where s.name = 'receipt_auto_approve' and lower(s.decrypted_secret) = 'off'
  ) then
    v_reason := 'manual_review';
  end if;

  if v_reason is not null then
    perform private.queue_receipt(p_receipt_id, v_reason);
    return;
  end if;

  perform private.mark_paid_core(v_event, v_receipt.profile_id, p_receipt_id);
  update public.payment_receipt r set status = 'approved' where r.id = p_receipt_id;
end $$;

-- ============================================================
-- Cron da leitura presa
-- ============================================================

-- Padrão de send_due_presence_reminders. Devolve quantos foram para a fila.
create function private.queue_stuck_receipts(p_as_of timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate record;
  v_queued integer := 0;
begin
  for v_candidate in
    select r.id, r.racha_id
    from public.payment_receipt r
    where r.status = 'reading' and r.created_at < p_as_of - interval '3 minutes'
    order by r.racha_id, r.id
    limit 500
  loop
    perform 1 from public.racha r where r.id = v_candidate.racha_id for update skip locked;
    if not found then
      continue;
    end if;

    -- A resposta da IA pode ter chegado antes da trava.
    if not exists (
      select 1 from public.payment_receipt r
      where r.id = v_candidate.id and r.status = 'reading'
    ) then
      continue;
    end if;

    perform private.queue_receipt(v_candidate.id, 'read_failed');
    v_queued := v_queued + 1;
  end loop;
  return v_queued;
end $$;

select cron.schedule(
  'queue-stuck-receipts',
  '*/5 * * * *',
  'select private.queue_stuck_receipts()'
);

revoke execute on function private.mark_paid_core(public.event, uuid, uuid)
  from public, anon, authenticated;
revoke execute on function private.receipt_without_personal(jsonb)
  from public, anon, authenticated;
revoke execute on function private.queue_receipt(uuid, text) from public, anon, authenticated;
revoke execute on function private.queue_stuck_receipts(timestamptz)
  from public, anon, authenticated;
revoke execute on function public.settle_receipt(uuid, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.settle_receipt(uuid, jsonb, jsonb) to service_role;

-- ============================================================
-- Decisão do Dono sobre a fila
-- ============================================================

create function public.decide_receipt(p_receipt_id uuid, p_decision text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_racha_id uuid;
  v_receipt public.payment_receipt%rowtype;
  v_event public.event%rowtype;
begin
  select r.racha_id into v_racha_id from public.payment_receipt r where r.id = p_receipt_id;
  if not found then
    raise exception 'not_allowed';
  end if;

  -- A trava do settle_receipt: o Evento pode ter sido apagado.
  perform 1 from public.racha r where r.id = v_racha_id for update;

  -- Sem conferir o Pro: o que já estava na fila continua do Dono.
  if public.my_racha_role(v_racha_id) is distinct from 'OWNER'
     or p_decision is null or p_decision not in ('paid', 'not_received') then
    raise exception 'not_allowed';
  end if;

  select * into v_receipt from public.payment_receipt r where r.id = p_receipt_id;
  if v_receipt.status is distinct from 'queued' then
    raise exception 'receipt_not_queued';
  end if;

  update public.payment_receipt r set
    status = case when p_decision = 'paid' then 'confirmed' else 'rejected' end,
    decided_by = (select auth.uid()),
    decided_at = now()
  where r.id = p_receipt_id;

  if p_decision = 'not_received' then
    perform private.notify(
      p_recipients => array[v_receipt.profile_id],
      p_kind => 'receipt_rejected',
      p_racha_id => v_racha_id,
      p_event_id => v_receipt.event_id,
      p_join_request_id => null,
      p_payload => jsonb_build_object(
        'receipt_id', p_receipt_id, 'amount_cents', v_receipt.expected_amount
      )
    );
    return;
  end if;

  select * into v_event from public.event e where e.id = v_receipt.event_id;

  -- Evento apagado: o PIX vira Crédito, como no cancelamento, e sem Aviso. O pago já
  -- registrado só confirma: o cancelamento já o devolveu como Crédito.
  if not found then
    if exists (
      select 1 from public.event_payment_fact f
      where f.event_id = v_receipt.event_id and f.profile_id = v_receipt.profile_id
        and (f.paid_marked_at is not null
          or f.cash_paid_amount + f.credit_applied_amount > 0
          or f.monthly_coverage_month is not null)
    ) then
      return;
    end if;
    perform private.insert_credit_entry(
      v_racha_id,
      v_receipt.profile_id,
      v_receipt.event_id,
      format('receipt:%s:grant', p_receipt_id),
      'cancel_daily',
      v_receipt.expected_amount,
      now() + interval '6 months',
      null
    );
    return;
  end if;

  -- Evento que ficou grátis, pago já marcado à mão ou Mensalista: só confirma.
  if not v_event.is_paid or v_event.price is null
     or private.member_has_event_monthly_pass(v_event.id, v_receipt.profile_id)
     or exists (
       select 1 from public.event_payment_fact f
       where f.event_id = v_event.id and f.profile_id = v_receipt.profile_id
         and (f.paid_marked_at is not null
           or f.cash_paid_amount + f.credit_applied_amount > 0
           or f.monthly_coverage_month
             = private.event_civil_year_month(v_event.starts_on, v_event.starts_at))
     ) then
    return;
  end if;

  perform private.mark_paid_core(v_event, v_receipt.profile_id, p_receipt_id);
end $$;

-- ============================================================
-- Leitura da conferência
-- ============================================================

create function public.get_receipt(p_receipt_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_receipt public.payment_receipt%rowtype;
  v_event public.event%rowtype;
  v_first public.payment_receipt%rowtype;
  v_used_by jsonb;
begin
  select * into v_receipt from public.payment_receipt r where r.id = p_receipt_id;
  if not found or public.my_racha_role(v_receipt.racha_id) is distinct from 'OWNER' then
    raise exception 'not_allowed';
  end if;

  select * into v_event from public.event e where e.id = v_receipt.event_id;

  -- O comprovante que reservou o mesmo ID antes deste. Se ele sumiu com o Racha, a
  -- linha vem nula e conta como outro Racha.
  select r.* into v_first
  from public.receipt_fingerprint f
  left join public.payment_receipt r on r.id = f.first_receipt_id
  where f.e2e_normalized = v_receipt.extraction ->> 'e2e_normalized'
    and f.first_receipt_id <> p_receipt_id;
  if found then
    v_used_by := case
      when v_first.racha_id = v_receipt.racha_id then jsonb_build_object(
        'player_name', (select p.display_name from public.profile p where p.id = v_first.profile_id),
        'event_starts_on', (select e.starts_on from public.event e where e.id = v_first.event_id)
      )
      else jsonb_build_object('other_racha', true)
    end;
  end if;

  return jsonb_build_object(
    'id', v_receipt.id,
    'status', v_receipt.status,
    'reason', v_receipt.reason,
    'created_at', v_receipt.created_at,
    'object_path', case when v_receipt.image_deleted_at is null then v_receipt.object_path end,
    'image_deleted_at', v_receipt.image_deleted_at,
    'expected', jsonb_build_object(
      'amount', v_receipt.expected_amount,
      'pix_key', v_receipt.expected_pix_key,
      'pix_key_type', v_receipt.expected_pix_key_type,
      'holder', v_receipt.expected_holder
    ),
    'extraction', v_receipt.extraction,
    'checks', v_receipt.checks,
    'player', jsonb_build_object(
      'id', v_receipt.profile_id,
      'name', (select p.display_name from public.profile p where p.id = v_receipt.profile_id)
    ),
    'used_by', v_used_by,
    'event', jsonb_build_object('id', v_receipt.event_id, 'state', case
      when v_event.id is null then 'deleted'
      when not v_event.is_paid or v_event.price is null then 'free'
      when v_event.status = 'finished' then 'finished'
      else 'open'
    end)
  );
end $$;

-- O envio em aberto da pessoa no Evento. O receipt_open garante no máximo um.
create function private.open_receipt(p_event_id uuid, p_profile_id uuid)
returns table (id uuid, status text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.status, r.created_at
  from public.payment_receipt r
  where r.event_id = p_event_id and r.profile_id = p_profile_id
    and r.status in ('reading', 'queued')
  order by r.created_at desc
  limit 1;
$$;

-- Veio de 20261003210000_position_detail.sql. Ganha a origem do pago e o envio em
-- aberto para todos; o id do comprovante e o pagador lido só para o Dono.
drop function public.list_event_attendance(uuid);

create function public.list_event_attendance(p_event_id uuid)
returns table (
  kind text,
  profile_id uuid,
  guest_id uuid,
  status public.attendance_status,
  queue_position integer,
  display_name text,
  did_attend boolean,
  is_paid_effective boolean,
  is_monthly_pass boolean,
  cash_paid_amount integer,
  credit_applied_amount integer,
  plays_as public.plays_as,
  stars smallint,
  is_super_star boolean,
  avatar_path text,
  primary_position public."position",
  secondary_position public."position",
  role public.member_role,
  credit_balance integer,
  present_payer_count integer,
  payer_target integer,
  event_status public.event_status,
  my_credit_balance integer,
  sort_confirmed boolean,
  primary_layer text,
  paid_via_receipt boolean,
  open_receipt_status text,
  open_receipt_sent_at timestamptz,
  receipt_id uuid,
  receipt_payer_name text
)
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
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end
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
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end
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
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end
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
      null::text
    from public.event_guest g
    where g.event_id = p_event_id
    order by 1, 4 nulls last, 5 nulls last, 6;
end $$;

revoke execute on function public.list_event_attendance(uuid) from public, anon;
grant execute on function public.list_event_attendance(uuid) to authenticated;

-- Veio de 20261010100000_push.sql. Devolve também o receipt_id do payload.
create or replace function public.open_notification(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_notification public.notification;
begin
  if v_uid is null or not exists (select 1 from public.profile p where p.id = v_uid) then
    raise exception 'not_allowed';
  end if;

  select * into v_notification
  from public.notification n
  where n.id = p_id and n.recipient_id = v_uid;
  if not found then
    raise exception 'not_found';
  end if;

  update public.notification n
    set seen_at = now()
    where n.id = p_id
      and n.seen_at is null;

  -- Só os Avisos do comprovante levam o receipt_id: os outros ficam como eram.
  return jsonb_build_object(
    'kind', v_notification.kind,
    'racha_id', v_notification.racha_id,
    'event_id', v_notification.event_id,
    'target', private.notification_target(v_notification, v_uid)
  ) || jsonb_strip_nulls(jsonb_build_object('receipt_id', v_notification.payload -> 'receipt_id'));
end $$;

-- ============================================================
-- Ciclo de vida: limpeza, Passagem e Apagar conta
-- ============================================================

-- A limpeza dos 30 dias numa linha: tira a imagem e os campos pessoais lidos.
create function private.scrub_receipt(p_receipt_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_receipt r set
    image_deleted_at = coalesce(r.image_deleted_at, now()),
    extraction = private.receipt_without_personal(r.extraction)
  where r.id = p_receipt_id;
$$;

-- Chamada pela Edge Function depois de apagar os objetos: o supabase-js não alcança private.
create function public.scrub_receipts(p_paths text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.scrub_receipt(r.id)
  from public.payment_receipt r
  where r.object_path = any(p_paths);
end $$;

-- Parte do bucket, e não das linhas, para pegar também as imagens de Racha apagado e o
-- upload sem start_receipt.
-- ponytail: um pedido só com todos os caminhos vencidos; paginar se a lista do dia crescer.
create function private.request_receipt_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paths jsonb;
begin
  select jsonb_agg(o.name order by o.name) into v_paths
  from storage.objects o
  where o.bucket_id = 'receipts' and o.created_at < now() - interval '30 days';
  if v_paths is null then
    return;
  end if;

  perform private.post_read_receipt(jsonb_build_object('sweep', v_paths));
end $$;

create function private.request_receipt_purge(p_profile_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$ select private.post_read_receipt(jsonb_build_object('purge_profile_id', p_profile_id)) $$;

select cron.schedule(
  'sweep-receipts',
  '17 6 * * *',
  'select private.request_receipt_sweep()'
);

-- Veio de 20261113100000_subscription.sql. Recusa a Passagem com comprovante em aberto.
create or replace function public.transfer_ownership(p_racha_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_target public.member%rowtype;
begin
  perform 1 from public.racha r where r.id = p_racha_id for update;

  if public.my_racha_role(p_racha_id) is distinct from 'OWNER' or p_profile_id = v_uid then
    raise exception 'not_allowed';
  end if;

  -- Decisão 28: o PIX da fila caiu na conta do Dono atual; ele decide antes de passar.
  if exists (
    select 1 from public.payment_receipt r
    where r.racha_id = p_racha_id and r.status in ('reading', 'queued')
  ) then
    raise exception 'receipt_pending';
  end if;

  perform pg_advisory_xact_lock(hashtext('create_racha:' || p_profile_id::text));

  select * into v_target from public.member m
    where m.racha_id = p_racha_id and m.profile_id = p_profile_id and m.is_active
    for update;
  if not found then
    raise exception 'not_member';
  end if;

  if not private.is_pro(p_profile_id) and exists (
    select 1 from public.member m
    where m.profile_id = p_profile_id and m.role = 'OWNER' and m.is_active
  ) then
    raise exception 'plan_owner_limit';
  end if;

  update public.member m set role = 'ADMIN'
    where m.racha_id = p_racha_id and m.profile_id = v_uid;
  update public.member m set role = 'OWNER' where m.id = v_target.id;

  update public.event e
    set conductor_id = p_profile_id
    where e.racha_id = p_racha_id
      and e.status in ('upcoming', 'active')
      and e.conductor_id = v_uid;

  delete from private.racha_pix_key k where k.racha_id = p_racha_id;
  update public.event e
    set pix_key = null, pix_key_type = null, pix_key_holder = null
    where e.racha_id = p_racha_id
      and e.pix_key is not null;

  delete from public.racha_notice n
    where n.profile_id = (select auth.uid())
      and n.racha_id = p_racha_id
      and n.kind = 'OWNERSHIP_RECEIVED';

  insert into public.racha_notice (profile_id, racha_id, racha_name, kind)
    select p_profile_id, r.id, r.name, 'OWNERSHIP_RECEIVED'
    from public.racha r where r.id = p_racha_id;

  perform private.notify(
    array[p_profile_id],
    'ownership_transferred',
    p_racha_id,
    null,
    null,
    '{}'::jsonb
  );
end $$;

-- Veio de 20261014100000_deleted_account_guard.sql. Limpa os comprovantes da pessoa.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select private.current_profile_id());
  v_racha_id uuid;
begin
  if v_uid is null then
    raise exception 'not_allowed';
  end if;

  -- Mesma trava do leave_racha, em ordem fixa para não cruzar com outra transação.
  perform 1 from public.racha r
    where r.id in (
      select m.racha_id from public.member m where m.profile_id = v_uid and m.is_active
    )
    order by r.id
    for update;

  if exists (
    select 1 from public.member m
    where m.profile_id = v_uid and m.is_active and m.role = 'OWNER'
  ) or exists (
    select 1 from public.event e where e.status = 'active' and e.conductor_id = v_uid
  ) then
    raise exception 'account_deletion_blocked';
  end if;

  -- Antes do leave_racha_effects, que apaga as Solicitações. O join_request de um
  -- Aviso é sempre do próprio pedinte, o que atribui também os Avisos anteriores ao
  -- actor_id.
  update public.notification n
    set actor_name = 'Conta apagada', actor_id = null
    where n.actor_id = v_uid
      or (n.kind = 'join_request' and n.join_request_id in (
        select jr.id from public.join_request jr where jr.profile_id = v_uid
      ));

  -- Quem recusou ficou no retrato da resolução (refuse_join_request).
  update public.notification n
    set payload = jsonb_set(
      n.payload, '{resolution}',
      (n.payload -> 'resolution') - 'by_id' || jsonb_build_object('by_name', 'Conta apagada')
    )
    where n.payload #>> '{resolution,by_id}' = v_uid::text;

  -- O receipt_queued nasce sem autor e guarda o nome no payload.
  update public.notification n
    set payload = jsonb_set(n.payload, '{player_name}', '"Conta apagada"')
    where n.kind = 'receipt_queued'
      and n.payload ->> 'receipt_id' in (
        select r.id::text from public.payment_receipt r where r.profile_id = v_uid
      );

  for v_racha_id in
    select m.racha_id from public.member m
    where m.profile_id = v_uid and m.is_active
    order by m.racha_id
  loop
    perform private.leave_racha_effects(v_racha_id, v_uid);
  end loop;

  delete from public.join_request jr where jr.profile_id = v_uid;
  delete from public.push_token t where t.profile_id = v_uid;
  delete from public.notification n where n.recipient_id = v_uid;
  delete from public.racha_notice rn where rn.profile_id = v_uid;

  -- A limpeza dos 30 dias, na hora. A pasta no bucket sai pela Edge Function: o jogador
  -- não tem permissão de apagar lá. A fila dele continua decidível pelo Dono.
  perform private.scrub_receipt(r.id) from public.payment_receipt r where r.profile_id = v_uid;
  perform private.request_receipt_purge(v_uid);

  update public.profile set
    display_name = 'Conta apagada',
    avatar_path = null,
    birth_date = null,
    primary_position = null,
    secondary_position = null,
    anonymized_at = now()
  where id = v_uid;

  -- Sessões e identidades caem em cascata; o e-mail fica livre.
  delete from auth.users u where u.id = v_uid;
end $$;

revoke execute on function public.decide_receipt(uuid, text) from public, anon, authenticated;
grant execute on function public.decide_receipt(uuid, text) to authenticated;
revoke execute on function public.get_receipt(uuid) from public, anon, authenticated;
grant execute on function public.get_receipt(uuid) to authenticated;
revoke execute on function private.open_receipt(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.scrub_receipt(uuid) from public, anon, authenticated;
revoke execute on function public.scrub_receipts(text[]) from public, anon, authenticated;
grant execute on function public.scrub_receipts(text[]) to service_role;
revoke execute on function private.request_receipt_sweep() from public, anon, authenticated;
revoke execute on function private.request_receipt_purge(uuid) from public, anon, authenticated;
