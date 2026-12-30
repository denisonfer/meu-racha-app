import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useToast } from "@/ui/components";
import { sortFailureMessage, TODAY_FAILED } from "../utils/racha-messages";
import { sortFailureKey } from "./event-sort-proposal-key";
import { eventSortKey } from "./use-event-sort";
import { openEventsKey } from "./use-open-events";

const codeOf = (error: unknown) =>
  error instanceof Error ? error.message : "";

/** Como uma folha do Sorteio sai: para os Times ou por ter perdido a vez. */
export function useSortSheetExit(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();
  const showToast = useToast();

  // a folha também abre da Lista: o resultado aparece em Times
  const showTimes = () =>
    router.dismissTo(`/racha/${rachaId}/event/${eventId}/attendance?tab=times`);

  /** true: já confirmado ou outra pessoa conduz; a tela de baixo relê e a folha saiu. */
  const leaveIfOver = (error: unknown): boolean => {
    if (
      !["already_confirmed", "event_not_upcoming", "not_conductor"].includes(
        codeOf(error)
      )
    )
      return false;
    void queryClient.invalidateQueries({
      queryKey: eventSortKey(rachaId, eventId),
    });
    void queryClient.invalidateQueries({ queryKey: openEventsKey(rachaId) });
    showToast(sortFailureMessage(error), "danger");
    router.back();
    return true;
  };

  /** Falha ao aplicar ou desfazer: a folha fecha e o rodapé dos Times explica. */
  const leaveOnTodayFailure = (error: unknown) => {
    if (leaveIfOver(error)) return;
    // nestes dois a tela já mostra o rascunho atual
    if (!["roster_changed", "proposal_outdated"].includes(codeOf(error))) {
      queryClient.setQueryData(sortFailureKey(rachaId, eventId), TODAY_FAILED);
    }
    showTimes();
  };

  return { showTimes, leaveIfOver, leaveOnTodayFailure };
}
