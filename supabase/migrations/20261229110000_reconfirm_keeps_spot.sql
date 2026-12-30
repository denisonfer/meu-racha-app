-- Confirmar de novo não manda para a Lista de espera (dono, 29/12/2026).
-- Corpo de 20261223100000; muda só quem tem vaga (v_has_slot).
create or replace function private.try_confirm_member(p_event_id uuid, p_profile_id uuid)
 returns public.attendance_status
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_event public.event%rowtype;
  v_has_slot boolean;
  v_is_keeper boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;

  perform private.promote_waitlist_for_event(p_event_id);

  v_is_keeper := coalesce(
    private.event_member_plays_as(p_event_id, p_profile_id) = 'GOALKEEPER', false
  );

  -- Goleiro não disputa vaga: confirma direto, mesmo com teto cheio ou fila.
  -- Quem já está confirmado já conta na ocupação: a vaga dele não se disputa de novo.
  v_has_slot := v_is_keeper
    or v_event.spot_limit is null
    or exists (
      select 1 from public.event_attendance ea
      where ea.event_id = p_event_id and ea.profile_id = p_profile_id and ea.status = 'confirmed'
    )
    or private.event_occupancy(p_event_id) < v_event.spot_limit;

  if v_has_slot then
    insert into public.event_attendance (event_id, profile_id, status)
    values (p_event_id, p_profile_id, 'confirmed')
    on conflict (event_id, profile_id) do update set
      status = 'confirmed',
      waitlisted_at = null;
    perform private.sync_monthly_coverage_for_member(p_event_id, p_profile_id);
    perform private.mark_paid_fact_had_slot(p_event_id, p_profile_id);
    return 'confirmed'::public.attendance_status;
  end if;

  insert into public.event_attendance (event_id, profile_id, status, waitlisted_at)
  values (p_event_id, p_profile_id, 'waitlisted', now())
  on conflict (event_id, profile_id) do update set
    status = 'waitlisted',
    waitlisted_at = coalesce(event_attendance.waitlisted_at, now());

  return 'waitlisted'::public.attendance_status;
end $$;
