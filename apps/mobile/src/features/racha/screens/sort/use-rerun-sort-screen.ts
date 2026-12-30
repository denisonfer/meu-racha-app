import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useToast } from "@/ui/components";
import { eventAttendanceKey } from "../../hooks/use-event-attendance";
import {
  useEventSortDraft,
  useEventSortProposal,
} from "../../hooks/use-event-sort-proposal";
import { useSheetNavigation } from "../../hooks/use-sheet-navigation";
import { useSortSheetExit } from "../../hooks/use-sort-sheet-exit";
import { sortFailureMessage } from "../../utils/racha-messages";
import { rerunNotice, type TRerunAction } from "../../utils/rerun-notice";
import { parseChoices } from "../../utils/today-position";

/** Confirma o que sorteia por cima das trocas: de novo, posição de hoje ou Desfazer. */
export function useRerunSortScreen() {
  const params = useLocalSearchParams<{
    id: string;
    eventId: string;
    action?: string;
    version?: string;
    choices?: string;
    person?: string;
  }>();
  const { id, eventId } = params;
  const proposal = useEventSortProposal(id, eventId, true).data;
  const draft = useEventSortDraft(id, eventId);
  const queryClient = useQueryClient();
  const showToast = useToast();
  const { showTimes, leaveIfOver, leaveOnTodayFailure } = useSortSheetExit(
    id,
    eventId
  );
  // as trocas zeram com a resposta, antes de a folha fechar: guarda o texto do toque
  const [runningText, setRunningText] = useState<string | null>(null);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  const action: TRerunAction =
    params.action === "apply"
      ? { kind: "apply" }
      : params.action === "clear"
        ? { kind: "clear", personId: params.person ?? "" }
        : { kind: "sort" };
  const isOtherVersion =
    proposal?.state === "ready" && proposal.version !== Number(params.version);
  const message =
    runningText ??
    (proposal && !isOtherVersion ? rerunNotice(action, proposal) : null);
  const isRerunning = runningText !== null;
  const { close, isFocused } = useSheetNavigation(message === null);

  const rerun = async () => {
    if (isRerunning || message === null) return;
    setFailureMessage(null);
    setRunningText(message);
    try {
      if (action.kind === "apply") {
        await draft.applyTodayPositions({
          version: Number(params.version),
          choices: parseChoices(params.choices),
        });
      } else if (action.kind === "clear") {
        await draft.clearTodayPosition(action.personId);
      } else {
        await draft.prepareEventSort();
      }
      showTimes();
    } catch (error) {
      if (action.kind !== "sort") {
        leaveOnTodayFailure(error);
        return;
      }
      // a tela de baixo decide o que mostrar: relê o que ela lê
      if (
        error instanceof Error &&
        error.message === "position_detail_pending"
      ) {
        void queryClient.invalidateQueries({
          queryKey: eventAttendanceKey(id, eventId),
        });
      }
      if (leaveIfOver(error)) return;
      if (!isFocused()) {
        showToast(sortFailureMessage(error), "danger");
        return;
      }
      setRunningText(null);
      setFailureMessage(sortFailureMessage(error));
    }
  };

  return {
    message,
    isRerunning,
    failureMessage,
    rerun: () => void rerun(),
    cancel: close,
  };
}
