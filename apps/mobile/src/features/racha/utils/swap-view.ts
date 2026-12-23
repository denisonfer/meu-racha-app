import type {
  TLastBolinhas,
  TLastSwap,
  TSortGoalkeeperQueueEntry,
  TSortTeam,
} from "@meu-racha/domain";
import { sortGoalkeeperEntries, sortPersonId } from "./sort-view";

/** Quem pode ser trocado, com o lugar em que a tela o viu. */
export type TSwapPick = {
  id: string;
  role: "line" | "goalkeeper";
  name: string;
  profileId: string | null;
  // null: goleiro na fila do gol
  teamNumber: number | null;
  teamId: string | null;
  queueOrder: number | null;
  stars: number;
};

export function swapCandidates(
  teams: TSortTeam[],
  queue: TSortGoalkeeperQueueEntry[]
): TSwapPick[] {
  const line = teams.flatMap((team) =>
    team.players.map((player) => ({
      id: sortPersonId(player),
      role: "line" as const,
      name: player.displayName,
      profileId: player.profileId,
      teamNumber: team.teamNumber,
      teamId: team.teamId,
      queueOrder: null,
      stars: player.stars,
    }))
  );
  const goalkeepers = sortGoalkeeperEntries(teams, queue).map((entry) => ({
    id: entry.id,
    role: "goalkeeper" as const,
    name: entry.person.displayName,
    profileId: entry.person.profileId,
    teamNumber: entry.teamNumber,
    teamId:
      teams.find((team) => team.teamNumber === entry.teamNumber)?.teamId ??
      null,
    queueOrder: entry.queueOrder,
    stars: 0,
  }));
  return [...line, ...goalkeepers];
}

const canSwap = (a: TSwapPick, b: TSwapPick) =>
  a.role === b.role &&
  (a.role === "goalkeeper" || a.teamNumber !== b.teamNumber);

/** Um toque: devolve os marcados. Dois marcados sempre formam uma troca possível. */
export function tapSwap(selected: TSwapPick[], tapped: TSwapPick): TSwapPick[] {
  if (selected.some((item) => item.id === tapped.id)) {
    return selected.filter((item) => item.id !== tapped.id);
  }
  const partner = selected.find((item) => canSwap(item, tapped));
  if (!partner) return [tapped];
  // com dois marcados, quem é do mesmo Time do tocado dá lugar a ele, sem mudar a ordem
  return selected[1] === partner ? [tapped, partner] : [partner, tapped];
}

/** Os outros jogadores de linha do Time de quem está marcado. */
export const isSwapDimmed = (selected: TSwapPick[], person: TSwapPick) =>
  person.role === "line" &&
  selected.every((item) => item.id !== person.id) &&
  selected.some(
    (item) => item.role === "line" && item.teamNumber === person.teamNumber
  );

/** Primeiro marcado que saiu do lugar em que a tela o viu; null quando a escolha ainda vale. */
export const movedSwapPick = (
  selected: TSwapPick[],
  current: TSwapPick[]
): TSwapPick | null =>
  selected.find(
    (item) =>
      !current.some(
        (now) =>
          now.id === item.id &&
          now.role === item.role &&
          now.teamNumber === item.teamNumber &&
          now.queueOrder === item.queueOrder
      )
  ) ?? null;

/** Estrelas dos dois Times antes e depois; goleiro não entra na soma. */
export function swapStarSums(a: TSwapPick, b: TSwapPick, teams: TSortTeam[]) {
  if (a.role !== "line" || b.role !== "line") return null;
  const sum = (leaving: TSwapPick, entering: TSwapPick) => {
    const before =
      teams.find((team) => team.teamNumber === leaving.teamNumber)?.starSum ??
      0;
    return {
      teamNumber: leaving.teamNumber ?? 0,
      before,
      after: before - leaving.stars + entering.stars,
    };
  };
  return [sum(a, b), sum(b, a)];
}

/**
 * Quem o banco vai avisar: ganhou um Time novo, tem conta e não é quem troca.
 * No rodízio (menos goleiros que Times na fila) a troca de goleiros não avisa,
 * mesmo que alguém já tenha Time entre Partidas: espelha private.event_match_per_team.
 */
export function swapNotifiedNames(
  a: TSwapPick,
  b: TSwapPick,
  teams: TSortTeam[],
  queue: TSortGoalkeeperQueueEntry[],
  viewerId: string | null
): string[] {
  const goalkeeperCount =
    teams.filter((team) => team.goalkeeper).length + queue.length;
  const activeTeams = teams.filter((team) => team.isActive).length;
  if (a.role === "goalkeeper" && goalkeeperCount < activeTeams) return [];
  return [
    { person: a, place: b },
    { person: b, place: a },
  ]
    .filter(
      ({ person, place }) =>
        place.teamNumber !== null &&
        place.teamNumber !== person.teamNumber &&
        person.profileId !== null &&
        person.profileId !== viewerId
    )
    .map(({ person }) => person.name);
}

export type TLatestChange =
  | { kind: "swap"; change: TLastSwap }
  | { kind: "bolinhas"; change: TLastBolinhas };

/**
 * A mudança que a nota mostra. As datas se comparam como texto: vêm do mesmo
 * banco, no mesmo fuso, e podem diferir em 1 microssegundo, que Date não lê.
 */
export function latestChange(
  swap: TLastSwap | null,
  bolinhas: TLastBolinhas | null
): TLatestChange | null {
  if (bolinhas && (!swap || bolinhas.createdAt > swap.createdAt)) {
    return { kind: "bolinhas", change: bolinhas };
  }
  return swap ? { kind: "swap", change: swap } : null;
}
