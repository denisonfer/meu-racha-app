import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import { eventSortProposalKey } from "./event-sort-proposal-key";
import { attendanceCheckKey, eventAttendanceKey } from "./use-event-attendance";
import { myRachaEventsKey } from "./use-my-racha-events";
import { openEventsKey } from "./use-open-events";

type TAttendanceMutationVars = {
  rachaId: string;
  eventId: string;
};

/**
 * Confirmar / cancelar / sair da fila — CTA da própria presença (tela 20).
 * Aceita racha/evento por chamada para invalidar as listas certas.
 * Após sucesso, a lista de eventos traz myStatus/myQueuePosition atualizados.
 */
export function useConfirmAttendance() {
  const queryClient = useQueryClient();

  // void: o mutateAsync só resolve depois do onSettled
  const settle = (
    _data: unknown,
    _error: Error | null,
    vars: TAttendanceMutationVars
  ) => {
    void queryClient.invalidateQueries({ queryKey: myRachaEventsKey });
    void queryClient.invalidateQueries({
      queryKey: openEventsKey(vars.rachaId),
    });
    // a lista mudou: o rascunho pode deixar de valer
    void queryClient.invalidateQueries({
      queryKey: eventSortProposalKey(vars.rachaId, vars.eventId),
    });
    // Com check em andamento a lista fica de fora; o último check recarrega.
    if (
      queryClient.isMutating({
        mutationKey: attendanceCheckKey(vars.rachaId, vars.eventId),
      }) === 0
    ) {
      void queryClient.invalidateQueries({
        queryKey: eventAttendanceKey(vars.rachaId, vars.eventId),
      });
    }
  };

  const confirm = useMutation({
    mutationFn: ({ eventId }: TAttendanceMutationVars) =>
      rachaApi.confirmAttendance(eventId),
    onSettled: settle,
  });

  const cancel = useMutation({
    mutationFn: ({ eventId }: TAttendanceMutationVars) =>
      rachaApi.cancelAttendance(eventId),
    onSettled: settle,
  });

  const isBusy = (eventId: string) =>
    (confirm.isPending && confirm.variables?.eventId === eventId) ||
    (cancel.isPending && cancel.variables?.eventId === eventId);

  return {
    confirmAttendance: (rachaId: string, eventId: string) =>
      confirm.mutateAsync({ rachaId, eventId }),
    cancelAttendance: (rachaId: string, eventId: string) =>
      cancel.mutateAsync({ rachaId, eventId }),
    isAttendanceBusy: isBusy,
  };
}
