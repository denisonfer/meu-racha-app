-- Lembretes Pro: o Lembrete de Presença automático (só com Dono Pro) e o Cobrar
-- presença (cota por Plano). Os dois viram o Aviso 'presence_reminder'; o que tem
-- autor é a cobrança.

-- Vale para o Racha inteiro, inclusive o Evento já criado. Gravada em qualquer
-- Plano: o Plano do Dono é lido no envio.
alter table public.racha
  add column reminder_hours smallint[] not null default '{24}',
  add constraint racha_reminder_hours_allowed
    check (reminder_hours in ('{12}', '{24}', '{48}', '{12,24,48}'));

-- Até onde a linha do tempo do Evento já foi tratada: vencimento igual ou anterior
-- não é enviado. Na criação, o momento em que a data foi definida.
alter table public.event
  add column reminder_sent_until timestamptz not null default now(),
  add column presence_nudges_used smallint not null default 0
    check (presence_nudges_used >= 0);

comment on column public.racha.reminder_lead_hours is
  'Sem uso desde Lembretes Pro; ver racha.reminder_hours';
comment on column public.event.reminder_lead_hours is
  'Sem uso desde Lembretes Pro; ver racha.reminder_hours';

alter table public.notification
  drop constraint notification_kind_check,
  add constraint notification_kind_check check (kind in (
    'join_request', 'join_approved', 'join_refused',
    'event_created', 'event_changed', 'event_cancelled',
    'sort_confirmed', 'team_changed', 'role_changed',
    'expelled', 'ownership_transferred', 'conduction_taken',
    'waitlist_promoted', 'credit_created', 'presence_reminder'
  ));

-- Adiamento de 3h ou mais rearma os horários a partir de agora. Ajuste menor
-- desloca a marca junto com o início: o enviado segue enviado e o que não cabia
-- segue sem caber.
create function private.rearm_presence_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_delta interval := (new.starts_on + new.starts_at) - (old.starts_on + old.starts_at);
begin
  if v_delta >= interval '3 hours' or v_delta <= interval '-3 hours' then
    new.reminder_sent_until := now();
  else
    new.reminder_sent_until := old.reminder_sent_until + v_delta;
  end if;
  return new;
end $$;

create trigger event_rearm_presence_reminder
  before update of starts_on, starts_at on public.event
  for each row execute function private.rearm_presence_reminder();

create function private.presence_pending_ids(
  p_event_id uuid,
  p_exclude_owner boolean,
  p_exclude_profile uuid
)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.profile_id), '{}'::uuid[])
  from public.event e
  join public.member m on m.racha_id = e.racha_id and m.is_active
  join public.profile p on p.id = m.profile_id and p.anonymized_at is null
  where e.id = p_event_id
    and not (p_exclude_owner and m.role = 'OWNER')
    and m.profile_id is distinct from p_exclude_profile
    and not exists (
      select 1 from public.event_attendance ea
      where ea.event_id = e.id and ea.profile_id = m.profile_id
    );
$$;

-- Único lugar com as cotas do Cobrar presença.
create function private.presence_nudge_limit(p_racha_id uuid)
returns smallint
language sql
stable
security definer
set search_path = ''
as $$
  select (case when private.racha_owner_is_pro(p_racha_id) then 3 else 1 end)::smallint;
$$;

create function private.presence_reminder_payload(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'event_date', to_char(e.starts_on, 'YYYY-MM-DD'),
    'event_time', to_char(e.starts_at, 'HH24:MI'),
    'place', btrim(e.place)
  )
  from public.event e where e.id = p_event_id;
$$;

-- Única cópia da regra do envio. Devido: depois da marca, já passou, não há mais de
-- 1h, e antes do início. Entre os devidos vale o mais recente, então um cron
-- atrasado não envia dois juntos.
create function private.presence_due_at(
  p_event public.event,
  p_hours smallint[],
  p_as_of timestamptz
)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select max(d.due)
  from (
    select (p_event.starts_on + p_event.starts_at) at time zone 'America/Sao_Paulo' as starts
  ) s
  cross join lateral unnest(p_hours) as h(hours)
  cross join lateral (select s.starts - h.hours * interval '1 hour' as due) d
  where d.due > p_event.reminder_sent_until
    and d.due <= p_as_of
    and d.due >= p_as_of - interval '1 hour'
    and p_as_of < s.starts;
$$;

-- Padrão de process_overdue_events. Devolve quantos Eventos tiveram aviso inserido.
create function private.send_due_presence_reminders(p_as_of timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_candidate record;
  v_event public.event%rowtype;
  v_due timestamptz;
  v_ids uuid[];
  v_sent integer := 0;
begin
  for v_candidate in
    select e.id, e.racha_id
    from public.event e
    join public.racha r on r.id = e.racha_id
    where e.status = 'upcoming'
      and private.racha_owner_is_pro(r.id)
      and private.presence_due_at(e, r.reminder_hours, p_as_of) is not null
    order by e.racha_id, e.id
    limit 500
  loop
    perform 1 from public.racha r where r.id = v_candidate.racha_id for update skip locked;
    if not found then
      continue;
    end if;

    -- update_event e transfer_ownership travam o Racha: o que foi lido antes da trava
    -- pode ter mudado.
    select * into v_event from public.event e where e.id = v_candidate.id;
    if not found or v_event.status <> 'upcoming'
      or not private.racha_owner_is_pro(v_event.racha_id) then
      continue;
    end if;
    v_due := private.presence_due_at(
      v_event,
      (select r.reminder_hours from public.racha r where r.id = v_event.racha_id),
      p_as_of
    );
    if v_due is null then
      continue;
    end if;

    v_ids := private.presence_pending_ids(v_event.id, true, null);
    perform private.notify(
      p_recipients => v_ids,
      p_kind => 'presence_reminder',
      p_racha_id => v_event.racha_id,
      p_event_id => v_event.id,
      p_join_request_id => null,
      p_payload => private.presence_reminder_payload(v_event.id),
      p_exclude_actor => true
    );
    update public.event e set reminder_sent_until = v_due where e.id = v_event.id;
    if cardinality(v_ids) > 0 then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end $$;

revoke execute on function private.rearm_presence_reminder() from public, anon, authenticated;
revoke execute on function private.presence_pending_ids(uuid, boolean, uuid)
  from public, anon, authenticated;
revoke execute on function private.presence_nudge_limit(uuid) from public, anon, authenticated;
revoke execute on function private.presence_reminder_payload(uuid)
  from public, anon, authenticated;
revoke execute on function private.presence_due_at(public.event, smallint[], timestamptz)
  from public, anon, authenticated;
revoke execute on function private.send_due_presence_reminders(timestamptz)
  from public, anon, authenticated;

select cron.schedule(
  'send-presence-reminders',
  '*/5 * * * *',
  'select private.send_due_presence_reminders()'
);

create function public.set_racha_reminder_hours(p_racha_id uuid, p_hours smallint[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(public.my_racha_role(p_racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;
  -- Antes do update, para o erro não ser o do check.
  if p_hours is null or p_hours not in ('{12}', '{24}', '{48}', '{12,24,48}') then
    raise exception 'invalid_reminder_hours';
  end if;

  update public.racha r set reminder_hours = p_hours where r.id = p_racha_id;
end $$;

revoke execute on function public.set_racha_reminder_hours(uuid, smallint[]) from public, anon;
grant execute on function public.set_racha_reminder_hours(uuid, smallint[]) to authenticated;

create function public.nudge_event_presence(p_event_id uuid)
returns smallint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_limit smallint;
  v_ids uuid[];
begin
  v_event := private.lock_event_for_attendance(p_event_id);

  if not coalesce(public.my_racha_role(v_event.racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;
  if v_event.status <> 'upcoming' then
    raise exception 'event_not_upcoming';
  end if;
  if now() >= (v_event.starts_on + v_event.starts_at) at time zone 'America/Sao_Paulo' then
    raise exception 'event_started';
  end if;
  v_limit := private.presence_nudge_limit(v_event.racha_id);
  if v_limit - v_event.presence_nudges_used <= 0 then
    raise exception 'nudge_limit_reached';
  end if;
  v_ids := private.presence_pending_ids(p_event_id, false, private.current_profile_id());
  if cardinality(v_ids) = 0 then
    raise exception 'nobody_to_nudge';
  end if;

  perform private.notify(
    p_recipients => v_ids,
    p_kind => 'presence_reminder',
    p_racha_id => v_event.racha_id,
    p_event_id => p_event_id,
    p_join_request_id => null,
    p_payload => private.presence_reminder_payload(p_event_id),
    p_exclude_actor => true
  );

  update public.event e set presence_nudges_used = e.presence_nudges_used + 1
    where e.id = p_event_id;
  return greatest(0, v_limit - v_event.presence_nudges_used - 1);
end $$;

revoke execute on function public.nudge_event_presence(uuid) from public, anon;
grant execute on function public.nudge_event_presence(uuid) to authenticated;

create function public.get_presence_nudge(p_event_id uuid)
returns table (nudges_left smallint, nudges_limit smallint, pending_count integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_limit smallint;
begin
  select * into v_event from public.event e where e.id = p_event_id;
  if not found
    or not coalesce(public.my_racha_role(v_event.racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;

  v_limit := private.presence_nudge_limit(v_event.racha_id);
  return query select
    greatest(0, v_limit - v_event.presence_nudges_used)::smallint,
    v_limit,
    cardinality(
      private.presence_pending_ids(p_event_id, false, private.current_profile_id())
    )::integer;
end $$;

revoke execute on function public.get_presence_nudge(uuid) from public, anon;
grant execute on function public.get_presence_nudge(uuid) to authenticated;

-- Campo calculado do select do Racha, no padrão de admin_limit: fora do Racha é nulo.
create function public.owner_is_pro(r public.racha)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_racha_member(r.id) then private.racha_owner_is_pro(r.id) end;
$$;

revoke execute on function public.owner_is_pro(public.racha) from public, anon;
grant execute on function public.owner_is_pro(public.racha) to authenticated;
