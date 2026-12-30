import { describe, expect, test } from "bun:test";
import type { TPositionLayer, TSortPlayer, TSortTeam } from "@meu-racha/domain";
import { buildTeamCards } from "./build-sort-views";

const player = (
  name: string,
  primaryLayer: TPositionLayer | null
): TSortPlayer => ({
  kind: "member",
  profileId: name,
  guestId: null,
  displayName: name,
  photoUrl: null,
  stars: 3,
  isSuperStar: false,
  primaryPosition: "DEFENDER",
  secondaryPosition: null,
  primaryLayer,
  enteredAt: "2026-10-03T10:00:00Z",
});

const team = (players: TSortPlayer[]): TSortTeam => ({
  teamNumber: 1,
  queueOrder: 1,
  isActive: true,
  playerCount: players.length,
  isComplete: true,
  starSum: 0,
  superCount: 0,
  players,
  goalkeeper: null,
});

const noAction = () => null;

describe("buildTeamCards por subdivisão", () => {
  const players = [
    player("Ana", "FORWARD"),
    player("Bia", "CENTER_BACK"),
    player("Caio", "ATTACKING_MID"),
    player("Davi", "CENTER_BACK"),
  ];

  test("Evento 8+: grupos não vazios, defesa → ataque, ordem do banco dentro", () => {
    const [card] = buildTeamCards([team(players)], 8, noAction);
    expect(
      card?.playerGroups?.map((g) => [g.title, g.players.map((p) => p.name)])
    ).toEqual([
      ["Zagueiros · 2", ["Bia", "Davi"]],
      ["Meias · 1", ["Caio"]],
      ["Atacantes · 1", ["Ana"]],
    ]);
    expect(card?.players.map((p) => p.name)).toEqual([
      "Ana",
      "Bia",
      "Caio",
      "Davi",
    ]);
  });

  test("Time sem jogador ativo some da lista", () => {
    const empty: TSortTeam = {
      ...team([]),
      teamNumber: 4,
      queueOrder: null,
      isActive: false,
      isComplete: false,
    };
    expect(buildTeamCards([team(players), empty], 5, noAction)).toHaveLength(1);
  });

  test("Evento 3–7 e tamanho desconhecido: card sem grupos", () => {
    expect(buildTeamCards([team(players)], 7, noAction)[0]?.playerGroups).toBe(
      null
    );
    expect(
      buildTeamCards([team(players)], null, noAction)[0]?.playerGroups
    ).toBe(null);
  });
});

describe("buildTeamCards com posição de hoje", () => {
  const moved: TSortPlayer = {
    ...player("Ana", "RIGHT_BACK"),
    secondaryPosition: "MIDFIELDER",
    todayPosition: "MIDFIELDER",
    todayLayer: "DEFENSIVE_MID",
  };
  const kept = player("Bia", "CENTER_BACK");
  const keptIds = new Set(["Bia"]);

  test("24: joga no grupo da posição nova, com só hoje no lugar das posições", () => {
    const [card] = buildTeamCards(
      [team([moved, kept])],
      8,
      noAction,
      undefined,
      keptIds
    );
    expect(
      card?.playerGroups?.map((group) => [
        group.title,
        group.players.map((item) => [item.detail, item.isToday]),
      ])
    ).toEqual([
      ["Zagueiros · 1", [["Mantido na posição", true]]],
      ["Volantes · 1", [["Volante só hoje", true]]],
    ]);
    expect(card?.players[0]?.accessibilityLabel).toContain("Volante só hoje");
  });

  test("35: nos Times confirmados todos veem só hoje, e ninguém mantido", () => {
    const [card] = buildTeamCards([team([moved, kept])], 8, noAction);
    expect(card?.players.map((item) => item.detail)).toEqual([
      "Volante só hoje",
      "DEF",
    ]);
  });
});
