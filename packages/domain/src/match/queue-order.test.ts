import { describe, expect, test } from "bun:test";
import type { TGameMode } from "../racha/rules";
import { moveTeam, queueStreakLoss } from "./queue-order";
import type { TMatchTeamQueueEntry } from "./types";

describe("moveTeam", () => {
  const order = ["1", "2", "3", "4"];

  test("(1) sobe, desce e chega às duas pontas", () => {
    expect(moveTeam(order, 3, 0)).toEqual(["4", "1", "2", "3"]);
    expect(moveTeam(order, 0, 3)).toEqual(["2", "3", "4", "1"]);
    expect(moveTeam(order, 1, 2)).toEqual(["1", "3", "2", "4"]);
  });

  test("(1) fora da lista ou no mesmo lugar não muda nada", () => {
    for (const [from, to] of [
      [0, -1],
      [3, 4],
      [-1, 0],
      [4, 0],
      [2, 2],
    ] as const) {
      expect(moveTeam(order, from, to)).toEqual(order);
    }
  });

  test("não altera a lista recebida", () => {
    moveTeam(order, 0, 3);
    expect(order).toEqual(["1", "2", "3", "4"]);
  });
});

describe("queueStreakLoss", () => {
  const team = (number: number, winStreak = 0): TMatchTeamQueueEntry => ({
    teamId: String(number),
    teamNumber: number,
    queueOrder: number,
    winStreak,
    isComplete: true,
  });
  const teams = [team(1, 1), team(2), team(3), team(4)];

  test("(8) Time com vitórias que sai do confronto perde a sequência", () => {
    expect(queueStreakLoss(teams, ["4", "2", "1", "3"], "MAX_WINS")).toEqual({
      teamNumber: 1,
      wins: 1,
    });
  });

  test("(8) tirar e devolver antes de salvar não perde", () => {
    expect(queueStreakLoss(teams, ["1", "2", "3", "4"], "MAX_WINS")).toBeNull();
  });

  test("(9) trocar o 1º com o 2º não perde", () => {
    expect(queueStreakLoss(teams, ["2", "1", "3", "4"], "MAX_WINS")).toBeNull();
  });

  test("(8) quem sai sem vitórias não perde nada", () => {
    expect(queueStreakLoss(teams, ["1", "4", "3", "2"], "MAX_WINS")).toBeNull();
  });

  for (const mode of ["WINNER_STAYS", "ROTATION", null] as (TGameMode | null)[])
    test(`(8) ${mode ?? "banco sem o campo"} não avisa`, () => {
      expect(queueStreakLoss(teams, ["4", "2", "1", "3"], mode)).toBeNull();
    });
});
