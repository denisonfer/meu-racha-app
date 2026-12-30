import {
  CancelledError,
  type Mutation,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type {
  TAttendanceList,
  TAttendancePerson,
  TAttendanceStatus,
  TAttendanceTarget,
  TGuestInput,
} from "../racha-types";
import {
  isTarget,
  patchPerson,
  withAttended,
  withPaid,
} from "../utils/attendance-optimistic";
import { eventSortProposalKey } from "./event-sort-proposal-key";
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
  // "veio", Avulso ou Presença mudam a lista: o rascunho pode deixar de valer
  void queryClient.invalidateQueries({
    queryKey: eventSortProposalKey(rachaId, eventId),
  });
}

// Uma tentativa automática reutiliza a promessa, mas pode ler gravações
// concluídas durante a espera. Só a queryFn conhece o início de cada tentativa.
const pendingOnRetry = new WeakMap<Promise<unknown>, WeakSet<Mutation>>();

export function useEventAttendance(
  rachaId: string,
  eventId: string,
  enabled = true
) {
  return useQuery({
    queryKey: eventAttendanceKey(rachaId, eventId),
    queryFn: ({ client, queryKey }) => {
      const query = client.getQueryCache().find({ queryKey });
      if (query?.promise && pendingOnRetry.has(query.promise)) {
        const pending = client.getMutationCache().findAll({
          mutationKey: attendanceCheckKey(rachaId, eventId),
          status: "pending",
        });
        pendingOnRetry.set(query.promise, new WeakSet(pending));
      }
      return rachaApi.listEventAttendance(eventId);
    },
    enabled,
  });
}

/** Mutações da tela 20: Dono/Admin altera presença, veio, pagou, avulso e passe. */
export function useAttendanceAdmin(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();

  const checkKey = attendanceCheckKey(rachaId, eventId);

  // Com check em andamento a lista fica de fora: a recarga traria o valor antigo
  // da linha que ainda está salvando. O último check recarrega ao terminar.
  const settle = () => {
    invalidateAttendanceQueries(
      queryClient,
      rachaId,
      eventId,
      queryClient.isMutating({ mutationKey: checkKey }) === 0
    );
  };

  const listKey = eventAttendanceKey(rachaId, eventId);
  type TCheckKind = "attended" | "paid";
  type TCheckContext = {
    finish?: () =>
      | Pick<TAttendancePerson, "didAttend" | "arrivedAt">
      | Pick<TAttendancePerson, "isPaidEffective">;
  };

  const optimisticCheck = <TVars extends { target: TAttendanceTarget }>(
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
      const person = list?.people.find((p) => isTarget(p, vars.target));
      if (!list || !person) return {};
      // A recarga pode atualizar outros campos da mesma pessoa enquanto salva.
      const value = valueOf(vars);
      const fields = (row: TAttendancePerson) =>
        kind === "attended"
          ? { didAttend: row.didAttend, arrivedAt: row.arrivedAt }
          : { isPaidEffective: row.isPaidEffective };
      let previous = fields(person);
      queryClient.setQueryData(listKey, apply(list, vars.target, value));

      // Outro Admin pode ter gravado o mesmo campo. A reversão deve usar
      // a última leitura do banco, antes de reaplicar o toque pendente.
      const cache = queryClient.getQueryCache();
      const query = cache.find<TAttendanceList>({ queryKey: listKey });
      const unsubscribe = cache.subscribe((event) => {
        if (
          event.type !== "updated" ||
          event.query !== query ||
          event.action.type !== "success" ||
          event.action.manual
        )
          return;
        const saved = query.state.data?.people.find((p) =>
          isTarget(p, vars.target)
        );
        if (saved) previous = fields(saved);
      });
      return {
        finish: () => {
          unsubscribe();
          return previous;
        },
      };
    },
    onSettled: (
      _data: unknown,
      _error: Error | null,
      vars: TVars,
      context: TCheckContext | undefined
    ) => {
      // Dois onSettled simultâneos ainda contam ambos como pendentes. O cache
      // publica o resultado de cada toque depois de atualizar o estado, mesmo
      // que a tela já tenha fechado.
      const unsubscribe = queryClient.getMutationCache().subscribe((event) => {
        if (
          event.type !== "updated" ||
          (event.action.type !== "success" && event.action.type !== "error") ||
          event.mutation.state.variables !== vars ||
          event.mutation.state.context !== context
        )
          return;
        unsubscribe();
        // Em onError o toque ainda está pendente e uma leitura simultânea
        // pode reaplicá-lo logo depois da reversão.
        const previous = context?.finish?.();
        if (event.action.type === "error" && previous) {
          queryClient.setQueryData<TAttendanceList>(listKey, (list) =>
            list ? patchPerson(list, vars.target, previous) : list
          );
        }
        if (queryClient.isMutating({ mutationKey: checkKey }) === 0) {
          invalidateAttendanceQueries(queryClient, rachaId, eventId);
        }
      });
    },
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
    ...optimisticCheck("attended", withAttended, (vars) => vars.didAttend),
  });

  const setPaid = useMutation({
    mutationFn: ({
      target,
      paid,
    }: {
      target: TAttendanceTarget;
      paid: boolean;
    }) => rachaApi.setAttendancePaid(eventId, target, paid),
    ...optimisticCheck("paid", withPaid, (vars) => vars.paid),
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

  const refreshList = async () => {
    const checksForEvent = () =>
      queryClient.getMutationCache().findAll({ mutationKey: checkKey });
    let checks;
    for (;;) {
      // A resposta pode ser anterior a um toque que terminou durante a leitura.
      // Guardamos as instâncias pendentes para distinguir esses sucessos dos antigos.
      const initialStatus = new Map(
        checksForEvent().map((check) => [check, check.state.status])
      );
      const before = queryClient.getQueryState(listKey);
      const refresh = queryClient.refetchQueries({
        queryKey: listKey,
        exact: true,
      });
      // refetchQueries acompanha a leitura substituta. Só a promessa original
      // revela que a resposta pode já incluir a correção de outro Admin.
      let replaced = false;
      const cache = queryClient.getQueryCache();
      const query = cache.find({ queryKey: listKey });
      const request = query?.promise;
      void request?.catch((error: unknown) => {
        replaced = error instanceof CancelledError && error.silent === true;
      });
      const unsubscribe = cache.subscribe((event) => {
        if (
          event.type === "updated" &&
          event.query === query &&
          event.action.type === "failed" &&
          request &&
          query.promise === request
        ) {
          // A tentativa que justificava reaplicar esses sucessos falhou.
          pendingOnRetry.set(request, new WeakSet());
        }
      });
      await refresh.finally(unsubscribe);
      const retried = request && pendingOnRetry.get(request);
      const after = queryClient.getQueryState(listKey);
      const current = checksForEvent();
      // Um novo toque cancela a leitura com revert, sem erro. A identidade
      // distingue um toque novo de outro iniciado no mesmo milissegundo.
      if (
        before &&
        after &&
        after.errorUpdateCount === before.errorUpdateCount &&
        current.some((check) => !initialStatus.has(check))
      ) {
        continue;
      }
      checks = current.filter(
        (check) =>
          check.state.status === "pending" ||
          (!replaced &&
            check.state.status === "success" &&
            (retried?.has(check) ?? initialStatus.get(check) === "pending"))
      );
      break;
    }
    if (checks.length === 0) return;
    queryClient.setQueryData<TAttendanceList>(listKey, (list) => {
      if (!list) return list;
      return checks.reduce((acc, mutation) => {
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
