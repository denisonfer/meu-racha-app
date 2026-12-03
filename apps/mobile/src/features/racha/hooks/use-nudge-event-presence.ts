import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import { presenceNudgeKey } from "./use-presence-nudge";

export function useNudgeEventPresence(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => rachaApi.nudgeEventPresence(eventId),
    // no erro a cota ou os pendentes podem ter mudado: o cartão relê
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: presenceNudgeKey(rachaId, eventId),
      }),
  });

  return { nudgeEventPresence: mutation.mutateAsync };
}
