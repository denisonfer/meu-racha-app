// O que a read-receipt pede à IA e como lê a resposta. Sem import npm:, para o bun test.
// Os tipos espelham os de packages/domain/src/receipt/types.ts: o domain-receipt.js
// gerado não leva tipos, e o Deno não resolve o fonte do domínio.

export type TReceiptExtraction = {
  isPixReceipt: boolean;
  amountCents: number | null;
  paidAt: string | null;
  isScheduled: boolean;
  payerName: string | null;
  recipientName: string | null;
  recipientKey: string | null;
  recipientDocumentMasked: string | null;
  recipientInstitution: string | null;
  endToEndId: string | null;
  uncertainFields: string[];
};

type TFieldStatus = "ok" | "diverged" | "missing";

export type TReceiptCheck = {
  fields: {
    amount: TFieldStatus;
    date: TFieldStatus;
    recipient: TFieldStatus;
    scheduled: TFieldStatus;
    payer: TFieldStatus;
    e2eFormat: TFieldStatus;
  };
  firstReason: string | null;
  isUnreadable: boolean;
  e2eNormalized: string | null;
};

export const RECEIPT_SYSTEM = `Você lê comprovantes de transferência PIX de bancos brasileiros e devolve os campos pedidos.
Regras:
- amount_cents: o valor transferido em centavos (R$ 25,50 vira 2550).
- paid_at: data e hora da transação como aparecem, no formato AAAA-MM-DDTHH:MM (horário de Brasília).
- is_scheduled: true se o comprovante é de um PIX agendado, que ainda não foi feito; false se a transferência já aconteceu.
- recipient_key: a chave PIX do recebedor exatamente como aparece, inclusive asteriscos de mascaramento.
- recipient_document_masked: o CPF ou CNPJ do recebedor exatamente como aparece, inclusive asteriscos de mascaramento (ex.: ***.456.789-**).
- end_to_end_id: o identificador da transação (ID / E2E / "ID da transação"), copiado caractere por caractere. Costuma começar com "E" e ter 32 caracteres.
- bank_app: o banco ou app que gerou o comprovante.
- Campo que não aparece ou não dá para ler com certeza: null. Nunca complete por dedução.
- uncertain_fields: nomes dos campos que você leu mas não tem certeza.
- is_pix_receipt: false se a imagem não for um comprovante de PIX.`;

const nullableString = { type: ["string", "null"] };

// O do protótipo de 09/12 (prototypes/pix-receipt/run.ts), mais is_scheduled e
// recipient_document_masked.
export const RECEIPT_SCHEMA = {
  type: "object",
  properties: {
    is_pix_receipt: { type: "boolean" },
    bank_app: nullableString,
    amount_cents: { type: ["integer", "null"] },
    paid_at: nullableString,
    is_scheduled: { type: "boolean" },
    payer_name: nullableString,
    recipient_name: nullableString,
    recipient_key: nullableString,
    recipient_document_masked: nullableString,
    recipient_institution: nullableString,
    end_to_end_id: nullableString,
    uncertain_fields: { type: "array", items: { type: "string" } },
  },
  required: [
    "is_pix_receipt",
    "bank_app",
    "amount_cents",
    "paid_at",
    "is_scheduled",
    "payer_name",
    "recipient_name",
    "recipient_key",
    "recipient_document_masked",
    "recipient_institution",
    "end_to_end_id",
    "uncertain_fields",
  ],
  additionalProperties: false,
};

type TRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is TRecord =>
  typeof value === "object" && value !== null;

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

const UNREADABLE: TReceiptExtraction = {
  isPixReceipt: false,
  amountCents: null,
  paidAt: null,
  isScheduled: false,
  payerName: null,
  recipientName: null,
  recipientKey: null,
  recipientDocumentMasked: null,
  recipientInstitution: null,
  endToEndId: null,
  uncertainFields: [],
};

function jsonText(response: unknown): TRecord | null {
  // Recusa ou resposta cortada pode não seguir o esquema: vale como ilegível.
  if (!isRecord(response) || response.stop_reason !== "end_turn") return null;
  if (!Array.isArray(response.content)) return null;
  const block = response.content.find(
    (b) => isRecord(b) && b.type === "text" && typeof b.text === "string"
  );
  if (!block) return null;
  try {
    const parsed = JSON.parse(block.text);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** A resposta do Messages API (o objeto inteiro) para o formato do domínio. */
export function parseExtraction(raw: unknown): TReceiptExtraction {
  const r = jsonText(raw);
  if (!r) return UNREADABLE;
  return {
    isPixReceipt: r.is_pix_receipt === true,
    amountCents: Number.isInteger(r.amount_cents)
      ? (r.amount_cents as number)
      : null,
    paidAt: str(r.paid_at),
    isScheduled: r.is_scheduled === true,
    payerName: str(r.payer_name),
    recipientName: str(r.recipient_name),
    recipientKey: str(r.recipient_key),
    recipientDocumentMasked: str(r.recipient_document_masked),
    recipientInstitution: str(r.recipient_institution),
    endToEndId: str(r.end_to_end_id),
    uncertainFields: Array.isArray(r.uncertain_fields)
      ? r.uncertain_fields.filter((f): f is string => typeof f === "string")
      : [],
  };
}

/** Os argumentos do settle_receipt, no snake_case do contrato de dados. */
export function toSettleArgs(
  extraction: TReceiptExtraction,
  check: TReceiptCheck
) {
  return {
    p_extraction: {
      is_pix_receipt: extraction.isPixReceipt,
      amount_cents: extraction.amountCents,
      paid_at: extraction.paidAt,
      is_scheduled: extraction.isScheduled,
      payer_name: extraction.payerName,
      recipient_name: extraction.recipientName,
      recipient_key: extraction.recipientKey,
      recipient_document_masked: extraction.recipientDocumentMasked,
      recipient_institution: extraction.recipientInstitution,
      end_to_end_id: extraction.endToEndId,
      e2e_normalized: check.e2eNormalized,
      uncertain_fields: extraction.uncertainFields,
    },
    p_checks: {
      fields: {
        amount: check.fields.amount,
        date: check.fields.date,
        recipient: check.fields.recipient,
        scheduled: check.fields.scheduled,
        payer: check.fields.payer,
        e2e_format: check.fields.e2eFormat,
      },
      first_reason: check.firstReason,
      is_unreadable: check.isUnreadable,
    },
  };
}
