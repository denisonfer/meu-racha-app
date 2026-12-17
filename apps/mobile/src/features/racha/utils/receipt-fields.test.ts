import { describe, expect, test } from "bun:test";
import type { TReceipt } from "../racha-types";
import { receiptFieldRows } from "./receipt-fields";

const ok = {
  amount: "ok",
  date: "ok",
  recipient: "ok",
  scheduled: "ok",
  payer: "ok",
  e2eFormat: "ok",
} as const;

const receipt = (over: Partial<TReceipt> = {}): TReceipt => ({
  id: "r1",
  status: "queued",
  reason: null,
  createdAt: "2026-12-09T22:42:00Z",
  objectPath: "p/1.jpg",
  imageDeletedAt: null,
  expected: {
    amount: 13,
    pixKey: "ana@exemplo.com",
    pixKeyType: "email",
    holder: "Ana Paula",
  },
  extraction: {
    isPixReceipt: true,
    amountCents: 1300,
    paidAt: "2026-12-09T19:42",
    isScheduled: false,
    payerName: "MARIA S",
    recipientName: "ANA P SOUZA",
    recipientKey: "ana@exemplo.com",
    recipientDocumentMasked: null,
    recipientInstitution: null,
    endToEndId: "E123",
    uncertainFields: [],
  },
  checks: { fields: ok, firstReason: null, isUnreadable: false },
  player: { id: "p1", name: "Superman" },
  usedBy: null,
  eventId: "e1",
  eventState: "open",
  ...over,
});

const values = (r: TReceipt) =>
  receiptFieldRows(r, "Racha de Terça").map((row) => [row.value, row.expected]);

describe("receiptFieldRows", () => {
  test("tudo bateu: quatro linhas sem esperado", () => {
    expect(values(receipt())).toEqual([
      ["R$ 13", null],
      ["09/12 · 19:42", null],
      ["ANA P SOUZA", null],
      ["E123", null],
    ]);
  });

  test("valor diferente (CPC1) e centavos", () => {
    const r = receipt({
      checks: {
        fields: { ...ok, amount: "diverged" },
        firstReason: "amount",
        isUnreadable: false,
      },
    });
    r.extraction!.amountCents = 2650;
    expect(values(r)[0]).toEqual(["R$ 26,50", "esperado R$ 13"]);
  });

  test("ID já usado no mesmo Racha e em outro (CPC2)", () => {
    expect(
      values(
        receipt({
          usedBy: { playerName: "Batman", eventStartsOn: "2026-12-02" },
        })
      )[3]
    ).toEqual(["E123", "já usado por Batman · Racha de Terça, 02/12"]);
    expect(values(receipt({ usedBy: { otherRacha: true } }))[3]).toEqual([
      "E123",
      "já usado em outro Racha",
    ]);
  });

  test("agendado vai na linha da data (CPC3)", () => {
    const r = receipt({
      checks: {
        fields: { ...ok, scheduled: "diverged" },
        firstReason: "scheduled",
        isUnreadable: false,
      },
    });
    r.extraction!.paidAt = "2026-12-10T08:00";
    expect(values(r)[1]).toEqual([
      "Agendado para 10/12",
      "esperado: feito até hoje",
    ]);
  });

  test("imagem apagada: o recebedor que bateu vira o Titular (CPC5)", () => {
    const r = receipt();
    r.extraction!.recipientName = null;
    expect(values(r)[2]).toEqual(["Ana Paula", null]);
  });

  test("campo não lido e data sem hora", () => {
    const r = receipt({
      checks: {
        fields: { ...ok, amount: "missing", date: "missing" },
        firstReason: "amount",
        isUnreadable: false,
      },
    });
    r.extraction!.amountCents = null;
    r.extraction!.paidAt = "2026-12-09";
    expect(values(r).slice(0, 2)).toEqual([
      ["Não lido", "esperado R$ 13"],
      ["09/12", "esperado: na janela do Evento"],
    ]);
  });

  test("sem conferência (leitura falhou), sem linhas", () => {
    expect(
      receiptFieldRows(receipt({ checks: null, extraction: null }), "R")
    ).toEqual([]);
  });
});
