import { describe, expect, test } from "bun:test";
import {
  memberSavedMessage,
  positionChangeNotice,
  type TPositionChangeNoticeInput,
} from "./position-change-notice";

const EVENT = {
  status: "confirmed" as const,
  didAttend: false,
  spotLimit: 10,
  occupancy: 10,
  isPaid: false,
  isGoalkeeperExempt: false,
};
type TEventPatch = Partial<NonNullable<TPositionChangeNoticeInput["event"]>>;

const toLine = (event: TEventPatch = {}, name: string | null = null) =>
  positionChangeNotice({
    from: "GOALKEEPER",
    to: "OUTFIELD",
    name,
    event: { ...EVENT, ...event },
  }).join(" ");
const toGoal = (event: TEventPatch = {}, name: string | null = null) =>
  positionChangeNotice({
    from: "OUTFIELD",
    to: "GOALKEEPER",
    name,
    event: { ...EVENT, ...event },
  });

describe("positionChangeNotice", () => {
  test("Gol → Linha sem vaga vai para a Lista de espera (6)", () => {
    expect(toLine()).toBe(
      "As vagas de linha estão cheias: você vai para a Lista de espera."
    );
    expect(toLine({}, "Ana")).toContain("Ana vai para a Lista de espera");
  });

  test("Gol → Linha com vaga continua confirmado (7)", () => {
    expect(toLine({ occupancy: 9 })).toContain("ocupa uma vaga de linha");
    expect(toLine({ spotLimit: null })).toBe("");
  });

  test("quem veio perde o “veio” ao cair na fila (11)", () => {
    expect(toLine({ didAttend: true })).toContain("O “veio” sai.");
    expect(toLine({ didAttend: true, occupancy: 9 })).not.toContain("veio");
  });

  test("Linha → Gol confirmado libera a vaga (8)", () => {
    expect(toGoal()).toEqual([
      "Você continua no próximo Evento, agora no gol, e libera a vaga de linha.",
    ]);
  });

  test("Linha → Gol na fila fica confirmado (9)", () => {
    expect(toGoal({ status: "waitlisted" }, "Ana")).toEqual([
      "Ana sai da Lista de espera e fica com a Presença confirmada no gol.",
    ]);
  });

  test("avisa do dinheiro só onde goleiro não paga (29)", () => {
    expect(toGoal({ isPaid: true })).toHaveLength(1);
    expect(toGoal({ isGoalkeeperExempt: true })).toHaveLength(1);
    const [, money] = toGoal({ isPaid: true, isGoalkeeperExempt: true });
    expect(money).toContain("Goleiro não paga esse Evento");
    expect(money).toContain("Meta");
    expect(money).toContain("Crédito");
    expect(money).toContain("direto com o Dono");
  });

  test("sem Evento afetado ou sem trocar Onde joga, nada a avisar", () => {
    expect(
      positionChangeNotice({
        from: "OUTFIELD",
        to: "GOALKEEPER",
        name: null,
        event: null,
      })
    ).toEqual([]);
    expect(
      positionChangeNotice({
        from: "OUTFIELD",
        to: "OUTFIELD",
        name: null,
        event: EVENT,
      })
    ).toEqual([]);
  });
});

describe("memberSavedMessage", () => {
  const change = {
    isPositionChanged: true,
    isPlaysAsChanged: true,
    name: null,
  };

  test("conta o que o banco fez, não o que o formulário previa", () => {
    expect(
      memberSavedMessage(
        {
          previousStatus: "confirmed",
          newStatus: "waitlisted",
          teamsPublished: false,
        },
        change
      )
    ).toBe("Alterações salvas. Você foi para a Lista de espera.");
    expect(
      memberSavedMessage(
        {
          previousStatus: "confirmed",
          newStatus: "confirmed",
          teamsPublished: false,
        },
        { ...change, name: "Ana" }
      )
    ).toContain("Ana continua com a Presença confirmada.");
  });

  test("Times publicados só quando a posição mudou (21)", () => {
    const published = {
      previousStatus: null,
      newStatus: null,
      teamsPublished: true,
    };
    expect(memberSavedMessage(published, change)).toBe(
      "Alterações salvas. Os Times já saíram. A mudança vale nos próximos Eventos."
    );
    expect(
      memberSavedMessage(published, {
        ...change,
        isPositionChanged: false,
        isPlaysAsChanged: false,
      })
    ).toBe("Alterações salvas.");
  });
});
