import { describe, expect, test } from "bun:test";
import { compareReceipt, nameMatches, normalizeE2e } from "./compare";
import type { TReceiptExpected, TReceiptExtraction } from "./types";

const expected: TReceiptExpected = {
  amount: 25,
  pixKey: "52998224725",
  pixKeyType: "cpf",
  holder: "Ana Paula Souza",
  windowStart: "2026-12-10T12:00:00-03:00",
  windowEnd: "2026-12-12T20:00:00-03:00",
  playerName: "Maria Souza",
  otherMemberNames: ["Carlos", "Pedro Alves"],
};

const read: TReceiptExtraction = {
  isPixReceipt: true,
  amountCents: 2500,
  paidAt: "2026-12-10T19:42",
  isScheduled: false,
  payerName: "MARIA S SOUZA",
  recipientName: "ANA P SOUZA",
  recipientKey: null,
  recipientDocumentMasked: null,
  recipientInstitution: "Banco Exemplo",
  endToEndId: "E12345678202612101942aBcDeFgHiJk",
  uncertainFields: [],
};

const check = (
  over: Partial<TReceiptExtraction> = {},
  exp: Partial<TReceiptExpected> = {}
) => compareReceipt({ ...expected, ...exp }, { ...read, ...over });

describe("compareReceipt", () => {
  test("tudo bate", () => {
    const result = check();
    expect(result.firstReason).toBeNull();
    expect(result.isUnreadable).toBe(false);
    expect(Object.values(result.fields).every((s) => s === "ok")).toBe(true);
  });

  test("valor: 2500 centavos contra 25 reais é ok; R$ 25 contra R$ 20 diverge", () => {
    expect(check().fields.amount).toBe("ok");
    const result = check({}, { amount: 20 });
    expect(result.fields.amount).toBe("diverged");
    expect(result.firstReason).toBe("amount");
  });

  test("valor e data divergentes juntos: o primeiro motivo é o valor", () => {
    expect(
      check({ amountCents: 100, paidAt: "2026-12-01T10:00" }).firstReason
    ).toBe("amount");
  });

  test("data um minuto antes da criação do Evento, em São Paulo, diverge", () => {
    expect(check({ paidAt: "2026-12-10T11:59" }).firstReason).toBe("date");
    expect(check({ paidAt: "2026-12-10T12:00" }).fields.date).toBe("ok");
    expect(check({ paidAt: "2026-12-12T20:01" }).firstReason).toBe("date");
  });

  test("data sem hora ou ilegível vale missing, sem lançar", () => {
    for (const paidAt of [
      "2026-12-10",
      "ontem",
      "2026-13-40T10:00",
      "2026-02-30T10:00",
      null,
    ]) {
      const result = check({ paidAt });
      expect(result.fields.date).toBe("missing");
      expect(result.firstReason).toBe("date");
    }
  });

  test("recebedor só pelo nome exige nome e sobrenome inteiro", () => {
    const by = (recipientName: string, holder = "Ana Paula Souza") =>
      check({ recipientName }, { holder }).fields.recipient;
    expect(by("ANA")).toBe("diverged");
    expect(by("ANA SOUZA")).toBe("ok");
    expect(by("ANA P SOUZA")).toBe("ok");
    expect(by("ANA PAULA")).toBe("diverged");
    expect(by("ANA PAULA S")).toBe("diverged");
    expect(by("ANA", "Ana")).toBe("diverged");
  });

  test("recebedor: nome abreviado do Titular", () => {
    expect(check().fields.recipient).toBe("ok");
    expect(check({ recipientName: "Outra Pessoa" }).firstReason).toBe(
      "recipient"
    );
  });

  test("recebedor: CPF mascarado com os dígitos do meio iguais", () => {
    const result = check({
      recipientName: null,
      recipientDocumentMasked: "***.982.247-**",
    });
    expect(result.fields.recipient).toBe("ok");
    expect(
      check({ recipientName: null, recipientDocumentMasked: "***.111.222-**" })
        .fields.recipient
    ).toBe("diverged");
  });

  test("recebedor: chave de e-mail em maiúsculas, telefone com máscara e aleatória", () => {
    const base = { recipientName: null };
    expect(
      check(
        { ...base, recipientKey: "ANA@Exemplo.com" },
        { pixKey: "ana@exemplo.com", pixKeyType: "email" }
      ).fields.recipient
    ).toBe("ok");
    expect(
      check(
        { ...base, recipientKey: "(11) 91234-5678" },
        { pixKey: "+5511912345678", pixKeyType: "phone" }
      ).fields.recipient
    ).toBe("ok");
    const uuid = "123e4567-e89b-42d3-a456-426614174000";
    expect(
      check(
        { ...base, recipientKey: uuid.toUpperCase() },
        { pixKey: uuid, pixKeyType: "random" }
      ).fields.recipient
    ).toBe("ok");
  });

  test("data exatamente igual ao fim da janela é ok (janela inclusiva)", () => {
    expect(check({ paidAt: "2026-12-12T20:00" }).fields.date).toBe("ok");
  });

  test("recebedor: nada lido vale missing", () => {
    const result = check({
      recipientName: null,
      recipientKey: null,
      recipientDocumentMasked: null,
    });
    expect(result.fields.recipient).toBe("missing");
    expect(result.firstReason).toBe("recipient");
  });

  test("ID ausente vale e2eFormat missing", () => {
    const result = check({ endToEndId: null });
    expect(result.fields.e2eFormat).toBe("missing");
    expect(result.e2eNormalized).toBeNull();
  });

  test("agendado vai para a fila", () => {
    expect(check({ isScheduled: true }).firstReason).toBe("scheduled");
  });

  test("pagador com o nome de outro Membro", () => {
    const result = check({ payerName: "PEDRO ALVES" });
    expect(result.fields.payer).toBe("diverged");
    expect(result.firstReason).toBe("payer_is_member");
  });

  test("pagador que não é Membro passa", () => {
    expect(check({ payerName: "JOAO DA SILVA" }).fields.payer).toBe("ok");
  });

  test("apelido em comum: o próprio jogador nunca vira payer_is_member", () => {
    const result = check(
      { payerName: "CARLOS E LIMA" },
      { playerName: "Carlos Eduardo" }
    );
    expect(result.fields.payer).toBe("ok");
    expect(result.firstReason).toBeNull();
  });

  test("ID com um dígito a mais vai para id_format", () => {
    const result = check({ endToEndId: `${read.endToEndId}7` });
    expect(result.fields.e2eFormat).toBe("diverged");
    expect(result.firstReason).toBe("id_format");
  });

  test("ID com I no lugar de l tem o mesmo e2eNormalized", () => {
    const a = check({ endToEndId: "E12345678202612101942aBcDeFgHlJk" });
    const b = check({ endToEndId: "E12345678202612101942aBcDeFgHIJk" });
    expect(a.e2eNormalized).toBe(b.e2eNormalized);
    expect(a.fields.e2eFormat).toBe("ok");
  });

  test("ilegível: sem valor, sem ID, ou não é comprovante PIX", () => {
    expect(check({ amountCents: null }).isUnreadable).toBe(true);
    expect(check({ endToEndId: null }).isUnreadable).toBe(true);
    expect(check({ isPixReceipt: false }).isUnreadable).toBe(true);
  });
});

describe("normalizeE2e", () => {
  test("troca l, I, L por 1 e o, O por 0, em maiúsculas", () => {
    expect(normalizeE2e("EabLoOlI")).toBe("EAB10011");
  });
});

describe("nameMatches", () => {
  test("ignora acento e caixa e aceita abreviação", () => {
    expect(nameMatches("ANA P SOUZA", "Ana Paula Souza")).toBe(true);
    expect(nameMatches("JOSÉ ÁLVARO", "jose alvaro")).toBe(true);
  });

  test("recusa nome diferente ou só o sobrenome", () => {
    expect(nameMatches("A SOUZA", "Ana Paula Souza")).toBe(false);
    expect(nameMatches("Souza", "Ana Paula Souza")).toBe(false);
    expect(nameMatches("", "Ana")).toBe(false);
  });
});
