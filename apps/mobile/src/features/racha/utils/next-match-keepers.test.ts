import { describe, expect, test } from "bun:test";
import type { TMatchPerson } from "@meu-racha/domain";
import {
  nextMatchKeepers,
  pickNextKeeper,
  startKeeperIds,
} from "./next-match-keepers";

const g = (name: string): TMatchPerson => ({
  kind: "member",
  personId: name,
  profileId: name,
  guestId: null,
  displayName: name,
  photoUrl: null,
});

const next = (home: string | null, away: string | null) => ({
  home: { teamId: "t1", goalkeeper: home ? g(home) : null },
  away: { teamId: "t2", goalkeeper: away ? g(away) : null },
});

const shown = (
  match: ReturnType<typeof next>,
  queue: string[],
  pending: Record<string, string>
) => {
  const keepers = nextMatchKeepers(
    match,
    queue.map((name) => ({ person: g(name) })),
    pending
  );
  return [keepers.home?.displayName ?? null, keepers.away?.displayName ?? null];
};

// os mesmos casos de supabase/tests/goalkeeper_rotation.sql
describe("rodízio antes do Iniciar", () => {
  const match = next("G1", "G2");
  const queue = ["G1", "G2", "G3", "G4"];

  test("sem escolha, os previstos", () => {
    expect(shown(match, queue, {})).toEqual(["G1", "G2"]);
  });
  test("o previsto do outro lado: os dois trocam, nos dois sentidos", () => {
    expect(shown(match, queue, { t1: "G2" })).toEqual(["G2", "G1"]);
    expect(shown(match, queue, { t2: "G1" })).toEqual(["G2", "G1"]);
    expect(shown(match, ["G1", "G2"], { t1: "G2" })).toEqual(["G2", "G1"]);
  });
  test("quem só esperava não mexe no outro lado", () => {
    expect(shown(match, queue, { t1: "G3" })).toEqual(["G3", "G2"]);
    expect(shown(match, queue, { t2: "G3" })).toEqual(["G1", "G3"]);
  });
  test("com os dois lados escolhidos vale o escolhido", () => {
    expect(shown(match, queue, { t1: "G3", t2: "G4" })).toEqual(["G3", "G4"]);
    expect(shown(match, queue, { t1: "G2", t2: "G3" })).toEqual(["G2", "G3"]);
    expect(shown(match, queue, { t1: "G3", t2: "G1" })).toEqual(["G3", "G1"]);
    expect(shown(match, queue, { t1: "G2", t2: "G1" })).toEqual(["G2", "G1"]);
  });
  test("entre Partidas, quem segue no gol vai para o lado do escolhido", () => {
    // G5 já tem o Time 1 e por isso não está na fila
    expect(shown(next("G5", "G1"), ["G1", "G2"], { t1: "G1" })).toEqual([
      "G1",
      "G5",
    ]);
  });
  test("goleiro único deixa o outro gol vazio", () => {
    expect(shown(next("G1", null), ["G1"], { t2: "G1" })).toEqual([null, "G1"]);
  });
  test("escolhido que saiu da fila não muda a tela", () => {
    expect(shown(match, queue, { t1: "G9" })).toEqual(["G1", "G2"]);
  });
});

describe("pickNextKeeper", () => {
  const match = next("G1", "G2");
  const queue = ["G1", "G2", "G3"];

  test("desfazer: escolher de volta o previsto devolve os dois", () => {
    const swapped = pickNextKeeper({}, "t1", "G2");
    expect(shown(match, queue, swapped)).toEqual(["G2", "G1"]);
    const undone = pickNextKeeper(swapped, "t1", "G1");
    expect(shown(match, queue, undone)).toEqual(["G1", "G2"]);
  });
  test("o mesmo goleiro nos dois lados: vale o último toque", () => {
    const swapped = pickNextKeeper({}, "t1", "G2");
    const back = pickNextKeeper(swapped, "t2", "G2");
    expect(back).toEqual({ t2: "G2" });
    expect(shown(match, queue, back)).toEqual(["G1", "G2"]);
  });
});

describe("startKeeperIds", () => {
  const match = next("G1", "G2");
  const queue = ["G1", "G3", "G4"].map((name) => ({ person: g(name) }));
  const sent = (picks: Record<string, string>) =>
    startKeeperIds(match, queue, picks);

  test("escolha que ainda está na fila vai no Iniciar", () => {
    expect(sent({ t1: "G3", t2: "G4" })).toEqual({
      homeGoalkeeperId: "G3",
      awayGoalkeeperId: "G4",
    });
  });
  test("escolhido que foi embora não vai: fica o previsto", () => {
    expect(sent({ t1: "G2" })).toEqual({
      homeGoalkeeperId: null,
      awayGoalkeeperId: null,
    });
  });
  test("com os dois lados, só cai a escolha de quem saiu", () => {
    expect(sent({ t1: "G2", t2: "G3" })).toEqual({
      homeGoalkeeperId: null,
      awayGoalkeeperId: "G3",
    });
    expect(sent({ t1: "G3", t2: "G9" })).toEqual({
      homeGoalkeeperId: "G3",
      awayGoalkeeperId: null,
    });
    expect(sent({ t1: "G9", t2: "G2" })).toEqual({
      homeGoalkeeperId: null,
      awayGoalkeeperId: null,
    });
  });
});
