-- "Goleiro paga": opção da Logística do Racha, desligada por padrão. O Evento copia o valor
-- na criação, como Pago, diária e Meta, e editar o Evento não o muda. Racha e Eventos
-- existentes ficam desligados (default false); nenhum pagamento é tocado.

alter table public.racha
  add column goalkeeper_pays boolean not null default false;
alter table public.event
  add column goalkeeper_pays boolean not null default false;

-- p_goalkeeper_pays nulo mantém o valor atual: o app antigo segue funcionando e Racha
-- grátis não limpa a opção (não é valor de dinheiro, volta a valer quando Pago religar).
drop function public.update_racha_logistics(
  uuid, text, smallint, time, smallint, boolean, integer, integer, smallint, integer
);

create function public.update_racha_logistics(
  p_racha_id uuid,
  p_place text,
  p_weekday smallint,
  p_kickoff_time time,
  p_min_age smallint,
  p_is_paid boolean,
  p_price integer,
  p_monthly_price integer,
  p_spot_limit smallint,
  p_payer_target integer,
  p_goalkeeper_pays boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(public.my_racha_role(p_racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;

  perform private.assert_payer_target(p_is_paid, p_payer_target);

  update public.racha r set
    place = btrim(p_place),
    weekday = p_weekday,
    kickoff_time = p_kickoff_time,
    min_age = p_min_age,
    is_paid = p_is_paid,
    price = case when p_is_paid then p_price else null end,
    monthly_price = case when p_is_paid then p_monthly_price else null end,
    spot_limit = p_spot_limit,
    payer_target = case when p_is_paid then p_payer_target else null end,
    goalkeeper_pays = coalesce(p_goalkeeper_pays, r.goalkeeper_pays)
  where r.id = p_racha_id;
end $$;

revoke execute on function public.update_racha_logistics(
  uuid, text, smallint, time, smallint, boolean, integer, integer, smallint, integer, boolean
) from public, anon;
grant execute on function public.update_racha_logistics(
  uuid, text, smallint, time, smallint, boolean, integer, integer, smallint, integer, boolean
) to authenticated;

create or replace function public.create_event(
  p_racha_id uuid,
  p_starts_on date,
  p_starts_at time,
  p_place text,
  p_is_paid boolean,
  p_price integer,
  p_spot_limit smallint,
  p_payer_target integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_racha public.racha%rowtype;
  v_event_id uuid;
  v_target integer;
begin
  select * into v_racha from public.racha r where r.id = p_racha_id for update;
  if not found then
    raise exception 'not_allowed';
  end if;

  if not coalesce(public.my_racha_role(p_racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;

  if exists (
    select 1 from public.event e
    where e.racha_id = p_racha_id and e.status = 'upcoming'
  ) then
    raise exception 'event_exists';
  end if;

  if p_starts_on + p_starts_at <= (now() at time zone 'America/Sao_Paulo') then
    raise exception 'past_date';
  end if;

  v_target := coalesce(p_payer_target, v_racha.payer_target);
  perform private.assert_payer_target(p_is_paid, v_target);

  insert into public.event (
    racha_id, starts_on, starts_at, place, is_paid, price, spot_limit, payer_target,
    reminder_lead_hours, outfield_per_team, game_mode, max_consecutive_wins,
    tie_rule, tie_return_order, consider_position, match_duration_min,
    yellow_card_mode, yellow_out_min, goalkeeper_pays
  ) values (
    p_racha_id, p_starts_on, p_starts_at, btrim(p_place), p_is_paid,
    case when p_is_paid then p_price else null end, p_spot_limit,
    case when p_is_paid then v_target else null end,
    v_racha.reminder_lead_hours, v_racha.outfield_per_team, v_racha.game_mode,
    v_racha.max_consecutive_wins, v_racha.tie_rule, v_racha.tie_return_order,
    v_racha.consider_position, v_racha.match_duration_min,
    v_racha.yellow_card_mode, v_racha.yellow_out_min, v_racha.goalkeeper_pays
  ) returning id into v_event_id;

  perform private.notify(
    (select coalesce(array_agg(m.profile_id), '{}'::uuid[])
     from public.member m
     where m.racha_id = p_racha_id and m.is_active),
    'event_created',
    p_racha_id,
    v_event_id,
    null,
    jsonb_build_object(
      'event_date', to_char(p_starts_on, 'YYYY-MM-DD'),
      'event_time', to_char(p_starts_at, 'HH24:MI'),
      'place', btrim(p_place)
    )
  );

  return v_event_id;
end $$;

create or replace function private.create_next_recurring_event(
  p_racha_id uuid,
  p_source_event_id uuid,
  p_starts_on date,
  p_starts_at time,
  p_as_of timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_racha public.racha%rowtype;
  v_after timestamptz;
  v_next_date date;
  v_next_id uuid;
begin
  select * into v_racha from public.racha r where r.id = p_racha_id for update;
  if not found or v_racha.weekday is null then
    return null;
  end if;

  if exists (
    select 1 from public.event e
    where e.racha_id = p_racha_id and e.status = 'upcoming'
  ) then
    return null;
  end if;

  if v_racha.place = 'A definir' then
    insert into private.event_recurring_issue (racha_id, source_event_id, reason)
    values (p_racha_id, p_source_event_id, 'missing_place')
    on conflict do nothing;
    return null;
  end if;

  v_after := greatest(
    (p_starts_on + p_starts_at) at time zone 'America/Sao_Paulo',
    p_as_of
  );
  v_next_date := (v_after at time zone 'America/Sao_Paulo')::date;
  v_next_date := v_next_date
    + ((v_racha.weekday - extract(isodow from v_next_date)::integer + 7) % 7);

  if (v_next_date + v_racha.kickoff_time) at time zone 'America/Sao_Paulo' <= v_after then
    v_next_date := v_next_date + 7;
  end if;

  insert into public.event (
    racha_id, starts_on, starts_at, place, is_paid, price, spot_limit, payer_target,
    reminder_lead_hours, outfield_per_team, game_mode, max_consecutive_wins,
    tie_rule, tie_return_order, consider_position, match_duration_min,
    yellow_card_mode, yellow_out_min, goalkeeper_pays
  ) values (
    p_racha_id, v_next_date, v_racha.kickoff_time, v_racha.place,
    v_racha.is_paid, v_racha.price, v_racha.spot_limit,
    case when v_racha.is_paid then v_racha.payer_target else null end,
    v_racha.reminder_lead_hours, v_racha.outfield_per_team, v_racha.game_mode,
    v_racha.max_consecutive_wins, v_racha.tie_rule, v_racha.tie_return_order,
    v_racha.consider_position, v_racha.match_duration_min,
    v_racha.yellow_card_mode, v_racha.yellow_out_min, v_racha.goalkeeper_pays
  ) returning id into v_next_id;

  perform private.notify(
    (select coalesce(array_agg(m.profile_id), '{}'::uuid[])
     from public.member m
     where m.racha_id = p_racha_id and m.is_active),
    'event_created',
    p_racha_id,
    v_next_id,
    null,
    jsonb_build_object(
      'event_date', to_char(v_next_date, 'YYYY-MM-DD'),
      'event_time', to_char(v_racha.kickoff_time, 'HH24:MI'),
      'place', v_racha.place
    ),
    false
  );

  return v_next_id;
end $$;
