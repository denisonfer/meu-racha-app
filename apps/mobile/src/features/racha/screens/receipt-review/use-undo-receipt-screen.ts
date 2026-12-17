import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useBottomSheetClose, useToast } from "@/ui/components";
import { useAttendanceAdmin } from "../../hooks/use-event-attendance";
import { receiptKey, useReceipt } from "../../hooks/use-receipt";
import {
  ACTION_FAILED,
  receiptErrorMessage,
  receiptKeptUntilText,
  receiptNotReceivedToast,
  receiptSentDate,
  receiptUndoText,
  receiptUndoTitle,
} from "../../utils/racha-messages";
import {
  receiptReturnHref,
  receiptUndoDismissCount,
} from "../../utils/receipt-return";

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** CPC4b: desfaz o pago de origem comprovante pelo mesmo `set_attendance_paid` da Presença. */
export function useUndoReceiptScreen() {
  const { id, receiptId, from } = useLocalSearchParams<{
    id: string;
    receiptId: string;
    from?: string;
  }>();
  const receiptQuery = useReceipt(id, receiptId);
  const receipt = receiptQuery.data;
  const { setAttendancePaid } = useAttendanceAdmin(id, receipt?.eventId ?? "");
  const queryClient = useQueryClient();
  const showToast = useToast();
  const close = useBottomSheetClose();
  const [isUndoing, setIsUndoing] = useState(false);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const isLoadError = receiptQuery.isError;
  useEffect(() => {
    if (!isLoadError) return;
    router.back();
    showToast(ACTION_FAILED);
  }, [isLoadError, showToast]);

  const confirm = async () => {
    if (!receipt) return;
    setFailureMessage(null);
    setIsUndoing(true);
    try {
      await setAttendancePaid({
        target: { kind: "member", profileId: receipt.player.id },
        paid: false,
      });
    } catch (error) {
      setIsUndoing(false);
      setFailureMessage(receiptErrorMessage(error));
      return;
    }
    void queryClient.invalidateQueries({
      queryKey: receiptKey(id, receiptId),
    });
    const href = receiptReturnHref(id, receipt.eventId, receipt.eventState);
    if (href) {
      router.dismissTo(href);
    } else {
      router.dismiss(receiptUndoDismissCount(from));
    }
    showToast(receiptNotReceivedToast(receipt.player.name), "success");
  };

  const name = receipt?.player.name ?? "";
  const message = receipt
    ? receipt.imageDeletedAt
      ? receiptUndoText(name)
      : `${receiptUndoText(name)} ${receiptKeptUntilText(
          receiptSentDate(
            new Date(
              new Date(receipt.createdAt).getTime() + KEEP_MS
            ).toISOString()
          )
        )}`
    : "";

  return {
    isReady: receipt != null,
    title: receiptUndoTitle(name),
    message,
    isUndoing,
    failureMessage,
    confirm: () => void confirm(),
    cancel: close,
  };
}
