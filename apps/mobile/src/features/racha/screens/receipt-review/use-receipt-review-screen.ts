import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useToast } from "@/ui/components";
import { useDecideReceipt } from "../../hooks/use-decide-receipt";
import { useRacha } from "../../hooks/use-racha";
import { useReceipt, useReceiptImageUrl } from "../../hooks/use-receipt";
import type { TReceiptDecision } from "../../racha-types";
import {
  RECEIPT_ALL_MATCHED,
  receiptErrorMessage,
  receiptMarkedPaidToast,
  receiptNotReceivedToast,
  receiptReasonText,
  receiptSentDate,
  receiptSentTime,
} from "../../utils/racha-messages";
import { receiptFieldRows } from "../../utils/receipt-fields";
import { receiptReturnHref } from "../../utils/receipt-return";

export function useReceiptReviewScreen() {
  const { id, receiptId } = useLocalSearchParams<{
    id: string;
    receiptId: string;
  }>();
  const receiptQuery = useReceipt(id, receiptId);
  const receipt = receiptQuery.data;
  const { data: racha } = useRacha(id);
  const imageQuery = useReceiptImageUrl(
    id,
    receiptId,
    receipt?.objectPath ?? null
  );
  const { decideReceipt } = useDecideReceipt(id);
  const showToast = useToast();
  const [deciding, setDeciding] = useState<TReceiptDecision | null>(null);
  const [isZoomOpen, setIsZoomOpen] = useState(false);

  const decide = async (decision: TReceiptDecision) => {
    if (!receipt || deciding) return;
    setDeciding(decision);
    try {
      await decideReceipt({ receiptId, decision });
    } catch (error) {
      setDeciding(null);
      showToast(receiptErrorMessage(error), "danger");
      return;
    }
    // deciding fica: sem segundo toque enquanto a tela sai
    const href = receiptReturnHref(id, receipt.eventId, receipt.eventState);
    if (href) router.dismissTo(href);
    else router.back();
    const name = receipt.player.name;
    showToast(
      decision === "paid"
        ? receiptMarkedPaidToast(name)
        : receiptNotReceivedToast(name),
      "success"
    );
  };

  const view = receipt && {
    subtitle: racha
      ? `${receipt.player.name} · ${racha.name}`
      : receipt.player.name,
    imageUrl: imageQuery.data ?? null,
    isImageDeleted: receipt.objectPath == null,
    reasonText: receipt.reason
      ? receiptReasonText(receipt.reason, receipt.player.name)
      : null,
    // o pago automático sai segundos depois do envio: a hora do envio vale por ela
    allMatchedText:
      receipt.status === "approved"
        ? RECEIPT_ALL_MATCHED(
            receiptSentDate(receipt.createdAt),
            receiptSentTime(receipt.createdAt)
          )
        : null,
    payerName: receipt.extraction?.payerName ?? null,
    rows: receiptFieldRows(receipt, racha?.name ?? ""),
    canDecide: receipt.status === "queued",
    // só o pago automático (CPC4): no confirmed o pago pode ser manual (decisão 35),
    // e esse a Presença desfaz pela origem do fato
    canUndo:
      receipt.status === "approved" &&
      (receipt.eventState === "open" || receipt.eventState === "finished"),
  };

  return {
    view,
    isLoading: receiptQuery.isPending,
    isError: receiptQuery.isError,
    isRetrying: receiptQuery.isRefetching,
    retry: () => void receiptQuery.refetch(),
    // a URL assinada que falha derruba só o quadro da imagem; campos e botões seguem na tela
    isImageError: imageQuery.isError,
    isImageRetrying: imageQuery.isRefetching,
    retryImage: () => void imageQuery.refetch(),
    deciding,
    markPaid: () => void decide("paid"),
    markNotReceived: () => void decide("not_received"),
    openUndo: () =>
      router.push(`/racha/${id}/receipt/${receiptId}/undo?from=review`),
    isZoomOpen,
    openZoom: () => setIsZoomOpen(true),
    closeZoom: () => setIsZoomOpen(false),
  };
}
