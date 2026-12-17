import { describe, expect, test } from "bun:test";
import { compareReceipt } from "../_shared/domain-receipt.js";
import { parseExtraction, toSettleArgs } from "./extract";

// Tudo inventado: nenhum dado vem de comprovante real.
const read = {
  is_pix_receipt: true,
  bank_app: "Banco Exemplo",
  amount_cents: 2500,
  paid_at: "2026-12-10T19:42",
  is_scheduled: false,
  payer_name: "MARIA S SOUZA",
  recipient_name: "ANA P SOUZA",
  recipient_key: "ana@exemplo.com",
  recipient_document_masked: null,
  recipient_institution: "Banco Exemplo",
  end_to_end_id: "E12345678202612101942aBcDeFgHiJk",
  uncertain_fields: ["payer_name"],
};

const message = (text: string, stop_reason = "end_turn") => ({
  stop_reason,
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text },
  ],
});

const expected = {
  amount: 25,
  pixKey: "ana@exemplo.com",
  pixKeyType: "email",
  holder: "Ana Paula Souza",
  windowStart: "2026-12-09T12:00:00+00:00",
  windowEnd: "2026-12-12T23:00:00+00:00",
  playerName: "Maria Silva Souza",
  otherMemberNames: ["Carlos Eduardo"],
};

describe("parseExtraction", () => {
  test("resposta completa vira TReceiptExtraction", () => {
    expect(parseExtraction(message(JSON.stringify(read)))).toEqual({
      isPixReceipt: true,
      amountCents: 2500,
      paidAt: "2026-12-10T19:42",
      isScheduled: false,
      payerName: "MARIA S SOUZA",
      recipientName: "ANA P SOUZA",
      recipientKey: "ana@exemplo.com",
      recipientDocumentMasked: null,
      recipientInstitution: "Banco Exemplo",
      endToEndId: "E12345678202612101942aBcDeFgHiJk",
      uncertainFields: ["payer_name"],
    });
  });

  test("resposta sem o ID dá ID nulo", () => {
    const extraction = parseExtraction(
      message(JSON.stringify({ ...read, end_to_end_id: null }))
    );
    expect(extraction.endToEndId).toBeNull();
    expect(extraction.isPixReceipt).toBe(true);
    expect(extraction.amountCents).toBe(2500);
  });

  test("recusa do modelo dá isPixReceipt falso", () => {
    const extraction = parseExtraction(message("Não posso ajudar.", "refusal"));
    expect(extraction.isPixReceipt).toBe(false);
    expect(extraction.endToEndId).toBeNull();
    expect(extraction.amountCents).toBeNull();
  });

  test("resposta cortada ou fora do esquema vira ilegível, sem lançar", () => {
    expect(
      parseExtraction(message('{"is_pix_receipt": tr', "max_tokens"))
        .isPixReceipt
    ).toBe(false);
    expect(parseExtraction(null).isPixReceipt).toBe(false);
    const wrongTypes = parseExtraction(
      message(JSON.stringify({ ...read, amount_cents: "25,00", paid_at: 5 }))
    );
    expect(wrongTypes.amountCents).toBeNull();
    expect(wrongTypes.paidAt).toBeNull();
  });
});

describe("toSettleArgs", () => {
  test("leitura legível vai ao settle_receipt em snake_case, com o e2e_normalized na extraction", () => {
    const extraction = parseExtraction(message(JSON.stringify(read)));
    const { p_extraction, p_checks } = toSettleArgs(
      extraction,
      compareReceipt(expected, extraction)
    );
    expect(p_checks).toEqual({
      fields: {
        amount: "ok",
        date: "ok",
        recipient: "ok",
        scheduled: "ok",
        payer: "ok",
        e2e_format: "ok",
      },
      first_reason: null,
      is_unreadable: false,
    });
    expect(p_extraction).toEqual({
      is_pix_receipt: true,
      amount_cents: 2500,
      paid_at: "2026-12-10T19:42",
      is_scheduled: false,
      payer_name: "MARIA S SOUZA",
      recipient_name: "ANA P SOUZA",
      recipient_key: "ana@exemplo.com",
      recipient_document_masked: null,
      recipient_institution: "Banco Exemplo",
      end_to_end_id: "E12345678202612101942aBcDeFgHiJk",
      e2e_normalized: "E12345678202612101942ABCDEFGHIJK",
      uncertain_fields: ["payer_name"],
    });
  });

  test("leitura ilegível manda is_unreadable verdadeiro e sem ID", () => {
    const extraction = parseExtraction(message("", "refusal"));
    const { p_extraction, p_checks } = toSettleArgs(
      extraction,
      compareReceipt(expected, extraction)
    );
    expect(p_checks.is_unreadable).toBe(true);
    expect(p_extraction.e2e_normalized).toBeNull();
  });
});
