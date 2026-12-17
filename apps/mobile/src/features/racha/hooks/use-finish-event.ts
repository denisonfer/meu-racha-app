import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import { openEventsKey } from "./use-open-events";
import { myRachaEventsKey } from "./use-my-racha-events";
import { myProfileCardKey, rachaCardsKey } from "./use-racha-cards";
import { rachaLastResenhaKey } from "./use-racha-last-resenha";
import { seasonEventsKey } from "./use-season-events";
import { seasonRankingKey } from "./use-season-ranking";

export function useFinishEvent(rachaId: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: ({
      eventId,
      paymentsReviewed,
    }: {
      eventId: string;
      paymentsReviewed: boolean;
    }) => rachaApi.finishEvent(eventId, paymentsReviewed),
    // void: o mutateAsync só resolve depois do onSettled
    onSettled: () => {
      const keys = [
        myRachaEventsKey,
        openEventsKey(rachaId),
        rachaLastResenhaKey(rachaId),
        rachaCardsKey(rachaId),
        myProfileCardKey,
        seasonRankingKey(rachaId),
        seasonEventsKey(rachaId),
      ];
      for (const queryKey of keys)
        void queryClient.invalidateQueries({ queryKey });
    },
  });

  return { finishEvent: mutation.mutateAsync };
}
