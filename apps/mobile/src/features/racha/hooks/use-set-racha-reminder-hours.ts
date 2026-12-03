import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type { TReminderHours } from "../racha-types";
import { rachaKey } from "./use-racha";

export function useSetRachaReminderHours(rachaId: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (hours: TReminderHours) =>
      rachaApi.setRachaReminderHours(rachaId, hours),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: rachaKey(rachaId) }),
  });

  return { setRachaReminderHours: mutation.mutateAsync };
}
