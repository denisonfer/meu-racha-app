import { describe, expect, test } from "bun:test";
import type { TPayment } from "../racha-types";
import { RECEIPT_POLL_TIMEOUT_MS, receiptPollState } from "./receipt-poll";

const ID = "receipt-1";

const payment: TPayment = {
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
  receiptBlockReason: "receipt_open",
  receiptId: ID,
  receiptStatus: "reading",
  receiptsLeftToday: 4,
};

const poll = (input: Partial<Parameters<typeof receiptPollState>[0]> = {}) =>
  receiptPollState({
    receiptId: ID,
    payment,
    error: null,
    elapsedMs: 2000,
    ...input,
  });

describe("receiptPollState", () => {
  test("receipt_id de outro envio → esperando", () => {
    expect(
      poll({
        payment: { ...payment, receiptId: "outro", receiptStatus: "approved" },
      })
    ).toBe("waiting");
  });

  test("reading → esperando", () => {
    expect(poll()).toBe("waiting");
  });

  test("sem resposta ainda → esperando", () => {
    expect(poll({ payment: null })).toBe("waiting");
  });

  test("approved → validado", () => {
    expect(poll({ payment: { ...payment, receiptStatus: "approved" } })).toBe(
      "approved"
    );
  });

  test("queued → foi para o Dono", () => {
    expect(poll({ payment: { ...payment, receiptStatus: "queued" } })).toBe(
      "queued"
    );
  });

  test("unreadable → ilegível", () => {
    expect(poll({ payment: { ...payment, receiptStatus: "unreadable" } })).toBe(
      "unreadable"
    );
  });

  test("erro not_in_event → foi para o Dono", () => {
    expect(poll({ error: new Error("not_in_event") })).toBe("queued");
  });

  test("outro erro da consulta → continua esperando", () => {
    expect(poll({ error: new Error("network_error") })).toBe("waiting");
  });

  test("15 s sem resultado → demorou", () => {
    expect(poll({ elapsedMs: RECEIPT_POLL_TIMEOUT_MS })).toBe("slow");
    expect(
      poll({
        elapsedMs: RECEIPT_POLL_TIMEOUT_MS,
        error: new Error("network_error"),
      })
    ).toBe("slow");
  });

  test("o resultado que chega junto com os 15 s vence o demorou", () => {
    expect(
      poll({
        elapsedMs: RECEIPT_POLL_TIMEOUT_MS,
        payment: { ...payment, receiptStatus: "approved" },
      })
    ).toBe("approved");
  });
});
