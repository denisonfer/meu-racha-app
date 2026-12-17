import { normalizePixKey, removeAccents } from "../pix";
import type {
  TReceiptCheck,
  TReceiptExpected,
  TReceiptExtraction,
  TReceiptFieldStatus,
  TReceiptReason,
} from "./types";

// E + ISPB (8) + AAAAMMDDHHMM (12) + 11 alfanuméricos = 32 caracteres.
const E2E_FORMAT = /^E\d{8}\d{12}[A-Z0-9]{11}$/;
const PAID_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** Troca as letras que a fonte do banco confunde (l/I/L e o/O) por dígitos. */
export function normalizeE2e(id: string): string {
  return id.replace(/[lIL]/g, "1").replace(/[oO]/g, "0").toUpperCase();
}

function tokens(name: string): string[] {
  return removeAccents(name)
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function tokenMatches(a: string, b: string): boolean {
  return (
    a === b ||
    (a.length === 1 && b.startsWith(a)) ||
    (b.length === 1 && a.startsWith(b))
  );
}

/**
 * O lado mais curto precisa caber, em ordem, no mais longo; inicial vale como abreviação.
 * O primeiro nome não abrevia, para "A SOUZA" não bater com qualquer Souza.
 */
export function nameMatches(read: string, holder: string): boolean {
  const a = tokens(read);
  const b = tokens(holder);
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === 0 || short[0] !== long[0]) return false;
  let from = 1;
  for (const token of short.slice(1)) {
    const at = long.findIndex((t, i) => i >= from && tokenMatches(token, t));
    if (at < 0) return false;
    from = at + 1;
  }
  return true;
}

/**
 * Só o nome confere o recebedor: exige nome e sobrenome, e o último sobrenome por inteiro
 * (inicial não basta), para "ANA" ou "ANA PAULA" não valerem para qualquer Ana Paula Souza.
 */
function recipientNameMatches(read: string, holder: string): boolean {
  const a = tokens(read);
  const b = tokens(holder);
  if (a.length < 2 || b.length < 2 || !nameMatches(read, holder)) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short[short.length - 1] === long[long.length - 1];
}

function amountStatus(
  expected: TReceiptExpected,
  read: TReceiptExtraction
): TReceiptFieldStatus {
  if (read.amountCents == null) return "missing";
  return read.amountCents === expected.amount * 100 ? "ok" : "diverged";
}

// ponytail: Brasil sem horário de verão desde 2019, então -03:00 fixo; voltando o horário de verão, trocar por Intl.
function dateStatus(
  expected: TReceiptExpected,
  read: TReceiptExtraction
): TReceiptFieldStatus {
  if (!read.paidAt || !PAID_AT.test(read.paidAt)) return "missing";
  const paid = Date.parse(`${read.paidAt}-03:00`);
  if (Number.isNaN(paid)) return "missing";
  // O parser rola "02-30" para março: a data lida tem que voltar igual.
  const [y, mo, d, h, mi] = read.paidAt.split(/[-T:]/).map(Number);
  const back = new Date(paid - 3 * 3600_000);
  if (
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() + 1 !== mo ||
    back.getUTCDate() !== d ||
    back.getUTCHours() !== h ||
    back.getUTCMinutes() !== mi
  )
    return "missing";
  return paid >= Date.parse(expected.windowStart) &&
    paid <= Date.parse(expected.windowEnd)
    ? "ok"
    : "diverged";
}

function recipientStatus(
  expected: TReceiptExpected,
  read: TReceiptExtraction
): TReceiptFieldStatus {
  const { recipientKey, recipientDocumentMasked, recipientName } = read;
  if (!recipientKey && !recipientDocumentMasked && !recipientName)
    return "missing";
  if (recipientKey && normalizePixKey(recipientKey)?.key === expected.pixKey)
    return "ok";
  // O mesmo recorte do maskPixKey: dígitos 4 a 9 do CPF.
  if (
    recipientDocumentMasked &&
    expected.pixKeyType === "cpf" &&
    recipientDocumentMasked.replace(/\D/g, "") === expected.pixKey.slice(3, 9)
  )
    return "ok";
  return recipientName && recipientNameMatches(recipientName, expected.holder)
    ? "ok"
    : "diverged";
}

function payerStatus(
  expected: TReceiptExpected,
  read: TReceiptExtraction
): TReceiptFieldStatus {
  const payer = read.payerName;
  if (!payer || nameMatches(payer, expected.playerName)) return "ok";
  return expected.otherMemberNames.some((name) => nameMatches(payer, name))
    ? "diverged"
    : "ok";
}

export function compareReceipt(
  expected: TReceiptExpected,
  extraction: TReceiptExtraction
): TReceiptCheck {
  const e2eNormalized = extraction.endToEndId
    ? normalizeE2e(extraction.endToEndId)
    : null;
  const fields: TReceiptCheck["fields"] = {
    amount: amountStatus(expected, extraction),
    date: dateStatus(expected, extraction),
    recipient: recipientStatus(expected, extraction),
    scheduled: extraction.isScheduled ? "diverged" : "ok",
    payer: payerStatus(expected, extraction),
    e2eFormat: !e2eNormalized
      ? "missing"
      : E2E_FORMAT.test(e2eNormalized)
        ? "ok"
        : "diverged",
  };
  const byReason: [TReceiptReason, TReceiptFieldStatus][] = [
    ["amount", fields.amount],
    ["date", fields.date],
    ["recipient", fields.recipient],
    ["scheduled", fields.scheduled],
    ["payer_is_member", fields.payer],
    ["id_format", fields.e2eFormat],
  ];
  return {
    fields,
    firstReason: byReason.find(([, status]) => status !== "ok")?.[0] ?? null,
    isUnreadable:
      !extraction.isPixReceipt ||
      extraction.amountCents == null ||
      !extraction.endToEndId,
    e2eNormalized,
  };
}
