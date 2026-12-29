-- Ordem da fila e confronto à mão (spec de 28/12/2026, ADR 0044): o Condutor grava a ordem inteira
-- entre Partidas, e os dois primeiros Times são o próximo confronto. O motor da Partida não muda.

-- Corpo de 20261024100000, com game_mode e queue_edited.
create or replace function private.event_match_json(p_event_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path = ''
as $$
declare
  v_event public.event;
  v_uid uuid := (select auth.uid());
  v_open public.event_match;
  v_last public.event_match;
  v_t1 public.event_sort_team;
  v_t2 public.event_sort_team;
  v_next jsonb := null;
  v_challenger uuid;
  v_rematch boolean := false;
  v_donors jsonb := '[]'::jsonb;
  v_pending jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
begin
  select * into v_event from public.event e where e.id = p_event_id;

  select * into v_open
  from public.event_match m
  where m.event_id = p_event_id and m.status = 'open';

  select * into v_t1 from public.event_sort_team t
  where t.event_id = p_event_id and t.queue_order = 1;
  select * into v_t2 from public.event_sort_team t
  where t.event_id = p_event_id and t.queue_order = 2;

  if v_open.id is null and v_t1.id is not null and v_t2.id is not null then
    select * into v_last from public.event_match m
    where m.event_id = p_event_id and m.status = 'finished'
    order by m.number desc
    limit 1;
    if found then
      if v_last.next_challenger_team_id in (v_t1.id, v_t2.id) then
        v_challenger := v_last.next_challenger_team_id;
      end if;
      v_rematch := v_last.next_is_rematch
        and v_last.home_team_id in (v_t1.id, v_t2.id)
        and v_last.away_team_id in (v_t1.id, v_t2.id);
    end if;
    v_next := jsonb_build_object(
      'home', private.event_match_next_side_json(p_event_id, v_t1.id),
      'away', private.event_match_next_side_json(p_event_id, v_t2.id),
      'challenger_team_id', v_challenger,
      'is_rematch', v_rematch
    );
  end if;

  if v_open.id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'team_id', d.team_id,
      'team_number', d.team_number,
      'queue_position', d.queue_position,
      'outfield_count', d.outfield_count,
      'outfield', d.outfield
    ) order by d.queue_order), '[]'::jsonb)
    into v_donors
    from (
      select t.id as team_id, t.team_number, t.queue_order,
        (t.queue_order - 2)::integer as queue_position,
        (select count(*) from public.event_sort_team_player p
         where p.team_id = t.id and p.left_at is null) as outfield_count,
        (select coalesce(jsonb_agg(jsonb_build_object(
           'person', private.event_match_person_json(p.profile_id, p.guest_id),
           'primary_position', p.primary_position_snapshot
         ) order by private.event_match_person_json(p.profile_id, p.guest_id) ->> 'display_name'),
         '[]'::jsonb)
         from public.event_sort_team_player p
         where p.team_id = t.id and p.left_at is null) as outfield
      from public.event_sort_team t
      where t.event_id = p_event_id and t.queue_order >= 3
        and exists (
          select 1 from public.event_sort_team_player p
          where p.team_id = t.id and p.left_at is null
        )
    ) d;

    select coalesce(jsonb_agg(jsonb_build_object(
      'person', private.event_match_person_json(l.profile_id, l.guest_id),
      'team_id', l.team_id,
      'team_number', t.team_number,
      'left_at', l.left_at
    ) order by l.left_at, l.id), '[]'::jsonb)
    into v_pending
    from public.event_match_lineup l
    join public.event_sort_team t on t.id = l.team_id
    where l.match_id = v_open.id
      and l.role = 'OUTFIELD'
      and l.left_at is not null
      and l.left_by_self
      and not l.left_by_red
      and l.team_id in (v_open.home_team_id, v_open.away_team_id)
      and not exists (
        select 1 from public.event_match_reinforcement r
        where r.match_id = l.match_id
          and (
            (l.profile_id is not null and r.left_profile_id = l.profile_id)
            or (l.guest_id is not null and r.left_guest_id = l.guest_id)
          )
      )
      and (select count(*) from public.event_sort_team_player p
           where p.team_id = l.team_id and p.left_at is null) < v_event.outfield_per_team;

    v_events := private.event_match_events_json(v_open.id);
  end if;

  return jsonb_build_object(
    'event_id', p_event_id,
    'event_status', v_event.status,
    'state', case when v_open.id is not null then 'open' else 'ready' end,
    'server_now', now(),
    'duration_min', v_event.match_duration_min,
    'yellow_card_mode', v_event.yellow_card_mode,
    'yellow_out_min', v_event.yellow_out_min,
    'started_at', v_open.started_at,
    'paused_at', v_open.paused_at,
    'paused_seconds', v_open.paused_seconds,
    'seq', greatest(
      coalesce(
        v_open.seq,
        (select m.seq from public.event_match m
         where m.event_id = p_event_id order by m.seq desc limit 1),
        0
      ),
      coalesce(v_event.conduction_seq, 0)
    ),
    'conductor_name', (
      select p.display_name from public.profile p where p.id = v_event.conductor_id
    ),
    'match', case when v_open.id is not null then private.event_match_item_json(v_open.id) end,
    'next_match', v_next,
    'teams', private.event_match_teams_queue_json(p_event_id),
    'goalkeeper_queue', private.event_match_goalkeeper_queue_json(p_event_id),
    'finished_matches', (
      select coalesce(jsonb_agg(private.event_match_item_json(m.id) order by m.number desc), '[]'::jsonb)
      from public.event_match m
      where m.event_id = p_event_id and m.status = 'finished'
    ),
    'viewer', jsonb_build_object(
      'can_conduct', v_event.conductor_id is not distinct from v_uid,
      'can_assume', v_event.status = 'active'
        and v_event.conductor_id is distinct from v_uid
        and coalesce(public.my_racha_role(v_event.racha_id) in ('OWNER', 'ADMIN'), false)
    ),
    'reinforcement_donors', v_donors,
    'pending_reinforcements', v_pending,
    'events', v_events,
    'next_arrival', private.event_sort_arrival_destination(p_event_id),
    'game_mode', v_event.game_mode,
    'queue_edited', coalesce((
      select s.queue_edited_after_match = (
        select coalesce(max(m.number), 0) from public.event_match m where m.event_id = p_event_id
      )
      from public.event_sort s where s.event_id = p_event_id
    ), false)
  );
end $$;

-- p_expected é a ordem que a tela mostrava: se a do banco já é outra, recusa em vez de gravar por cima.
create function public.set_event_queue_order(p_event_id uuid, p_expected uuid[], p_order uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old uuid[];
  v_new uuid[];
  v_rotation boolean;
  -- goleiro previsto em cada lado antes, e o que cada lado deve ter depois
  v_had1 uuid;
  v_had2 uuid;
  v_want1 uuid;
  v_want2 uuid;
  v_got1 uuid;
  v_got2 uuid;
  v_last public.event_match;
begin
  -- a trava do Racha (lock_event_for_attendance) vem por lock_event_for_swap
  perform private.lock_event_for_swap(p_event_id);

  select array_agg(t.id order by t.queue_order) into v_old
  from public.event_sort_team t
  where t.event_id = p_event_id and t.queue_order is not null;
  if p_expected is distinct from v_old then
    raise exception 'queue_changed';
  end if;

  -- unnest também achata uma lista de listas, em que v_new[1] seria nulo
  v_new := array(select u.id from unnest(p_order) with ordinality as u(id, n) order by u.n);
  if array(select u.id from unnest(v_new) as u(id) order by u.id)
     is distinct from array(select u.id from unnest(v_old) as u(id) order by u.id) then
    raise exception 'invalid_queue';
  end if;
  if coalesce(cardinality(v_new), 0) < 3 then
    raise exception 'not_enough_teams';
  end if;
  if v_new = v_old then
    return private.event_match_json(p_event_id);
  end if;

  -- antes do recálculo dos goleiros, que olha esta coluna
  update public.event_sort s
  set queue_edited_after_match = (
    select coalesce(max(m.number), 0) from public.event_match m where m.event_id = p_event_id
  )
  where s.event_id = p_event_id;

  v_rotation := not private.event_match_per_team(p_event_id);
  if v_rotation then
    -- o descarte pode devolver goleiro gravado em Time que só espera; aqui ele volta à fila do gol
    perform private.event_sort_rebalance_goalkeepers(p_event_id);
    select
      (select s.person_id from private.event_match_side_keepers(p_event_id) s where s.team_id = v_old[1]),
      (select s.person_id from private.event_match_side_keepers(p_event_id) s where s.team_id = v_old[2])
    into v_had1, v_had2;
  end if;

  update public.event_sort_team t
  set queue_order = u.n::smallint,
    win_streak = case
      when t.id = any (v_old[1:2]) and not t.id = any (v_new[1:2]) then 0
      else t.win_streak
    end
  from unnest(v_new) with ordinality as u(id, n)
  where t.id = u.id;

  if v_rotation then
    -- quem continua mantém o seu; quem entra herda o de quem saiu; se entram dois, lado por lado
    v_want1 := case
      when v_new[1] = v_old[1] then v_had1
      when v_new[1] = v_old[2] then v_had2
      when v_new[2] = v_old[1] then v_had2
      else v_had1
    end;
    v_want2 := case
      when v_new[2] = v_old[2] then v_had2
      when v_new[2] = v_old[1] then v_had1
      when v_new[1] = v_old[2] then v_had1
      else v_had2
    end;

    -- uma instrução só: a chave única do Time confere no fim dela
    update public.event_sort_goalkeeper k
    set team_id = case when k.person_id = v_want1 then v_new[1] else v_new[2] end
    where k.event_id = p_event_id and k.team_id is not null
      and k.person_id in (v_want1, v_want2);

    -- quem está só na fila do gol é deduzido pela posição do Time, que acabou de mudar
    select
      (select s.person_id from private.event_match_side_keepers(p_event_id) s where s.team_id = v_new[1]),
      (select s.person_id from private.event_match_side_keepers(p_event_id) s where s.team_id = v_new[2])
    into v_got1, v_got2;

    if (v_got1, v_got2) is distinct from (v_want1, v_want2) then
      if v_want1 is not null and v_want2 is not null then
        -- trocar os dois previstos entre si não mexe em quem espera
        update public.event_sort_goalkeeper k
        set queue_order = 3 - k.queue_order
        where k.event_id = p_event_id and k.queue_order <= 2;
      else
        update public.event_sort_goalkeeper k
        set team_id = case when k.person_id = v_want1 then v_new[1] else v_new[2] end,
          queue_order = null
        where k.event_id = p_event_id and k.person_id in (v_want1, v_want2);
        perform private.event_match_compact_goalkeeper_queue(p_event_id);
      end if;
    end if;
  end if;

  -- confronto mudado (o lado não conta): o Iniciar e a tela leem daqui o desafiante e a revanche
  if not v_old[1:2] <@ v_new[1:2] then
    select * into v_last from public.event_match m
    where m.event_id = p_event_id and m.status = 'finished'
    order by m.number desc
    limit 1;
    if found then
      update public.event_match m
      set next_is_rematch = false,
        next_challenger_team_id = case
          when (v_new[1] in (v_last.home_team_id, v_last.away_team_id))
            = (v_new[2] in (v_last.home_team_id, v_last.away_team_id)) then null
          when v_new[1] in (v_last.home_team_id, v_last.away_team_id) then v_new[2]
          else v_new[1]
        end
      where m.id = v_last.id;
    end if;
  end if;

  -- o app só relê a Partida quando este número sobe
  update public.event e
  set conduction_seq = nextval('private.event_match_seq')
  where e.id = p_event_id;
  perform private.event_match_notify(p_event_id);

  return private.event_match_json(p_event_id);
end $$;

revoke execute on function private.event_match_json(uuid) from public, anon, authenticated;
revoke execute on function public.set_event_queue_order(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.set_event_queue_order(uuid, uuid[], uuid[]) to authenticated;
