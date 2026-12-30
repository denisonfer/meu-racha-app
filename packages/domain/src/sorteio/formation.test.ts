import { describe, expect, test } from "bun:test";
import type { TPosition } from "../profile";
import type { TPositionLayer } from "../racha/position-detail";
import {
  allowedPositions,
  FORMATIONS,
  positionGaps,
  replacementCandidates,
  suggestTodayPositions,
} from "./formation";
import type { TSortPlayer, TSortTeam, TSortTodayChoice } from "./types";

type TFixture = {
  id: string;
  layer: TPositionLayer;
  secondary?: TPositionLayer;
  /** Camada que o Sorteio usou no lugar da principal. */
  used?: TPositionLayer;
};

const ZONES: Partial<Record<TPositionLayer, TPosition>> = {
  DEFENDER: "DEFENDER",
  CENTER_BACK: "DEFENDER",
  LEFT_BACK: "DEFENDER",
  RIGHT_BACK: "DEFENDER",
  MIDFIELDER: "MIDFIELDER",
  DEFENSIVE_MID: "MIDFIELDER",
  ATTACKING_MID: "MIDFIELDER",
  FORWARD: "FORWARD",
  ANY: "ANY",
};
const zone = (layer?: TPositionLayer) => (layer && ZONES[layer]) ?? null;

const player = ({ id, layer, secondary, used }: TFixture): TSortPlayer => ({
  kind: "member",
  profileId: id,
  guestId: null,
  displayName: id,
  photoUrl: null,
  stars: 3,
  isSuperStar: false,
  primaryPosition: zone(layer),
  secondaryPosition: zone(secondary),
  primaryLayer: layer,
  secondaryLayer: secondary ?? null,
  todayPosition: zone(used),
  todayLayer: used ?? null,
  enteredAt: "2026-12-29T20:00:00+00:00",
});

const team = (
  teamNumber: number,
  people: TFixture[],
  isComplete = true
): TSortTeam => ({
  teamId: `t${teamNumber}`,
  teamNumber,
  queueOrder: teamNumber,
  isActive: true,
  playerCount: people.length,
  isComplete,
  starSum: 0,
  superCount: 0,
  players: people.map(player),
  goalkeeper: null,
});

/** Divide a gente em Times do tamanho pedido; o que sobra é o incompleto. */
const teamsOf = (size: number, people: TFixture[]) =>
  Array.from({ length: Math.ceil(people.length / size) }, (_, index) => {
    const slice = people.slice(index * size, (index + 1) * size);
    return team(index + 1, slice, slice.length === size);
  });

const many = (
  prefix: string,
  count: number,
  layer: TPositionLayer,
  secondary?: TPositionLayer
): TFixture[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index + 1}`,
    layer,
    secondary,
  }));

const choice = (personId: string, layer: TPositionLayer): TSortTodayChoice => ({
  personId,
  position: zone(layer) ?? "DEFENDER",
  layer,
  isPrimary: false,
});

const NO_ARRIVALS = new Map<string, string | null>();
/** Chegada na ordem da lista: o último é o último a chegar. */
const arrivals = (...ids: string[]) =>
  new Map(
    ids.map((id, index) => [
      id,
      `2026-12-29T20:${String(index).padStart(2, "0")}:00+00:00`,
    ])
  );
const ids = (people: TSortPlayer[]) => people.map((p) => p.profileId);

test("cada formação soma o tamanho do Time", () => {
  expect(Object.keys(FORMATIONS).map(Number)).toEqual([
    3, 4, 5, 6, 7, 8, 9, 10,
  ]);
  for (const [size, formation] of Object.entries(FORMATIONS)) {
    const total = formation.reduce((sum, item) => sum + item.count, 0);
    expect(total).toBe(Number(size));
  }
});

// 16: 6 da defesa (dois com ataque como secundária), 4 do meio e nenhum do ataque
const CRITERION_16 = teamsOf(5, [
  ...many("d", 4, "DEFENDER"),
  ...many("da", 2, "DEFENDER", "FORWARD"),
  ...many("m", 4, "MIDFIELDER"),
]);

describe("positionGaps", () => {
  test("16: sobra 2 na defesa e falta 2 no ataque", () => {
    expect(positionGaps(CRITERION_16, 5, [])).toEqual({
      surplus: [{ layer: "DEFENDER", count: 2 }],
      missing: [{ layer: "FORWARD", count: 2 }],
    });
  });

  test("17: quem joga em Todas cobre a falta", () => {
    const teams = teamsOf(5, [
      ...many("d", 4, "DEFENDER"),
      ...many("m", 4, "MIDFIELDER"),
      ...many("f", 1, "FORWARD"),
      ...many("t", 1, "ANY"),
    ]);
    expect(positionGaps(teams, 5, [])).toEqual({ surplus: [], missing: [] });
  });

  test("17: Todas cobre antes a falta sem candidato", () => {
    // faltam 1 do meio (há candidato) e 1 do ataque (não há), com 1 de Todas
    const teams = teamsOf(5, [
      ...many("d", 4, "DEFENDER"),
      ...many("dm", 1, "DEFENDER", "MIDFIELDER"),
      ...many("m", 3, "MIDFIELDER"),
      ...many("f", 1, "FORWARD"),
      ...many("t", 1, "ANY"),
    ]);
    expect(positionGaps(teams, 5, [])).toEqual({
      surplus: [{ layer: "DEFENDER", count: 1 }],
      missing: [{ layer: "MIDFIELDER", count: 1 }],
    });
    // com posição de hoje ela deixa de ser candidata, e o empate segue a tabela
    expect(positionGaps(teams, 5, [choice("dm1", "DEFENDER")]).missing).toEqual(
      [{ layer: "FORWARD", count: 1 }]
    );
  });

  test("17: o candidato conta só até o tamanho da sobra", () => {
    // sobram 1 zagueiro e 1 lateral; os dois zagueiros que servem são de meia,
    // mas só um pode sair: Todas cobre a segunda falta de meia, não a de volante
    const teams = teamsOf(8, [
      ...many("z", 3, "CENTER_BACK"),
      ...many("za", 2, "CENTER_BACK", "ATTACKING_MID"),
      ...many("e", 2, "LEFT_BACK"),
      ...many("r", 2, "RIGHT_BACK"),
      ...many("rv", 1, "RIGHT_BACK", "DEFENSIVE_MID"),
      ...many("v", 1, "DEFENSIVE_MID"),
      ...many("a", 2, "ATTACKING_MID"),
      ...many("f", 2, "FORWARD"),
      ...many("t", 1, "ANY"),
    ]);
    expect(positionGaps(teams, 8, []).missing).toEqual([
      { layer: "DEFENSIVE_MID", count: 1 },
      { layer: "ATTACKING_MID", count: 1 },
    ]);
  });

  test("18: o Time incompleto não conta", () => {
    const complete = [
      ...many("d", 4, "DEFENDER"),
      ...many("m", 4, "MIDFIELDER"),
      ...many("f", 2, "FORWARD"),
    ];
    const teams = teamsOf(5, [...complete, ...many("x", 3, "DEFENDER")]);
    expect(positionGaps(teams, 5, [])).toEqual({ surplus: [], missing: [] });
  });

  test("19: Times menores não têm sobra nem falta", () => {
    const teams = [
      team(1, many("a", 4, "DEFENDER"), false),
      team(2, many("b", 4, "DEFENDER"), false),
    ];
    expect(positionGaps(teams, 5, [])).toEqual({ surplus: [], missing: [] });
  });

  test("um Time completo só não gera conta", () => {
    const teams = teamsOf(5, many("d", 7, "DEFENDER"));
    expect(positionGaps(teams, 5, [])).toEqual({ surplus: [], missing: [] });
  });

  test("33: vale a posição que o Sorteio usou", () => {
    const teams = teamsOf(5, [
      ...many("d", 4, "DEFENDER"),
      ...many("m", 4, "MIDFIELDER"),
      { id: "f1", layer: "FORWARD" },
      {
        id: "f2",
        layer: "FORWARD",
        secondary: "MIDFIELDER",
        used: "MIDFIELDER",
      },
    ]);
    const gaps = positionGaps(teams, 5, []);
    expect(gaps).toEqual({
      surplus: [{ layer: "MIDFIELDER", count: 1 }],
      missing: [{ layer: "FORWARD", count: 1 }],
    });
    // devolver essa pessoa à principal
    expect(suggestTodayPositions(teams, gaps, NO_ARRIVALS, [])).toEqual([
      { layer: "FORWARD", personId: "f2" },
    ]);
  });
});

describe("suggestTodayPositions", () => {
  test("16 e 22: uma linha por vaga, com pessoas diferentes", () => {
    const gaps = positionGaps(CRITERION_16, 5, []);
    expect(
      suggestTodayPositions(CRITERION_16, gaps, arrivals("da1", "da2"), [])
    ).toEqual([
      { layer: "FORWARD", personId: "da2" },
      { layer: "FORWARD", personId: "da1" },
    ]);
  });

  test("21: ninguém com a posição que falta deixa a linha sem nome", () => {
    const teams = teamsOf(5, [
      ...many("d", 5, "DEFENDER"),
      ...many("m", 4, "MIDFIELDER"),
      ...many("f", 1, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 5, []);
    expect(suggestTodayPositions(teams, gaps, NO_ARRIVALS, [])).toEqual([
      { layer: "FORWARD", personId: null },
    ]);
  });

  test("38: quem já tem posição de hoje não é sugerido", () => {
    const gaps = positionGaps(CRITERION_16, 5, []);
    const rows = suggestTodayPositions(CRITERION_16, gaps, NO_ARRIVALS, [
      choice("da1", "DEFENDER"),
    ]);
    expect(rows).toEqual([
      { layer: "FORWARD", personId: "da2" },
      { layer: "FORWARD", personId: null },
    ]);
  });

  test("41: uma falta com pessoa e outra sem, na ordem da tabela", () => {
    const teams = teamsOf(5, [
      ...many("d", 5, "DEFENDER"),
      ...many("df", 1, "DEFENDER", "FORWARD"),
      ...many("m", 3, "MIDFIELDER"),
      ...many("f", 1, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 5, []);
    expect(suggestTodayPositions(teams, gaps, NO_ARRIVALS, [])).toEqual([
      { layer: "MIDFIELDER", personId: null },
      { layer: "FORWARD", personId: "df1" },
    ]);
  });

  // 43: 4 zagueiros, 2 LE, 4 LD (dois com volante), nenhum volante, 4 meias, 2 atacantes
  test("43: 8 na linha, os dois laterais direitos viram volantes", () => {
    const teams = teamsOf(8, [
      ...many("z", 4, "CENTER_BACK"),
      ...many("e", 2, "LEFT_BACK"),
      ...many("r", 2, "RIGHT_BACK"),
      ...many("rv", 2, "RIGHT_BACK", "DEFENSIVE_MID"),
      ...many("a", 4, "ATTACKING_MID"),
      ...many("f", 2, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 8, []);
    expect(gaps).toEqual({
      surplus: [{ layer: "RIGHT_BACK", count: 2 }],
      missing: [{ layer: "DEFENSIVE_MID", count: 2 }],
    });
    const rows = suggestTodayPositions(teams, gaps, NO_ARRIVALS, []);
    expect(rows.map((row) => row.personId)).toEqual(["rv1", "rv2"]);
  });

  test("44: o último a chegar; sem hora vem depois e o empate vai por nome", () => {
    const teams = teamsOf(5, [
      ...many("d", 2, "DEFENDER"),
      ...["Caio", "Ana", "Bia"].map((id) => ({
        id,
        layer: "DEFENDER" as const,
        secondary: "FORWARD" as const,
      })),
      ...many("m", 4, "MIDFIELDER"),
      ...many("f", 1, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 5, []);
    const first = (order: ReadonlyMap<string, string | null>) =>
      suggestTodayPositions(teams, gaps, order, [])[0]?.personId;
    expect(first(arrivals("Caio", "Bia", "Ana"))).toBe("Ana");
    expect(first(arrivals("Caio", "Bia"))).toBe("Bia");
    expect(first(NO_ARRIVALS)).toBe("Ana");
    const same = "2026-12-29T20:00:00+00:00";
    expect(
      first(
        new Map([
          ["Caio", same],
          ["Bia", same],
        ])
      )
    ).toBe("Bia");
    // a fração de segundo decide
    expect(
      first(
        new Map([
          ["Caio", "2026-12-29T20:00:00.000002+00:00"],
          ["Bia", same],
        ])
      )
    ).toBe("Caio");
  });

  test("a vaga com menos candidatos é resolvida antes", () => {
    // sobram 1 zagueiro e 1 lateral; só um zagueiro serve de atacante, e
    // volante pode sair de qualquer das duas camadas
    const teams = teamsOf(8, [
      ...many("z", 3, "CENTER_BACK"),
      { id: "zv", layer: "CENTER_BACK", secondary: "DEFENSIVE_MID" },
      { id: "zf", layer: "CENTER_BACK", secondary: "FORWARD" },
      ...many("e", 2, "LEFT_BACK"),
      ...many("r", 2, "RIGHT_BACK"),
      { id: "rv", layer: "RIGHT_BACK", secondary: "DEFENSIVE_MID" },
      ...many("v", 1, "DEFENSIVE_MID"),
      ...many("a", 4, "ATTACKING_MID"),
      ...many("f", 1, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 8, []);
    expect(
      suggestTodayPositions(teams, gaps, arrivals("rv", "zf", "zv"), [])
    ).toEqual([
      { layer: "DEFENSIVE_MID", personId: "rv" },
      { layer: "FORWARD", personId: "zf" },
    ]);
  });

  test("30 pessoas, 10 na linha: laterais com volante cobrem os volantes", () => {
    const teams = teamsOf(10, [
      ...many("z", 6, "CENTER_BACK"),
      ...many("e", 5, "LEFT_BACK", "DEFENSIVE_MID"),
      ...many("r", 5, "RIGHT_BACK", "DEFENSIVE_MID"),
      ...many("v", 2, "DEFENSIVE_MID"),
      ...many("a", 6, "ATTACKING_MID"),
      ...many("f", 6, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 10, []);
    expect(gaps).toEqual({
      surplus: [
        { layer: "LEFT_BACK", count: 2 },
        { layer: "RIGHT_BACK", count: 2 },
      ],
      missing: [{ layer: "DEFENSIVE_MID", count: 4 }],
    });
    // mesmo com todos os esquerdos chegando por último, só saem os 2 que sobram
    const rows = suggestTodayPositions(
      teams,
      gaps,
      arrivals("r1", "r2", "r3", "r4", "r5", "e1", "e2", "e3", "e4", "e5"),
      []
    );
    expect(rows.map((row) => row.personId)).toEqual(["e5", "e4", "r5", "r4"]);
  });
});

describe("replacementCandidates", () => {
  test("44: primeiro quem tem a posição, depois os demais que sobram", () => {
    const teams = teamsOf(5, [
      { id: "d1", layer: "DEFENDER" },
      { id: "d2", layer: "DEFENDER" },
      { id: "df1", layer: "DEFENDER", secondary: "FORWARD" },
      { id: "df2", layer: "DEFENDER", secondary: "FORWARD" },
      { id: "dm", layer: "DEFENDER", secondary: "MIDFIELDER" },
      ...many("m", 4, "MIDFIELDER"),
      ...many("f", 1, "FORWARD"),
    ]);
    const gaps = positionGaps(teams, 5, []);
    const order = arrivals("df2", "df1", "dm", "d1");
    const rows = suggestTodayPositions(teams, gaps, order, []);
    expect(rows[0]?.personId).toBe("df1");
    expect(ids(replacementCandidates(teams, gaps, 0, rows, order))).toEqual([
      "df1",
      "df2",
      "d1",
      "dm",
      "d2",
    ]);
  });

  test("quem está indicado numa linha sai das opções da outra", () => {
    const gaps = positionGaps(CRITERION_16, 5, []);
    const rows = [
      { layer: "FORWARD" as const, personId: "da1" },
      { layer: "FORWARD" as const, personId: null },
    ];
    expect(
      ids(replacementCandidates(CRITERION_16, gaps, 1, rows, NO_ARRIVALS))
    ).toEqual(["da2", "d1", "d2", "d3", "d4"]);
    expect(
      ids(replacementCandidates(CRITERION_16, gaps, 0, rows, NO_ARRIVALS))
    ).toEqual(["da1", "da2", "d1", "d2", "d3", "d4"]);
  });
});

test("posições que o Condutor pode escolher, por tamanho de Time", () => {
  expect(allowedPositions(7)).toEqual([
    { layer: "DEFENDER", position: "DEFENDER", detail: null },
    { layer: "MIDFIELDER", position: "MIDFIELDER", detail: null },
    { layer: "FORWARD", position: "FORWARD", detail: null },
  ]);
  expect(allowedPositions(8).map((item) => item.layer)).toEqual([
    "CENTER_BACK",
    "LEFT_BACK",
    "RIGHT_BACK",
    "DEFENSIVE_MID",
    "ATTACKING_MID",
    "FORWARD",
  ]);
  expect(allowedPositions(8)[3]).toEqual({
    layer: "DEFENSIVE_MID",
    position: "MIDFIELDER",
    detail: "DEFENSIVE_MID",
  });
  expect(allowedPositions(8)[5]?.detail).toBeNull();
});
