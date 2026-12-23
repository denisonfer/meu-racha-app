import { maskPixKey, pixKeyTypeLabel } from "@meu-racha/domain";
import * as Clipboard from "expo-clipboard";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { useToast } from "@/ui/components";
import { usePayment } from "../../hooks/use-payment";
import { useOpenEvents } from "../../hooks/use-open-events";
import { useRacha } from "../../hooks/use-racha";
import { paymentView } from "../../utils/payment-view";
import {
  payKeyLine,
  payRecipient,
  PAY_COPIED,
  PAY_EXEMPT_PAID_TEXT,
  PAY_EXEMPT_RECEIPT_TEXT,
  PAY_EXEMPT_TEXT,
  PAY_PAID_TEXT,
} from "../../utils/racha-messages";

export function usePayScreen() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const { data: racha } = useRacha(id);
  const { data: events } = useOpenEvents(id);
  const paymentQuery = usePayment(id, eventId);
  const showToast = useToast();
  const [failedCode, setFailedCode] = useState<string | null>(null);

  const { refetch } = paymentQuery;
  // volta do app do banco: o Dono/Admin pode ter marcado "pagou" nesse meio-tempo
  useFocusEffect(
    useCallback(() => {
      void refetch({ cancelRefetch: false });
    }, [refetch])
  );

  const payment = paymentQuery.data;
  const view = payment ? paymentView(payment) : null;
  const event = events?.find((item) => item.id === eventId);
  // sem pagamento nem comprovante, o banco responde com o código em vez dos dados
  const isExemptError = paymentQuery.error?.message === "payment_exempt";
  const brCode = view?.brCode ?? null;

  const copy = async () => {
    if (!brCode) return;
    await Clipboard.setStringAsync(brCode);
    showToast(PAY_COPIED, "success");
  };

  return {
    isLoading: paymentQuery.isPending,
    isError: paymentQuery.isError && !isExemptError,
    retry: () => void paymentQuery.refetch(),
    isRetrying: paymentQuery.isRefetching,
    context:
      racha && event
        ? `${racha.name} · ${event.startsOn.slice(8, 10)}/${event.startsOn.slice(5, 7)}`
        : (racha?.name ?? ""),
    kind: isExemptError ? ("exempt" as const) : (view?.kind ?? null),
    isExempt: isExemptError || (view?.isExempt ?? false),
    exemptText:
      view?.receiptCard === "awaitingOwner"
        ? PAY_EXEMPT_RECEIPT_TEXT
        : PAY_EXEMPT_TEXT,
    paidText: view?.isExempt ? PAY_EXEMPT_PAID_TEXT : PAY_PAID_TEXT,
    isWaitlisted: payment?.isWaitlisted ?? false,
    amountText: view ? `R$ ${view.amountDue}` : "",
    creditLeft: view?.creditLeft ?? 0,
    rows: view?.rows ?? [],
    recipient: payment ? payRecipient(payment.recipientName) : "",
    keyLine:
      payment?.pixKey && payment.pixKeyType
        ? payKeyLine(
            pixKeyTypeLabel(payment.pixKeyType),
            maskPixKey(payment.pixKey, payment.pixKeyType)
          )
        : null,
    brCode,
    // o QR que falhou vale para este código; um valor novo tenta de novo
    isQrFailed: brCode !== null && failedCode === brCode,
    onQrError: () => setFailedCode(brCode),
    copy: () => void copy(),
    receiptSection: view?.receiptSection ?? "hidden",
    openReceipt: () => router.push(`/racha/${id}/event/${eventId}/receipt`),
  };
}
