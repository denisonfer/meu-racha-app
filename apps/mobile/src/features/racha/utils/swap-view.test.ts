import { describe, expect, test } from "bun:test";
import type {
  TLastBolinhas,
  TLastSwap,
  TSortPlayer,
  TSortTeam,
} from "@meu-racha/domain";
import {
  isSwapDimmed,
  latestChange,
  movedSwapPick,
  swapCandidates,
  swapNotifiedNames,
  swapStarSums,
  tapSwap,
  type TSwapPick,
} from "./swap-view";

const person = (name: string, isGuest = false) => ({
  kind: isGuest ? ("guest" as const) : ("member" as const),
  profileId: isGuest ? null : name,
  guestId: isGuest ? name : null,
  displayName: name,
  photoUrl: null,
});

const player = (name: string, stars = 3, isGuest = false): TSortPlayer => ({
  ...person(name, isGuest),
  stars,
  isSuperStar: false,
  primaryPosition: null,
  secondaryPosition: null,
  primaryLayer: null,
  enteredAt: "2026-12-22T10:00:00Z",
});

const team = (
  teamNumber: number,
  players: TSortPlayer[],
  goalkeeper: string | null = null,
  isActive = true
): TSortTeam => ({
  teamId: `t${teamNumber}`,
  teamNumber,
  queueOrder: isActive ? teamNumber : null,
  isActive,
  playerCount: players.length,
  isComplete: true,
  starSum: players.reduce((sum, item) => sum + item.stars, 0),
  superCount: 0,
  players,
  goalkeeper: goalkeeper ? person(goalkeeper) : null,
});

const queueOf = (...names: string[]) =>
  names.map((name, index) => ({ ...person(name), queueOrder: index + 1 }));

const teams = [
  team(1, [player("Pedro", 5), player("Ana", 4)], "João"),
  team(2, [player("Lucas", 3), player("Zeca", 2, true)], "Caio"),
  team(3, [player("Rui", 1)]),
];
const queue = queueOf("Davi", "Edu");
const all = swapCandidates(teams, queue);
const pick = (name: string, from = all): TSwapPick => {
  const found = from.find((item) => item.name === name);
  if (!found) throw new Error(`sem ${name}`);
  return found;
};
const taps = (...names: string[]) =>
  names
    .reduce<TSwapPick[]>((selected, name) => tapSwap(selected, pick(name)), [])
    .map((item) => item.name);

describe("tapSwap", () => {
  test("dois de Times diferentes formam a troca, inclusive com Avulso", () => {
    expect(taps("Pedro", "Lucas")).toEqual(["Pedro", "Lucas"]);
    expect(taps("Zeca", "Rui")).toEqual(["Zeca", "Rui"]);
  });
  test("no marcado desmarca", () => {
    expect(taps("Pedro", "Pedro")).toEqual([]);
  });
  test("noutro do mesmo Time a marcação passa", () => {
    expect(taps("Pedro", "Ana")).toEqual(["Ana"]);
  });
  test("linha e goleiro nunca trocam: a marcação passa", () => {
    expect(taps("Pedro", "Caio")).toEqual(["Caio"]);
    expect(taps("Caio", "Pedro")).toEqual(["Pedro"]);
  });
  test("goleiros trocam entre Times, na fila e no caso misto", () => {
    expect(taps("João", "Caio")).toEqual(["João", "Caio"]);
    expect(taps("Davi", "Edu")).toEqual(["Davi", "Edu"]);
    expect(taps("João", "Davi")).toEqual(["João", "Davi"]);
  });
  test("com os dois marcados, o terceiro toque corrige a escolha", () => {
    expect(taps("Pedro", "Lucas", "Lucas")).toEqual(["Pedro"]);
    expect(taps("Pedro", "Lucas", "Pedro")).toEqual(["Lucas"]);
    expect(taps("Pedro", "Lucas", "Zeca")).toEqual(["Pedro", "Zeca"]);
    expect(taps("Pedro", "Lucas", "Ana")).toEqual(["Ana", "Lucas"]);
    expect(taps("Pedro", "Lucas", "Rui")).toEqual(["Pedro", "Rui"]);
    expect(taps("Pedro", "Lucas", "João")).toEqual(["João"]);
  });
});

test("esmaece só os outros de linha do mesmo Time", () => {
  const dimmed = (...names: string[]) =>
    all
      .filter((item) =>
        isSwapDimmed(
          names.map((name) => pick(name)),
          item
        )
      )
      .map((item) => item.name);
  expect(dimmed()).toEqual([]);
  expect(dimmed("Pedro")).toEqual(["Ana"]);
  expect(dimmed("Pedro", "Lucas")).toEqual(["Ana", "Zeca"]);
  expect(dimmed("João")).toEqual([]);
});

test("somas antes e depois, na ordem da escolha", () => {
  expect(swapStarSums(pick("Pedro"), pick("Lucas"), teams)).toEqual([
    { teamNumber: 1, before: 9, after: 7 },
    { teamNumber: 2, before: 5, after: 7 },
  ]);
  expect(swapStarSums(pick("João"), pick("Caio"), teams)).toBeNull();
});

describe("swapNotifiedNames", () => {
  const names = (
    a: string,
    b: string,
    viewerId: string | null = "Condutor",
    fromTeams = teams,
    fromQueue = queue
  ) => {
    const from = swapCandidates(fromTeams, fromQueue);
    return swapNotifiedNames(
      pick(a, from),
      pick(b, from),
      fromTeams,
      fromQueue,
      viewerId
    );
  };

  test("linha: quem tem conta, menos o Condutor", () => {
    expect(names("Pedro", "Lucas")).toEqual(["Pedro", "Lucas"]);
    expect(names("Pedro", "Zeca")).toEqual(["Pedro"]);
    expect(names("Pedro", "Lucas", "Pedro")).toEqual(["Lucas"]);
    expect(names("Pedro", "Zeca", "Pedro")).toEqual([]);
  });
  test("cada Time com o seu goleiro: os dois", () => {
    expect(names("João", "Caio")).toEqual(["João", "Caio"]);
  });
  test("misto: só quem sai da fila e ganha Time", () => {
    expect(names("João", "Davi")).toEqual(["Davi"]);
    expect(names("Davi", "João")).toEqual(["Davi"]);
    expect(names("Davi", "Edu")).toEqual([]);
  });
  test("rodízio não avisa, nem quem já tem Time entre Partidas", () => {
    const rotation = [...teams, team(4, [player("Ivo")])];
    // João e Caio nos Times, Davi na fila: 3 goleiros para 4 Times
    const short = queueOf("Davi");
    expect(names("João", "Caio", "Condutor", rotation, short)).toEqual([]);
    expect(names("João", "Davi", "Condutor", rotation, short)).toEqual([]);
    // linha segue avisando
    expect(names("Pedro", "Ivo", "Condutor", rotation, short)).toEqual([
      "Pedro",
      "Ivo",
    ]);
  });
  test("Time fora da fila de jogo não conta para o rodízio", () => {
    const withIdle = [...teams, team(4, [], null, false)];
    expect(
      names("João", "Davi", "Condutor", withIdle, queueOf("Davi"))
    ).toEqual(["Davi"]);
  });
});

describe("movedSwapPick", () => {
  test("ninguém mudou de lugar", () => {
    expect(movedSwapPick([pick("Pedro"), pick("Davi")], all)).toBeNull();
  });
  test("aponta quem mudou de Time, saiu ou andou na fila", () => {
    const now = swapCandidates(
      [
        team(1, [player("Pedro", 5), player("Lucas", 3)], "João"),
        team(2, [player("Zeca", 2, true)], "Davi"),
      ],
      queueOf("Edu")
    );
    const moved = (...names: string[]) =>
      movedSwapPick(
        names.map((name) => pick(name)),
        now
      )?.name;
    expect(moved("Pedro", "Lucas")).toBe("Lucas");
    expect(moved("Pedro", "Rui")).toBe("Rui");
    expect(moved("João", "Edu")).toBe("Edu");
  });
});

describe("latestChange", () => {
  const swap = (createdAt: string) => ({ createdAt }) as TLastSwap;
  const bolinhas = (createdAt: string) => ({ createdAt }) as TLastBolinhas;

  test("sem mudança e com uma só", () => {
    expect(latestChange(null, null)).toBeNull();
    expect(latestChange(swap("2026"), null)?.kind).toBe("swap");
    expect(latestChange(null, bolinhas("2026"))?.kind).toBe("bolinhas");
  });
  // o banco grava as Bolinhas 1 µs depois da troca; Date só enxerga ms
  test("1 microssegundo decide", () => {
    const at = (us: string) => `2026-12-22T20:00:00${us}+00:00`;
    expect(latestChange(swap(at("")), bolinhas(at(".000001")))?.kind).toBe(
      "bolinhas"
    );
    expect(latestChange(swap(at(".12")), bolinhas(at(".120001")))?.kind).toBe(
      "bolinhas"
    );
    expect(
      latestChange(swap(at(".120002")), bolinhas(at(".120001")))?.kind
    ).toBe("swap");
  });
});
