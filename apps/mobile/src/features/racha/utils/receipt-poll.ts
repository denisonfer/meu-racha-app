import type { TPayment } from "../racha-types";

export const RECEIPT_POLL_INTERVAL_MS = 2000;
export const RECEIPT_POLL_TIMEOUT_MS = 15_000;

export type TReceiptPollState =
  "waiting" | "approved" | "queued" | "unreadable" | "slow";

type TReceiptPollInput = {
  /** Id devolvido pelo `start_receipt` deste envio. */
  receiptId: string;
  payment: TPayment | null;
  error: Error | null;
  elapsedMs: number;
};

function settled({
  receiptId,
  payment,
  error,
}: TReceiptPollInput): TReceiptPollState {
  // a pessoa saiu da Presença durante a leitura: o settle_receipt põe na fila
  if (error?.message === "not_in_event") return "queued";
  // o get_payment devolve o último envio: um id diferente é de antes deste
  if (!payment || payment.receiptId !== receiptId) return "waiting";
  switch (payment.receiptStatus) {
    case "reading":
    case null:
      return "waiting";
    case "approved":
    case "confirmed":
      return "approved";
    case "unreadable":
      return "unreadable";
    default:
      return "queued";
  }
}

export function receiptPollState(input: TReceiptPollInput): TReceiptPollState {
  const state = settled(input);
  return state === "waiting" && input.elapsedMs >= RECEIPT_POLL_TIMEOUT_MS
    ? "slow"
    : state;
}
