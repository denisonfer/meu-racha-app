import type { TPublishedSort } from "@meu-racha/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type { TSwapPick } from "../utils/swap-view";
import { eventMatchKey } from "./use-event-match";
import { eventSortKey } from "./use-event-sort";

/**
 * Troca depois de confirmado. Os Times só entram no cache em `applySwapped`,
 * para a tela não piscar antes de voltar.
 */
export function useEventSortSwap(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();
  const swap = useMutation({
    mutationFn: async ({ a, b }: { a: TSwapPick; b: TSwapPick }) => {
      if (a.role === "goalkeeper") {
        return rachaApi.swapEventSortGoalkeepersConfirmed({
          eventId,
          goalkeeperA: a.id,
          goalkeeperB: b.id,
        });
      }
      if (!a.teamId || !b.teamId) throw new Error("player_not_found");
      return rachaApi.swapEventSortPlayersConfirmed({
        eventId,
        personA: a.id,
        teamA: a.teamId,
        personB: b.id,
        teamB: b.teamId,
      });
    },
    // repetir a troca de goleiros a desfaz
    retry: false,
  });

  const applySwapped = (published: TPublishedSort) => {
    queryClient.setQueryData(eventSortKey(rachaId, eventId), published);
    // o próximo confronto mostra o goleiro de cada lado
    void queryClient.invalidateQueries({
      queryKey: eventMatchKey(rachaId, eventId),
    });
  };

  return { swapPeople: swap.mutateAsync, applySwapped };
}
