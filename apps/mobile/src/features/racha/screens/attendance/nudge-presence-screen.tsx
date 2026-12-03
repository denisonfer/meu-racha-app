import { ConfirmBottomSheet } from "@/ui/components";
import {
  NUDGE_CONFIRM_BUSY,
  NUDGE_CONFIRM_MESSAGE,
  NUDGE_TITLE,
  nudgeConfirmTitle,
} from "../../utils/racha-messages";
import { useNudgePresenceScreen } from "./use-nudge-presence-screen";

export const NudgePresenceScreen = () => {
  const { pending, isSending, confirm, cancel } = useNudgePresenceScreen();

  if (pending === null) return null;

  return (
    <ConfirmBottomSheet
      title={nudgeConfirmTitle(pending)}
      message={NUDGE_CONFIRM_MESSAGE}
      confirmLabel={NUDGE_TITLE}
      busyLabel={NUDGE_CONFIRM_BUSY}
      isBusy={isSending}
      failureMessage={null}
      onConfirm={confirm}
      onCancel={cancel}
    />
  );
};
