import { describe, expect, test } from "bun:test";
import {
  emptyPosition,
  positionEdit,
  positionErrors,
  positionToSend,
  type TPositionValues,
} from "./position-schema";

const position = (patch: Partial<TPositionValues>): TPositionValues => ({
  ...emptyPosition(),
  ...patch,
});
const fields = (values: TPositionValues, asks = false) =>
  Object.keys(positionErrors(values, asks));

describe("positionErrors", () => {
  test("Gol não pede Posição (2)", () => {
    expect(fields(position({ playsAs: "GOALKEEPER" }), true)).toEqual([]);
  });

  test("Linha pede a principal; TODAS dispensa a secundária", () => {
    expect(fields(position({}))).toContain("primaryPosition");
    expect(fields(position({ primaryPosition: "ANY" }), true)).toEqual([]);
  });

  test("outra principal exige secundária diferente e que não seja TODAS", () => {
    for (const secondaryPosition of [null, "ANY", "DEFENDER"] as const)
      expect(
        fields(position({ primaryPosition: "DEFENDER", secondaryPosition }))
      ).toEqual(["secondaryPosition"]);
  });

  test("a subdivisão segue o tamanho do Racha (3, 15)", () => {
    const values = position({
      primaryPosition: "DEFENDER",
      secondaryPosition: "FORWARD",
    });
    expect(fields(values, false)).toEqual([]);
    expect(fields(values, true)).toEqual(["primaryPositionDetail"]);
  });
});

describe("positionToSend", () => {
  test("em Racha de 3 a 7 a subdivisão não vai", () => {
    const values = position({
      primaryPosition: "DEFENDER",
      secondaryPosition: "FORWARD",
      primaryPositionDetail: "CENTER_BACK",
    });
    expect(positionToSend(values, true)).toEqual(values);
    expect(positionToSend(values, false).primaryPositionDetail).toBeNull();
  });
});

describe("positionEdit", () => {
  const pending = position({
    primaryPosition: "DEFENDER",
    secondaryPosition: "MIDFIELDER",
  });

  test("quem está pendente e não mexe na posição não é barrado (14)", () => {
    expect(positionEdit(pending, pending, true)).toEqual({
      isPositionChanged: false,
      isOnlyDetailChanged: false,
      errors: {},
    });
  });

  test("só a Posição que mudou exige subdivisão", () => {
    const edit = positionEdit(
      pending,
      { ...pending, secondaryPosition: "FORWARD" },
      true
    );
    expect(edit.isPositionChanged).toBe(true);
    expect(edit.errors).toEqual({});
    expect(
      Object.keys(
        positionEdit(
          position({
            primaryPosition: "FORWARD",
            secondaryPosition: "MIDFIELDER",
          }),
          pending,
          true
        ).errors
      )
    ).toEqual(["primaryPositionDetail"]);
  });

  test("subdivisão isolada não vai como mudança de posição", () => {
    const edit = positionEdit(
      pending,
      { ...pending, primaryPositionDetail: "LEFT_BACK" },
      true
    );
    expect(edit).toEqual({
      isPositionChanged: false,
      isOnlyDetailChanged: true,
      errors: {},
    });
  });

  test("ir e voltar de zona não apaga a subdivisão sem avisar", () => {
    const saved = { ...pending, primaryPositionDetail: "LEFT_BACK" as const };
    expect(Object.keys(positionEdit(saved, pending, true).errors)).toEqual([
      "primaryPositionDetail",
    ]);
    expect(positionEdit(saved, pending, false).isOnlyDetailChanged).toBe(false);
  });
});
