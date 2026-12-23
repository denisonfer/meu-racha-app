import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { useBottomSheetClose, useToast } from "@/ui/components";
import { eventAttendanceKey } from "../../hooks/use-event-attendance";
import { eventSortKey } from "../../hooks/use-event-sort";
import {
  useEventSortDraft,
  useEventSortProposal,
} from "../../hooks/use-event-sort-proposal";
import { openEventsKey } from "../../hooks/use-open-events";
import { sortFailureMessage, sortRerunText } from "../../utils/racha-messages";

export function useRerunSortScreen() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const proposalQuery = useEventSortProposal(id, eventId, true);
  const { prepareEventSort } = useEventSortDraft(id, eventId);
  const queryClient = useQueryClient();
  const navigation = useNavigation();
  const showToast = useToast();
  const close = useBottomSheetClose();
  // a contagem zera com a resposta, antes de a folha fechar: o texto guarda a do toque
  const [rerunCount, setRerunCount] = useState<number | null>(null);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const swapCount = proposalQuery.data?.swapCount ?? 0;
  const isRerunning = rerunCount !== null;
  // sem trocas não há o que confirmar
  const isMissing = !isRerunning && swapCount === 0;
  useEffect(() => {
    if (isMissing && navigation.isFocused()) router.back();
  }, [isMissing, navigation]);

  const rerun = async () => {
    if (isRerunning) return;
    setFailureMessage(null);
    setRerunCount(swapCount);
    try {
      await prepareEventSort();
      router.back();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      // a tela de baixo decide o que mostrar: relê o que ela lê
      if (code === "position_detail_pending") {
        void queryClient.invalidateQueries({
          queryKey: eventAttendanceKey(id, eventId),
        });
      }
      if (
        ["already_confirmed", "event_not_upcoming", "not_conductor"].includes(
          code
        )
      ) {
        void queryClient.invalidateQueries({
          queryKey: eventSortKey(id, eventId),
        });
        void queryClient.invalidateQueries({ queryKey: openEventsKey(id) });
        showToast(sortFailureMessage(error), "danger");
        router.back();
        return;
      }
      if (!navigation.isFocused()) {
        showToast(sortFailureMessage(error), "danger");
        return;
      }
      setRerunCount(null);
      setFailureMessage(sortFailureMessage(error));
    }
  };

  return {
    message: isMissing ? null : sortRerunText(rerunCount ?? swapCount),
    isRerunning,
    failureMessage,
    rerun: () => void rerun(),
    cancel: close,
  };
}
