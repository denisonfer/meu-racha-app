-- Duas correções da versão 10 (dono, 28/12/2026): a Partida que não encerrava depois de um descarte com
-- Time novo, e o goleiro desatualizado nos outros aparelhos depois da troca.

-- Corpo de 20261006100000, com o recálculo dos goleiros no fim.
create or replace function private.event_match_discard_open(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.event_match;
  v_ended timestamptz;
begin
  select * into v_match
  from public.event_match m
  where m.event_id = p_event_id and m.status = 'open'
  for update;
  if not found then
    return;
  end if;

  delete from public.event_match_card c where c.match_id = v_match.id;

  v_ended := now();
  update public.event_match m
  set status = 'discarded', ended_at = v_ended, paused_at = null
  where m.id = v_match.id;

  update public.event_match_lineup l
  set left_at = v_ended
  where l.match_id = v_match.id and l.left_at is null;

  update public.event_sort_team t
  set queue_order = null
  where t.event_id = p_event_id;

  update public.event_sort_team t
  set queue_order = (x ->> 'queue_order')::smallint,
      win_streak = coalesce((x ->> 'win_streak')::smallint, 0)
  from jsonb_array_elements(v_match.queue_before -> 'teams') x
  where t.id = (x ->> 'id')::uuid;

  -- Time sem linha ativa não volta, mesmo que estivesse no retrato
  update public.event_sort_team t
  set queue_order = null
  where t.event_id = p_event_id
    and not exists (
      select 1 from public.event_sort_team_player p
      where p.team_id = t.id and p.left_at is null
    );

  -- criado durante a Partida, ou arquivado no retrato, e agora tem linha: fim da fila
  update public.event_sort_team t
  set queue_order = 10000 + x.n
  from (
    select t2.id, row_number() over (order by t2.team_number)::integer as n
    from public.event_sort_team t2
    where t2.event_id = p_event_id
      and exists (
        select 1 from public.event_sort_team_player p
        where p.team_id = t2.id and p.left_at is null
      )
      and (
        not exists (
          select 1 from jsonb_array_elements(v_match.queue_before -> 'teams') z
          where (z ->> 'id')::uuid = t2.id
        )
        or exists (
          select 1 from jsonb_array_elements(v_match.queue_before -> 'teams') z
          where (z ->> 'id')::uuid = t2.id and z ->> 'queue_order' is null
        )
      )
  ) x
  where t.id = x.id;

  perform private.event_sort_compact_queue(p_event_id);

  update public.event_sort_goalkeeper k
  set team_id = null, queue_order = 10000 + r.n
  from (
    select x.id, row_number() over (order by x.id)::integer as n
    from public.event_sort_goalkeeper x
    where x.event_id = p_event_id
  ) r
  where k.id = r.id;

  update public.event_sort_goalkeeper k
  set team_id = (s ->> 'team_id')::uuid,
      queue_order = (s ->> 'queue_order')::smallint
  from jsonb_array_elements(v_match.queue_before -> 'goalkeepers') s
  where k.event_id = p_event_id
    and k.person_id = (s ->> 'person_id')::uuid;

  -- Time ou goleiro que entrou ou saiu durante a Partida refaz a conta (regra 8.3). Sem mudança não
  -- recalcula: no rodízio sem ordem salva, isso tiraria do Time o goleiro que o retrato devolveu.
  if array(
    select t.id from public.event_sort_team t
    where t.event_id = p_event_id and t.queue_order is not null order by t.id
  ) is distinct from array(
    select (x ->> 'id')::uuid from jsonb_array_elements(v_match.queue_before -> 'teams') x
    where x ->> 'queue_order' is not null order by 1
  ) or array(
    select k.person_id from public.event_sort_goalkeeper k
    where k.event_id = p_event_id order by k.person_id
  ) is distinct from array(
    select (s ->> 'person_id')::uuid from jsonb_array_elements(v_match.queue_before -> 'goalkeepers') s
    order by 1
  ) then
    perform private.event_sort_rebalance_goalkeepers(p_event_id);
  end if;

  perform private.event_match_touch(v_match.id);
end $$;

-- Corpo de 20261222110000, subindo o seq antes do aviso.
create or replace function public.swap_event_sort_goalkeepers_confirmed(
  p_event_id uuid, p_goalkeeper_a uuid, p_goalkeeper_b uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_teams_before jsonb;
begin
  -- a trava do Racha (lock_event_for_attendance) vem por lock_event_for_swap
  perform private.lock_event_for_swap(p_event_id);

  if (
    select count(*) from public.event_sort_goalkeeper k
    where k.event_id = p_event_id and k.person_id in (p_goalkeeper_a, p_goalkeeper_b)
  ) <> 2 then
    raise exception 'goalkeeper_not_found';
  end if;

  v_teams_before := private.sort_team_snapshot(p_event_id);

  -- uma instrução só: as chaves únicas adiáveis conferem no fim dela
  update public.event_sort_goalkeeper k set
    team_id = o.team_id,
    queue_order = o.queue_order
  from public.event_sort_goalkeeper o
  where k.event_id = p_event_id and o.event_id = p_event_id
    and ((k.person_id = p_goalkeeper_a and o.person_id = p_goalkeeper_b)
      or (k.person_id = p_goalkeeper_b and o.person_id = p_goalkeeper_a));

  -- no rodízio ninguém é avisado, mas entre Partidas o próximo confronto já tem goleiro com Time
  if private.event_match_per_team(p_event_id) then
    perform private.notify_sort_team_changes(p_event_id, v_teams_before);
  end if;
  -- o app só relê a Partida quando este número sobe
  update public.event e
  set conduction_seq = nextval('private.event_match_seq')
  where e.id = p_event_id;
  perform private.event_match_notify(p_event_id);
  return private.event_sort_published_json(p_event_id);
end $$;

-- Corpo de 20261222120000, subindo o seq antes do aviso: Bolinhas mudam Time completo, fila e goleiros
-- do próximo confronto. A troca de jogadores é um por um e não muda a leitura da Partida.
create or replace function public.draw_event_bolinhas(
  p_event_id uuid, p_giver_team_id uuid, p_receiver_team_id uuid, p_chosen uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_active integer;
  v_slots integer;
  v_blue integer;
  v_all_move boolean;
  v_id uuid;
  v_order jsonb;
  v_teams_before jsonb;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  perform private.assert_event_sort_operable(v_event);

  if not coalesce(private.event_bolinhas_can_pair(p_event_id, p_giver_team_id, p_receiver_team_id), false) then
    raise exception 'invalid_pair';
  end if;

  select count(*) into v_active from public.event_sort_team_player p
  where p.team_id = p_giver_team_id and p.left_at is null;
  select v_event.outfield_per_team - count(*) into v_slots from public.event_sort_team_player p
  where p.team_id = p_receiver_team_id and p.left_at is null;
  v_blue := least(v_slots, v_active);
  v_all_move := v_active <= v_slots;

  if p_chosen is not null then
    if v_all_move then
      raise exception 'choice_not_allowed';
    end if;
    if cardinality(p_chosen) <> v_slots
       or (select count(distinct x) from unnest(p_chosen) as x) <> v_slots then
      raise exception 'wrong_choice_count';
    end if;
    if (
      select count(*) from public.event_sort_team_player p
      where p.team_id = p_giver_team_id and p.left_at is null and p.person_id = any (p_chosen)
    ) <> v_slots then
      raise exception 'player_not_in_team';
    end if;
  end if;

  -- a nota mostra a mais recente entre troca e Bolinhas: quem esperou a trava de uma troca tem
  -- now() mais velho que ela, então a hora fica logo depois da última troca
  insert into public.event_bolinhas (
    event_id, giver_team_id, receiver_team_id, all_move, created_by, created_at
  )
  values (
    p_event_id, p_giver_team_id, p_receiver_team_id, v_all_move, (select auth.uid()),
    greatest(now(), (
      select max(w.created_at) + interval '1 microsecond'
      from public.event_sort_swap w where w.event_id = p_event_id
    ))
  )
  returning id into v_id;

  -- dois sorteios independentes: um escolhe quem é azul, outro a ordem de saída do saco;
  -- com um só, as azuis saíam sempre primeiro e a revelação perdia o suspense
  with colored as (
    select p.profile_id, p.guest_id,
      row_number() over (order by random()) <= v_blue as is_blue
    from public.event_sort_team_player p
    where p.team_id = p_giver_team_id and p.left_at is null
      -- escolhidos são exatamente as vagas: todos azuis, e quem fica não vira bola vermelha
      and (p_chosen is null or p.person_id = any (p_chosen))
  )
  insert into public.event_bolinhas_ball (bolinhas_id, draw_order, profile_id, guest_id, color)
  select v_id, (row_number() over (order by random()))::smallint, c.profile_id, c.guest_id,
    (case when c.is_blue then 'blue' else 'red' end)::public.event_bolinhas_color
  from colored c;

  -- Foto antes das azuis: o rebalanceio do gol pode mudar outro Perfil no mesmo sorteio.
  v_teams_before := private.sort_team_snapshot(p_event_id);

  -- fecha a origem antes de inserir (unique de pessoa ativa no Evento) e copia os snapshots
  with closed as (
    update public.event_sort_team_player p set left_at = clock_timestamp()
    from public.event_bolinhas_ball b
    where b.bolinhas_id = v_id and b.color = 'blue'
      and p.team_id = p_giver_team_id and p.left_at is null
      and p.person_id = coalesce(b.profile_id, b.guest_id)
    returning p.*
  )
  insert into public.event_sort_team_player (
    event_id, team_id, profile_id, guest_id, stars_snapshot,
    is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
    primary_position_detail_snapshot, secondary_position_detail_snapshot
  )
  select c.event_id, p_receiver_team_id, c.profile_id, c.guest_id, c.stars_snapshot,
    c.is_super_star_snapshot, c.primary_position_snapshot, c.secondary_position_snapshot,
    c.primary_position_detail_snapshot, c.secondary_position_detail_snapshot
  from closed c;

  if not exists (
    select 1 from public.event_sort_team_player p
    where p.team_id = p_giver_team_id and p.left_at is null
  ) then
    update public.event_sort_team t set queue_order = null where t.id = p_giver_team_id;
    perform private.event_sort_compact_queue(p_event_id);
  end if;

  perform private.event_sort_rebalance_goalkeepers(p_event_id);
  perform private.notify_sort_team_changes(p_event_id, v_teams_before);

  select coalesce(jsonb_agg(
    private.event_match_person_json(b.profile_id, b.guest_id)
      || jsonb_build_object('color', b.color) order by b.draw_order
  ), '[]'::jsonb) into v_order
  from public.event_bolinhas_ball b where b.bolinhas_id = v_id;

  -- o app só relê a Partida quando este número sobe
  update public.event e
  set conduction_seq = nextval('private.event_match_seq')
  where e.id = p_event_id;
  perform private.event_match_notify(p_event_id);
  return jsonb_build_object(
    'bolinhas_id', v_id,
    'all_move', v_all_move,
    'order', v_order,
    'published', private.event_sort_published_json(p_event_id)
  );
end $$;

revoke execute on function private.event_match_discard_open(uuid) from public, anon, authenticated;
revoke execute on function
  public.swap_event_sort_goalkeepers_confirmed(uuid, uuid, uuid),
  public.draw_event_bolinhas(uuid, uuid, uuid, uuid[])
from public, anon;
grant execute on function
  public.swap_event_sort_goalkeepers_confirmed(uuid, uuid, uuid),
  public.draw_event_bolinhas(uuid, uuid, uuid, uuid[])
to authenticated;
