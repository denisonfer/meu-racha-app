import type { TSortProposal } from "@meu-racha/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type { TTodayChoiceInput } from "../utils/today-position";
import { waitForAttendedChecks } from "../utils/attended-checks";
import { eventSortProposalKey } from "./event-sort-proposal-key";
import { attendanceCheckKey, eventAttendanceKey } from "./use-event-attendance";
import { eventSortKey } from "./use-event-sort";
import { myRachasKey } from "./use-my-rachas";
import { openEventsKey } from "./use-open-events";

/** Rascunho do Sorteio; o banco só o entrega ao Condutor, então só ele liga a query. */
export function useEventSortProposal(
  rachaId: string,
  eventId: string,
  isConductor: boolean
) {
  return useQuery({
    queryKey: eventSortProposalKey(rachaId, eventId),
    queryFn: () => rachaApi.getEventSortProposal(eventId),
    enabled: isConductor,
  });
}

/**
 * Sortear, trocar pessoas de Time e confirmar. A proposta e os Times só
 * mudam na tela com a resposta do banco; erro não deixa confirmação otimista.
 */
export function useEventSortDraft(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();
  const proposalKey = eventSortProposalKey(rachaId, eventId);

  // aqui, e não na tela, para a folha de aviso também esperar o "veio"
  const waitForChecks = () =>
    waitForAttendedChecks(queryClient, attendanceCheckKey(rachaId, eventId));

  // uma leitura que começou antes chegaria depois com o rascunho velho
  const saveProposal = async (proposal: TSortProposal) => {
    await queryClient.cancelQueries({ queryKey: proposalKey });
    queryClient.setQueryData(proposalKey, proposal);
  };

  const prepare = useMutation({
    mutationFn: async () => {
      await waitForChecks();
      return rachaApi.prepareEventSort(eventId);
    },
    onSuccess: saveProposal,
    // o erro mais comum (elenco mudou) deixa o rascunho antigo inválido
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: proposalKey });
    },
  });

  const start = useMutation({
    mutationFn: async () => {
      await waitForChecks();
      return rachaApi.startEventSort(eventId);
    },
    onSuccess: async (proposal) => {
      await saveProposal(proposal);
      // o rascunho só abre com o Condutor novo na agenda
      await queryClient.refetchQueries({
        queryKey: openEventsKey(rachaId),
        exact: true,
      });
    },
  });

  const swapGoalkeepers = useMutation({
    mutationFn: (vars: {
      version: number;
      goalkeeperA: string;
      goalkeeperB: string;
    }) =>
      rachaApi.swapEventSortGoalkeepers(
        eventId,
        vars.version,
        vars.goalkeeperA,
        vars.goalkeeperB
      ),
    onSuccess: saveProposal,
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: proposalKey });
    },
  });

  const swapPlayers = useMutation({
    mutationFn: (vars: { version: number; personA: string; personB: string }) =>
      rachaApi.swapEventSortPlayers(
        eventId,
        vars.version,
        vars.personA,
        vars.personB
      ),
    onSuccess: saveProposal,
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: proposalKey });
    },
  });

  const applyToday = useMutation({
    mutationFn: async (vars: {
      version: number;
      choices: TTodayChoiceInput[];
    }) => {
      await waitForChecks();
      return rachaApi.applyEventTodayPositions(
        eventId,
        vars.version,
        vars.choices
      );
    },
    onSuccess: saveProposal,
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: proposalKey });
    },
  });

  const clearToday = useMutation({
    mutationFn: async (personId: string) => {
      await waitForChecks();
      return rachaApi.clearEventTodayPosition(eventId, personId);
    },
    onSuccess: saveProposal,
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: proposalKey });
    },
  });

  const confirm = useMutation({
    mutationFn: (version: number) =>
      rachaApi.confirmEventSort(eventId, version),
    onSuccess: (published) => {
      queryClient.setQueryData(eventSortKey(rachaId, eventId), published);
      // o rascunho acabou: reler daria already_confirmed
      queryClient.removeQueries({ queryKey: proposalKey });
    },
    // elenco mudou ou versão velha: o rascunho na tela já não vale
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: proposalKey });
    },
    onSettled: () => {
      // void: o mutateAsync só resolve depois do onSettled
      void queryClient.invalidateQueries({ queryKey: myRachasKey });
      void queryClient.invalidateQueries({ queryKey: openEventsKey(rachaId) });
      void queryClient.invalidateQueries({
        queryKey: eventAttendanceKey(rachaId, eventId),
      });
      void queryClient.invalidateQueries({
        queryKey: eventSortKey(rachaId, eventId),
      });
    },
  });

  return {
    prepareEventSort: prepare.mutateAsync,
    startEventSort: start.mutateAsync,
    swapEventSortGoalkeepers: swapGoalkeepers.mutateAsync,
    swapEventSortPlayers: swapPlayers.mutateAsync,
    applyTodayPositions: applyToday.mutateAsync,
    clearTodayPosition: clearToday.mutateAsync,
    confirmEventSort: confirm.mutateAsync,
  };
}
