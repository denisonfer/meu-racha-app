import { buildPixBrCode } from "@meu-racha/domain";
import type { TPayment } from "../racha-types";
import { PAY_DUE, PAY_ROW_CREDIT, PAY_ROW_DAILY } from "./racha-messages";

export type TPaymentRow = { label: string; value: string; isTotal?: boolean };

export type TPaymentView = {
  kind: "due" | "coveredByCredit" | "noKey" | "paid" | "exempt";
  /** Goleiro que não paga neste Evento, mas já pagou ou enviou comprovante. */
  isExempt: boolean;
  amountDue: number;
  /** Crédito que sobra depois de pagar a diária (só em `coveredByCredit`). */
  creditLeft: number;
  rows: TPaymentRow[];
  brCode: string | null;
  /** Seção "Já fez o PIX?": o teto mostra o aviso no lugar do botão. */
  receiptSection: "available" | "limit" | "hidden";
  /** Cartão "Seu pagamento": `hidden` é o pago manual, como hoje. */
  receiptCard: "default" | "awaitingOwner" | "paidViaReceipt" | "hidden";
};

type TReceiptState = Pick<
  TPaymentView,
  "receiptSection" | "receiptCard" | "isExempt"
>;

const reais = (value: number) => `R$ ${value}`;

function receiptState(payment: TPayment): TReceiptState {
  const { receiptBlockReason: reason, receiptStatus: status } = payment;
  const isExempt = reason === "payment_exempt";
  const receiptSection =
    reason == null
      ? "available"
      : reason === "receipt_daily_limit"
        ? "limit"
        : "hidden";
  // o banco devolve o status do último envio mesmo depois de decidido: só conta
  // quando o pago veio dele
  const receiptCard = payment.isPaid
    ? status === "approved" || status === "confirmed"
      ? "paidViaReceipt"
      : "hidden"
    : status === "reading" || status === "queued"
      ? "awaitingOwner"
      : isExempt
        ? "hidden"
        : "default";
  return { receiptSection, receiptCard, isExempt };
}

export function paymentView(payment: TPayment): TPaymentView {
  const receipt = receiptState(payment);
  const { dailyPrice, amountDue, pixKey, pixKeyType } = payment;

  // o banco devolve o valor devido mesmo depois de pago: is_paid decide primeiro
  if (payment.isPaid) {
    return {
      kind: "paid",
      amountDue: 0,
      creditLeft: 0,
      rows: [],
      brCode: null,
      ...receipt,
    };
  }

  // o valor devido vem zero: sem isto pareceria coberto por Crédito
  if (receipt.isExempt) {
    return {
      kind: "exempt",
      amountDue: 0,
      creditLeft: 0,
      rows: [],
      brCode: null,
      ...receipt,
    };
  }

  const creditApplied = dailyPrice - amountDue;
  const total: TPaymentRow = {
    label: PAY_DUE,
    value: reais(amountDue),
    isTotal: true,
  };
  const rows: TPaymentRow[] =
    creditApplied > 0
      ? [
          { label: PAY_ROW_DAILY, value: reais(dailyPrice) },
          { label: PAY_ROW_CREDIT, value: `−${reais(creditApplied)}` },
          total,
        ]
      : [total];

  if (amountDue <= 0) {
    return {
      kind: "coveredByCredit",
      amountDue: 0,
      creditLeft: payment.creditBalance - dailyPrice,
      rows,
      brCode: null,
      ...receipt,
    };
  }
  if (!pixKey || !pixKeyType) {
    return {
      kind: "noKey",
      amountDue,
      creditLeft: 0,
      rows,
      brCode: null,
      ...receipt,
    };
  }
  return {
    kind: "due",
    amountDue,
    creditLeft: 0,
    rows,
    brCode: buildPixBrCode({
      key: pixKey,
      name: payment.recipientName,
      amountCents: amountDue * 100,
    }),
    ...receipt,
  };
}
