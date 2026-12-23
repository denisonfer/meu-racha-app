import { describe, expect, test } from "bun:test";
import {
  hasDetailChoice,
  joinPositionText,
  missingDetailSlots,
  positionDetailSlots,
} from "./position-detail-view";

describe("positionDetailSlots", () => {
  test("uma linha por zona, com seletor só em DEF e MEI", () => {
    const slots = positionDetailSlots({
      playsAs: "OUTFIELD",
      primaryPosition: "DEFENDER",
      secondaryPosition: "FORWARD",
    });
    expect(slots.map((s) => s.slot)).toEqual(["primary", "secondary"]);
    expect(slots[0]?.label).toBe("Na defesa (principal)");
    expect(slots[0]?.accessibilityLabel).toBe("Na defesa, principal");
    expect(slots[0]?.options.map((o) => o.label)).toEqual([
      "Zagueiro",
      "Lateral Esquerdo",
      "Lateral Direito",
    ]);
    expect(slots[1]?.options).toEqual([]);
    expect(slots[1]?.noChoiceText).toBe("Atacante. Não precisa escolher.");
    expect(hasDetailChoice(slots)).toBe(true);
  });

  test("Goleiro e ATA/TODAS não têm o que escolher", () => {
    expect(
      positionDetailSlots({
        playsAs: "GOALKEEPER",
        primaryPosition: null,
        secondaryPosition: null,
      })
    ).toEqual([]);
    expect(
      hasDetailChoice(
        positionDetailSlots({
          playsAs: "OUTFIELD",
          primaryPosition: "ANY",
          secondaryPosition: null,
        })
      )
    ).toBe(false);
  });
});

describe("Solicitação", () => {
  const request = {
    playsAs: "OUTFIELD" as const,
    primaryPosition: "DEFENDER" as const,
    secondaryPosition: "MIDFIELDER" as const,
    primaryPositionDetail: "LEFT_BACK" as const,
    secondaryPositionDetail: null,
  };
  const keeper = {
    playsAs: "GOALKEEPER" as const,
    primaryPosition: null,
    secondaryPosition: null,
    primaryPositionDetail: null,
    secondaryPositionDetail: null,
  };

  test("mostra Onde joga, Posição e a subdivisão que veio (3)", () => {
    expect(joinPositionText(request)).toBe(
      "Linha · DEF / MEI · Lateral Esquerdo"
    );
    expect(joinPositionText({ ...request, primaryPositionDetail: null })).toBe(
      "Linha · DEF / MEI"
    );
    expect(joinPositionText(keeper)).toBe("Gol");
  });

  test("quem aprova só completa o que falta em Racha de 8 a 10 (4)", () => {
    expect(missingDetailSlots(request, 8).map((slot) => slot.slot)).toEqual([
      "secondary",
    ]);
    expect(missingDetailSlots(request, 7)).toEqual([]);
    expect(missingDetailSlots(keeper, 10)).toEqual([]);
  });
});
