-- Posição só de hoje (ADR 0045; spec de 29/12/2026, Lista e Times numa tela só). O Condutor escolhe
-- a posição de alguém só naquele Evento; o Sorteio passa a devolver a posição que usou.

-- Na Presença e no Avulso, a escolha do Condutor. No jogador do Time, a posição usada: a de hoje ou
-- a secundária que o Sorteio usou; nula quando é a principal.
alter table public.event_attendance
  add column today_position public.position,
  add column today_position_detail public.position_detail,
  add constraint event_attendance_today_position_shape check (
    today_position is distinct from 'ANY'
    and private.position_detail_fits(today_position, today_position_detail)
  );
alter table public.event_guest
  add column today_position public.position,
  add column today_position_detail public.position_detail,
  add constraint event_guest_today_position_shape check (
    today_position is distinct from 'ANY'
    and private.position_detail_fits(today_position, today_position_detail)
  );
alter table public.event_sort_team_player
  add column today_position public.position,
  add column today_position_detail public.position_detail,
  add constraint event_sort_team_player_today_position_shape check (
    today_position is distinct from 'ANY'
    and private.position_detail_fits(today_position, today_position_detail)
  );

comment on column public.event_attendance.today_position is
  'Escolha do Condutor para este Evento. Antes de confirmar, só ele pode ler.';
comment on column public.event_guest.today_position is
  'Escolha do Condutor para este Evento. Antes de confirmar, só ele pode ler.';
comment on column public.event_sort_team_player.today_position is
  'Posição usada quando não é a principal: a escolha do Condutor ou a secundária que o Sorteio usou.';

create function private.clear_today_position_of_attendance()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.today_position := null;
  new.today_position_detail := null;
  return new;
end $$;

create trigger clear_today_position
before update on public.event_attendance
for each row
when (new.status <> 'confirmed' and new.today_position is not null)
execute function private.clear_today_position_of_attendance();

-- Todos os caminhos que mudam o Membro já travam o Racha.
create function private.clear_today_position_of_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.event_attendance ea set today_position = null, today_position_detail = null
  from public.event e
  where e.racha_id = new.racha_id and e.status = 'upcoming'
    and ea.event_id = e.id and ea.profile_id = new.profile_id
    and ea.today_position is not null
    and not private.event_sort_confirmed(e.id);
  return null;
end $$;

create trigger member_clear_today_position
after update on public.member
for each row
when (
  (old.plays_as, old.primary_position, old.secondary_position,
    old.primary_position_detail, old.secondary_position_detail)
  is distinct from
  (new.plays_as, new.primary_position, new.secondary_position,
    new.primary_position_detail, new.secondary_position_detail)
)
execute function private.clear_today_position_of_member();

revoke execute on function private.clear_today_position_of_attendance() from public, anon, authenticated;
revoke execute on function private.clear_today_position_of_member() from public, anon, authenticated;

-- Sem escolha gravada, o objeto é idêntico ao de antes: a assinatura do rascunho não muda.
create or replace function private.event_sort_roster(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
set timezone = 'UTC'
as $$
  select coalesce(jsonb_agg(r.entry order by r.key), '[]'::jsonb)
  from (
    select ea.profile_id::text as key,
      jsonb_build_object(
        'kind', 'member', 'id', ea.profile_id, 'plays_as', m.plays_as,
        'stars', m.stars, 'super', m.is_super_star,
        'main', m.primary_position, 'sec', m.secondary_position,
        'main_detail', m.primary_position_detail, 'sec_detail', m.secondary_position_detail
      ) || case when e.sort_by_arrival
        then jsonb_build_object('arrived_at', ea.arrived_at)
        else '{}'::jsonb end || case
        when e.consider_position and m.plays_as = 'OUTFIELD' and ea.today_position is not null
        then jsonb_build_object('today', ea.today_position, 'today_detail', ea.today_position_detail)
        else '{}'::jsonb end as entry
    from public.event_attendance ea
    join public.event e on e.id = ea.event_id
    join public.member m
      on m.racha_id = e.racha_id and m.profile_id = ea.profile_id and m.is_active
    where ea.event_id = p_event_id and ea.status = 'confirmed' and ea.did_attend
    union all
    select g.id::text,
      jsonb_build_object(
        'kind', 'guest', 'id', g.id, 'plays_as', g.plays_as,
        'stars', g.stars, 'super', g.is_super_star,
        'main', g.primary_position, 'sec', g.secondary_position,
        'main_detail', g.primary_position_detail, 'sec_detail', g.secondary_position_detail
      ) || case when e.sort_by_arrival
        then jsonb_build_object('arrived_at', g.arrived_at)
        else '{}'::jsonb end || case
        when e.consider_position and g.plays_as = 'OUTFIELD' and g.today_position is not null
        then jsonb_build_object('today', g.today_position, 'today_detail', g.today_position_detail)
        else '{}'::jsonb end
    from public.event_guest g
    join public.event e on e.id = g.event_id
    where g.event_id = p_event_id and g.left_at is null and g.did_attend
  ) r;
$$;

-- A lista pronta do incompleto vale antes da Ordem de chegada, e o retorno diz a posição usada.
create or replace function private.sort_teams(
  p_players jsonb,
  p_goalkeepers uuid[],
  p_line_per_team integer,
  p_use_position boolean,
  p_fixed_leftovers uuid[] default null,
  p_seed double precision default null,
  p_sort_by_arrival boolean default false
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_l integer := p_line_per_team;
  v_n integer;
  v_ids uuid[];
  v_stars integer[];
  v_sup boolean[];
  v_main text[];
  v_sec text[];
  v_full integer;
  v_split boolean;
  v_caps integer[];
  v_t integer;
  v_left_count integer;
  v_leftovers uuid[];
  v_pool integer[];
  v_team integer[];
  v_size integer[];
  v_sums integer[];
  v_sups integer[];
  v_s2 integer[];
  v_u2 integer[];
  v_cur integer[];
  v_layer text[];
  v_counts integer[] := array_fill(0, array[8]);
  v_next integer[];
  v_ordered integer[] := '{}';
  v_any integer[] := '{}';
  v_layer_players integer[];
  v_got integer[];
  v_i integer;
  v_k text;
  v_step integer := 0;
  v_r integer;
  v_idx integer;
  v_best integer;
  v_improved boolean;
  v_layer_cur text;
  v_layer_sec text;
  v_layer_other text;
  v_a integer;
  v_b integer;
  v_pa integer;
  v_pb integer;
  v_ta integer;
  v_tb integer;
  v_teams jsonb := '[]'::jsonb;
  v_super_warning jsonb := '[]'::jsonb;
  v_gk_order uuid[];
  v_gk_total integer;
  v_gk_per_team boolean;
  v_gk_by_team jsonb;
  v_gk_queue jsonb;
  v_min_sup integer;
  v_diff integer;
  v_super_diff integer;
  v_balance record;
  v_left_stars integer;
  v_left_sups integer;
begin
  if p_seed is not null then
    perform setseed(p_seed);
  end if;

  if v_l is null or v_l < 3 or v_l > 10 then
    raise exception 'invalid_line_per_team';
  end if;

  select coalesce(array_agg((e ->> 'id')::uuid order by o), '{}'::uuid[]),
         coalesce(array_agg((e ->> 'stars')::integer order by o), '{}'::integer[]),
         coalesce(array_agg(coalesce((e ->> 'super')::boolean, false) order by o), '{}'::boolean[]),
         coalesce(array_agg(e ->> 'main' order by o), '{}'::text[]),
         coalesce(array_agg(e ->> 'sec' order by o), '{}'::text[])
    into v_ids, v_stars, v_sup, v_main, v_sec
  from jsonb_array_elements(p_players) with ordinality as t(e, o);

  v_n := cardinality(v_ids);
  if (select count(distinct x) from unnest(v_ids) as x) <> v_n then
    raise exception 'duplicate_player';
  end if;
  if exists (select 1 from unnest(v_stars) as s where s is null or s < 1 or s > 5) then
    raise exception 'invalid_stars';
  end if;
  if v_n < 6 then
    raise exception 'not_enough_players';
  end if;

  v_full := v_n / v_l;
  v_split := v_full < 2;
  v_caps := case
    when v_split then array[ceil(v_n / 2.0)::integer, floor(v_n / 2.0)::integer]
    else array_fill(v_l, array[v_full])
  end;
  v_t := cardinality(v_caps);
  v_left_count := case when v_split then 0 else v_n % v_l end;

  -- sobras antes do equilíbrio, sem olhar Estrelas nem Posição
  if p_fixed_leftovers is not null then
    if cardinality(p_fixed_leftovers) <> v_left_count
       or (select count(distinct x) from unnest(p_fixed_leftovers) as x) <> cardinality(p_fixed_leftovers)
       or exists (select 1 from unnest(p_fixed_leftovers) as x where not (x = any (v_ids))) then
      raise exception 'fixed_leftovers_mismatch';
    end if;
    v_leftovers := p_fixed_leftovers;
  elsif p_sort_by_arrival then
    v_leftovers := v_ids[v_n - v_left_count + 1:v_n];
  else
    select coalesce(array_agg(x), '{}'::uuid[]) into v_leftovers
    from (select x from unnest(v_ids) as x order by random() limit v_left_count) s;
  end if;

  select coalesce(array_agg(i order by i), '{}'::integer[]) into v_pool
  from generate_series(1, v_n) as i
  where not (v_ids[i] = any (v_leftovers));

  v_team := array_fill(0, array[v_n]);
  v_size := array_fill(0, array[v_t]);
  v_sums := array_fill(0, array[v_t]);
  v_sups := array_fill(0, array[v_t]);
  v_layer := array_fill('ANY'::text, array[v_n]);

  if not p_use_position then
    v_ordered := private.sort_stars_desc(v_pool, v_stars);
  else
    -- camada da Posição principal ou da secundária, a que deixar menos resto por Time
    foreach v_i in array v_pool loop
      if v_main[v_i] <> 'ANY' then
        v_layer[v_i] := v_main[v_i];
        v_counts[private.sort_layer_ix(v_main[v_i])] := v_counts[private.sort_layer_ix(v_main[v_i])] + 1;
      end if;
    end loop;

    v_improved := true;
    while v_improved loop
      v_improved := false;
      foreach v_i in array v_pool loop
        v_layer_cur := v_layer[v_i];
        v_layer_sec := v_sec[v_i];
        continue when v_layer_cur = 'ANY' or v_layer_sec is null or v_layer_sec = 'ANY';
        v_layer_other := case when v_layer_cur = v_main[v_i] then v_layer_sec else v_main[v_i] end;
        v_next := v_counts;
        v_next[private.sort_layer_ix(v_layer_cur)] := v_next[private.sort_layer_ix(v_layer_cur)] - 1;
        v_next[private.sort_layer_ix(v_layer_other)] := v_next[private.sort_layer_ix(v_layer_other)] + 1;
        if private.sort_layer_cost(v_next, v_t) < private.sort_layer_cost(v_counts, v_t) then
          v_counts := v_next;
          v_layer[v_i] := v_layer_other;
          v_improved := true;
        end if;
      end loop;
    end loop;

    -- Preenchimento por camada (ADR 0036): cada jogador da camada, em Estrelas desc, vai para o
    -- Time com vaga que tem menos gente desta camada; empate, menos gente no total; depois,
    -- menor soma de Estrelas; depois, menor índice. Na serpentina, o jogador a mais de camada
    -- ímpar caía sempre no mesmo Time e o ataque acumulava num Time só.
    foreach v_k in array array[
      'CENTER_BACK', 'LEFT_BACK', 'RIGHT_BACK', 'DEFENDER', 'DEFENSIVE_MID', 'ATTACKING_MID', 'MIDFIELDER',
      'FORWARD'
    ] loop
      v_layer_players := private.sort_stars_desc(
        (select coalesce(array_agg(i order by i), '{}'::integer[])
         from unnest(v_pool) as i where v_layer[i] = v_k),
        v_stars
      );
      continue when cardinality(v_layer_players) = 0;
      v_got := array_fill(0, array[v_t]);
      foreach v_i in array v_layer_players loop
        v_best := 0;
        for v_idx in 1..v_t loop
          continue when v_size[v_idx] >= v_caps[v_idx];
          if v_best = 0
             or (v_got[v_idx], v_size[v_idx], v_sums[v_idx])
                < (v_got[v_best], v_size[v_best], v_sums[v_best]) then
            v_best := v_idx;
          end if;
        end loop;
        v_team[v_i] := v_best;
        v_got[v_best] := v_got[v_best] + 1;
        v_size[v_best] := v_size[v_best] + 1;
        v_sums[v_best] := v_sums[v_best] + v_stars[v_i];
        v_sups[v_best] := v_sups[v_best] + v_sup[v_i]::integer;
      end loop;
    end loop;
    v_any := private.sort_stars_desc(
      (select coalesce(array_agg(i order by i), '{}'::integer[])
       from unnest(v_pool) as i where v_layer[i] = 'ANY'),
      v_stars
    );
  end if;

  -- Serpentina contínua (só sem Posição; com Posição v_ordered fica vazio): o ponteiro segue
  -- de onde parou; Time cheio é pulado (na divisão em 2 grupos os tamanhos diferem).
  foreach v_i in array v_ordered loop
    loop
      v_r := v_step % (2 * v_t);
      v_idx := case when v_r < v_t then v_r else 2 * v_t - 1 - v_r end + 1;
      v_step := v_step + 1;
      if v_size[v_idx] < v_caps[v_idx] then
        v_team[v_i] := v_idx;
        v_size[v_idx] := v_size[v_idx] + 1;
        v_sums[v_idx] := v_sums[v_idx] + v_stars[v_i];
        v_sups[v_idx] := v_sups[v_idx] + v_sup[v_i]::integer;
        exit;
      end if;
    end loop;
  end loop;

  -- TODAS preenche onde falta: o Time com vaga e menor soma de Estrelas, sem olhar setor
  foreach v_i in array v_any loop
    v_best := 0;
    for v_idx in 1..v_t loop
      if v_size[v_idx] < v_caps[v_idx] and (v_best = 0 or v_sums[v_idx] < v_sums[v_best]) then
        v_best := v_idx;
      end if;
    end loop;
    v_team[v_i] := v_best;
    v_size[v_best] := v_size[v_best] + 1;
    v_sums[v_best] := v_sums[v_best] + v_stars[v_i];
    v_sups[v_best] := v_sups[v_best] + v_sup[v_i]::integer;
  end loop;

  -- Ajuste fino: primeira troca que melhora, até estabilizar. Com Posição só troca
  -- dentro da camada; TODAS troca com qualquer uma. Termina porque o vetor, de
  -- inteiros, diminui a cada troca.
  loop
    v_improved := false;
    v_cur := private.sort_objective(v_sums, v_sups, true);
    <<scan>>
    for v_a in 1..cardinality(v_pool) loop
      for v_b in v_a + 1..cardinality(v_pool) loop
        v_pa := v_pool[v_a];
        v_pb := v_pool[v_b];
        continue when v_team[v_pa] = v_team[v_pb];
        continue when not (v_layer[v_pa] = v_layer[v_pb] or v_layer[v_pa] = 'ANY' or v_layer[v_pb] = 'ANY');
        v_ta := v_team[v_pa];
        v_tb := v_team[v_pb];
        v_s2 := v_sums;
        v_s2[v_ta] := v_s2[v_ta] - v_stars[v_pa] + v_stars[v_pb];
        v_s2[v_tb] := v_s2[v_tb] - v_stars[v_pb] + v_stars[v_pa];
        v_u2 := v_sups;
        v_u2[v_ta] := v_u2[v_ta] - v_sup[v_pa]::integer + v_sup[v_pb]::integer;
        v_u2[v_tb] := v_u2[v_tb] - v_sup[v_pb]::integer + v_sup[v_pa]::integer;
        if private.sort_objective(v_s2, v_u2, true) < v_cur then
          v_team[v_pa] := v_tb;
          v_team[v_pb] := v_ta;
          v_sums := v_s2;
          v_sups := v_u2;
          v_improved := true;
          exit scan;
        end if;
      end loop;
    end loop;
    exit when not v_improved;
  end loop;

  for v_idx in 1..v_t loop
    v_teams := v_teams || jsonb_build_array(jsonb_build_object(
      'index', v_idx - 1,
      'player_ids', to_jsonb(array(
        select v_ids[i] from generate_series(1, v_n) as i
        where v_team[i] = v_idx order by v_stars[i] desc, i
      )),
      'star_sum', v_sums[v_idx],
      'super_count', v_sups[v_idx],
      'complete', v_size[v_idx] = v_l
    ));
  end loop;

  -- Time incompleto por último, fora do score
  if cardinality(v_leftovers) > 0 then
    select coalesce(sum(v_stars[i]), 0), count(*) filter (where v_sup[i])
      into v_left_stars, v_left_sups
    from generate_series(1, v_n) as i where v_ids[i] = any (v_leftovers);
    v_teams := v_teams || jsonb_build_array(jsonb_build_object(
      'index', v_t,
      'player_ids', to_jsonb(v_leftovers),
      'star_sum', v_left_stars,
      'super_count', v_left_sups,
      'complete', cardinality(v_leftovers) = v_l
    ));
  end if;

  v_diff := (select max(x) - min(x) from unnest(v_sums) as x);
  v_super_diff := (select max(x) - min(x) from unnest(v_sups) as x);
  select * into v_balance from private.sort_balance(v_diff, v_l, v_super_diff);

  v_min_sup := (select min(x) from unnest(v_sups) as x);
  if v_super_diff >= 2 then
    select coalesce(jsonb_agg(jsonb_build_object(
      'team_index', t - 1,
      'player_ids', to_jsonb(array(
        select v_ids[i] from generate_series(1, v_n) as i
        where v_team[i] = t and v_sup[i] order by i
      ))
    ) order by t), '[]'::jsonb)
    into v_super_warning
    from generate_series(1, v_t) as t
    where v_sups[t] - v_min_sup >= 2;
  end if;

  v_gk_total := jsonb_array_length(v_teams);
  v_gk_order := coalesce(p_goalkeepers, '{}'::uuid[]);
  v_gk_per_team := cardinality(v_gk_order) >= v_gk_total;
  if not coalesce(p_sort_by_arrival, false) then
    select coalesce(array_agg(x order by random()), '{}'::uuid[]) into v_gk_order
    from unnest(v_gk_order) as x;
  elsif v_gk_per_team then
    -- v_t conta os dois grupos do split e exclui o incompleto. Só os
    -- goleiros dos completos trocam de lugar, preservando o resto da fila.
    v_gk_order[1:v_t] := array(select x from unnest(v_gk_order[1:v_t]) as x order by random());
  end if;
  if v_gk_per_team then
    v_gk_by_team := to_jsonb(v_gk_order[1:v_gk_total]);
    v_gk_queue := to_jsonb(v_gk_order[v_gk_total + 1:cardinality(v_gk_order)]);
  else
    v_gk_by_team := to_jsonb(array_fill(null::uuid, array[v_gk_total]));
    v_gk_queue := to_jsonb(v_gk_order);
  end if;

  return jsonb_build_object(
    'mode', case when v_split then 'split' else 'normal' end,
    'teams', v_teams,
    'leftovers', to_jsonb(v_leftovers),
    'goalkeepers', jsonb_build_object(
      'per_team', v_gk_per_team, 'by_team', v_gk_by_team, 'queue', v_gk_queue
    ),
    'balance', jsonb_build_object(
      'score', v_balance.score,
      'raw_score', v_balance.raw_score,
      'label', v_balance.label,
      'diff', v_diff,
      'super_diff', v_super_diff,
      'capped_by_super', v_balance.capped
    ),
    'super_warning', v_super_warning
  ) || case when p_use_position then jsonb_build_object(
    -- a posição usada por quem entrou no equilíbrio; o incompleto fica de fora
    'layers', (select jsonb_object_agg(v_ids[i], v_layer[i]) from unnest(v_pool) as i)
  ) else '{}'::jsonb end;
end $$;

-- O Time incompleto do Sorteio, ou nulo. Não usa a contagem: um completo perde gente quando um
-- Avulso é removido e continua sendo completo.
create function private.event_sort_incomplete_team(p_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id
  from public.event_sort s
  join public.event_sort_team t on t.event_id = s.event_id
  where s.event_id = p_event_id and s.mode = 'normal' and cardinality(s.leftover_ids) > 0
  order by t.team_number desc
  limit 1;
$$;

-- Gera e grava o rascunho; quem chama já travou o Evento e conferiu Condutor e situação.
-- p_keep: o Sorteio de quem aplica ou desfaz uma posição de hoje. Só o equilíbrio muda: ficam o
-- incompleto, os goleiros e a posição de quem não foi escolhido, salvo p_release, a pessoa do Desfazer.
create function private.event_sort_generate(
  p_event public.event, p_keep boolean default false, p_release uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_roster jsonb;
  v_signature text;
  v_players jsonb;
  v_gks uuid[];
  v_result jsonb;
  v_team record;
  v_team_id uuid;
  v_shown jsonb := '{}'::jsonb;
  v_fixed uuid[];
  v_keepers jsonb := '[]'::jsonb;
begin
  v_roster := private.event_sort_roster(p_event.id);
  v_signature := private.event_sort_signature(p_event.id, v_roster);

  perform private.assert_no_position_detail_pending(p_event.id, v_roster);

  if p_keep then
    -- antes de os Times caírem: a posição que o rascunho mostra, o incompleto e o gol
    select coalesce(jsonb_object_agg(p.person_id, jsonb_build_object(
        'layer', coalesce(
          private.position_layer(p.today_position, p.today_position_detail, p_event.outfield_per_team),
          private.position_layer(
            p.primary_position_snapshot, p.primary_position_detail_snapshot, p_event.outfield_per_team
          )
        ),
        'today', p.today_position,
        'today_detail', p.today_position_detail
      )), '{}'::jsonb) into v_shown
    from public.event_sort_team_player p
    where p.event_id = p_event.id and p.left_at is null and p.person_id is distinct from p_release;

    -- vazio, nunca nulo: nulo faria o motor sortear o incompleto
    select coalesce(array_agg(p.person_id), '{}'::uuid[]) into v_fixed
    from public.event_sort_team_player p
    where p.team_id = private.event_sort_incomplete_team(p_event.id) and p.left_at is null;

    select coalesce(jsonb_agg(jsonb_build_object(
        'team_number', t.team_number, 'queue_order', k.queue_order,
        'profile_id', k.profile_id, 'guest_id', k.guest_id
      )), '[]'::jsonb) into v_keepers
    from public.event_sort_goalkeeper k
    left join public.event_sort_team t on t.id = k.team_id
    where k.event_id = p_event.id;
  end if;

  -- quem tem a posição decidida entra sem secundária, e o motor não a move
  select coalesce(jsonb_agg(e || case
      when e ? 'today' then jsonb_build_object(
        'main', private.position_layer(
          (e ->> 'today')::public.position, (e ->> 'today_detail')::public.position_detail,
          p_event.outfield_per_team
        ),
        'sec', null
      )
      when v_shown ? (e ->> 'id') then jsonb_build_object('main', v_shown -> (e ->> 'id') -> 'layer', 'sec', null)
      else jsonb_build_object(
        'main', private.position_layer(
          (e ->> 'main')::public.position, (e ->> 'main_detail')::public.position_detail, p_event.outfield_per_team
        ),
        'sec', private.position_layer(
          (e ->> 'sec')::public.position, (e ->> 'sec_detail')::public.position_detail, p_event.outfield_per_team
        )
      )
    end order by (e ->> 'arrived_at')::timestamptz nulls first, (e ->> 'id')::uuid), '[]'::jsonb) into v_players
  from jsonb_array_elements(v_roster) as e where e ->> 'plays_as' = 'OUTFIELD';
  select coalesce(array_agg((e ->> 'id')::uuid
    order by (e ->> 'arrived_at')::timestamptz nulls first, (e ->> 'id')::uuid), '{}'::uuid[]) into v_gks
  from jsonb_array_elements(v_roster) as e where e ->> 'plays_as' = 'GOALKEEPER';

  if jsonb_array_length(v_players) < 6 then
    raise exception 'not_enough_players';
  end if;

  v_result := private.sort_teams(
    v_players, v_gks, p_event.outfield_per_team, p_event.consider_position,
    p_fixed_leftovers => v_fixed, p_sort_by_arrival => p_event.sort_by_arrival
  );

  insert into public.event_sort as s (
    event_id, signature, leftover_ids, mode, goalkeepers_per_team, balance_score,
    balance_label, balance_diff, super_diff, capped_by_super, super_warning
  ) values (
    p_event.id, v_signature,
    array(select x::uuid from jsonb_array_elements_text(v_result -> 'leftovers') as x),
    v_result ->> 'mode',
    (v_result -> 'goalkeepers' ->> 'per_team')::boolean,
    (v_result -> 'balance' ->> 'score')::numeric,
    v_result -> 'balance' ->> 'label',
    (v_result -> 'balance' ->> 'diff')::smallint,
    (v_result -> 'balance' ->> 'super_diff')::smallint,
    (v_result -> 'balance' ->> 'capped_by_super')::boolean,
    v_result -> 'super_warning'
  )
  on conflict (event_id) do update set
    signature = excluded.signature,
    version = s.version + 1,
    -- continua a do último Sorteio comum: é ela que mostra o incompleto alterado à mão
    leftover_ids = case when p_keep then s.leftover_ids else excluded.leftover_ids end,
    mode = excluded.mode,
    goalkeepers_per_team = excluded.goalkeepers_per_team,
    balance_score = excluded.balance_score,
    balance_label = excluded.balance_label,
    balance_diff = excluded.balance_diff,
    super_diff = excluded.super_diff,
    capped_by_super = excluded.capped_by_super,
    super_warning = excluded.super_warning,
    generated_at = now();

  delete from public.event_sort_goalkeeper g where g.event_id = p_event.id;
  delete from public.event_sort_team t where t.event_id = p_event.id;

  for v_team in
    select t.value as team, t.ord::integer as ord
    from jsonb_array_elements(v_result -> 'teams') with ordinality as t(value, ord)
  loop
    insert into public.event_sort_team (event_id, team_number, queue_order)
    values (p_event.id, v_team.ord, v_team.ord)
    returning id into v_team_id;

    insert into public.event_sort_team_player (
      event_id, team_id, profile_id, guest_id, stars_snapshot,
      is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
      primary_position_detail_snapshot, secondary_position_detail_snapshot,
      today_position, today_position_detail
    )
    select p_event.id, v_team_id,
      case when r.kind = 'member' then r.id end,
      case when r.kind = 'guest' then r.id end,
      r.stars, r.super, r.main, r.sec, r.main_detail, r.sec_detail,
      u.zone, u.detail
    from jsonb_to_recordset(v_roster) as r(
      kind text, id uuid, stars smallint, super boolean, main public.position, sec public.position,
      main_detail public.position_detail, sec_detail public.position_detail,
      today public.position, today_detail public.position_detail
    )
    cross join lateral (
      select private.position_layer(r.main, r.main_detail, p_event.outfield_per_team) as main,
        private.position_layer(r.sec, r.sec_detail, p_event.outfield_per_team) as sec,
        private.position_layer(r.today, r.today_detail, p_event.outfield_per_team) as today
    ) l
    left join lateral (
      select r.today as zone, r.today_detail as detail
      where r.today is not null and l.today is distinct from l.main
      union all
      select (v_shown -> r.id::text ->> 'today')::public.position,
        (v_shown -> r.id::text ->> 'today_detail')::public.position_detail
      where r.today is null and v_shown ? r.id::text
      union all
      select r.sec, r.sec_detail
      where r.today is null and not v_shown ? r.id::text
        and v_result -> 'layers' ->> r.id::text = l.sec
    ) u on true
    where r.id in (
      select x::uuid from jsonb_array_elements_text(v_team.team -> 'player_ids') as x
    );

    insert into public.event_sort_goalkeeper (event_id, team_id, profile_id, guest_id)
    select p_event.id, v_team_id,
      case when r.kind = 'member' then r.id end,
      case when r.kind = 'guest' then r.id end
    from jsonb_to_recordset(v_roster) as r(kind text, id uuid)
    where not p_keep and r.id = (v_result -> 'goalkeepers' -> 'by_team' ->> (v_team.ord - 1))::uuid;
  end loop;

  insert into public.event_sort_goalkeeper (event_id, queue_order, profile_id, guest_id)
  select p_event.id, q.ord::smallint,
    case when r.kind = 'member' then r.id end,
    case when r.kind = 'guest' then r.id end
  from jsonb_array_elements_text(v_result -> 'goalkeepers' -> 'queue')
    with ordinality as q(id, ord)
  join jsonb_to_recordset(v_roster) as r(kind text, id uuid) on r.id = q.id::uuid
  where not p_keep;

  insert into public.event_sort_goalkeeper (event_id, team_id, queue_order, profile_id, guest_id)
  select p_event.id, t.id, k.queue_order, k.profile_id, k.guest_id
  from jsonb_to_recordset(v_keepers) as k(
    team_number smallint, queue_order smallint, profile_id uuid, guest_id uuid
  )
  left join public.event_sort_team t on t.event_id = p_event.id and t.team_number = k.team_number;

  return private.event_sort_proposal_json(p_event.id);
end $$;

create or replace function public.prepare_event_sort(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
begin
  -- a trava comum do Racha, a mesma de Presença, Avulso, Membro e edição do Evento
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);

  if private.event_sort_confirmed(p_event_id) then
    raise exception 'already_confirmed';
  end if;
  if v_event.status <> 'upcoming' then
    raise exception 'event_not_upcoming';
  end if;

  return private.event_sort_generate(v_event);
end $$;

-- Sortear sem Condutor: assume e sorteia juntos. Se o Sorteio falhar, ninguém assume.
create function public.start_event_sort(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  if not coalesce(public.my_racha_role(v_event.racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;
  if v_event.conductor_id is null then
    perform public.assume_event_conduction(p_event_id);
  elsif v_event.conductor_id is distinct from (select auth.uid()) then
    raise exception 'not_conductor';
  end if;
  return public.prepare_event_sort(p_event_id);
end $$;

-- p_choices: [{person_id, position, detail}], com o profile_id do Membro ou o id do Avulso.
create function public.apply_event_today_positions(p_event_id uuid, p_version integer, p_choices jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_sort public.event_sort%rowtype;
  v_total integer;
  v_people integer;
  v_valid integer;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);

  select * into v_sort from public.event_sort s where s.event_id = p_event_id;
  if found and v_sort.status = 'confirmed' then
    raise exception 'already_confirmed';
  end if;
  if v_event.status <> 'upcoming' then
    raise exception 'event_not_upcoming';
  end if;
  if v_sort.event_id is null then
    raise exception 'no_proposal';
  end if;
  if v_sort.signature <> private.event_sort_signature(p_event_id, private.event_sort_roster(p_event_id)) then
    raise exception 'roster_changed';
  end if;
  if v_sort.version is distinct from p_version then
    raise exception 'proposal_outdated';
  end if;

  -- goleiro não está em event_sort_team_player, então cai como quem está fora dos Times
  begin
    select count(*), count(distinct c.person_id), count(*) filter (
        where p.id is not null and c."position" <> 'ANY'
          and private.position_detail_fits(c."position", c.detail)
          and private.position_layer(c."position", c.detail, v_event.outfield_per_team) is not null
      ) into v_total, v_people, v_valid
    from jsonb_to_recordset(p_choices) as c(
      person_id uuid, "position" public.position, detail public.position_detail
    )
    left join public.event_sort_team_player p
      on p.event_id = p_event_id and p.person_id = c.person_id and p.left_at is null;
  exception when invalid_text_representation or invalid_parameter_value then
    raise exception 'invalid_today_position';
  end;
  if not v_event.consider_position or v_total = 0 or v_people <> v_total or v_valid <> v_total then
    raise exception 'invalid_today_position';
  end if;

  update public.event_attendance ea set today_position = c."position", today_position_detail = c.detail
  from jsonb_to_recordset(p_choices) as c(
    person_id uuid, "position" public.position, detail public.position_detail
  )
  where ea.event_id = p_event_id and ea.profile_id = c.person_id;
  update public.event_guest g set today_position = c."position", today_position_detail = c.detail
  from jsonb_to_recordset(p_choices) as c(
    person_id uuid, "position" public.position, detail public.position_detail
  )
  where g.event_id = p_event_id and g.id = c.person_id;

  return private.event_sort_generate(v_event, true);
end $$;

create function public.clear_event_today_position(p_event_id uuid, p_person_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.event;
  v_has_choice boolean;
  v_sort_again boolean;
begin
  v_event := private.lock_event_for_attendance(p_event_id);
  perform private.assert_event_sort_conductor(v_event);
  if private.event_sort_confirmed(p_event_id) then
    raise exception 'already_confirmed';
  end if;
  if v_event.status <> 'upcoming' then
    raise exception 'event_not_upcoming';
  end if;

  select c.today_position is not null into v_has_choice
  from (
    select ea.today_position
    from public.event_attendance ea
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
    where ea.event_id = p_event_id and ea.profile_id = p_person_id and ea.status = 'confirmed'
    union all
    select g.today_position from public.event_guest g
    where g.event_id = p_event_id and g.id = p_person_id and g.left_at is null
  ) c;
  if v_has_choice is null then
    raise exception 'player_not_found';
  end if;
  if not v_has_choice then
    return private.event_sort_proposal_json(p_event_id);
  end if;

  -- antes de apagar: a posição de hoje faz parte da assinatura. Quem está fora dos Times do
  -- rascunho não muda o Sorteio: só apaga, e as trocas ficam.
  v_sort_again := exists (
    select 1 from public.event_sort s
    where s.event_id = p_event_id
      and s.signature = private.event_sort_signature(p_event_id, private.event_sort_roster(p_event_id))
  ) and exists (
    select 1 from public.event_sort_team_player p
    where p.event_id = p_event_id and p.person_id = p_person_id and p.left_at is null
  );
  update public.event_attendance ea set today_position = null, today_position_detail = null
  where ea.event_id = p_event_id and ea.profile_id = p_person_id;
  update public.event_guest g set today_position = null, today_position_detail = null
  where g.event_id = p_event_id and g.id = p_person_id;

  if v_sort_again then
    return private.event_sort_generate(v_event, true, p_person_id);
  end if;
  return private.event_sort_proposal_json(p_event_id);
end $$;

revoke execute on function private.event_sort_roster(uuid) from public, anon, authenticated;
revoke execute on function private.sort_teams(jsonb, uuid[], integer, boolean, uuid[], double precision, boolean)
  from public, anon, authenticated;
revoke execute on function private.event_sort_incomplete_team(uuid) from public, anon, authenticated;
revoke execute on function private.event_sort_generate(public.event, boolean, uuid) from public, anon, authenticated;
revoke execute on function public.prepare_event_sort(uuid) from public, anon;
grant execute on function public.prepare_event_sort(uuid) to authenticated;
revoke execute on function public.start_event_sort(uuid) from public, anon;
grant execute on function public.start_event_sort(uuid) to authenticated;
revoke execute on function public.apply_event_today_positions(uuid, integer, jsonb) from public, anon;
grant execute on function public.apply_event_today_positions(uuid, integer, jsonb) to authenticated;
revoke execute on function public.clear_event_today_position(uuid, uuid) from public, anon;
grant execute on function public.clear_event_today_position(uuid, uuid) to authenticated;

-- ============================================================
-- Quem copia a pessoa entre Times leva a posição usada
-- ============================================================

create or replace function private.event_sort_enter_team(p_from public.event_sort_team_player, p_team_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.event_sort_team_player (
    event_id, team_id, profile_id, guest_id, stars_snapshot,
    is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
    primary_position_detail_snapshot, secondary_position_detail_snapshot,
    today_position, today_position_detail
  ) values (
    p_from.event_id, p_team_id, p_from.profile_id, p_from.guest_id,
    p_from.stars_snapshot, p_from.is_super_star_snapshot, p_from.primary_position_snapshot,
    p_from.secondary_position_snapshot, p_from.primary_position_detail_snapshot,
    p_from.secondary_position_detail_snapshot, p_from.today_position, p_from.today_position_detail
  );
$$;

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
    primary_position_detail_snapshot, secondary_position_detail_snapshot,
    today_position, today_position_detail
  )
  select c.event_id, p_receiver_team_id, c.profile_id, c.guest_id, c.stars_snapshot,
    c.is_super_star_snapshot, c.primary_position_snapshot, c.secondary_position_snapshot,
    c.primary_position_detail_snapshot, c.secondary_position_detail_snapshot,
    c.today_position, c.today_position_detail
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

create or replace function public.reinforce_event_match(
  p_match_id uuid,
  p_profile_id uuid default null,
  p_guest_id uuid default null,
  p_donor_team_id uuid default null,
  p_entering_profile_id uuid default null,
  p_entering_guest_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match public.event_match;
  v_person uuid;
  v_entering uuid := coalesce(p_entering_profile_id, p_entering_guest_id);
  v_active boolean;
  v_left boolean;
  v_donor uuid;
  v_src public.event_sort_team_player;
  v_to_team uuid;
  v_teams_before jsonb;
begin
  v_match := private.lock_event_match(p_match_id);
  if v_match.status <> 'open' then
    raise exception 'no_open_match';
  end if;
  if (p_profile_id is null) = (p_guest_id is null) then
    raise exception 'not_allowed';
  end if;
  v_person := coalesce(p_profile_id, p_guest_id);

  -- Escolher quem entra exige o Time: sem ele não há de onde tirar a pessoa.
  if (p_entering_profile_id is not null and p_entering_guest_id is not null)
    or (v_entering is not null and p_donor_team_id is null) then
    raise exception 'not_allowed';
  end if;

  if exists (
    select 1 from public.event_match_reinforcement r
    where r.match_id = p_match_id
      and (
        (p_profile_id is not null and r.left_profile_id = p_profile_id)
        or (p_guest_id is not null and r.left_guest_id = p_guest_id)
      )
  ) then
    raise exception 'already_reinforced';
  end if;

  select exists (
    select 1 from public.event_match_lineup l
    where l.match_id = p_match_id and l.person_id = v_person
      and l.left_at is null and l.role = 'OUTFIELD'
      and l.team_id in (v_match.home_team_id, v_match.away_team_id)
  ) into v_active;

  select exists (
    select 1 from public.event_match_lineup l
    where l.match_id = p_match_id and l.person_id = v_person
      and l.left_at is not null and l.role = 'OUTFIELD'
      and l.team_id in (v_match.home_team_id, v_match.away_team_id)
  ) into v_left;

  -- Foto antes de fechar quem saiu: esse fechamento já rebalanceia o gol.
  v_teams_before := private.sort_team_snapshot(v_match.event_id);

  if v_active then
    if p_profile_id is not null then
      update public.event_attendance ea
      set status = 'left', waitlisted_at = null
      where ea.event_id = v_match.event_id and ea.profile_id = p_profile_id
        and ea.status = 'confirmed';
      perform private.event_sort_close_player(v_match.event_id, p_profile_id, null, false);
    else
      update public.event_guest g set left_at = now()
      where g.id = p_guest_id and g.left_at is null;
      perform private.event_sort_close_player(v_match.event_id, null, p_guest_id, false);
    end if;
  elsif v_left then
    null;
  else
    raise exception 'not_on_field';
  end if;

  select l.team_id into v_to_team
  from public.event_match_lineup l
  where l.match_id = p_match_id and l.person_id = v_person
    and l.role = 'OUTFIELD' and l.left_at is not null
    and l.team_id in (v_match.home_team_id, v_match.away_team_id)
  order by l.left_at desc, l.id desc
  limit 1;

  if p_donor_team_id is not null then
    if not exists (
      select 1 from public.event_sort_team t
      where t.id = p_donor_team_id and t.event_id = v_match.event_id
        and t.queue_order >= 3
        and exists (
          select 1 from public.event_sort_team_player p
          where p.team_id = t.id and p.left_at is null
        )
    ) then
      raise exception 'invalid_donor';
    end if;
    v_donor := p_donor_team_id;
  else
    select t.id into v_donor
    from public.event_sort_team t
    where t.event_id = v_match.event_id and t.queue_order >= 3
      and exists (
        select 1 from public.event_sort_team_player p
        where p.team_id = t.id and p.left_at is null
      )
    order by random()
    limit 1;
    if v_donor is null then
      raise exception 'no_donor';
    end if;
  end if;

  if v_entering is not null then
    select p.* into v_src
    from public.event_sort_team_player p
    where p.team_id = v_donor and p.left_at is null and p.person_id = v_entering;
    if not found then
      raise exception 'entering_not_active';
    end if;
  else
    select p.* into v_src
    from public.event_sort_team_player p
    where p.team_id = v_donor and p.left_at is null
    order by random()
    limit 1;
  end if;

  -- fecha origem antes de inserir: unique de pessoa ativa no Evento
  update public.event_sort_team_player p set left_at = now() where p.id = v_src.id;

  insert into public.event_sort_team_player (
    event_id, team_id, profile_id, guest_id, stars_snapshot,
    is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
    primary_position_detail_snapshot, secondary_position_detail_snapshot,
    today_position, today_position_detail
  ) values (
    v_match.event_id, v_to_team, v_src.profile_id, v_src.guest_id, v_src.stars_snapshot,
    v_src.is_super_star_snapshot, v_src.primary_position_snapshot,
    v_src.secondary_position_snapshot, v_src.primary_position_detail_snapshot,
    v_src.secondary_position_detail_snapshot, v_src.today_position, v_src.today_position_detail
  );

  insert into public.event_match_lineup (
    event_id, match_id, team_id, profile_id, guest_id, role, entry_kind
  ) values (
    v_match.event_id, p_match_id, v_to_team, v_src.profile_id, v_src.guest_id,
    'OUTFIELD', 'reinforcement'
  );

  insert into public.event_match_reinforcement (
    event_id, match_id, left_profile_id, left_guest_id,
    entered_profile_id, entered_guest_id, from_team_id, to_team_id, team_drawn
  ) values (
    v_match.event_id, p_match_id, p_profile_id, p_guest_id,
    v_src.profile_id, v_src.guest_id, v_donor, v_to_team, p_donor_team_id is null
  );

  if not exists (
    select 1 from public.event_sort_team_player p
    where p.team_id = v_donor and p.left_at is null
  ) then
    update public.event_sort_team t set queue_order = null where t.id = v_donor;
    perform private.event_sort_compact_queue(v_match.event_id);
  end if;

  perform private.event_sort_rebalance_goalkeepers(v_match.event_id);
  perform private.notify_sort_team_changes(v_match.event_id, v_teams_before);

  perform private.event_match_touch(p_match_id);
  return private.event_match_json(v_match.event_id);
end $$;

-- A Volta retoma a posição usada; a Inclusão entra com a do cadastro.
create or replace function private.event_sort_place_player(
  p_event_id uuid,
  p_profile_id uuid,
  p_guest_id uuid,
  p_plays_as public.plays_as,
  p_stars smallint,
  p_super boolean,
  p_main public.position,
  p_sec public.position,
  p_main_detail public.position_detail,
  p_sec_detail public.position_detail,
  p_entry public.event_match_lineup_entry_kind default 'inclusion'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_id uuid;
  v_dest jsonb;
  v_on_field boolean := false;
  v_match_id uuid;
begin
  if p_plays_as = 'GOALKEEPER' then
    insert into public.event_sort_goalkeeper (event_id, queue_order, profile_id, guest_id)
    values (
      p_event_id,
      (select coalesce(max(k.queue_order), 0) + 1 from public.event_sort_goalkeeper k where k.event_id = p_event_id),
      p_profile_id, p_guest_id
    );
  else
    select m.id into v_match_id
    from public.event_match m
    where m.event_id = p_event_id and m.status = 'open';

    v_dest := private.event_sort_arrival_destination(p_event_id);

    if v_dest ->> 'kind' = 'field_draw' then
      select t.id into v_team_id
      from public.event_sort_team t
      where t.event_id = p_event_id and t.queue_order in (1, 2)
      order by random()
      limit 1;
      v_on_field := true;
    elsif v_dest ->> 'kind' = 'field' then
      v_team_id := (v_dest ->> 'team_id')::uuid;
      v_on_field := true;
    elsif v_dest ->> 'kind' = 'queue' then
      v_team_id := (v_dest ->> 'team_id')::uuid;
    else
      insert into public.event_sort_team (event_id, team_number, queue_order)
      select p_event_id, coalesce(max(t.team_number), 0) + 1, coalesce(max(t.queue_order), 0) + 1
      from public.event_sort_team t where t.event_id = p_event_id
      returning id into v_team_id;
    end if;

    insert into public.event_sort_team_player (
      event_id, team_id, profile_id, guest_id, stars_snapshot,
      is_super_star_snapshot, primary_position_snapshot, secondary_position_snapshot,
      primary_position_detail_snapshot, secondary_position_detail_snapshot,
      today_position, today_position_detail
    )
    select p_event_id, v_team_id, p_profile_id, p_guest_id, p_stars, p_super, p_main, p_sec,
      p_main_detail, p_sec_detail, l.today_position, l.today_position_detail
    from (values (1)) as one
    left join lateral (
      select x.today_position, x.today_position_detail
      from public.event_sort_team_player x
      where x.event_id = p_event_id and x.person_id = coalesce(p_profile_id, p_guest_id)
      order by x.entered_at desc, x.left_at desc nulls first
      limit 1
    ) l on p_entry = 'return';

    -- só quem entra num Time em campo soma elenco da Partida (e Partida jogada)
    if v_on_field and v_match_id is not null then
      insert into public.event_match_lineup (
        event_id, match_id, team_id, profile_id, guest_id, role, entry_kind
      ) values (
        p_event_id, v_match_id, v_team_id, p_profile_id, p_guest_id, 'OUTFIELD', p_entry
      );
    end if;
  end if;

  perform private.event_sort_rebalance_goalkeepers(p_event_id);

  perform private.event_match_touch(m.id)
  from public.event_match m
  where m.event_id = p_event_id and m.status = 'open';
end $$;

revoke execute on function private.event_sort_enter_team(public.event_sort_team_player, uuid)
  from public, anon, authenticated;
revoke execute on function public.draw_event_bolinhas(uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.draw_event_bolinhas(uuid, uuid, uuid, uuid[]) to authenticated;
revoke execute on function public.reinforce_event_match(uuid, uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.reinforce_event_match(uuid, uuid, uuid, uuid, uuid, uuid) to authenticated;
revoke execute on function private.event_sort_place_player(uuid, uuid, uuid, public.plays_as, smallint, boolean, public.position, public.position, public.position_detail, public.position_detail, public.event_match_lineup_entry_kind) from public, anon, authenticated;

-- ============================================================
-- Leituras
-- ============================================================

create or replace function private.event_sort_teams_json(p_event_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.obj order by x.queue_order nulls last, x.team_number), '[]'::jsonb)
  from (
    select tm.queue_order, tm.team_number,
      jsonb_build_object(
        'team_id', tm.id,
        'team_number', tm.team_number,
        'queue_order', tm.queue_order,
        'is_active', tm.queue_order is not null,
        'player_count', pl.cnt,
        'is_complete', pl.cnt = e.outfield_per_team,
        'star_sum', pl.stars,
        'super_count', pl.supers,
        'players', pl.list,
        'goalkeeper', gk.obj
      ) as obj
    from public.event_sort_team tm
    join public.event e on e.id = tm.event_id
    cross join lateral (
      select count(*)::integer as cnt,
        coalesce(sum(p.stars_snapshot), 0)::integer as stars,
        (count(*) filter (where p.is_super_star_snapshot))::integer as supers,
        coalesce(jsonb_agg(
          jsonb_build_object(
            'kind', case when p.profile_id is not null then 'member' else 'guest' end,
            'profile_id', p.profile_id,
            'guest_id', p.guest_id,
            'display_name', coalesce(pr.display_name, g.display_name),
            'avatar_path', pr.avatar_path,
            'stars', p.stars_snapshot,
            'is_super_star', p.is_super_star_snapshot,
            'primary_position', p.primary_position_snapshot,
            'secondary_position', p.secondary_position_snapshot,
            'primary_layer', private.position_layer(
              p.primary_position_snapshot, p.primary_position_detail_snapshot, e.outfield_per_team
            ),
            'secondary_layer', private.position_layer(
              p.secondary_position_snapshot, p.secondary_position_detail_snapshot, e.outfield_per_team
            ),
            'today_position', p.today_position,
            'today_layer', private.position_layer(p.today_position, p.today_position_detail, e.outfield_per_team),
            'entered_at', p.entered_at
          ) order by p.stars_snapshot desc, coalesce(pr.display_name, g.display_name), p.id
        ), '[]'::jsonb) as list
      from public.event_sort_team_player p
      left join public.profile pr on pr.id = p.profile_id
      left join public.event_guest g on g.id = p.guest_id
      where p.team_id = tm.id and p.left_at is null
    ) pl
    left join lateral (
      select jsonb_build_object(
        'kind', case when k.profile_id is not null then 'member' else 'guest' end,
        'profile_id', k.profile_id,
        'guest_id', k.guest_id,
        'display_name', coalesce(pr.display_name, g.display_name),
        'avatar_path', pr.avatar_path
      ) as obj
      from public.event_sort_goalkeeper k
      left join public.profile pr on pr.id = k.profile_id
      left join public.event_guest g on g.id = k.guest_id
      where k.team_id = tm.id
    ) gk on true
    where tm.event_id = p_event_id
  ) x;
$$;

create or replace function private.event_sort_proposal_json(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_roster jsonb := private.event_sort_roster(p_event_id);
  v_sort public.event_sort%rowtype;
  v_base jsonb;
  v_line integer;
  v_confirmed integer;
  v_not_attended integer;
  v_swap_count integer;
  v_incomplete uuid := private.event_sort_incomplete_team(p_event_id);
  v_swaps jsonb;
begin
  select count(*) filter (where e ->> 'plays_as' = 'OUTFIELD')::integer into v_line
  from jsonb_array_elements(v_roster) as e;

  select count(*)::integer, (count(*) filter (where not c.did_attend))::integer
    into v_confirmed, v_not_attended
  from (
    select ea.did_attend
    from public.event_attendance ea
    join public.event e on e.id = ea.event_id
    join public.member m
      on m.racha_id = e.racha_id and m.profile_id = ea.profile_id and m.is_active
    where ea.event_id = p_event_id and ea.status = 'confirmed'
    union all
    select g.did_attend
    from public.event_guest g
    where g.event_id = p_event_id and g.left_at is null
  ) c;

  v_base := jsonb_build_object(
    'event_id', p_event_id,
    'line_count', v_line,
    'goalkeeper_count', jsonb_array_length(v_roster) - v_line,
    'min_line_players', 6,
    'can_sort', v_line >= 6,
    'consider_position', (select e.consider_position from public.event e where e.id = p_event_id),
    'confirmed_count', v_confirmed,
    'not_attended_count', v_not_attended,
    -- com ou sem "veio": é daqui que saem o rótulo e o Desfazer, mesmo com o rascunho desatualizado
    'today_choices', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'person_id', c.person_id,
        'position', c.today_position,
        'layer', c.layer,
        'is_primary', c.layer is not distinct from c.primary_layer
      ) order by c.person_id), '[]'::jsonb)
      from (
        select ea.profile_id as person_id, ea.today_position,
          private.position_layer(ea.today_position, ea.today_position_detail, e.outfield_per_team) as layer,
          private.position_layer(m.primary_position, m.primary_position_detail, e.outfield_per_team) as primary_layer
        from public.event_attendance ea
        join public.event e on e.id = ea.event_id and e.consider_position
        join public.member m
          on m.racha_id = e.racha_id and m.profile_id = ea.profile_id and m.is_active
        where ea.event_id = p_event_id and ea.status = 'confirmed' and ea.today_position is not null
        union all
        select g.id, g.today_position,
          private.position_layer(g.today_position, g.today_position_detail, e.outfield_per_team),
          private.position_layer(g.primary_position, g.primary_position_detail, e.outfield_per_team)
        from public.event_guest g
        join public.event e on e.id = g.event_id and e.consider_position
        where g.event_id = p_event_id and g.left_at is null and g.today_position is not null
      ) c
      where not private.event_sort_confirmed(p_event_id)
    )
  );

  select * into v_sort from public.event_sort s where s.event_id = p_event_id;
  if not found then
    return v_base || jsonb_build_object('state', 'none');
  end if;
  select count(*)::integer into v_swap_count
  from public.event_sort_swap w where w.event_id = p_event_id;
  v_swaps := jsonb_build_object(
    'swap_count', v_swap_count,
    'leftover_edited', exists (
      select 1 from public.event_sort_team_player p
      where p.team_id = v_incomplete and p.left_at is null and not p.person_id = any (v_sort.leftover_ids)
    ),
    -- sem incompleto, como nos 2 Times menores, qualquer troca conta
    'has_complete_swap', exists (
      select 1 from public.event_sort_swap w
      where w.event_id = p_event_id
        and w.team_a_id is distinct from v_incomplete and w.team_b_id is distinct from v_incomplete
    )
  );

  if v_sort.signature <> private.event_sort_signature(p_event_id, v_roster) then
    return v_base || v_swaps || jsonb_build_object('state', 'stale');
  end if;

  return v_base || v_swaps || jsonb_build_object(
    'state', 'ready',
    'version', v_sort.version,
    'mode', v_sort.mode,
    'balance', private.event_sort_balance_json(v_sort),
    'super_warning', v_sort.super_warning,
    'teams', private.event_sort_teams_json(p_event_id),
    'goalkeepers_per_team', v_sort.goalkeepers_per_team,
    'goalkeeper_queue', private.event_sort_goalkeeper_queue_json(p_event_id),
    'swapped', private.event_sort_swapped_json(p_event_id)
  );
end $$;

-- O tipo de retorno das duas muda: é preciso recriar.
drop function public.list_event_attendance(uuid);
drop function private.event_member_position(uuid, uuid);

create function private.event_member_position(p_event_id uuid, p_profile_id uuid)
returns table (
  plays_as public.plays_as,
  stars smallint,
  is_super_star boolean,
  primary_position public.position,
  secondary_position public.position,
  primary_position_detail public.position_detail,
  secondary_position_detail public.position_detail,
  -- nulas até o Sorteio ser confirmado
  today_position public.position,
  today_layer text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.plays_as,
    case when r.is_sorted then tp.stars_snapshot else m.stars end,
    case when r.is_sorted then coalesce(tp.is_super_star_snapshot, false) else m.is_super_star end,
    case when r.is_sorted then tp.primary_position_snapshot else m.primary_position end,
    case when r.is_sorted then tp.secondary_position_snapshot else m.secondary_position end,
    case when r.is_sorted then tp.primary_position_detail_snapshot else m.primary_position_detail end,
    case when r.is_sorted then tp.secondary_position_detail_snapshot else m.secondary_position_detail end,
    tp.today_position,
    private.position_layer(tp.today_position, tp.today_position_detail, e.outfield_per_team)
  from public.event e
  join public.member m on m.racha_id = e.racha_id and m.profile_id = p_profile_id
  cross join lateral (
    select private.event_member_plays_as(e.id, m.profile_id) as plays_as,
      private.event_sort_confirmed(e.id) as is_sorted
  ) r
  left join lateral (
    select x.*
    from public.event_sort_team_player x
    where x.event_id = e.id and x.person_id = m.profile_id
    order by x.entered_at desc, x.left_at desc nulls first
    limit 1
  ) tp on r.is_sorted and r.plays_as = 'OUTFIELD'
  where e.id = p_event_id;
$$;

create function public.list_event_attendance(p_event_id uuid)
returns table (
  kind text,
  profile_id uuid,
  guest_id uuid,
  status public.attendance_status,
  queue_position integer,
  display_name text,
  did_attend boolean,
  is_paid_effective boolean,
  is_monthly_pass boolean,
  cash_paid_amount integer,
  credit_applied_amount integer,
  plays_as public.plays_as,
  stars smallint,
  is_super_star boolean,
  avatar_path text,
  primary_position public.position,
  secondary_position public.position,
  role public.member_role,
  credit_balance integer,
  present_payer_count integer,
  payer_target integer,
  event_status public.event_status,
  my_credit_balance integer,
  sort_confirmed boolean,
  primary_layer text,
  paid_via_receipt boolean,
  open_receipt_status text,
  open_receipt_sent_at timestamptz,
  receipt_id uuid,
  receipt_payer_name text,
  is_payment_exempt boolean,
  arrived_at timestamptz,
  today_position public.position,
  today_layer text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.event%rowtype;
  v_role public.member_role;
  v_year_month text;
  v_uid uuid := (select auth.uid());
  v_present integer;
  v_my_credit integer;
  v_sorted boolean;
begin
  select * into v_event from public.event e where e.id = p_event_id;
  if not found then
    raise exception 'not_allowed';
  end if;

  if public.my_racha_role(v_event.racha_id) is null then
    raise exception 'not_member';
  end if;

  v_role := public.my_racha_role(v_event.racha_id);
  v_year_month := private.event_civil_year_month(v_event.starts_on, v_event.starts_at);
  v_present := private.count_present_payers(p_event_id);
  v_my_credit := private.credit_balance(v_event.racha_id, v_uid);
  v_sorted := private.event_sort_confirmed(p_event_id);

  return query
    select
      'member'::text,
      ea.profile_id,
      null::uuid,
      ea.status,
      case when ea.status = 'waitlisted'
        then private.my_waitlist_position(p_event_id, ea.profile_id)
        else null
      end,
      p.display_name,
      ea.did_attend,
      (
        private.member_has_event_monthly_pass(p_event_id, ea.profile_id)
        or coalesce(f.paid_marked_at is not null, false)
        or coalesce(f.monthly_coverage_month = v_year_month, false)
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false)
      ),
      private.member_has_event_monthly_pass(p_event_id, ea.profile_id),
      f.cash_paid_amount,
      f.credit_applied_amount,
      mp.plays_as,
      mp.stars,
      mp.is_super_star,
      p.avatar_path,
      mp.primary_position,
      mp.secondary_position,
      m.role,
      case
        when v_role in ('OWNER', 'ADMIN') then private.credit_balance(v_event.racha_id, ea.profile_id)
        when ea.profile_id = v_uid then v_my_credit
        else null
      end,
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(mp.primary_position, mp.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_member_payment_exempt(p_event_id, ea.profile_id),
      ea.arrived_at,
      mp.today_position,
      mp.today_layer
    from public.event_attendance ea
    join public.profile p on p.id = ea.profile_id
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id and m.is_active
    cross join lateral private.event_member_position(p_event_id, ea.profile_id) mp
    left join public.event_payment_fact f
      on f.event_id = p_event_id and f.profile_id = ea.profile_id
    left join lateral private.open_receipt(p_event_id, ea.profile_id) o on true
    left join public.payment_receipt rr on rr.id = coalesce(o.id, f.receipt_id)
    where ea.event_id = p_event_id
      and ea.status in ('confirmed', 'waitlisted', 'left')
    union all
    select
      'member'::text,
      ea.profile_id,
      null::uuid,
      ea.status,
      null::integer,
      p.display_name,
      ea.did_attend,
      coalesce(f.paid_marked_at is not null, false)
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false),
      false,
      f.cash_paid_amount,
      f.credit_applied_amount,
      mp.plays_as,
      mp.stars,
      mp.is_super_star,
      p.avatar_path,
      mp.primary_position,
      mp.secondary_position,
      m.role,
      case
        when v_role in ('OWNER', 'ADMIN') then private.credit_balance(v_event.racha_id, ea.profile_id)
        when ea.profile_id = v_uid then v_my_credit
        else null
      end,
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(mp.primary_position, mp.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_member_payment_exempt(p_event_id, ea.profile_id),
      ea.arrived_at,
      mp.today_position,
      mp.today_layer
    from public.event_attendance ea
    join public.profile p on p.id = ea.profile_id
    join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = ea.profile_id
    cross join lateral private.event_member_position(p_event_id, ea.profile_id) mp
    left join public.event_payment_fact f
      on f.event_id = p_event_id and f.profile_id = ea.profile_id
    left join lateral private.open_receipt(p_event_id, ea.profile_id) o on true
    left join public.payment_receipt rr on rr.id = coalesce(o.id, f.receipt_id)
    where ea.event_id = p_event_id
      and ea.status = 'cancelled'
      and coalesce(v_role in ('OWNER', 'ADMIN'), false)
    union all
    -- fatos sem attendance (saída/expulsão), só admin
    select
      'member'::text,
      f.profile_id,
      null::uuid,
      null::public.attendance_status,
      null::integer,
      p.display_name,
      f.did_attend,
      (
        f.paid_marked_at is not null
        or coalesce(f.cash_paid_amount + f.credit_applied_amount > 0, false)
        or f.monthly_coverage_month is not null
      ),
      coalesce(f.monthly_coverage_month = v_year_month, false),
      f.cash_paid_amount,
      f.credit_applied_amount,
      coalesce(mp.plays_as, 'OUTFIELD'::public.plays_as),
      mp.stars,
      coalesce(mp.is_super_star, false),
      p.avatar_path,
      mp.primary_position,
      mp.secondary_position,
      m.role,
      private.credit_balance(v_event.racha_id, f.profile_id),
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(mp.primary_position, mp.primary_position_detail, v_event.outfield_per_team),
      f.receipt_id is not null,
      o.status,
      o.created_at,
      case when v_role = 'OWNER' then rr.id end,
      case when v_role = 'OWNER' then rr.extraction ->> 'payer_name' end,
      private.is_member_payment_exempt(p_event_id, f.profile_id),
      null::timestamptz,
      mp.today_position,
      mp.today_layer
    from public.event_payment_fact f
    join public.profile p on p.id = f.profile_id
    left join public.member m
      on m.racha_id = v_event.racha_id and m.profile_id = f.profile_id
    left join lateral private.event_member_position(p_event_id, f.profile_id) mp on true
    left join lateral private.open_receipt(p_event_id, f.profile_id) o on true
    left join public.payment_receipt rr on rr.id = coalesce(o.id, f.receipt_id)
    where f.event_id = p_event_id
      and coalesce(v_role in ('OWNER', 'ADMIN'), false)
      and not exists (
        select 1 from public.event_attendance ea
        where ea.event_id = p_event_id and ea.profile_id = f.profile_id
      )
    union all
    select
      'guest'::text,
      null::uuid,
      g.id,
      case when g.left_at is null then 'confirmed' else 'left' end::public.attendance_status,
      null::integer,
      g.display_name,
      g.did_attend,
      g.is_paid,
      false,
      case when g.is_paid then v_event.price else null end,
      null::integer,
      g.plays_as,
      g.stars,
      g.is_super_star,
      null::text,
      g.primary_position,
      g.secondary_position,
      null::public.member_role,
      null::integer,
      v_present,
      v_event.payer_target,
      v_event.status,
      v_my_credit,
      v_sorted,
      private.position_layer(g.primary_position, g.primary_position_detail, v_event.outfield_per_team),
      false,
      null::text,
      null::timestamptz,
      null::uuid,
      null::text,
      private.is_payment_exempt(v_event, g.plays_as),
      g.arrived_at,
      tp.today_position,
      private.position_layer(tp.today_position, tp.today_position_detail, v_event.outfield_per_team)
    from public.event_guest g
    left join lateral (
      select x.today_position, x.today_position_detail
      from public.event_sort_team_player x
      where x.event_id = p_event_id and x.person_id = g.id
      order by x.entered_at desc, x.left_at desc nulls first
      limit 1
    ) tp on v_sorted
    where g.event_id = p_event_id
    order by 1, 4 nulls last, 5 nulls last, 6;
end $$;

create or replace function private.event_match_json(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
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
           'primary_position', coalesce(p.today_position, p.primary_position_snapshot)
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

revoke execute on function private.event_sort_teams_json(uuid) from public, anon, authenticated;
revoke execute on function private.event_sort_proposal_json(uuid) from public, anon, authenticated;
revoke execute on function private.event_member_position(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.event_match_json(uuid) from public, anon, authenticated;
revoke execute on function public.list_event_attendance(uuid) from public, anon;
grant execute on function public.list_event_attendance(uuid) to authenticated;

-- Os rascunhos abertos não guardam a posição usada e mostrariam falta falsa: ficam desatualizados.
update public.event_sort set signature = '' where status = 'draft';
