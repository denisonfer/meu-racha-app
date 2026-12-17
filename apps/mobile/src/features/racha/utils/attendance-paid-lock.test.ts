import { describe, expect, test } from "bun:test";
import { isPaidLocked } from "./attendance-paid-lock";

const manual = {
  isMonthlyPass: false,
  isPaidEffective: true,
  paidViaReceipt: false,
};

describe("isPaidLocked", () => {
  test("Mensalista pago fica travado para todos", () => {
    const monthly = { ...manual, isMonthlyPass: true };
    expect(isPaidLocked(monthly, false)).toBe(true);
    expect(isPaidLocked(monthly, true)).toBe(true);
  });

  test("pago pelo comprovante: travado para o Admin, livre para o Dono", () => {
    const receipt = { ...manual, paidViaReceipt: true };
    expect(isPaidLocked(receipt, false)).toBe(true);
    expect(isPaidLocked(receipt, true)).toBe(false);
  });

  test("pago manual fica livre", () => {
    expect(isPaidLocked(manual, false)).toBe(false);
    expect(isPaidLocked(manual, true)).toBe(false);
  });

  test("quem não está pago não trava", () => {
    expect(
      isPaidLocked(
        { ...manual, isPaidEffective: false, paidViaReceipt: true },
        false
      )
    ).toBe(false);
  });
});
