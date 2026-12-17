// packages/domain/src/pix/pix-key.ts
var UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
var EMAIL = /^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]+\.[\x21-\x3f\x41-\x7e]+$/;
var MOBILE_11 = /^[1-9]{2}9\d{8}$/;
function checkDigit(digits, weights) {
  const sum = weights.reduce((acc, weight, i) => acc + Number(digits[i]) * weight, 0);
  const rest = sum % 11;
  return rest < 2 ? 0 : 11 - rest;
}
var CPF_WEIGHTS = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
var CNPJ_WEIGHTS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
function hasValidCheckDigits(d, weights) {
  const n = weights.length;
  return checkDigit(d, weights.slice(1)) === Number(d[n - 1]) && checkDigit(d, weights) === Number(d[n]);
}
function isCpf(d) {
  return /^\d{11}$/.test(d) && !/^(\d)\1+$/.test(d) && hasValidCheckDigits(d, CPF_WEIGHTS);
}
function isCnpj(d) {
  return /^\d{14}$/.test(d) && !/^(\d)\1+$/.test(d) && hasValidCheckDigits(d, CNPJ_WEIGHTS);
}
function normalizePixKey(raw) {
  const text = raw.trim();
  if (!text)
    return null;
  if (text.includes("@")) {
    const email = text.toLowerCase();
    return email.length <= 77 && EMAIL.test(email) ? { key: email, type: "email" } : null;
  }
  const lower = text.toLowerCase();
  if (UUID_V4.test(lower))
    return { key: lower, type: "random" };
  if (!/^[\d\s().+/-]+$/.test(text))
    return null;
  const digits = text.replace(/\D/g, "");
  const phone = (national) => MOBILE_11.test(national) ? { key: `+55${national}`, type: "phone" } : null;
  if (text.startsWith("+"))
    return digits.startsWith("55") ? phone(digits.slice(2)) : null;
  if (/[()\s]/.test(text) && digits.length === 11)
    return phone(digits);
  if (isCpf(digits))
    return { key: digits, type: "cpf" };
  if (isCnpj(digits))
    return { key: digits, type: "cnpj" };
  return /^\d{11}$/.test(text) ? phone(digits) : null;
}
// packages/domain/src/pix/br-code.ts
function removeAccents(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}
// packages/domain/src/receipt/compare.ts
var E2E_FORMAT = /^E\d{8}\d{12}[A-Z0-9]{11}$/;
var PAID_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
function normalizeE2e(id) {
  return id.replace(/[lIL]/g, "1").replace(/[oO]/g, "0").toUpperCase();
}
function tokens(name) {
  return removeAccents(name).toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean);
}
function tokenMatches(a, b) {
  return a === b || a.length === 1 && b.startsWith(a) || b.length === 1 && a.startsWith(b);
}
function nameMatches(read, holder) {
  const a = tokens(read);
  const b = tokens(holder);
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === 0 || short[0] !== long[0])
    return false;
  let from = 1;
  for (const token of short.slice(1)) {
    const at = long.findIndex((t, i) => i >= from && tokenMatches(token, t));
    if (at < 0)
      return false;
    from = at + 1;
  }
  return true;
}
function recipientNameMatches(read, holder) {
  const a = tokens(read);
  const b = tokens(holder);
  if (a.length < 2 || b.length < 2 || !nameMatches(read, holder))
    return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short[short.length - 1] === long[long.length - 1];
}
function amountStatus(expected, read) {
  if (read.amountCents == null)
    return "missing";
  return read.amountCents === expected.amount * 100 ? "ok" : "diverged";
}
function dateStatus(expected, read) {
  if (!read.paidAt || !PAID_AT.test(read.paidAt))
    return "missing";
  const paid = Date.parse(`${read.paidAt}-03:00`);
  if (Number.isNaN(paid))
    return "missing";
  const [y, mo, d, h, mi] = read.paidAt.split(/[-T:]/).map(Number);
  const back = new Date(paid - 3 * 3600000);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() + 1 !== mo || back.getUTCDate() !== d || back.getUTCHours() !== h || back.getUTCMinutes() !== mi)
    return "missing";
  return paid >= Date.parse(expected.windowStart) && paid <= Date.parse(expected.windowEnd) ? "ok" : "diverged";
}
function recipientStatus(expected, read) {
  const { recipientKey, recipientDocumentMasked, recipientName } = read;
  if (!recipientKey && !recipientDocumentMasked && !recipientName)
    return "missing";
  if (recipientKey && normalizePixKey(recipientKey)?.key === expected.pixKey)
    return "ok";
  if (recipientDocumentMasked && expected.pixKeyType === "cpf" && recipientDocumentMasked.replace(/\D/g, "") === expected.pixKey.slice(3, 9))
    return "ok";
  return recipientName && recipientNameMatches(recipientName, expected.holder) ? "ok" : "diverged";
}
function payerStatus(expected, read) {
  const payer = read.payerName;
  if (!payer || nameMatches(payer, expected.playerName))
    return "ok";
  return expected.otherMemberNames.some((name) => nameMatches(payer, name)) ? "diverged" : "ok";
}
function compareReceipt(expected, extraction) {
  const e2eNormalized = extraction.endToEndId ? normalizeE2e(extraction.endToEndId) : null;
  const fields = {
    amount: amountStatus(expected, extraction),
    date: dateStatus(expected, extraction),
    recipient: recipientStatus(expected, extraction),
    scheduled: extraction.isScheduled ? "diverged" : "ok",
    payer: payerStatus(expected, extraction),
    e2eFormat: !e2eNormalized ? "missing" : E2E_FORMAT.test(e2eNormalized) ? "ok" : "diverged"
  };
  const byReason = [
    ["amount", fields.amount],
    ["date", fields.date],
    ["recipient", fields.recipient],
    ["scheduled", fields.scheduled],
    ["payer_is_member", fields.payer],
    ["id_format", fields.e2eFormat]
  ];
  return {
    fields,
    firstReason: byReason.find(([, status]) => status !== "ok")?.[0] ?? null,
    isUnreadable: !extraction.isPixReceipt || extraction.amountCents == null || !extraction.endToEndId,
    e2eNormalized
  };
}
export {
  compareReceipt,
  nameMatches,
  normalizeE2e
};
