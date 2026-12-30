import { describe, expect, test } from "bun:test";
import { eventDayFooter, type TEventDayFooterInput } from "./event-day-footer";

const input = (
  over: Partial<TEventDayFooterInput> = {}
): TEventDayFooterInput => ({
  tab: "lista",
  isAdmin: true,
  isUpcoming: true,
  conductor: "me",
  conductorName: null,
  teams: "none",
  lineCount: 16,
  goalkeeperCount: 2,
  notAttendedCount: 2,
  pendingCount: 0,
  canInclude: false,
  marked: null,
  ...over,
});

const COUNT = "16 na linha e 2 goleiros vieram. 2 confirmados sem “veio”.";
const CONDUCTS = "Ao sortear, você passa a conduzir este Evento.";
const FEW = "Faltam 2 jogadores de linha que vieram para sortear.";
const PENDING = "Complete as posições pendentes para sortear.";
const STALE = "A lista mudou. Os Times sorteados não valem mais.";

const run = { action: "sort", title: "Sortear times", preset: "primary" };
const again = { ...run, title: "Sortear de novo" };

describe("rodapé da Lista", () => {
  test("1: Condutor sem Times vê a contagem e Sortear times", () => {
    expect(eventDayFooter(input())).toEqual({
      lines: [COUNT],
      buttons: [{ ...run, isBlocked: false }],
      note: null,
    });
  });

  test("2: sem Condutor, avisa que passa a conduzir", () => {
    expect(eventDayFooter(input({ conductor: "none" }))).toEqual({
      lines: [COUNT, CONDUCTS],
      buttons: [{ ...run, isBlocked: false }],
      note: null,
    });
  });

  test("3: falta gente ou posição pendente bloqueia com o motivo", () => {
    for (const conductor of ["me", "none"] as const) {
      expect(eventDayFooter(input({ conductor, lineCount: 4 }))).toEqual({
        lines: [FEW],
        buttons: [{ ...run, isBlocked: true }],
        note: null,
      });
      expect(eventDayFooter(input({ conductor, pendingCount: 1 }))).toEqual({
        lines: [PENDING],
        buttons: [{ ...run, isBlocked: true }],
        note: null,
      });
    }
    // com os dois motivos, primeiro a gente
    expect(
      eventDayFooter(input({ lineCount: 4, pendingCount: 1 }))?.lines
    ).toEqual([FEW]);
  });

  test("a contagem concorda com o número", () => {
    const line = (over: Partial<TEventDayFooterInput>) =>
      eventDayFooter(input(over))?.lines[0];
    expect(line({ notAttendedCount: 0 })).toBe(
      "16 na linha e 2 goleiros vieram."
    );
    expect(line({ goalkeeperCount: 1, notAttendedCount: 1 })).toBe(
      "16 na linha e 1 goleiro vieram. 1 confirmado sem “veio”."
    );
    expect(line({ goalkeeperCount: 0, notAttendedCount: 0 })).toBe(
      "16 na linha vieram."
    );
  });

  test("5: outro conduz: quem é e Assumir condução", () => {
    expect(
      eventDayFooter(input({ conductor: "other", conductorName: "Marcos" }))
    ).toEqual({
      lines: ["Marcos está conduzindo este Evento."],
      buttons: [
        {
          action: "assume",
          title: "Assumir condução",
          preset: "outline",
          isBlocked: false,
        },
      ],
      note: null,
    });
  });

  test("6: Jogador não tem rodapé", () => {
    for (const conductor of ["none", "other"] as const) {
      expect(eventDayFooter(input({ isAdmin: false, conductor }))).toBeNull();
    }
  });

  test("rascunho válido e Times confirmados: sem rodapé", () => {
    expect(eventDayFooter(input({ teams: "ready" }))).toBeNull();
    for (const conductor of ["me", "other", "none"] as const) {
      expect(
        eventDayFooter(input({ teams: "published", conductor }))
      ).toBeNull();
    }
  });

  test("7: rascunho desatualizado pede para sortear de novo", () => {
    expect(eventDayFooter(input({ teams: "stale" }))).toEqual({
      lines: [STALE],
      buttons: [{ ...again, isBlocked: false }],
      note: null,
    });
  });

  test("47: desatualizado e sem poder sortear mostra o motivo", () => {
    expect(eventDayFooter(input({ teams: "stale", lineCount: 4 }))).toEqual({
      lines: [STALE, FEW],
      buttons: [{ ...again, isBlocked: true }],
      note: null,
    });
    expect(
      eventDayFooter(input({ teams: "stale", pendingCount: 2 }))?.lines
    ).toEqual([STALE, PENDING]);
  });

  test("14: fora da agenda não há o que sortear", () => {
    expect(eventDayFooter(input({ isUpcoming: false }))).toBeNull();
    expect(
      eventDayFooter(input({ isUpcoming: false, conductor: "other" }))
    ).toBeNull();
  });
});

describe("rodapé de Times", () => {
  const times = (over: Partial<TEventDayFooterInput>) =>
    eventDayFooter(input({ tab: "times", ...over }));

  test("sem Times para mostrar não há rodapé", () => {
    expect(times({ teams: "none" })).toBeNull();
  });

  test("rascunho válido: Sortear de novo e Confirmar times", () => {
    expect(times({ teams: "ready" })).toEqual({
      lines: [],
      buttons: [
        { ...again, preset: "outline", isBlocked: false },
        {
          action: "confirm",
          title: "Confirmar times",
          preset: "primary",
          isBlocked: false,
        },
      ],
      note: "Depois de confirmar, não dá para sortear de novo.",
    });
  });

  test("7: desatualizado só sorteia de novo", () => {
    expect(times({ teams: "stale" })).toEqual({
      lines: [],
      buttons: [{ ...again, isBlocked: false }],
      note: null,
    });
  });

  test("47: desatualizado e sem poder sortear, com o motivo", () => {
    expect(times({ teams: "stale", lineCount: 4 })).toEqual({
      lines: [FEW],
      buttons: [{ ...again, isBlocked: true }],
      note: null,
    });
    expect(times({ teams: "stale", pendingCount: 1 })?.lines).toEqual([
      PENDING,
    ]);
  });

  test("9: confirmado, o Condutor inclui; todos veem a Partida", () => {
    const view = {
      action: "openMatch",
      title: "Ver partida",
      preset: "primary",
      isBlocked: false,
    };
    expect(times({ teams: "published", canInclude: true })).toEqual({
      lines: [],
      buttons: [
        {
          action: "include",
          title: "Incluir pessoa",
          preset: "outline",
          isBlocked: false,
        },
        view,
      ],
      note: null,
    });
    expect(
      times({ teams: "published", isAdmin: false, conductor: "other" })
    ).toEqual({ lines: [], buttons: [view], note: null });
  });
});

describe("jogador de linha marcado (T11)", () => {
  const marked = { tab: "times", teams: "ready", marked: "Anderson" } as const;

  test("38: troca Sortear e Confirmar por Desmarcar e Mudar posição", () => {
    expect(eventDayFooter(input(marked))).toEqual({
      lines: [],
      marked: "Anderson",
      buttons: [
        {
          action: "unmark",
          title: "Desmarcar",
          preset: "outline",
          isBlocked: false,
        },
        {
          action: "changePosition",
          title: "Mudar posição",
          accessibilityLabel: "Mudar a posição de hoje de Anderson",
          preset: "primary",
          isBlocked: false,
        },
      ],
      note: null,
    });
  });

  test("na Lista não há rodapé, e com a lista mudada ninguém fica marcado", () => {
    expect(eventDayFooter(input({ ...marked, tab: "lista" }))).toBeNull();
    expect(
      eventDayFooter(input({ ...marked, teams: "stale" }))?.buttons.map(
        (button) => button.title
      )
    ).toEqual(["Sortear de novo"]);
  });
});
