-- Onde joga e Posição saem do Perfil (ADR 0043): a Solicitação guarda a posição proposta e o
-- Membro, a vigente. Sem reserva para o app antigo, que deixa de cadastrar, criar Racha e pedir
-- entrada até atualizar (decisão do dono de 23/12/2026).

alter table public.join_request
  add column plays_as public.plays_as,
  add column primary_position public.position,
  add column secondary_position public.position;

-- Pedido que já existe leva a posição do Perfil e a subdivisão que ainda combina com ela.
update public.join_request jr set
  plays_as = p.plays_as,
  primary_position = p.primary_position,
  secondary_position = p.secondary_position,
  primary_position_detail = case
    when private.position_detail_fits(p.primary_position, jr.primary_position_detail) then jr.primary_position_detail end,
  secondary_position_detail = case
    when private.position_detail_fits(p.secondary_position, jr.secondary_position_detail) then jr.secondary_position_detail end
from public.profile p
where p.id = jr.profile_id;

-- A mesma forma de member. Escrita por extenso: o INSERT é do app, que não executa funções de private.
alter table public.join_request
  alter column plays_as set not null,
  add constraint join_request_position_matches_plays_as check (
    case plays_as
      when 'GOALKEEPER' then primary_position is null and secondary_position is null
      when 'OUTFIELD' then primary_position is not null and case
        when primary_position = 'ANY' then secondary_position is null
        else secondary_position is not null
          and secondary_position <> 'ANY' and secondary_position <> primary_position
      end
    end
  );

grant insert (plays_as, primary_position, secondary_position) on public.join_request to authenticated;

create or replace function private.join_request_position_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_per_team smallint;
begin
  if new.plays_as is null then
    raise exception 'position_required';
  end if;

  select r.outfield_per_team into v_per_team from public.racha r where r.id = new.racha_id;

  if v_per_team is null or v_per_team < 8 or new.plays_as <> 'OUTFIELD' then
    new.primary_position_detail := null;
    new.secondary_position_detail := null;
  end if;

  perform private.assert_position(
    v_per_team, new.plays_as, new.primary_position, new.secondary_position,
    new.primary_position_detail, new.secondary_position_detail
  );
  return new;
end $$;

drop function public.list_join_requests(uuid);

create function public.list_join_requests(p_racha_id uuid)
returns TABLE(id uuid, display_name text, avatar_path text, age integer, plays_as plays_as, primary_position "position", secondary_position "position", primary_position_detail position_detail, secondary_position_detail position_detail)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not coalesce(public.my_racha_role(p_racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;

  -- a idade sai daqui e só com o pedido pendente (4.2); a data nunca sai
  -- a data do Brasil, não a do servidor em UTC
  return query
    select jr.id, p.display_name, p.avatar_path,
      extract(year from pg_catalog.age((now() at time zone 'America/Sao_Paulo')::date, p.birth_date))::int,
      jr.plays_as, jr.primary_position, jr.secondary_position,
      jr.primary_position_detail, jr.secondary_position_detail
    from public.join_request jr
    join public.profile p on p.id = jr.profile_id
    where jr.racha_id = p_racha_id and jr.status = 'PENDING'
    order by jr.created_at;
end $$;

revoke execute on function public.list_join_requests(uuid) from public, anon;
grant execute on function public.list_join_requests(uuid) to authenticated;

drop function public.approve_join_request(uuid, smallint, boolean);

create function public.approve_join_request(p_request_id uuid, p_stars smallint, p_super_star boolean, p_primary_position_detail position_detail default null, p_secondary_position_detail position_detail default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.join_request%rowtype;
  v_per_team smallint;
  v_stars smallint;
  v_super_star boolean;
begin
  select * into v_request from public.join_request jr where jr.id = p_request_id;
  if not found then
    raise exception 'already_resolved';
  end if;

  -- Racha primeiro, pedido depois: a ordem de expel_member, que apaga o pedido sob a mesma trava
  select r.outfield_per_team into v_per_team
    from public.racha r where r.id = v_request.racha_id for update;

  -- for update: dois admins no mesmo pedido, o segundo espera e vê já resolvido
  select * into v_request from public.join_request jr
    where jr.id = p_request_id for update;
  if not found then
    raise exception 'already_resolved';
  end if;
  if not coalesce(public.my_racha_role(v_request.racha_id) in ('OWNER', 'ADMIN'), false) then
    raise exception 'not_allowed';
  end if;
  if v_request.status <> 'PENDING' then
    raise exception 'already_resolved';
  end if;

  -- quem aprova só completa a subdivisão que falta: pedido antigo, ou Racha que cresceu depois dele
  v_request.primary_position_detail :=
    coalesce(v_request.primary_position_detail, p_primary_position_detail);
  v_request.secondary_position_detail :=
    coalesce(v_request.secondary_position_detail, p_secondary_position_detail);
  perform private.assert_position(
    v_per_team, v_request.plays_as, v_request.primary_position, v_request.secondary_position,
    v_request.primary_position_detail, v_request.secondary_position_detail
  );

  -- Goleiro entra sem Estrelas nem Super Estrela, seja o que for que veio (8.3)
  if v_request.plays_as = 'GOALKEEPER' then
    v_stars := null;
    v_super_star := false;
  else
    if p_stars is null or p_stars not between 1 and 5 then
      raise exception 'stars_required';
    end if;
    v_stars := p_stars;
    v_super_star := coalesce(p_super_star, false);
  end if;

  -- quem saiu e voltou já tem a linha (inativa) do par: reativa em vez de duplicar.
  -- o where trava a reativação em quem está inativo: sem ele, um pedido
  -- pendente "impossível" (Membro já ativo, ex.: dois aprovam em paralelo)
  -- rebaixaria/sobrescreveria as Estrelas de um Membro ativo.
  insert into public.member as m (
    racha_id, profile_id, role, plays_as, primary_position, secondary_position,
    stars, is_super_star, primary_position_detail, secondary_position_detail
  ) values (
    v_request.racha_id, v_request.profile_id, 'PLAYER', v_request.plays_as,
    v_request.primary_position, v_request.secondary_position, v_stars, v_super_star,
    v_request.primary_position_detail, v_request.secondary_position_detail
  )
  on conflict (racha_id, profile_id) do update set
    is_active = true,
    role = 'PLAYER',
    plays_as = excluded.plays_as,
    primary_position = excluded.primary_position,
    secondary_position = excluded.secondary_position,
    stars = excluded.stars,
    is_super_star = excluded.is_super_star,
    primary_position_detail = excluded.primary_position_detail,
    secondary_position_detail = excluded.secondary_position_detail,
    -- quem volta como goleiro guarda a nota que tinha na Linha
    last_outfield_stars = case when excluded.plays_as = 'GOALKEEPER'
      then coalesce(m.stars, m.last_outfield_stars) else m.last_outfield_stars end,
    last_outfield_super_star = case when excluded.plays_as = 'GOALKEEPER' and m.stars is not null
      then m.is_super_star else m.last_outfield_super_star end,
    joined_at = now()
  where not m.is_active;

  -- found reflete o insert/update do comando acima (confirmado com o
  -- postgres local): se o where bloqueou (Membro já ativo), nada mudou.
  if not found then
    raise exception 'already_resolved';
  end if;

  update public.join_request jr
    set status = 'APPROVED', reviewed_by = (select auth.uid()), reviewed_at = now()
    where jr.id = p_request_id;

  -- reaprovado depois de expulso: o aviso antigo não pode reaparecer na lista
  delete from public.racha_notice n
    where n.profile_id = v_request.profile_id
      and n.racha_id = v_request.racha_id
      and n.kind = 'REMOVED';

  perform private.notify(
    array[v_request.profile_id],
    'join_approved',
    v_request.racha_id,
    null,
    p_request_id,
    '{}'::jsonb
  );
end $$;

revoke execute on function public.approve_join_request(uuid, smallint, boolean, public.position_detail, public.position_detail) from public, anon;
grant execute on function public.approve_join_request(uuid, smallint, boolean, public.position_detail, public.position_detail) to authenticated;

drop function public.create_racha(text, smallint, public.game_mode, smallint, public.tie_rule, public.tie_return_order, boolean, text, smallint, smallint, public.yellow_card_mode, smallint, boolean);

create function public.create_racha(p_name text, p_outfield_per_team smallint, p_game_mode game_mode, p_max_consecutive_wins smallint, p_tie_rule tie_rule, p_tie_return_order tie_return_order, p_consider_position boolean, p_place text, p_match_duration_min smallint default NULL::smallint, p_min_age smallint default NULL::smallint, p_yellow_card_mode yellow_card_mode default 'timed'::yellow_card_mode, p_yellow_out_min smallint default 2, p_sort_by_arrival boolean default true, p_plays_as plays_as default null, p_primary_position "position" default null, p_secondary_position "position" default null, p_primary_position_detail position_detail default null, p_secondary_position_detail position_detail default null)
returns TABLE(id uuid, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select private.current_profile_id());
  v_asks_detail boolean := p_outfield_per_team >= 8 and p_plays_as = 'OUTFIELD';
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

  if p_plays_as is null then
    raise exception 'position_required';
  end if;
  -- em Racha de 3 a 7 a subdivisão não existe: se vier, é descartada como na Solicitação
  perform private.assert_position(
    p_outfield_per_team, p_plays_as, p_primary_position, p_secondary_position,
    case when v_asks_detail then p_primary_position_detail end,
    case when v_asks_detail then p_secondary_position_detail end
  );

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
    racha_id, profile_id, role, plays_as, primary_position, secondary_position, stars,
    primary_position_detail, secondary_position_detail
  ) values (
    v_racha_id, v_uid, 'OWNER', p_plays_as, p_primary_position, p_secondary_position,
    case when p_plays_as = 'OUTFIELD' then 3 end,
    case when v_asks_detail then p_primary_position_detail end,
    case when v_asks_detail then p_secondary_position_detail end
  );

  return query select v_racha_id, v_code;
end $$;

revoke execute on function public.create_racha(text, smallint, public.game_mode, smallint, public.tie_rule, public.tie_return_order, boolean, text, smallint, smallint, public.yellow_card_mode, smallint, boolean, public.plays_as, public.position, public.position, public.position_detail, public.position_detail) from public, anon;
grant execute on function public.create_racha(text, smallint, public.game_mode, smallint, public.tie_rule, public.tie_return_order, boolean, text, smallint, smallint, public.yellow_card_mode, smallint, boolean, public.plays_as, public.position, public.position, public.position_detail, public.position_detail) to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_birth_date date := (new.raw_user_meta_data ->> 'birth_date')::date;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  -- regra 14.2: sem aceite dos Termos, não há conta
  if coalesce((new.raw_user_meta_data ->> 'terms_accepted')::boolean, false) is not true then
    raise exception 'terms_not_accepted';
  end if;

  if v_birth_date > v_today - interval '16 years' then
    raise exception 'under_minimum_age';
  end if;

  if v_birth_date < v_today - interval '90 years' then
    raise exception 'implausible_birth_date';
  end if;

  insert into public.profile (
    id, display_name, birth_date, terms_accepted_at
  )
  values (
    new.id,
    new.raw_user_meta_data ->> 'display_name',
    v_birth_date,
    now()
  );

  return new;
end $$;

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
    anonymized_at = now()
  where id = v_uid;

  -- Sessões e identidades caem em cascata; o e-mail fica livre.
  delete from auth.users u where u.id = v_uid;
end $$;

-- Por último: nenhuma função acima lê mais a posição do Perfil.
alter table public.profile
  drop constraint position_matches_plays_as,
  drop column plays_as,
  drop column primary_position,
  drop column secondary_position;
