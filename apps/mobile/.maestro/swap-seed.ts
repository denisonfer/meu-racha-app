// Carga dos fluxos de troca manual (fatia 2b): um Racha novo com 13 jogadores de linha em
// Membros, 1 Avulso e 3 goleiros (4 Times de 4, 4, 4 e 2, com rodízio). O Sorteio é feito no
// banco para os fluxos saberem quem caiu em cada Time.
const NAMES = [
  "Alan",
  "Bruno",
  "Caio",
  "Davi",
  "Edu",
  "Fabio",
  "Gil",
  "Hugo",
  "Ivo",
  "Juca",
  "Kadu",
  "Leo",
];
const KEEPERS = ["Muralha", "Paredao", "Aranha"];
const GUEST = "Zito";

type TPerson = { id: string; name: string; team: number };

export function seedSwapRacha(ownerId: string, name: string, confirm: boolean) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from(
    { length: 6 },
    () => alphabet[Math.floor(Math.random() * alphabet.length)]
  ).join("");
  const people = [...NAMES, ...KEEPERS].map((displayName) => ({
    id: crypto.randomUUID(),
    displayName,
    plays: KEEPERS.includes(displayName) ? "GOALKEEPER" : "OUTFIELD",
  }));
  const users = people
    .map((p) => {
      const meta = JSON.stringify({
        display_name: p.displayName,
        birth_date: "1990-01-01",
        plays_as: p.plays,
        primary_position: p.plays === "OUTFIELD" ? "ANY" : null,
        terms_accepted: true,
      });
      return `('${p.id}'::uuid, '${meta}'::jsonb)`;
    })
    .join(",");

  psql(`
begin;
insert into auth.users (id, raw_user_meta_data) values ${users};
insert into public.racha (name, invite_code, place, spot_limit, outfield_per_team)
values ('${name}', '${code}', 'Quadra E2E', 20, 4);
insert into public.member (racha_id, profile_id, role, plays_as, primary_position, stars)
select r.id, p.id, (case when p.id = '${ownerId}' then 'OWNER' else 'PLAYER' end)::public.member_role,
  p.plays_as, case when p.plays_as = 'OUTFIELD' then 'ANY'::public.position end, case when p.plays_as = 'OUTFIELD' then 3 end
from public.racha r, public.profile p
where r.invite_code = '${code}' and p.id in (${[ownerId, ...people.map((p) => p.id)].map((id) => `'${id}'`).join(",")});
insert into public.event (
  racha_id, starts_on, starts_at, place, status, conductor_id, spot_limit, reminder_lead_hours,
  outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order,
  consider_position, match_duration_min, sort_by_arrival
)
select r.id, current_date + 3, time '19:00', r.place, 'upcoming', '${ownerId}', 20, 24,
  4, 'WINNER_STAYS', 2, 'BOTH_OUT', 'TEAM_ORDER', false, 10, false
from public.racha r where r.invite_code = '${code}';
insert into public.event_attendance (event_id, profile_id, status, did_attend)
select e.id, m.profile_id, 'confirmed', true
from public.event e join public.racha r on r.id = e.racha_id
join public.member m on m.racha_id = r.id where r.invite_code = '${code}';
insert into public.event_guest (event_id, display_name, plays_as, primary_position, stars, did_attend)
select e.id, '${GUEST}', 'OUTFIELD', 'ANY', 3, true
from public.event e join public.racha r on r.id = e.racha_id where r.invite_code = '${code}';
select set_config('request.jwt.claim.sub', '${ownerId}', true);
select public.prepare_event_sort(e.id)
from public.event e join public.racha r on r.id = e.racha_id where r.invite_code = '${code}';
commit;
`);

  const [rachaId, eventId] = psql(
    `select r.id, e.id from public.racha r join public.event e on e.racha_id = r.id where r.invite_code = '${code}'`
  ).split("|") as [string, string];

  const read = () =>
    JSON.parse(
      psql(`
select jsonb_build_object(
  'line', (select jsonb_agg(jsonb_build_object('id', p.person_id, 'name', coalesce(pr.display_name, g.display_name), 'team', t.team_number))
    from public.event_sort_team_player p
    join public.event_sort_team t on t.id = p.team_id
    left join public.profile pr on pr.id = p.profile_id
    left join public.event_guest g on g.id = p.guest_id
    where p.event_id = '${eventId}' and p.left_at is null),
  'queue', (select jsonb_agg(pr.display_name order by k.queue_order)
    from public.event_sort_goalkeeper k join public.profile pr on pr.id = k.profile_id
    where k.event_id = '${eventId}' and k.team_id is null))`)
    ) as { line: TPerson[]; queue: string[] };

  if (confirm) {
    const asOwner = `select set_config('request.jwt.claim.sub', '${ownerId}', true);`;
    // o Avulso vai pro Time 1 (troca de rascunho não conta depois de confirmar)
    const { line } = read();
    const guest = line.find((p) => p.name === GUEST)!;
    if (guest.team !== 1) {
      const out = line.find((p) => p.team === 1 && p.id !== ownerId)!;
      psql(`begin; ${asOwner}
select public.swap_event_sort_players('${eventId}', s.version, '${guest.id}', '${out.id}')
from public.event_sort s where s.event_id = '${eventId}'; commit;`);
    }
    psql(`begin; ${asOwner}
select public.confirm_event_sort('${eventId}', s.version)
from public.event_sort s where s.event_id = '${eventId}'; commit;`);
  }

  const { line, queue } = read();
  const team = (n: number) =>
    line.filter((p) => p.team === n && p.id !== ownerId && p.name !== GUEST);
  return {
    link: `meuracha://racha/${rachaId}/event/${eventId}/sort`,
    eventId,
    t1: team(1).map((p) => p.name),
    t2: team(2).map((p) => p.name),
    t3: team(3).map((p) => p.name),
    queue,
  };
}

function psql(sql: string): string {
  const run = Bun.spawnSync(
    [
      "docker",
      "exec",
      "-i",
      "supabase_db_meu-racha-app",
      "psql",
      "-qtA",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "-f",
      "-",
    ],
    { stdin: Buffer.from(sql) }
  );
  if (run.exitCode !== 0) {
    console.error("carga da troca manual falhou:", run.stderr.toString());
    process.exit(1);
  }
  return run.stdout.toString().trim().split("\n").at(-1) ?? "";
}
