-- O Evento guarda a regra vigente na criação, inclusive na recorrência.
alter table public.racha add column sort_by_arrival boolean not null default true;
alter table public.event add column sort_by_arrival boolean not null default true;

-- A política de UPDATE do Racha já restringe a edição ao Dono.
grant update (sort_by_arrival) on public.racha to authenticated;

-- Presenças antigas e acertos de caixa podem ter "veio" sem hora.
alter table public.event_attendance
  add column arrived_at timestamptz,
  add constraint arrived_at_requires_did_attend check (arrived_at is null or did_attend);
alter table public.event_guest
  add column arrived_at timestamptz,
  add constraint arrived_at_requires_did_attend check (arrived_at is null or did_attend);

create function private.stamp_arrived_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not new.did_attend then
    new.arrived_at := null;
  elsif tg_op = 'UPDATE' and old.did_attend then
    -- A Volta e as edições sem novo toque preservam até uma hora legada nula.
    new.arrived_at := old.arrived_at;
  else
    -- A trava de Presença já serializa os toques. O relógio da transação
    -- faria toques distintos na mesma transação empatarem.
    select case when e.status in ('upcoming', 'active') then clock_timestamp() end
      into new.arrived_at
      from public.event e where e.id = new.event_id;
  end if;
  return new;
end $$;

revoke execute on function private.stamp_arrived_at() from public, anon, authenticated;

create trigger stamp_arrived_at before insert or update on public.event_attendance
  for each row execute function private.stamp_arrived_at();
create trigger stamp_arrived_at before insert or update on public.event_guest
  for each row execute function private.stamp_arrived_at();

create or replace function public.guard_racha_motor_while_event_active()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.racha_has_active_event(old.id)
     and (
       new.outfield_per_team is distinct from old.outfield_per_team
       or new.game_mode is distinct from old.game_mode
       or new.max_consecutive_wins is distinct from old.max_consecutive_wins
       or new.tie_rule is distinct from old.tie_rule
       or new.tie_return_order is distinct from old.tie_return_order
       or new.consider_position is distinct from old.consider_position
       or new.match_duration_min is distinct from old.match_duration_min
       or new.sort_by_arrival is distinct from old.sort_by_arrival
       or new.yellow_card_mode is distinct from old.yellow_card_mode
       or new.yellow_out_min is distinct from old.yellow_out_min
     )
  then
    raise exception 'event_active';
  end if;
  return new;
end $$;

drop function public.create_racha(
  text, smallint, public.game_mode, smallint,
  public.tie_rule, public.tie_return_order, boolean, text, smallint, smallint,
  public.yellow_card_mode, smallint
);

create function public.create_racha(
  p_name text,
  p_outfield_per_team smallint,
  p_game_mode public.game_mode,
  p_max_consecutive_wins smallint,
  p_tie_rule public.tie_rule,
  p_tie_return_order public.tie_return_order,
  p_consider_position boolean,
  p_place text,
  p_match_duration_min smallint default null,
  p_min_age smallint default null,
  p_yellow_card_mode public.yellow_card_mode default 'timed',
  p_yellow_out_min smallint default 2,
  p_sort_by_arrival boolean default true
)
returns table (id uuid, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select private.current_profile_id());
  v_profile public.profile%rowtype;
  v_racha_id uuid;
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  perform pg_advisory_xact_lock(hashtext('create_racha:' || v_uid::text));

  if not private.is_pro(v_uid) and exists (
    select 1 from public.member
    where profile_id = v_uid and role = 'OWNER' and is_active
  ) then
    raise exception 'plan_owner_limit';
  end if;

  select * into v_profile from public.profile where profile.id = v_uid;

  loop
    select string_agg(substr(v_alphabet, 1 + floor(random() * 32)::int, 1), '')
      into v_code from generate_series(1, 6);
    exit when not exists (select 1 from public.racha r where r.invite_code = v_code);
  end loop;

  insert into public.racha (
    name, invite_code, outfield_per_team, game_mode, max_consecutive_wins,
    tie_rule, tie_return_order, consider_position, match_duration_min, min_age,
    place, yellow_card_mode, yellow_out_min, sort_by_arrival
  ) values (
    trim(p_name), v_code, p_outfield_per_team, p_game_mode, p_max_consecutive_wins,
    p_tie_rule, p_tie_return_order, p_consider_position, p_match_duration_min, p_min_age,
    btrim(p_place), coalesce(p_yellow_card_mode, 'timed'), coalesce(p_yellow_out_min, 2),
    coalesce(p_sort_by_arrival, true)
  ) returning racha.id into v_racha_id;

  insert into public.season (racha_id, number, starts_on, ends_on)
  values (v_racha_id, 1, current_date, (current_date + interval '1 year')::date);

  insert into public.member (
    racha_id, profile_id, role, plays_as, primary_position, secondary_position, stars
  ) values (
    v_racha_id, v_uid, 'OWNER', v_profile.plays_as,
    v_profile.primary_position, v_profile.secondary_position,
    case when v_profile.plays_as = 'OUTFIELD' then 3 end
  );

  return query select v_racha_id, v_code;
end $$;

revoke execute on function public.create_racha(
  text, smallint, public.game_mode, smallint,
  public.tie_rule, public.tie_return_order, boolean, text, smallint, smallint,
  public.yellow_card_mode, smallint, boolean
) from public, anon;
grant execute on function public.create_racha(
  text, smallint, public.game_mode, smallint,
  public.tie_rule, public.tie_return_order, boolean, text, smallint, smallint,
  public.yellow_card_mode, smallint, boolean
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
    yellow_card_mode, yellow_out_min, goalkeeper_pays, sort_by_arrival
  ) values (
    p_racha_id, p_starts_on, p_starts_at, btrim(p_place), p_is_paid,
    case when p_is_paid then p_price else null end, p_spot_limit,
    case when p_is_paid then v_target else null end,
    v_racha.reminder_lead_hours, v_racha.outfield_per_team, v_racha.game_mode,
    v_racha.max_consecutive_wins, v_racha.tie_rule, v_racha.tie_return_order,
    v_racha.consider_position, v_racha.match_duration_min,
    v_racha.yellow_card_mode, v_racha.yellow_out_min, v_racha.goalkeeper_pays, v_racha.sort_by_arrival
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
    yellow_card_mode, yellow_out_min, goalkeeper_pays, sort_by_arrival
  ) values (
    p_racha_id, v_next_date, v_racha.kickoff_time, v_racha.place,
    v_racha.is_paid, v_racha.price, v_racha.spot_limit,
    case when v_racha.is_paid then v_racha.payer_target else null end,
    v_racha.reminder_lead_hours, v_racha.outfield_per_team, v_racha.game_mode,
    v_racha.max_consecutive_wins, v_racha.tie_rule, v_racha.tie_return_order,
    v_racha.consider_position, v_racha.match_duration_min,
    v_racha.yellow_card_mode, v_racha.yellow_out_min, v_racha.goalkeeper_pays, v_racha.sort_by_arrival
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
