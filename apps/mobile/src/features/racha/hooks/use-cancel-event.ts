import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import { openEventsKey } from "./use-open-events";
import { myRachaEventsKey } from "./use-my-racha-events";

export function useCancelEvent(rachaId: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (eventId: string) => rachaApi.cancelEvent(eventId),
    // void: o mutateAsync só resolve depois do onSettled
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: myRachaEventsKey });
      void queryClient.invalidateQueries({ queryKey: openEventsKey(rachaId) });
    },
  });

  return { cancelEvent: mutation.mutateAsync };
}
