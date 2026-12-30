import { describe, expect, test } from "bun:test";
import type { TPosition, TPositionLayer } from "@meu-racha/domain";
import { groupAttendance } from "./attendance-groups";

const person = (
  displayName: string,
  primaryPosition: TPosition | null,
  primaryLayer: TPositionLayer | null = primaryPosition,
  playsAs: "OUTFIELD" | "GOALKEEPER" = "OUTFIELD"
) => ({ displayName, playsAs, primaryPosition, primaryLayer });

const labels = (
  people: ReturnType<typeof person>[],
  isLayered: boolean,
  sortConfirmed: boolean
) =>
  groupAttendance(people, { isLayered, sortConfirmed }).map(
    (group) => group.label
  );

describe("groupAttendance", () => {
  const small = [
    person("Gil", null, null, "GOALKEEPER"),
    person("Ana", "DEFENDER"),
    person("Bia", "MIDFIELDER"),
    person("Caio", "FORWARD"),
    person("Duda", "ANY"),
  ];
  const large = [
    person("Gil", null, null, "GOALKEEPER"),
    person("Ana", "DEFENDER", "CENTER_BACK"),
    person("Bia", "MIDFIELDER", "ATTACKING_MID"),
  ];

  test("3 a 7: mesmos títulos antes e depois do Sorteio", () => {
    const expected = [
      "Goleiros",
      "Defensores",
      "Meias",
      "Atacantes",
      "Todas as posições",
    ];
    expect(labels(small, false, false)).toEqual(expected);
    expect(labels(small, false, true)).toEqual(expected);
  });

  test("8 a 10: mesmos títulos antes e depois do Sorteio", () => {
    const expected = ["Goleiros", "Zagueiros", "Meias"];
    expect(labels(large, true, false)).toEqual(expected);
    expect(labels(large, true, true)).toEqual(expected);
  });

  test("Linha sem Posição, publicado o Sorteio, fica em Linha", () => {
    const rita = [person("Rita", null)];
    expect(labels(rita, false, true)).toEqual(["Linha"]);
    expect(labels(rita, true, true)).toEqual(["Linha"]);
    expect(labels(rita, true, false)).toEqual(["Posição pendente"]);
  });
});

describe("posição de hoje no agrupamento", () => {
  const today = (position: TPosition, layer: TPositionLayer) => ({
    today: { position, layer },
  });
  const view = (
    people: Parameters<typeof groupAttendance>[0],
    options: Parameters<typeof groupAttendance>[1]
  ) =>
    groupAttendance(people, options).map((group) => [
      group.label,
      group.members.map((member) => member.displayName),
      group.note,
    ]);

  test("agrupa pela posição contada, antes e depois de confirmar", () => {
    const people = [
      { ...person("Ana", "DEFENDER"), ...today("FORWARD", "FORWARD") },
      person("Bia", "DEFENDER"),
    ];
    for (const sortConfirmed of [false, true]) {
      expect(view(people, { isLayered: false, sortConfirmed })).toEqual([
        ["Defensores", ["Bia"], null],
        ["Atacantes", ["Ana"], null],
      ]);
    }
    expect(
      view(
        [
          {
            ...person("Ana", "DEFENDER", "RIGHT_BACK"),
            ...today("MIDFIELDER", "DEFENSIVE_MID"),
          },
        ],
        { isLayered: true, sortConfirmed: false }
      )
    ).toEqual([["Volantes", ["Ana"], null]]);
  });

  test("16: sobra e falta no título, também na posição sem ninguém", () => {
    expect(
      view([person("Ana", "DEFENDER"), person("Bia", "MIDFIELDER")], {
        isLayered: false,
        sortConfirmed: false,
        gaps: {
          surplus: [{ layer: "DEFENDER", count: 2 }],
          missing: [{ layer: "FORWARD", count: 2 }],
        },
      })
    ).toEqual([
      ["Defensores", ["Ana"], "sobra 2"],
      ["Meias", ["Bia"], null],
      ["Atacantes", [], "falta 2"],
    ]);
  });
});
