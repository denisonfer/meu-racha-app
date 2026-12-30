import { ConfirmBottomSheet } from "@/ui/components";
import {
  SORT_BACK,
  SORT_RERUN,
  SORT_RERUN_TITLE,
} from "../../utils/racha-messages";
import { useRerunSortScreen } from "./use-rerun-sort-screen";

/** Sortear por cima das trocas do rascunho: só com a confirmação do Condutor. */
export const RerunSortScreen = () => {
  const { message, isRerunning, failureMessage, rerun, cancel } =
    useRerunSortScreen();

  if (message === null) return null;

  return (
    <ConfirmBottomSheet
      title={SORT_RERUN_TITLE}
      message={message}
      confirmLabel={SORT_RERUN}
      cancelLabel={SORT_BACK}
      busyLabel={SORT_RERUN}
      isBusy={isRerunning}
      failureMessage={failureMessage}
      onConfirm={rerun}
      onCancel={cancel}
    />
  );
};
