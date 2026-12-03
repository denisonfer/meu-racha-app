import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useBottomSheetClose, useToast } from "@/ui/components";
import { useNudgeEventPresence } from "../../hooks/use-nudge-event-presence";
import { usePresenceNudge } from "../../hooks/use-presence-nudge";
import { useRacha } from "../../hooks/use-racha";
import { nudgeSheetExit } from "../../utils/presence-nudge";
import { NUDGE_SENT, nudgeErrorMessage } from "../../utils/racha-messages";

export function useNudgePresenceScreen() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const { data: racha } = useRacha(id);
  const isAdmin =
    racha != null && (racha.role === "OWNER" || racha.role === "ADMIN");
  const nudgeQuery = usePresenceNudge(id, eventId, isAdmin);
  const { nudgeEventPresence } = useNudgeEventPresence(id, eventId);
  const navigation = useNavigation();
  const showToast = useToast();
  const close = useBottomSheetClose();

  const [isSending, setIsSending] = useState(false);

  const pending = nudgeQuery.data?.pending ?? null;
  const isForbidden = racha != null && !isAdmin;
  const exit = nudgeSheetExit({ isForbidden, isSending, query: nudgeQuery });
  // um único router.back(): o toast e o fechamento saem juntos
  const hasExited = useRef(false);

  useEffect(() => {
    if (!exit.close || hasExited.current || !navigation.isFocused()) return;
    hasExited.current = true;
    router.back();
    if (exit.toast) showToast(exit.toast, "danger");
  }, [exit.close, exit.toast, navigation, showToast]);

  const confirm = async () => {
    setIsSending(true);
    try {
      await nudgeEventPresence();
      showToast(NUDGE_SENT, "success");
    } catch (error) {
      // isSending fica true: o refetch da cota não fecha a folha antes do toast
      showToast(
        nudgeErrorMessage(error instanceof Error ? error.message : ""),
        "danger"
      );
    }
    // a cota e os pendentes já mudaram: o cartão da Presença mostra o estado novo
    if (navigation.isFocused() && !hasExited.current) {
      hasExited.current = true;
      router.back();
    }
  };

  return {
    pending,
    isSending,
    confirm: () => void confirm(),
    cancel: close,
  };
}
