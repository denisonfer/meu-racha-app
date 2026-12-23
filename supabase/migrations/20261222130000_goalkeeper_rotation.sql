-- Rodízio (regra 8.3, ADR 0032): quem já tem Time no confronto fica com ele, e só o lado sem
-- goleiro recebe o próximo da fila do gol. Antes, a posição na fila valia como lado mesmo depois
-- de o goleiro receber Time: a sobra (1ª da fila) era escalada no Time 1. O elenco da Partida saía
-- com o goleiro errado, e a Partida seguinte não abria (event_sort_goalkeeper_team_key).
create or replace function private.event_match_side_keepers(p_event_id uuid)
returns table (team_id uuid, profile_id uuid, guest_id uuid, person_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, k.profile_id, k.guest_id, k.person_id
  from (
    select st.id, st.event_id, st.queue_order,
      -- entre os dois lados sem goleiro, 1 para o primeiro e 2 para o segundo
      case when st.queue_order <= 2 and b.id is null then
        row_number() over (partition by b.id is null order by st.queue_order)
      end as vacancy
    from public.event_sort_team st
    left join public.event_sort_goalkeeper b on b.team_id = st.id
    where st.event_id = p_event_id and st.queue_order is not null
  ) t
  join public.event_sort_goalkeeper k on k.event_id = t.event_id and (
    case when private.event_match_per_team(t.event_id)
      then k.team_id = t.id
      else t.queue_order <= 2
        and (k.team_id = t.id or (k.team_id is null and k.queue_order = t.vacancy))
    end
  );
$$;

-- Corpo de 20261003230000. Muda quem é o goleiro atual do lado, que era lido pela posição, e,
-- antes do Iniciar, escolher o previsto para o outro lado troca os dois previstos de lado.
create or replace function private.event_match_place_goalkeeper(p_event_id uuid, p_team_id uuid, p_person_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_slot smallint;
  v_new public.event_sort_goalkeeper;
  v_cur public.event_sort_goalkeeper;
  v_end smallint;
  v_other uuid;
begin
  select t.queue_order into v_slot
  from public.event_sort_team t
  where t.id = p_team_id and t.event_id = p_event_id;
  if v_slot is null or v_slot > 2 then
    raise exception 'invalid_team';
  end if;

  select * into v_new from public.event_sort_goalkeeper k
  where k.event_id = p_event_id and k.person_id = p_person_id;
  if not found then
    raise exception 'invalid_goalkeeper';
  end if;

  -- quem defenderia este lado agora: é ele que perde o gol e vai para o fim da fila
  select k.* into v_cur
  from private.event_match_side_keepers(p_event_id) s
  join public.event_sort_goalkeeper k on k.event_id = p_event_id and k.person_id = s.person_id
  where s.team_id = p_team_id;

  if v_cur.id is not null and v_cur.id = v_new.id then
    if v_new.team_id is distinct from p_team_id then
      update public.event_sort_goalkeeper k
      set team_id = p_team_id, queue_order = null
      where k.id = v_new.id;
      perform private.event_match_compact_goalkeeper_queue(p_event_id);
    end if;
    return;
  end if;

  -- fila do gol = sem Time; o goleiro do outro lado não entra
  if v_new.team_id is not null then
    raise exception 'invalid_goalkeeper';
  end if;

  -- lado que o escolhido defenderia. Com a Partida aberta ninguém está previsto: quem está na
  -- fila só espera, e pôr alguém no outro gol exigiria mexer no elenco.
  select s.team_id into v_other
  from private.event_match_side_keepers(p_event_id) s
  where s.person_id = p_person_id
    and not exists (
      select 1 from public.event_match m where m.event_id = p_event_id and m.status = 'open'
    );

  select coalesce(max(k.queue_order), 0) + 1 into v_end
  from public.event_sort_goalkeeper k
  where k.event_id = p_event_id and k.team_id is null;

  if v_cur.id is not null then
    update public.event_sort_goalkeeper k
    set team_id = v_other, queue_order = case when v_other is null then v_end end
    where k.id = v_cur.id;
  end if;

  update public.event_sort_goalkeeper k
  set team_id = p_team_id, queue_order = null
  where k.id = v_new.id;

  perform private.event_match_compact_goalkeeper_queue(p_event_id);
end $$;
