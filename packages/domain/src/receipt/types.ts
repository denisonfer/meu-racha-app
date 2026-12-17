import type { TPixKeyType } from "../pix";

/** O que a IA leu do print, no formato da `extraction` sem o `e2e_normalized` (esse vem do `TReceiptCheck`). */
export type TReceiptExtraction = {
  isPixReceipt: boolean;
  amountCents: number | null;
  /** Horário de São Paulo, sem fuso: "2026-12-10T19:42". */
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

export type TReceiptExpected = {
  /** Reais inteiros, como o `amount_due`. */
  amount: number;
  pixKey: string;
  pixKeyType: TPixKeyType;
  holder: string;
  /** ISO com fuso. */
  windowStart: string;
  windowEnd: string;
  /** Nome de quem está pagando: se o pagador lido for ele, nunca é `payer_is_member`. */
  playerName: string;
  otherMemberNames: string[];
};

/** Na ordem em que o primeiro motivo é escolhido. */
export type TReceiptReason =
  | "amount"
  | "date"
  | "recipient"
  | "scheduled"
  | "payer_is_member"
  | "id_format";

export type TReceiptFieldStatus = "ok" | "diverged" | "missing";

export type TReceiptCheck = {
  fields: {
    amount: TReceiptFieldStatus;
    date: TReceiptFieldStatus;
    recipient: TReceiptFieldStatus;
    scheduled: TReceiptFieldStatus;
    payer: TReceiptFieldStatus;
    e2eFormat: TReceiptFieldStatus;
  };
  firstReason: TReceiptReason | null;
  isUnreadable: boolean;
  e2eNormalized: string | null;
};
