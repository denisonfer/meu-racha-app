import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { watchOffline } from "../utils/watch-offline";
import { attendanceCheckKey, eventAttendanceKey } from "./use-event-attendance";

const RETRY_MS = 5_000;

/** Sem conexão na tela do Evento; quem decide é a leitura da Presença. */
export function useOffline(rachaId: string, eventId: string): boolean {
  const queryClient = useQueryClient();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(
    () =>
      watchOffline(
        queryClient,
        eventAttendanceKey(rachaId, eventId),
        setIsOffline
      ),
    [queryClient, rachaId, eventId]
  );

  // o app não recebe aviso de que a rede voltou: relê até conseguir
  useEffect(() => {
    if (!isOffline) return;
    const timer = setInterval(() => {
      // com um check gravando, a leitura traria o valor antigo dele
      const isSaving =
        queryClient.isMutating({
          mutationKey: attendanceCheckKey(rachaId, eventId),
        }) > 0;
      if (isSaving) return;
      void queryClient.refetchQueries(
        { queryKey: eventAttendanceKey(rachaId, eventId), exact: true },
        // rede lenta: não abandona a leitura que ainda pode chegar
        { cancelRefetch: false }
      );
    }, RETRY_MS);
    return () => clearInterval(timer);
  }, [isOffline, queryClient, rachaId, eventId]);

  return isOffline;
}
