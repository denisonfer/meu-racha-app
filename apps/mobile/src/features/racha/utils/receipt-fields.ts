import type { TReceipt } from "../racha-types";
import {
  RECEIPT_EXPECTED_DATE,
  RECEIPT_EXPECTED_ID_FORMAT,
  RECEIPT_EXPECTED_NOT_SCHEDULED,
  RECEIPT_FIELD_AMOUNT,
  RECEIPT_FIELD_DATE,
  RECEIPT_FIELD_ID,
  RECEIPT_FIELD_NOT_READ,
  RECEIPT_FIELD_RECIPIENT,
  RECEIPT_ID_USED_OTHER_RACHA,
  receiptExpectedAmount,
  receiptExpectedRecipient,
  receiptIdUsedBy,
  receiptScheduledFor,
} from "./racha-messages";

export type TReceiptFieldRow = {
  label: string;
  value: string;
  /** Preenchido quando o campo não bateu: a linha do esperado. */
  expected: string | null;
  isNumber: boolean;
};

const brl = (cents: number) =>
  cents % 100 === 0
    ? `R$ ${cents / 100}`
    : `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;

// `2026-12-10` (ou o começo de `2026-12-10T19:42`) → `10/12`
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

// o paid_at vem no horário de São Paulo, sem fuso; sem hora mostra só o dia
const dateTime = (paidAt: string) => {
  const time = paidAt.slice(11, 16);
  return time ? `${dayMonth(paidAt)} · ${time}` : dayMonth(paidAt);
};

/**
 * "O que o app leu" (CPC1 a CPC5), a partir do `checks.fields`. O agendado e o
 * ID já usado não têm linha própria: entram na data e no ID, como no design.
 */
export const receiptFieldRows = (
  receipt: TReceipt,
  rachaName: string
): TReceiptFieldRow[] => {
  const { checks, extraction: read, expected, usedBy } = receipt;
  if (!checks) return [];
  const { fields } = checks;

  const isScheduled = fields.scheduled === "diverged";
  const date: TReceiptFieldRow = isScheduled
    ? {
        label: RECEIPT_FIELD_DATE,
        value: read?.paidAt
          ? receiptScheduledFor(dayMonth(read.paidAt))
          : RECEIPT_FIELD_NOT_READ,
        expected: RECEIPT_EXPECTED_NOT_SCHEDULED,
        isNumber: false,
      }
    : {
        label: RECEIPT_FIELD_DATE,
        value: read?.paidAt ? dateTime(read.paidAt) : RECEIPT_FIELD_NOT_READ,
        expected: fields.date === "ok" ? null : RECEIPT_EXPECTED_DATE,
        isNumber: false,
      };

  const idExpected = usedBy
    ? "otherRacha" in usedBy
      ? RECEIPT_ID_USED_OTHER_RACHA
      : receiptIdUsedBy(
          usedBy.playerName,
          rachaName,
          dayMonth(usedBy.eventStartsOn)
        )
    : fields.e2eFormat === "ok"
      ? null
      : RECEIPT_EXPECTED_ID_FORMAT;

  return [
    {
      label: RECEIPT_FIELD_AMOUNT,
      value:
        read?.amountCents != null
          ? brl(read.amountCents)
          : RECEIPT_FIELD_NOT_READ,
      expected:
        fields.amount === "ok" ? null : receiptExpectedAmount(expected.amount),
      isNumber: read?.amountCents != null,
    },
    date,
    {
      label: RECEIPT_FIELD_RECIPIENT,
      // depois dos 30 dias o nome lido some; se bateu, ele era o Titular
      value:
        read?.recipientName ??
        (fields.recipient === "ok" ? expected.holder : RECEIPT_FIELD_NOT_READ),
      expected:
        fields.recipient === "ok"
          ? null
          : receiptExpectedRecipient(expected.holder),
      isNumber: false,
    },
    {
      label: RECEIPT_FIELD_ID,
      value: read?.endToEndId ?? RECEIPT_FIELD_NOT_READ,
      expected: idExpected,
      isNumber: false,
    },
  ];
};
