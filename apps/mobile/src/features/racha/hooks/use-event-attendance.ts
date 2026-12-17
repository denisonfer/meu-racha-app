import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type {
  TAttendanceList,
  TAttendanceStatus,
  TAttendanceTarget,
  TGuestInput,
} from "../racha-types";
import {
  isTarget,
  withAttended,
  withPaid,
} from "../utils/attendance-optimistic";
import { myRachaEventsKey } from "./use-my-racha-events";
import { openEventsKey } from "./use-open-events";
import { presenceNudgeKey } from "./use-presence-nudge";

export const eventAttendanceKey = (rachaId: string, eventId: string) =>
  ["racha", rachaId, "event", eventId, "attendance"] as const;

export const attendanceCheckKey = (rachaId: string, eventId: string) =>
  ["racha", rachaId, "event", eventId, "attendance-check"] as const;

function invalidateAttendanceQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  rachaId: string,
  eventId: string,
  includeList = true
) {
  // void: o mutateAsync só resolve depois do onSettled; a recarga segue por trás
  void queryClient.invalidateQueries({ queryKey: myRachaEventsKey });
  void queryClient.invalidateQueries({ queryKey: openEventsKey(rachaId) });
  if (includeList) {
    void queryClient.invalidateQueries({
      queryKey: eventAttendanceKey(rachaId, eventId),
    });
  }
  void queryClient.invalidateQueries({
    queryKey: presenceNudgeKey(rachaId, eventId),
  });
}

export function useEventAttendance(
  rachaId: string,
  eventId: string,
  enabled = true
) {
  return useQuery({
    queryKey: eventAttendanceKey(rachaId, eventId),
    queryFn: () => rachaApi.listEventAttendance(eventId),
    enabled,
  });
}

/** Mutações da tela 20: Dono/Admin altera presença, veio, pagou, avulso e passe. */
export function useAttendanceAdmin(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();

  const checkKey = attendanceCheckKey(rachaId, eventId);

  // Com check em andamento a lista fica de fora: a recarga traria o valor antigo
  // da linha que ainda está salvando. O último check recarrega no onSettled dele.
  const settle = () => {
    invalidateAttendanceQueries(
      queryClient,
      rachaId,
      eventId,
      queryClient.isMutating({ mutationKey: checkKey }) === 0
    );
  };

  // o próprio check ainda conta como em andamento dentro do onSettled
  const settleCheck = () => {
    if (queryClient.isMutating({ mutationKey: checkKey }) === 1) {
      invalidateAttendanceQueries(queryClient, rachaId, eventId);
    }
  };

  const listKey = eventAttendanceKey(rachaId, eventId);
  type TCheckKind = "attended" | "paid";
  type TCheckContext = { previous: boolean | undefined };

  // Otimista só no campo da pessoa tocada. No onSettled, a recarga só roda na
  // última checagem em andamento, para não trazer de volta o valor antigo de
  // uma linha que ainda está salvando.
  const optimisticCheck = <TVars extends { target: TAttendanceTarget }>(
    field: "didAttend" | "isPaidEffective",
    kind: TCheckKind,
    apply: (
      list: TAttendanceList,
      target: TAttendanceTarget,
      value: boolean
    ) => TAttendanceList,
    valueOf: (vars: TVars) => boolean
  ) => ({
    mutationKey: checkKey,
    meta: { check: kind },
    onMutate: async (vars: TVars): Promise<TCheckContext> => {
      await queryClient.cancelQueries({ queryKey: listKey });
      const list = queryClient.getQueryData<TAttendanceList>(listKey);
      const previous = list?.people.find((p) => isTarget(p, vars.target))?.[
        field
      ];
      if (list) {
        queryClient.setQueryData(
          listKey,
          apply(list, vars.target, valueOf(vars))
        );
      }
      return { previous };
    },
    onError: (
      _error: Error,
      vars: TVars,
      context: TCheckContext | undefined
    ) => {
      if (context?.previous === undefined) return;
      queryClient.setQueryData<TAttendanceList>(listKey, (list) =>
        list ? apply(list, vars.target, context.previous as boolean) : list
      );
    },
    onSettled: settleCheck,
  });

  const setForMember = useMutation({
    mutationFn: ({
      profileId,
      status,
    }: {
      profileId: string;
      status: Extract<TAttendanceStatus, "confirmed" | "cancelled">;
    }) => rachaApi.setAttendanceForMember(eventId, profileId, status),
    onSettled: settle,
  });

  const setAttended = useMutation({
    mutationFn: ({
      target,
      didAttend,
    }: {
      target: TAttendanceTarget;
      didAttend: boolean;
    }) => rachaApi.setAttendanceAttended(eventId, target, didAttend),
    ...optimisticCheck(
      "didAttend",
      "attended",
      withAttended,
      (vars) => vars.didAttend
    ),
  });

  const setPaid = useMutation({
    mutationFn: ({
      target,
      paid,
    }: {
      target: TAttendanceTarget;
      paid: boolean;
    }) => rachaApi.setAttendancePaid(eventId, target, paid),
    ...optimisticCheck(
      "isPaidEffective",
      "paid",
      withPaid,
      (vars) => vars.paid
    ),
  });

  const addGuest = useMutation({
    mutationFn: (input: TGuestInput) => rachaApi.addGuest(eventId, input),
    onSettled: settle,
  });

  const removeGuest = useMutation({
    mutationFn: (guestId: string) => rachaApi.removeGuest(guestId),
    onSettled: settle,
  });

  const setMonthlyPass = useMutation({
    mutationFn: ({
      profileId,
      yearMonth,
      enabled,
    }: {
      profileId: string;
      yearMonth: string;
      enabled: boolean;
    }) => rachaApi.setMonthlyPass(rachaId, profileId, yearMonth, enabled),
    // passe reordena fila de todos os Eventos abertos do mês
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: myRachaEventsKey });
      void queryClient.invalidateQueries({ queryKey: openEventsKey(rachaId) });
      // Evento com check em andamento fica sem a lista: a recarga traria o
      // valor antigo da linha que ainda está salvando.
      void queryClient.invalidateQueries({
        queryKey: ["racha", rachaId, "event"],
        predicate: (query) => {
          const [, , , queryEventId = "", segment] = query.queryKey as string[];
          return !(
            segment === "attendance" &&
            queryClient.isMutating({
              mutationKey: attendanceCheckKey(rachaId, queryEventId),
            }) > 0
          );
        },
      });
    },
  });

  // Recarrega a lista e reaplica por cima os checks que ainda salvam: a resposta
  // do servidor traz o valor antigo dessas linhas, mas a seção das outras já vale.
  const refreshList = async () => {
    // O onMutate de um check cancela a recarga com revert: o fetch resolve sem
    // erro e com a lista antiga. Não dá para medir pelo dataUpdatedAt, porque o
    // setQueryData do otimista também o avança. Repete se algum check foi
    // submetido durante a tentativa; o erro (sem rede) e a query ausente param o laço.
    for (;;) {
      const startedAt = Date.now();
      const before = queryClient.getQueryState(listKey);
      await queryClient.refetchQueries({ queryKey: listKey, exact: true });
      const after = queryClient.getQueryState(listKey);
      const cancelled = queryClient
        .getMutationCache()
        .findAll({ mutationKey: checkKey })
        .some((mutation) => mutation.state.submittedAt >= startedAt);
      if (
        !before ||
        !after ||
        after.errorUpdatedAt > before.errorUpdatedAt ||
        !cancelled
      ) {
        break;
      }
    }
    // findAll casa a chave por prefixo; a chave dos dois checks é a mesma
    const pending = queryClient
      .getMutationCache()
      .findAll({ mutationKey: checkKey, status: "pending" });
    if (pending.length === 0) return;
    queryClient.setQueryData<TAttendanceList>(listKey, (list) => {
      if (!list) return list;
      return pending.reduce((acc, mutation) => {
        const vars = mutation.state.variables as {
          target: TAttendanceTarget;
          didAttend?: boolean;
          paid?: boolean;
        };
        return (mutation.options.meta as { check?: TCheckKind } | undefined)
          ?.check === "paid"
          ? withPaid(acc, vars.target, vars.paid as boolean)
          : withAttended(acc, vars.target, vars.didAttend as boolean);
      }, list);
    });
  };

  return {
    refreshList,
    setAttendanceForMember: setForMember.mutateAsync,
    setAttendanceAttended: setAttended.mutateAsync,
    setAttendancePaid: setPaid.mutateAsync,
    addGuest: addGuest.mutateAsync,
    removeGuest: removeGuest.mutateAsync,
    setMonthlyPass: setMonthlyPass.mutateAsync,
  };
}
