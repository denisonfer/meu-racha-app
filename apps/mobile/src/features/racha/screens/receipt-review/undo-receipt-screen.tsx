import { ConfirmBottomSheet } from "@/ui/components";
import { RECEIPT_UNDO, RECEIPT_UNDO_BUSY } from "../../utils/racha-messages";
import { useUndoReceiptScreen } from "./use-undo-receipt-screen";

export const UndoReceiptScreen = () => {
  const {
    isReady,
    title,
    message,
    isUndoing,
    failureMessage,
    confirm,
    cancel,
  } = useUndoReceiptScreen();

  if (!isReady) return null;

  return (
    <ConfirmBottomSheet
      title={title}
      message={message}
      confirmLabel={RECEIPT_UNDO}
      busyLabel={RECEIPT_UNDO_BUSY}
      isBusy={isUndoing}
      failureMessage={failureMessage}
      onConfirm={confirm}
      onCancel={cancel}
    />
  );
};
