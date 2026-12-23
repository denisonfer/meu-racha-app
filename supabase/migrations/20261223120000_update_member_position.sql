-- Editar Membro passa a mudar Onde joga e Posição (ADR 0043). Membro e Presença mudam na mesma
-- transação, sob a trava do Racha que Presença e Sorteio já usam.

-- A última avaliação de Linha, guardada enquanto a pessoa é goleira naquele Racha.
alter table public.member
  add column last_outfield_stars smallint
    constraint member_last_outfield_stars_range check (last_outfield_stars between 1 and 5),
  add column last_outfield_super_star boolean not null default false;

alter table public.notification
  drop constraint notification_kind_check,
  add constraint notification_kind_check check (kind in (
    'join_request', 'join_approved', 'join_refused',
    'event_created', 'event_changed', 'event_cancelled',
    'sort_confirmed', 'team_changed', 'role_changed', 'expelled',
    'ownership_transferred', 'conduction_taken', 'waitlist_promoted',
    'credit_created', 'presence_reminder', 'receipt_queued', 'receipt_rejected',
    'attendance_changed'
  ));

-- A mesma forma de member_position_matches_plays_as, para recusar com código em vez de constraint.
create function private.position_matches_plays_as(
  p_plays_as public.plays_as, p_primary public.position, p_secondary public.position
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(case p_plays_as
    when 'GOALKEEPER' then p_primary is null and p_secondary is null
    when 'OUTFIELD' then case
      when p_primary = 'ANY' then p_secondary is null
      else p_primary is not null and p_secondary is not null
        and p_secondary <> 'ANY' and p_secondary <> p_primary
    end
  end, false);
$$;

-- Regra de preenchimento de Criar Racha, Solicitação e Editar Membro. Quem só exige a subdivisão
-- do que mudou passa falso para a Posição que ficou como estava.
create function private.assert_position(
  p_outfield_per_team smallint,
  p_plays_as public.plays_as,
  p_primary public.position,
  p_secondary public.position,
  p_primary_detail public.position_detail,
  p_secondary_detail public.position_detail,
  p_requires_primary boolean default true,
  p_requires_secondary boolean default true
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if not private.position_matches_plays_as(p_plays_as, p_primary, p_secondary) then
    raise exception 'position_invalid';
  end if;
  if not (private.position_detail_fits(p_primary, p_primary_detail)
          and private.position_detail_fits(p_secondary, p_secondary_detail)) then
    raise exception 'position_detail_mismatch';
  end if;
  if p_outfield_per_team >= 8 and (
    (p_requires_primary and p_primary in ('DEFENDER', 'MIDFIELDER') and p_primary_detail is null)
    or (p_requires_secondary and p_secondary in ('DEFENDER', 'MIDFIELDER') and p_secondary_detail is null)
  ) then
    raise exception 'position_detail_required';
  end if;
end $$;

revoke execute on function private.position_matches_plays_as(public.plays_as, public.position, public.position) from public, anon, authenticated;
revoke execute on function private.assert_position(smallint, public.plays_as, public.position, public.position, public.position_detail, public.position_detail, boolean, boolean) from public, anon, authenticated;

drop function public.update_member(uuid, uuid, smallint, boolean, public.member_role);

-- Nulo quer dizer "não mudou": o formulário aberto antes de outra pessoa editar não desfaz nada.
-- Papel, zonas e detalhes são um grupo só, e p_plays_as nulo deixa o grupo como está.
create function public.update_member(
  p_racha_id uuid,
  p_profile_id uuid,
  p_stars smallint default null,
  p_super_star boolean default null,
  p_role public.member_role default null,
  p_plays_as public.plays_as default null,
  p_primary_position public.position default null,
  p_secondary_position public.position default null,
  p_primary_position_detail public.position_detail default null,
  p_secondary_position_detail public.position_detail default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_my_role public.member_role;
  v_target public.member%rowtype;
  v_new public.member%rowtype;
  v_per_team smallint;
  v_keeps_primary boolean;
  v_keeps_secondary boolean;
  v_limit integer := private.admin_limit(p_racha_id);
  v_event public.event%rowtype;
  v_old_status public.attendance_status;
  v_new_status public.attendance_status;
  v_has_slot boolean;
begin
  -- trava o Racha: vale a ordem de chegada com Presença, Sorteio, Cargo e outra edição
  select r.outfield_per_team into v_per_team from public.racha r where r.id = p_racha_id for update;

  v_my_role := public.my_racha_role(p_racha_id);
  if v_my_role is null
     or (v_my_role = 'PLAYER' and (
       p_profile_id is distinct from v_uid
       or p_stars is not null or p_super_star is not null or p_role is not null
     )) then
    raise exception 'not_allowed';
  end if;

  select * into v_target from public.member m
    where m.racha_id = p_racha_id and m.profile_id = p_profile_id and m.is_active
    for update;
  if not found then
    raise exception 'not_member';
  end if;
  v_new := v_target;

  if p_plays_as is not null then
    v_keeps_primary := v_target.primary_position is not distinct from p_primary_position;
    v_keeps_secondary := v_target.secondary_position is not distinct from p_secondary_position;
    v_new.plays_as := p_plays_as;
    v_new.primary_position := p_primary_position;
    v_new.secondary_position := p_secondary_position;
    -- Posição que ficou como estava não perde a subdivisão, nem a que a folha da Presença
    -- completou num Racha de 3 a 7; a que mudou só tem subdivisão em Racha de 8 a 10.
    v_new.primary_position_detail := case
      when v_per_team >= 8 then coalesce(p_primary_position_detail,
        case when v_keeps_primary then v_target.primary_position_detail end)
      when v_keeps_primary then v_target.primary_position_detail
    end;
    v_new.secondary_position_detail := case
      when v_per_team >= 8 then coalesce(p_secondary_position_detail,
        case when v_keeps_secondary then v_target.secondary_position_detail end)
      when v_keeps_secondary then v_target.secondary_position_detail
    end;
    perform private.assert_position(
      v_per_team, v_new.plays_as, v_new.primary_position, v_new.secondary_position,
      v_new.primary_position_detail, v_new.secondary_position_detail,
      not v_keeps_primary, not v_keeps_secondary
    );
  elsif p_primary_position is not null or p_secondary_position is not null
     or p_primary_position_detail is not null or p_secondary_position_detail is not null then
    raise exception 'position_invalid';
  end if;

  -- Goleiro não tem Estrelas nem Super Estrela (8.3), seja o que for que veio; a última
  -- avaliação de Linha fica guardada e volta com ele.
  if v_new.plays_as = 'GOALKEEPER' then
    if v_target.plays_as = 'OUTFIELD' then
      v_new.last_outfield_stars := v_target.stars;
      v_new.last_outfield_super_star := v_target.is_super_star;
    end if;
    v_new.stars := null;
    v_new.is_super_star := false;
  else
    if v_target.plays_as = 'GOALKEEPER' then
      v_new.stars := coalesce(v_target.last_outfield_stars, 3);
      v_new.is_super_star := v_target.last_outfield_super_star;
    end if;
    -- o Admin não mexe nas próprias (8.1); o Dono mexe nas de todos
    if v_my_role = 'ADMIN' and p_profile_id = v_uid
       and (coalesce(p_stars, v_new.stars) is distinct from v_new.stars
            or coalesce(p_super_star, v_new.is_super_star) is distinct from v_new.is_super_star) then
      raise exception 'not_allowed';
    end if;
    v_new.stars := coalesce(p_stars, v_new.stars);
    v_new.is_super_star := coalesce(p_super_star, v_new.is_super_star);
  end if;

  -- p_role nulo mantém o Cargo: quem só mexe nas Estrelas não disputa o Cargo
  if p_role is not null and p_role is distinct from v_target.role then
    -- Cargo é só do Dono, nunca no Dono, e nunca cria outro Dono (5.2, 3.5)
    if v_my_role <> 'OWNER' or v_target.role = 'OWNER' or p_role = 'OWNER' then
      raise exception 'not_allowed';
    end if;
    -- teto do Dono Free (5.2); nulo quando o Dono é Pro
    if p_role = 'ADMIN' and v_limit is not null and (
      select count(*) from public.member m
      where m.racha_id = p_racha_id and m.role = 'ADMIN' and m.is_active
    ) >= v_limit then
      raise exception 'admin_limit';
    end if;
    v_new.role := p_role;
  end if;

  -- só existe um Evento upcoming por Racha (event_one_upcoming)
  select e.* into v_event from public.event e
  where e.racha_id = p_racha_id and e.status = 'upcoming' and not private.event_sort_confirmed(e.id);
  if found then
    select ea.status into v_old_status from public.event_attendance ea
    where ea.event_id = v_event.id and ea.profile_id = p_profile_id
      and ea.status in ('confirmed', 'waitlisted')
    for update;
  end if;
  v_new_status := v_old_status;

  -- A vaga é conferida enquanto a pessoa ainda é goleiro e não entra na ocupação: com uma vaga
  -- livre, ela fica com a vaga.
  if v_old_status is not null and v_target.plays_as = 'GOALKEEPER' and v_new.plays_as = 'OUTFIELD' then
    v_has_slot := v_event.spot_limit is null
      or private.event_occupancy(v_event.id) < v_event.spot_limit;
  end if;

  update public.member m set
    plays_as = v_new.plays_as,
    primary_position = v_new.primary_position,
    secondary_position = v_new.secondary_position,
    primary_position_detail = v_new.primary_position_detail,
    secondary_position_detail = v_new.secondary_position_detail,
    stars = v_new.stars,
    is_super_star = v_new.is_super_star,
    last_outfield_stars = v_new.last_outfield_stars,
    last_outfield_super_star = v_new.last_outfield_super_star,
    role = v_new.role
  where m.id = v_target.id;

  if v_old_status is not null and v_new.plays_as is distinct from v_target.plays_as then
    if v_new.plays_as = 'GOALKEEPER' then
      v_new_status := 'confirmed';
      update public.event_attendance ea set status = 'confirmed', waitlisted_at = null
      where ea.event_id = v_event.id and ea.profile_id = p_profile_id;
    elsif not v_has_slot then
      v_new_status := 'waitlisted';
      -- quem está na fila não tem "veio" nem chegada (o gatilho limpa a hora)
      update public.event_attendance ea set
        status = 'waitlisted', waitlisted_at = now(), did_attend = false
      where ea.event_id = v_event.id and ea.profile_id = p_profile_id;
      -- sem vaga desde o pagamento: se não conseguir outra, o Crédito é garantido
      update public.event_payment_fact f set did_attend = false, had_slot_since_payment = false
      where f.event_id = v_event.id and f.profile_id = p_profile_id;
    end if;

    -- com o papel novo já gravado, o mês passa a cobrir ou deixa de cobrir
    perform private.sync_monthly_coverage_for_member(v_event.id, p_profile_id);
    if v_new_status = 'confirmed' then
      perform private.mark_paid_fact_had_slot(v_event.id, p_profile_id);
    end if;
    -- Linha que virou goleiro libera a vaga; quem sobe já é avisado lá
    perform private.promote_waitlist_for_event(v_event.id);
  end if;

  if v_new_status is distinct from v_old_status then
    perform private.notify(
      array[p_profile_id],
      'attendance_changed',
      p_racha_id,
      v_event.id,
      null,
      jsonb_build_object(
        'event_date', to_char(v_event.starts_on, 'YYYY-MM-DD'), 'status', v_new_status
      )
    );
  end if;

  if v_new.role is distinct from v_target.role then
    perform private.notify(
      array[p_profile_id],
      'role_changed',
      p_racha_id,
      null,
      null,
      jsonb_build_object('role', p_role)
    );
  end if;

  return jsonb_build_object(
    'previous_status', v_old_status,
    'new_status', v_new_status,
    'teams_published', exists (
      select 1 from public.event e
      join public.event_attendance ea on ea.event_id = e.id and ea.profile_id = p_profile_id
      where e.racha_id = p_racha_id and e.status = 'active'
        and ea.status in ('confirmed', 'waitlisted', 'left')
        and private.event_sort_confirmed(e.id)
    )
  );
end $$;

revoke execute on function public.update_member(uuid, uuid, smallint, boolean, public.member_role, public.plays_as, public.position, public.position, public.position_detail, public.position_detail) from public, anon;
grant execute on function public.update_member(uuid, uuid, smallint, boolean, public.member_role, public.plays_as, public.position, public.position, public.position_detail, public.position_detail) to authenticated;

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

  -- a avaliação guardada é dado de quem saiu e não alimenta nenhum histórico
  update public.member m set last_outfield_stars = null, last_outfield_super_star = false
    where m.profile_id = v_uid;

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
