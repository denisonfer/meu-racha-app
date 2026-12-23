-- O papel no Evento sobrevive à saída do Racha (regra 7.4): sem Presença, o pagamento de quem
-- saiu guarda se a pessoa era Gol ou Linha. Nulo é pagamento de quem nunca saiu ou saiu antes
-- desta migration.
alter table public.event_payment_fact add column event_plays_as public.plays_as;

create or replace function private.event_member_plays_as(p_event_id uuid, p_profile_id uuid)
returns public.plays_as
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(ea.event_plays_as, f.event_plays_as, m.plays_as)
  from public.event e
  join public.member m on m.racha_id = e.racha_id and m.profile_id = p_profile_id
  left join public.event_attendance ea on ea.event_id = e.id and ea.profile_id = p_profile_id
  left join public.event_payment_fact f on f.event_id = e.id and f.profile_id = p_profile_id
  where e.id = p_event_id;
$$;

-- Com o Sorteio confirmado, quem não tem Presença nem papel guardado nunca é isento: o Membro
-- pode ter reentrado como goleiro, e isso não muda o caixa daquele Evento.
create or replace function private.is_member_payment_exempt(p_event_id uuid, p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_payment_exempt(e, private.event_member_plays_as(e.id, p_profile_id))
    and (
      not private.event_sort_confirmed(e.id)
      or exists (
        select 1 from public.event_attendance ea
        where ea.event_id = e.id and ea.profile_id = p_profile_id
      )
      or exists (
        select 1 from public.event_payment_fact f
        where f.event_id = e.id and f.profile_id = p_profile_id and f.event_plays_as is not null
      )
    )
  from public.event e
  where e.id = p_event_id;
$$;

-- Corpo de 20261005100000, mais a cópia do papel.
create or replace function private.cleanup_member_attendance(p_racha_id uuid, p_profile_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_was_confirmed boolean;
begin
  for v_event_id in
    select e.id
    from public.event e
    where e.racha_id = p_racha_id and e.status in ('upcoming', 'active')
  loop
    select exists (
      select 1 from public.event_attendance ea
      where ea.event_id = v_event_id
        and ea.profile_id = p_profile_id
        and ea.status = 'confirmed'
    ) into v_was_confirmed;

    if private.event_sort_confirmed(v_event_id) then
      perform private.event_sort_close_player(v_event_id, p_profile_id, null, true);

      update public.event_payment_fact f set event_plays_as = ea.event_plays_as
      from public.event_attendance ea
      where f.event_id = v_event_id and f.profile_id = p_profile_id
        and ea.event_id = f.event_id and ea.profile_id = f.profile_id;
    end if;

    delete from public.event_attendance ea
    where ea.event_id = v_event_id and ea.profile_id = p_profile_id;

    if v_was_confirmed then
      perform private.promote_waitlist_for_event(v_event_id);
    end if;
  end loop;
end $$;
