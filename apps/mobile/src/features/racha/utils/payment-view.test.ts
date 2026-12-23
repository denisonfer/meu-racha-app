import { describe, expect, test } from "bun:test";
import type { TPayment } from "../racha-types";
import { paymentView } from "./payment-view";

const base: TPayment = {
  dailyPrice: 25,
  creditAvailable: 0,
  creditBalance: 0,
  amountDue: 25,
  isPaid: false,
  isWaitlisted: false,
  isOwner: false,
  recipientName: "Ana Paula",
  pixKey: "ana@x.com",
  pixKeyType: "email",
  receiptBlockReason: "receipt_owner_not_pro",
  receiptId: null,
  receiptStatus: null,
  receiptsLeftToday: 5,
};

describe("paymentView", () => {
  test("sem Crédito: due com uma linha e o QR da diária", () => {
    const view = paymentView(base);
    expect(view.kind).toBe("due");
    expect(view.amountDue).toBe(25);
    expect(view.rows).toEqual([
      { label: "A pagar", value: "R$ 25", isTotal: true },
    ]);
    expect(view.brCode).toContain("540525.00");
  });

  test("Crédito parcial: Diária, Crédito e A pagar; o QR leva o líquido", () => {
    const view = paymentView({
      ...base,
      creditAvailable: 10,
      creditBalance: 10,
      amountDue: 15,
    });
    expect(view.kind).toBe("due");
    expect(view.rows).toEqual([
      { label: "Diária", value: "R$ 25" },
      { label: "Crédito", value: "−R$ 10" },
      { label: "A pagar", value: "R$ 15", isTotal: true },
    ]);
    expect(view.brCode).toContain("540515.00");
  });

  test("Crédito que cobre a diária: coveredByCredit, sem QR e com as sobras", () => {
    const view = paymentView({
      ...base,
      creditAvailable: 25,
      creditBalance: 40,
      amountDue: 0,
    });
    expect(view.kind).toBe("coveredByCredit");
    expect(view.brCode).toBeNull();
    expect(view.creditLeft).toBe(15);
    expect(view.rows.at(-1)).toEqual({
      label: "A pagar",
      value: "R$ 0",
      isTotal: true,
    });
  });

  test("sem chave: noKey e sem QR, mantendo o valor", () => {
    const view = paymentView({ ...base, pixKey: null, pixKeyType: null });
    expect(view.kind).toBe("noKey");
    expect(view.amountDue).toBe(25);
    expect(view.brCode).toBeNull();
  });

  test("pago vence tudo, mesmo com valor devido ainda no retorno", () => {
    const view = paymentView({ ...base, isPaid: true });
    expect(view.kind).toBe("paid");
    expect(view.brCode).toBeNull();
    expect(view.rows).toEqual([]);
  });

  test("comprovante: motivo nulo libera o envio; teto mostra o aviso; outro motivo some", () => {
    const section = (receiptBlockReason: string | null) =>
      paymentView({ ...base, receiptBlockReason }).receiptSection;
    expect(section(null)).toBe("available");
    expect(section("receipt_daily_limit")).toBe("limit");
    expect(section("receipt_owner_not_pro")).toBe("hidden");
    expect(section("receipt_open")).toBe("hidden");
  });

  test("cartão: reading e queued aguardam o Dono; sem envio fica como hoje", () => {
    const card = (receiptStatus: TPayment["receiptStatus"]) =>
      paymentView({ ...base, receiptStatus }).receiptCard;
    expect(card("reading")).toBe("awaitingOwner");
    expect(card("queued")).toBe("awaitingOwner");
    expect(card(null)).toBe("default");
    expect(card("rejected")).toBe("default");
  });

  test("cartão: pago por comprovante aparece; pago manual segue escondido", () => {
    const paid = { ...base, isPaid: true };
    expect(
      paymentView({ ...paid, receiptStatus: "approved" }).receiptCard
    ).toBe("paidViaReceipt");
    expect(
      paymentView({ ...paid, receiptStatus: "confirmed" }).receiptCard
    ).toBe("paidViaReceipt");
    expect(
      paymentView({ ...paid, receiptStatus: "rejected" }).receiptCard
    ).toBe("hidden");
    expect(paymentView(paid).receiptCard).toBe("hidden");
  });

  describe("goleiro que não paga e já pagou ou enviou", () => {
    const exempt: TPayment = {
      ...base,
      dailyPrice: 0,
      amountDue: 0,
      pixKey: null,
      pixKeyType: null,
      receiptBlockReason: "payment_exempt",
    };

    test("comprovante em conferência continua à vista, sem envio novo (30)", () => {
      const view = paymentView({ ...exempt, receiptStatus: "queued" });
      expect(view.kind).toBe("exempt");
      expect(view.receiptCard).toBe("awaitingOwner");
      expect(view.receiptSection).toBe("hidden");
      expect(view.brCode).toBeNull();
    });

    test("diária paga continua paga (25)", () => {
      const view = paymentView({
        ...exempt,
        isPaid: true,
        receiptStatus: "approved",
      });
      expect(view.kind).toBe("paid");
      expect(view.isExempt).toBe(true);
      expect(view.receiptCard).toBe("paidViaReceipt");
    });

    test("comprovante recusado não vira cobrança nem Crédito", () => {
      const view = paymentView({ ...exempt, receiptStatus: "rejected" });
      expect(view.kind).toBe("exempt");
      expect(view.receiptCard).toBe("hidden");
    });
  });
});
