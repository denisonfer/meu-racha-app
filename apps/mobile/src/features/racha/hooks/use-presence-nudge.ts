import { useQuery } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";

export const presenceNudgeKey = (rachaId: string, eventId: string) =>
  ["racha", rachaId, "event", eventId, "presence-nudge"] as const;

/** `enabled` só para Dono e Admin com o Evento upcoming. */
export function usePresenceNudge(
  rachaId: string,
  eventId: string,
  enabled: boolean
) {
  return useQuery({
    queryKey: presenceNudgeKey(rachaId, eventId),
    queryFn: () => rachaApi.getPresenceNudge(eventId),
    enabled,
  });
}
