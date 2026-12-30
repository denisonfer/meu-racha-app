import type { TPosition } from "../profile";
import {
  asksPositionDetail,
  positionDetailOptions,
  type TPositionDetail,
  type TPositionLayer,
} from "../racha/position-detail";
import type { TSortPlayer, TSortTeam, TSortTodayChoice } from "./types";

export type TPositionCount = { layer: TPositionLayer; count: number };

export type TPositionGaps = {
  surplus: TPositionCount[];
  missing: TPositionCount[];
};

/** Uma vaga que falta e quem pode ocupá-la; null: o Condutor escolhe. */
export type TTodaySuggestion = {
  layer: TPositionLayer;
  personId: string | null;
};

/** Hora do "veio" por pessoa; quem não está no mapa conta como sem hora. */
export type TArrivalOrder = ReadonlyMap<string, string | null>;

export type TAllowedPosition = {
  layer: TPositionLayer;
  position: TPosition;
  detail: TPositionDetail | null;
};

const zones = (defense: number, midfield: number, attack: number) => [
  { layer: "DEFENDER" as const, count: defense },
  { layer: "MIDFIELDER" as const, count: midfield },
  { layer: "FORWARD" as const, count: attack },
];

const details = (
  defensiveMid: number,
  attackingMid: number,
  attack: number
) => [
  { layer: "CENTER_BACK" as const, count: 2 },
  { layer: "LEFT_BACK" as const, count: 1 },
  { layer: "RIGHT_BACK" as const, count: 1 },
  { layer: "DEFENSIVE_MID" as const, count: defensiveMid },
  { layer: "ATTACKING_MID" as const, count: attackingMid },
  { layer: "FORWARD" as const, count: attack },
];

/** Formação padrão por jogadores na linha, sem o goleiro; a ordem desempata as faltas. */
export const FORMATIONS: Readonly<Record<number, readonly TPositionCount[]>> = {
  3: zones(1, 1, 1),
  4: zones(2, 1, 1),
  5: zones(2, 2, 1),
  6: zones(2, 3, 1),
  7: zones(3, 3, 1),
  8: details(1, 2, 1),
  9: details(1, 2, 2),
  10: details(2, 2, 2),
};

const personIdOf = (player: TSortPlayer) =>
  player.profileId ?? player.guestId ?? "";

/** A posição com que o Sorteio contou a pessoa. */
export const usedLayer = (player: TSortPlayer): TPositionLayer | null =>
  player.todayLayer ?? player.primaryLayer;

const serves = (player: TSortPlayer, layer: TPositionLayer) =>
  player.primaryLayer === layer || player.secondaryLayer === layer;

const completePlayers = (teams: TSortTeam[]) =>
  teams.filter((team) => team.isComplete).flatMap((team) => team.players);

const countOf = (counts: TPositionCount[], layer: TPositionLayer | null) =>
  counts.find((item) => item.layer === layer)?.count ?? 0;

const compareNames = new Intl.Collator("pt-BR").compare;

// as horas vêm do mesmo banco, no mesmo fuso: o texto preserva os microssegundos
const byLastArrival =
  (arrivalOrder: TArrivalOrder) => (a: TSortPlayer, b: TSortPlayer) => {
    const arrivedA = arrivalOrder.get(personIdOf(a)) ?? "";
    const arrivedB = arrivalOrder.get(personIdOf(b)) ?? "";
    if (arrivedA !== arrivedB) return arrivedA > arrivedB ? -1 : 1;
    return compareNames(a.displayName, b.displayName);
  };

const suggestible = (teams: TSortTeam[], todayChoices: TSortTodayChoice[]) => {
  const chosen = new Set(todayChoices.map((choice) => choice.personId));
  return completePlayers(teams).filter(
    (player) => !chosen.has(personIdOf(player))
  );
};

/**
 * O que sobra e o que falta nos Times completos, já descontada a gente de Todas.
 * Só vale com rascunho válido e "Considerar Posição".
 */
export function positionGaps(
  teams: TSortTeam[],
  outfieldPerTeam: number,
  todayChoices: TSortTodayChoice[]
): TPositionGaps {
  const formation = FORMATIONS[outfieldPerTeam];
  const completeCount = teams.filter((team) => team.isComplete).length;
  if (!formation || completeCount < 2) return { surplus: [], missing: [] };

  const players = completePlayers(teams);
  const balance = formation.map(({ layer, count }) => ({
    layer,
    count:
      players.filter((player) => usedLayer(player) === layer).length -
      count * completeCount,
  }));
  const surplus = balance.filter((item) => item.count > 0);
  const missing = balance
    .filter((item) => item.count < 0)
    .map(({ layer, count }) => ({ layer, count: -count }));

  const people = suggestible(teams, todayChoices);
  // de cada posição que sobra só sai o tamanho da sobra
  const candidateCount = (layer: TPositionLayer) =>
    surplus.reduce(
      (total, item) =>
        total +
        Math.min(
          item.count,
          people.filter(
            (player) =>
              usedLayer(player) === item.layer && serves(player, layer)
          ).length
        ),
      0
    );

  const anyCount = players.filter(
    (player) => usedLayer(player) === "ANY"
  ).length;
  for (let covered = 0; covered < anyCount; covered += 1) {
    const open = missing.filter((item) => item.count > 0);
    const target =
      open.find((item) => item.count > candidateCount(item.layer)) ?? open[0];
    if (!target) break;
    target.count -= 1;
  }
  return { surplus, missing: missing.filter((item) => item.count > 0) };
}

/** Uma linha por vaga que falta, na ordem da tabela da formação. */
export function suggestTodayPositions(
  teams: TSortTeam[],
  gaps: TPositionGaps,
  arrivalOrder: TArrivalOrder,
  todayChoices: TSortTodayChoice[]
): TTodaySuggestion[] {
  const rows: TTodaySuggestion[] = gaps.missing.flatMap(({ layer, count }) =>
    Array.from({ length: count }, () => ({ layer, personId: null }))
  );
  const left = new Map(gaps.surplus.map((item) => [item.layer, item.count]));
  let people = suggestible(teams, todayChoices).sort(
    byLastArrival(arrivalOrder)
  );
  const candidatesFor = (layer: TPositionLayer) =>
    people.filter((player) => {
      const from = usedLayer(player);
      return (
        from !== null && (left.get(from) ?? 0) > 0 && serves(player, layer)
      );
    });

  const open = [...rows];
  while (open.length > 0) {
    const options = open.map((row) => candidatesFor(row.layer));
    const next = options.reduce(
      (best, list, index) =>
        list.length < (options[best]?.length ?? 0) ? index : best,
      0
    );
    const [row] = open.splice(next, 1);
    const person = options[next]?.[0];
    const from = person ? usedLayer(person) : null;
    if (!row || !person || !from) continue;
    row.personId = personIdOf(person);
    left.set(from, (left.get(from) ?? 0) - 1);
    people = people.filter((player) => player !== person);
  }
  return rows;
}

/** Quem pode ocupar a linha do cartão, inclusive quem já tem posição de hoje. */
export function replacementCandidates(
  teams: TSortTeam[],
  gaps: TPositionGaps,
  row: number,
  rows: TTodaySuggestion[],
  arrivalOrder: TArrivalOrder
): TSortPlayer[] {
  const layer = rows[row]?.layer;
  if (!layer) return [];
  // o banco recusa a mesma pessoa em duas linhas
  const taken = new Set(
    rows.filter((_, index) => index !== row).map((item) => item.personId)
  );
  const people = completePlayers(teams)
    .filter(
      (player) =>
        countOf(gaps.surplus, usedLayer(player)) > 0 &&
        !taken.has(personIdOf(player))
    )
    .sort(byLastArrival(arrivalOrder));
  return [
    ...people.filter((player) => serves(player, layer)),
    ...people.filter((player) => !serves(player, layer)),
  ];
}

/** As posições de hoje possíveis naquele tamanho de Time; "Todas" não é opção. */
export function allowedPositions(outfieldPerTeam: number): TAllowedPosition[] {
  const byDetail = asksPositionDetail(outfieldPerTeam);
  return (["DEFENDER", "MIDFIELDER", "FORWARD"] as const).flatMap(
    (position): TAllowedPosition[] => {
      const options = byDetail ? positionDetailOptions(position) : [];
      return options.length > 0
        ? options.map(({ value }) => ({
            layer: value,
            position,
            detail: value,
          }))
        : [{ layer: position, position, detail: null }];
    }
  );
}
