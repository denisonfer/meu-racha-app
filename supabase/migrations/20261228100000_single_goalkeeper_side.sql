-- Goleiro com Time gravado no rodízio antes da 1ª Partida (spec de 28/12/2026, critério 21).
-- A ordem da fila mudada à mão pode gravar o Time de um goleiro antes de haver Partida. Sem isto,
-- chegada, saída e Bolinhas o devolveriam à fila do gol, e o Condutor não poderia pô-lo no outro lado.
-- Enquanto ninguém salva uma ordem, o recálculo é o de antes.

-- Número da última Partida quando a ordem foi mudada (0 = antes da 1ª); nulo = nunca mudada.
-- A nota da tela vale enquanto nenhuma outra Partida começou.
alter table public.event_sort
  add column queue_edited_after_match integer
  constraint event_sort_queue_edited_nonneg check (queue_edited_after_match >= 0);

-- Corpo de 20261003240000; muda quem fica no Time (is_kept).
create or replace function private.event_sort_rebalance_goalkeepers(p_event_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_teams integer;
  v_gks integer;
  v_per_team boolean;
  v_open_match uuid;
  v_edited boolean;
begin
  select m.id into v_open_match
  from public.event_match m
  where m.event_id = p_event_id and m.status = 'open';

  select count(*) into v_teams from public.event_sort_team t
  where t.event_id = p_event_id and t.queue_order is not null;
  select count(*) into v_gks from public.event_sort_goalkeeper k where k.event_id = p_event_id;
  v_per_team := v_gks >= v_teams;
  v_edited := exists (
    select 1 from public.event_sort s
    where s.event_id = p_event_id and s.queue_edited_after_match is not null
  );

  with pinned as (
    -- elenco ativo, e também team_id do confronto: no rodízio o Iniciar
    -- grava team_id no bind e pode não deixar linha GOALKEEPER
    select l.person_id
    from public.event_match_lineup l
    where l.match_id = v_open_match
      and l.role = 'GOALKEEPER' and l.left_at is null
    union
    select k.person_id
    from public.event_sort_goalkeeper k
    join public.event_match m on m.id = v_open_match
    where k.event_id = p_event_id
      and k.team_id in (m.home_team_id, m.away_team_id)
  ), gk as (
    select k.id, k.team_id, k.queue_order,
      p.person_id is not null as is_pinned,
      case
        when p.person_id is not null then -1
        when tm.queue_order is not null then 0
        when k.team_id is null then 1
        else 2
      end as grp,
      -- fica no Time: com um por Time, qualquer um da fila; no rodízio, só o confronto, e só
      -- depois de uma ordem salva à mão neste Evento
      tm.queue_order is not null and (v_per_team or (v_edited and tm.queue_order <= 2)) as is_kept,
      row_number() over (
        order by case
          when p.person_id is not null then -1
          when tm.queue_order is not null then 0
          when k.team_id is null then 1
          else 2
        end,
          tm.queue_order, k.queue_order, k.id
      ) as pos
    from public.event_sort_goalkeeper k
    left join public.event_sort_team tm on tm.id = k.team_id
    left join pinned p on p.person_id = k.person_id
    where k.event_id = p_event_id
  ), free_teams as (
    select tm.id, row_number() over (order by tm.queue_order) as n
    from public.event_sort_team tm
    where v_per_team and tm.event_id = p_event_id and tm.queue_order is not null
      and not exists (
        select 1 from gk
        where gk.team_id = tm.id and (gk.grp = 0 or gk.is_pinned)
      )
  ), loose as (
    select gk.id, row_number() over (order by gk.pos) as n
    from gk
    where not gk.is_pinned and not gk.is_kept
  ), plan as (
    select gk.id, gk.team_id, gk.queue_order
    from gk where gk.is_pinned
    union all
    select gk.id, gk.team_id, null::smallint as queue_order
    from gk where not gk.is_pinned and gk.is_kept
    union all
    select l.id, ft.id,
      case when ft.id is null then (l.n - (select count(*) from free_teams))::smallint end
    from loose l left join free_teams ft on ft.n = l.n
  )
  update public.event_sort_goalkeeper k set team_id = p.team_id, queue_order = p.queue_order
  from plan p where k.id = p.id;
end $$;

-- Corpo de 20261003230000, com os goleiros do confronto na frente.
create or replace function private.event_match_goalkeeper_queue_json(p_event_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'person', private.event_match_person_json(x.profile_id, x.guest_id),
    'queue_order', x.pos
  ) order by x.pos), '[]'::jsonb)
  from (
    select k.profile_id, k.guest_id,
      row_number() over (order by t.queue_order nulls last, k.queue_order, k.id) as pos
    from public.event_sort_goalkeeper k
    left join public.event_sort_team t on t.id = k.team_id
    where k.event_id = p_event_id
      and (
        k.team_id is null
        or (
          t.queue_order <= 2
          and not private.event_match_per_team(p_event_id)
          and not exists (
            select 1 from public.event_match m
            where m.event_id = p_event_id and m.status in ('open', 'finished')
          )
        )
      )
  ) x;
$$;

-- Corpo de 20261222130000, com a troca entre os dois lados.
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

  -- fila do gol = sem Time; o goleiro do outro lado só entra no rodízio e antes da 1ª Partida,
  -- quando os dois lados trocam (regra 8.3)
  if v_new.team_id is not null then
    if private.event_match_per_team(p_event_id)
      or not exists (
        select 1 from public.event_sort_team t where t.id = v_new.team_id and t.queue_order <= 2
      )
      or exists (
        select 1 from public.event_match m
        where m.event_id = p_event_id and m.status in ('open', 'finished')
      )
    then
      raise exception 'invalid_goalkeeper';
    end if;
    -- uma instrução só: a chave única do Time confere no fim dela
    update public.event_sort_goalkeeper k
    set team_id = case when k.id = v_new.id then p_team_id else v_new.team_id end,
      queue_order = null
    where k.id in (v_new.id, v_cur.id);
    perform private.event_match_compact_goalkeeper_queue(p_event_id);
    return;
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

-- Corpo vigente, com a recusa explícita do mesmo goleiro nos dois lados.
create or replace function public.start_event_match(p_event_id uuid, p_home_goalkeeper uuid DEFAULT NULL::uuid, p_away_goalkeeper uuid DEFAULT NULL::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_event public.event;
  v_t1 public.event_sort_team;
  v_t2 public.event_sort_team;
  v_last public.event_match;
  v_challenger uuid;
  v_rematch boolean := false;
  v_before jsonb;
  v_match_id uuid;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  perform private.assert_event_sort_operable(v_event);

  if exists (
    select 1 from public.event_match m
    where m.event_id = p_event_id and m.status = 'open'
  ) then
    raise exception 'match_open';
  end if;

  select * into v_t1 from public.event_sort_team t
  where t.event_id = p_event_id and t.queue_order = 1;
  select * into v_t2 from public.event_sort_team t
  where t.event_id = p_event_id and t.queue_order = 2;
  if v_t1.id is null or v_t2.id is null then
    raise exception 'not_enough_teams';
  end if;

  -- as duas chamadas abaixo são independentes: a segunda leria o mesmo goleiro como troca de lado
  if p_home_goalkeeper = p_away_goalkeeper then
    raise exception 'invalid_goalkeeper';
  end if;

  -- descarte restaura isto; correção do Condutor vem depois
  v_before := private.event_match_queue_before_json(p_event_id);

  if p_home_goalkeeper is not null then
    perform private.event_match_place_goalkeeper(p_event_id, v_t1.id, p_home_goalkeeper);
  end if;
  if p_away_goalkeeper is not null then
    perform private.event_match_place_goalkeeper(p_event_id, v_t2.id, p_away_goalkeeper);
  end if;

  perform private.event_match_bind_side_keepers(p_event_id);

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

  insert into public.event_match (
    event_id, number, home_team_id, away_team_id, challenger_team_id, is_rematch,
    queue_before, started_by
  ) values (
    p_event_id,
    (select coalesce(max(m.number), 0) + 1 from public.event_match m where m.event_id = p_event_id),
    v_t1.id, v_t2.id, v_challenger, v_rematch, v_before, (select auth.uid())
  ) returning id into v_match_id;

  insert into public.event_match_lineup (event_id, match_id, team_id, profile_id, guest_id, role)
  select p_event_id, v_match_id, p.team_id, p.profile_id, p.guest_id, 'OUTFIELD'
  from public.event_sort_team_player p
  where p.team_id in (v_t1.id, v_t2.id) and p.left_at is null;

  insert into public.event_match_lineup (event_id, match_id, team_id, profile_id, guest_id, role)
  select p_event_id, v_match_id, s.team_id, s.profile_id, s.guest_id, 'GOALKEEPER'
  from private.event_match_side_keepers(p_event_id) s
  where s.team_id in (v_t1.id, v_t2.id);

  perform private.event_match_touch(v_match_id);
  return private.event_match_json(p_event_id);
end $$;

revoke execute on function
  private.event_sort_rebalance_goalkeepers(uuid),
  private.event_match_goalkeeper_queue_json(uuid),
  private.event_match_place_goalkeeper(uuid, uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.start_event_match(uuid, uuid, uuid) from public, anon;
grant execute on function public.start_event_match(uuid, uuid, uuid) to authenticated;
