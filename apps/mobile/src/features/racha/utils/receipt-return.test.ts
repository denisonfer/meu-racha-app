import { describe, expect, test } from "bun:test";
import { receiptReturnHref, receiptUndoDismissCount } from "./receipt-return";

describe("receiptReturnHref", () => {
  test("Evento aberto volta para a Presença (CPC6)", () => {
    expect(receiptReturnHref("r1", "e1", "open")).toBe(
      "/racha/r1/event/e1/attendance"
    );
  });

  test.each(["finished", "deleted", "free"] as const)(
    "Evento %s volta para a tela de origem",
    (state) => {
      expect(receiptReturnHref("r1", "e1", state)).toBeNull();
    }
  );
});

describe("receiptUndoDismissCount", () => {
  test("aberta da conferência fecha a folha e a conferência", () => {
    expect(receiptUndoDismissCount("review")).toBe(2);
  });

  test("aberta da Presença fecha só a folha", () => {
    expect(receiptUndoDismissCount(undefined)).toBe(1);
  });
});
