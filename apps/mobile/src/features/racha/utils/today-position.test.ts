import { describe, expect, test } from "bun:test";
import type {
  TPosition,
  TPositionLayer,
  TSortPlayer,
  TSortTeam,
  TSortTodayChoice,
} from "@meu-racha/domain";
import {
  parsePicks,
  todayByPerson,
  todayChoicesToSend,
  todayPositionOptions,
  todaySuggestion,
} from "./today-position";
import {
  todayCandidateText,
  todayLayerName,
  todayMissingText,
  todayMissingTitle,
  todayOnlyText,
  todayWhoTitle,
} from "./racha-messages";

const ZONE: Partial<Record<TPositionLayer, TPosition>> = {
  LEFT_BACK: "DEFENDER",
  RIGHT_BACK: "DEFENDER",
  CENTER_BACK: "DEFENDER",
  DEFENSIVE_MID: "MIDFIELDER",
  ATTACKING_MID: "MIDFIELDER",
};
const zone = (layer: TPositionLayer | null) =>
  layer && (ZONE[layer] ?? (layer as TPosition));

const player = (
  id: string,
  layer: TPositionLayer,
  secondary: TPositionLayer | null = null,
  today: TPositionLayer | null = null
): TSortPlayer => ({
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
  secondaryLayer: secondary,
  todayPosition: zone(today),
  todayLayer: today,
  enteredAt: "2026-12-29T20:00:00+00:00",
});

const team = (teamNumber: number, players: TSortPlayer[], size = 5) =>
  ({
    teamId: `t${teamNumber}`,
    teamNumber,
    queueOrder: teamNumber,
    isActive: true,
    playerCount: players.length,
    isComplete: players.length === size,
    starSum: 0,
    superCount: 0,
    players,
    goalkeeper: null,
  }) satisfies TSortTeam;

// critério 16: 6 da defesa, dois com ataque como secundária, 4 do meio
const teams = [
  team(1, [
    player("d1", "DEFENDER", "FORWARD"),
    player("d2", "DEFENDER", "MIDFIELDER"),
    player("d3", "DEFENDER", "MIDFIELDER"),
    player("m1", "MIDFIELDER", "DEFENDER"),
    player("m2", "MIDFIELDER", "DEFENDER"),
  ]),
  team(2, [
    player("d4", "DEFENDER", "FORWARD"),
    player("d5", "DEFENDER", "MIDFIELDER"),
    player("d6", "DEFENDER", "MIDFIELDER"),
    player("m3", "MIDFIELDER", "DEFENDER"),
    player("m4", "MIDFIELDER", "DEFENDER"),
  ]),
];
const suggestion = (
  over: Partial<Parameters<typeof todaySuggestion>[0]> = {}
) =>
  todaySuggestion({
    teams,
    outfieldPerTeam: 5,
    todayChoices: [],
    arrivalOrder: new Map([["d4", "2026-12-29T20:05:00+00:00"]]),
    picks: {},
    ...over,
  });

const choice = (
  personId: string,
  layer: TPositionLayer,
  isPrimary = false
): TSortTodayChoice => ({
  personId,
  layer,
  position: zone(layer)!,
  isPrimary,
});

describe("todaySuggestion", () => {
  test("16: sugere os dois da defesa com ataque como secundária", () => {
    const result = suggestion()!;
    expect(result.gaps.surplus).toEqual([{ layer: "DEFENDER", count: 2 }]);
    expect(result.gaps.missing).toEqual([{ layer: "FORWARD", count: 2 }]);
    expect(result.rows.map((row) => row.personId)).toEqual(["d4", "d1"]);
    expect(result.teamCount).toBe(2);
  });

  test("44: a escolha à mão troca só aquela linha", () => {
    expect(
      suggestion({ picks: { 0: "d6" } })?.rows.map((row) => row.personId)
    ).toEqual(["d6", "d1"]);
  });

  test("escolha que não vale mais é ignorada", () => {
    // alguém do meio, a pessoa da outra linha e uma linha que não existe
    for (const picks of [{ 0: "m1" }, { 0: "d1" }, { 7: "d6" }]) {
      expect(suggestion({ picks })?.rows.map((row) => row.personId)).toEqual([
        "d4",
        "d1",
      ]);
    }
  });

  test("sem falta não há cartão", () => {
    const even = teams.map((item) =>
      team(item.teamNumber, [
        ...item.players.slice(1),
        player(`a${item.teamNumber}`, "FORWARD"),
      ])
    );
    expect(suggestion({ teams: even })).toBeNull();
  });

  test("23: a chave ignora o Time de cada um e muda com a gente ou a falta", () => {
    const key = suggestion()!.key;
    const [a, b] = teams as [TSortTeam, TSortTeam];
    const swapped = [
      { ...a, players: [b.players[0]!, ...a.players.slice(1)] },
      { ...b, players: [a.players[0]!, ...b.players.slice(1)] },
    ];
    expect(suggestion({ teams: swapped })!.key).toBe(key);
    const other = [
      { ...a, players: [player("novo", "DEFENDER"), ...a.players.slice(1)] },
      b,
    ];
    expect(suggestion({ teams: other })!.key).not.toBe(key);
    const covered = [
      {
        ...a,
        players: [
          player("d1", "DEFENDER", null, "FORWARD"),
          ...a.players.slice(1),
        ],
      },
      b,
    ];
    expect(suggestion({ teams: covered })!.key).not.toBe(key);
  });
});

describe("todayChoicesToSend", () => {
  test("41: manda só as linhas com nome", () => {
    expect(
      todayChoicesToSend(
        [
          { layer: "FORWARD", personId: "d1" },
          { layer: "FORWARD", personId: null },
        ],
        5
      )
    ).toEqual([{ personId: "d1", position: "FORWARD", detail: null }]);
  });

  test("43: de 8 a 10 na linha, vai a subdivisão", () => {
    expect(
      todayChoicesToSend([{ layer: "DEFENSIVE_MID", personId: "x" }], 8)
    ).toEqual([
      { personId: "x", position: "MIDFIELDER", detail: "DEFENSIVE_MID" },
    ]);
  });
});

test("parsePicks aceita só um objeto de textos", () => {
  expect(parsePicks('{"0":"d6"}')).toEqual({ 0: "d6" });
  for (const raw of [undefined, "", "{", "[1]", "null", '{"0":3}']) {
    expect(parsePicks(raw)).toEqual({});
  }
});

describe("todayByPerson", () => {
  const used = [
    team(1, [
      player("a", "MIDFIELDER", "DEFENDER", "DEFENDER"),
      player("b", "DEFENDER"),
      player("c", "DEFENDER"),
    ]),
  ];

  test("30: a secundária que o Sorteio usou aparece sem Desfazer", () => {
    expect(todayByPerson(used, []).get("a")).toEqual({
      position: "DEFENDER",
      layer: "DEFENDER",
      isPrimary: false,
      isChoice: false,
    });
  });

  test("24 e 33: a escolha do Condutor pode ser desfeita, também na principal", () => {
    const map = todayByPerson(used, [
      choice("b", "FORWARD"),
      choice("c", "DEFENDER", true),
    ]);
    expect(map.get("b")).toMatchObject({ layer: "FORWARD", isChoice: true });
    expect(map.get("c")).toMatchObject({ isPrimary: true, isChoice: true });
  });

  test("27: sem os Times do rascunho, valem só as escolhas", () => {
    const map = todayByPerson([], [choice("fora", "FORWARD")]);
    expect([...map.keys()]).toEqual(["fora"]);
  });
});

test("T12: opções do tamanho do Time, com principal, secundária e a de agora", () => {
  const options = todayPositionOptions(
    player("a", "RIGHT_BACK", "DEFENSIVE_MID"),
    8
  );
  expect(options.map((item) => [item.title, item.description])).toEqual([
    ["Zagueiro", undefined],
    ["Lateral Esquerdo", undefined],
    ["Lateral Direito", "Principal · posição agora"],
    ["Volante", "Secundária"],
    ["Meia", undefined],
    ["Atacante", undefined],
  ]);
  expect(
    todayPositionOptions(
      player("b", "MIDFIELDER", "DEFENDER", "FORWARD"),
      5
    ).map((item) => [item.title, item.description])
  ).toEqual([
    ["Defesa", "Secundária"],
    ["Meio", "Principal"],
    ["Ataque", "Posição agora"],
  ]);
});

describe("textos", () => {
  test("nome da posição muda com o tamanho do Time", () => {
    expect(todayLayerName("FORWARD", 5)).toBe("Ataque");
    expect(todayLayerName("FORWARD", 8)).toBe("Atacante");
    expect(todayOnlyText("DEFENSIVE_MID", 8)).toBe("Volante só hoje");
  });

  test("uma falta só: título com a posição, texto com a sobra", () => {
    const one = {
      surplus: [{ layer: "RIGHT_BACK" as const, count: 1 }],
      missing: [{ layer: "DEFENSIVE_MID" as const, count: 1 }],
    };
    expect(todayMissingTitle(one, 2, 8)).toBe("Falta 1 volante para 2 Times");
    expect(todayMissingText(one, 8)).toBe(
      "Sobra 1 lateral direito. A mudança vale só neste Evento."
    );
  });

  test("T3b: mais de uma posição", () => {
    const two = {
      surplus: [
        { layer: "RIGHT_BACK" as const, count: 1 },
        { layer: "FORWARD" as const, count: 1 },
      ],
      missing: [
        { layer: "DEFENSIVE_MID" as const, count: 1 },
        { layer: "ATTACKING_MID" as const, count: 1 },
      ],
    };
    expect(todayMissingTitle(two, 2, 8)).toBe("Faltam posições para 2 Times");
    expect(todayMissingText(two, 8)).toBe(
      "Faltam 1 volante e 1 meia. Sobram 1 lateral direito e 1 atacante. A mudança vale só neste Evento."
    );
  });

  test("de 3 a 7 na linha fala em defesa, meio e ataque", () => {
    const { gaps } = suggestion()!;
    expect(todayMissingTitle(gaps, 2, 5)).toBe(
      "Faltam 2 no ataque para 2 Times"
    );
    expect(todayMissingText(gaps, 5)).toBe(
      "Sobram 2 na defesa. A mudança vale só neste Evento."
    );
    expect(todayWhoTitle("FORWARD", 5)).toBe("Quem joga no ataque hoje?");
    expect(todayWhoTitle("DEFENSIVE_MID", 8)).toBe(
      "Quem joga de volante hoje?"
    );
  });

  test("T4: a posição de agora e o que a pessoa também faz", () => {
    expect(
      todayCandidateText(player("a", "RIGHT_BACK", "DEFENSIVE_MID"), 8)
    ).toBe("Lateral Direito, secundária Volante");
    // 33: o Sorteio usou a secundária; a que falta é a principal dela
    expect(
      todayCandidateText(
        player("a", "RIGHT_BACK", "DEFENSIVE_MID", "DEFENSIVE_MID"),
        8
      )
    ).toBe("Volante, principal Lateral Direito");
  });
});
