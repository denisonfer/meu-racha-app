import { describe, expect, test } from "bun:test";
import { bolinhasChoice, toggleBolinhasChoice } from "./bolinhas-choice";

const people = (...names: string[]) => names.map((id) => ({ id, name: id }));
const [rafael, wesley, ivo] = people("Rafael", "Wesley", "Ivo") as [
  { id: string; name: string },
  { id: string; name: string },
  { id: string; name: string },
];

describe("toggleBolinhasChoice", () => {
  test("marca até as vagas e desmarca", () => {
    const one = toggleBolinhasChoice([], rafael, 2);
    const two = toggleBolinhasChoice(one, wesley, 2);
    expect(two).toEqual([rafael, wesley]);
    expect(toggleBolinhasChoice(two, ivo, 2)).toEqual(two);
    expect(toggleBolinhasChoice(two, rafael, 2)).toEqual([wesley]);
  });
});

describe("bolinhasChoice", () => {
  const giver = people("Rafael", "Wesley", "Ivo");

  test("só completa com exatamente as vagas", () => {
    expect(bolinhasChoice([rafael], giver, 2)).toEqual({
      chosen: [rafael],
      missing: null,
      isComplete: false,
      isFull: false,
    });
    expect(bolinhasChoice([rafael, wesley], giver, 2)).toMatchObject({
      isComplete: true,
      isFull: true,
    });
    // as vagas diminuíram em outro aparelho
    expect(bolinhasChoice([rafael, wesley], giver, 1)).toMatchObject({
      isComplete: false,
      isFull: true,
    });
  });

  test("quem saiu do Time derruba as marcações e dá o nome", () => {
    expect(
      bolinhasChoice([wesley, rafael], people("Wesley", "Ivo"), 2)
    ).toEqual({
      chosen: [],
      missing: rafael,
      isComplete: false,
      isFull: false,
    });
  });
});
