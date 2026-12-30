import { formatEventWhen, type TSortProposal } from "@meu-racha/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSession } from "@/features/auth";
import { useToast } from "@/ui/components";
import type { TSortPersonListRow } from "../../components/sort-person-list";
import type {
  TChangeNote,
  TSortPublishedSection,
} from "../../components/sort-published-view";
import type { TSortRowAction } from "../../components/sort-team-card";
import {
  attendanceCheckKey,
  useEventAttendance,
} from "../../hooks/use-event-attendance";
import { sortFailureKey } from "../../hooks/event-sort-proposal-key";
import { useEventMatch } from "../../hooks/use-event-match";
import { useEventMatchLive } from "../../hooks/use-event-match-live";
import { useOpenEvents } from "../../hooks/use-open-events";
import {
  useEventSortDraft,
  useEventSortProposal,
} from "../../hooks/use-event-sort-proposal";
import {
  eventSortKey,
  useEventSort,
  useEventSortOperations,
} from "../../hooks/use-event-sort";
import { useRacha } from "../../hooks/use-racha";
import { cardOverall, useRachaCards } from "../../hooks/use-racha-cards";
import type { TAttendanceTarget } from "../../racha-types";
import {
  ATTENDANCE_QUEUE_HINT,
  BOLINHAS_NO_GIVER_UNAVAILABLE,
  BOLINHAS_UNAVAILABLE,
  bolinhasAgo,
  bolinhasCameFrom,
  bolinhasNoteAllMoveTitle,
  bolinhasNoteCaption,
  bolinhasNoteTitle,
  conductionLostText,
  SORT_WAITING_NOT_ATTENDED,
  sortBalanceConfirmed,
  SORT_BALANCE_PROPOSAL,
  SORT_GOALKEEPER_QUEUE,
  SORT_INCLUDE,
  SORT_LEAVE_OTHER,
  SORT_LEAVE_SELF,
  SORT_LEAVE_SELF_LABEL,
  SORT_LEFT_DETAIL,
  SORT_RETURN,
  sortFailureMessage,
  sortGoalkeeperQueuePosition,
  sortIncludeLabel,
  sortLeaveOtherLabel,
  sortLeftTitle,
  matchArrivalText,
  sortReturnLabel,
  sortRuleText,
  sortScoreLabel,
  sortSuperWarningText,
  sortWaitingTitle,
  SWAP_MATCH_OPEN,
  SWAP_PLAYERS_HINT,
  swapCameFrom,
  swapCountLabel,
  swapNoteTitle,
  TODAY_FAILED,
  TODAY_SORTED_AGAIN,
  TODAY_SWAP_HINT,
} from "../../utils/racha-messages";
import { createActionLock } from "../../utils/action-lock";
import {
  rerunNotice,
  rerunQuery,
  type TRerunAction,
} from "../../utils/rerun-notice";
import type { TTodayChoiceInput } from "../../utils/today-position";
import {
  joinNames,
  sortPersonId,
  superWarningNames,
} from "../../utils/sort-view";
import {
  latestChange,
  swapCandidates,
  tapSwap,
  type TLatestChange,
  type TSwapPick,
} from "../../utils/swap-view";
import type { TTeamsStatus } from "../event-day/event-day-tab";
import { highlightMoved } from "../bolinhas/bolinhas-highlight";
import {
  buildGoalkeeperRows,
  buildTeamCards,
  withSwapSelection,
  type TSortLeaveActionFor,
} from "./build-sort-views";
import { useTodayPositions } from "./use-today-positions";

// outro aparelho pode confirmar, mudar a lista ou conduzir: sem push, a tela relê
const REFRESH_MS = 15_000;

type TPending = "sort" | "swap" | "today" | null;
type TReadyProposal = Extract<TSortProposal, { state: "ready" }>;

const targetOf = (person: {
  profileId: string | null;
  guestId: string | null;
}): TAttendanceTarget | null =>
  person.profileId
    ? { kind: "member", profileId: person.profileId }
    : person.guestId
      ? { kind: "guest", guestId: person.guestId }
      : null;

export function useSortScreen({
  isOffline,
  hasFooterNow,
  onSorted,
}: {
  isOffline: boolean;
  // função: a ação pode falhar depois de a pessoa trocar de aba
  hasFooterNow: () => boolean;
  onSorted: () => void;
}) {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const showToast = useToast();
  const queryClient = useQueryClient();
  const { data: racha } = useRacha(id);
  // a carta é só visual aqui: sem ela, a mini mostra 40 e o Sorteio segue
  const cardsQuery = useRachaCards(id);
  const eventsQuery = useOpenEvents(id);
  // quem chega pelo Aviso de Times confirmados não pode ver a resposta de antes
  const sortQuery = useEventSort(id, eventId, { refetchOnMount: "always" });
  const openMatch = useEventMatch(id, eventId).data?.match ?? null;
  // os Times mudam por Bolinhas, Inclusão, Volta e Saída de outro aparelho: o aviso do canal os relê
  useEventMatchLive(id, eventId, { tracksPresence: false });
  const event = eventsQuery.data?.find((item) => item.id === eventId);
  const published =
    sortQuery.data?.state === "published" ? sortQuery.data : null;

  // o Condutor de um Evento ainda sem Sorteio vem da agenda; o publicado traz o dele
  const isConductor = published
    ? published.isConductor
    : userId !== null && event?.conductorId === userId;
  const isProposalEnabled = isConductor && sortQuery.data?.state === "none";
  const proposalQuery = useEventSortProposal(id, eventId, isProposalEnabled);
  const proposal = isProposalEnabled ? proposalQuery.data : undefined;

  const draft = useEventSortDraft(id, eventId);
  const operations = useEventSortOperations(id, eventId);

  const [pending, setPending] = useState<TPending>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // no cache porque as folhas também falham, e quem mostra é o rodapé daqui
  const failureKey = sortFailureKey(id, eventId);
  const { data: failureMessage } = useQuery({
    queryKey: failureKey,
    queryFn: async (): Promise<string | null> => null,
    staleTime: Infinity,
    gcTime: 0,
    initialData: null,
  });
  const setFailureMessage = (message: string | null) =>
    void queryClient.setQueryData(failureKey, message);
  // a escolha vale para a versão em que foi feita: rascunho novo, escolha vazia
  const [swapSelection, setSwapSelection] = useState<{
    version: number;
    picks: TSwapPick[];
  } | null>(null);
  // dois toques podem cair antes de o `pending` chegar à tela
  const [actionLock] = useState(createActionLock);
  // o banco não devolve o rascunho desatualizado: a tela guarda o último que viu
  const [lastReady, setLastReady] = useState<TReadyProposal | null>(null);
  const kept =
    proposal?.state === "ready"
      ? proposal
      : proposal?.state === "stale"
        ? lastReady
        : null;
  if (kept !== lastReady) setLastReady(kept);

  const { refetch: refetchSort } = sortQuery;
  const { refetch: refetchProposal } = proposalQuery;
  useEffect(() => {
    const timer = setInterval(() => {
      void refetchSort();
      if (isProposalEnabled) void refetchProposal();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refetchSort, refetchProposal, isProposalEnabled]);

  const isLoading =
    eventsQuery.isPending ||
    sortQuery.isPending ||
    (isProposalEnabled && proposalQuery.isPending);
  const loadError =
    (sortQuery.isError && sortQuery.data === undefined
      ? sortQuery.error
      : null) ??
    (eventsQuery.isError && eventsQuery.data === undefined
      ? eventsQuery.error
      : null) ??
    (isProposalEnabled &&
    proposalQuery.isError &&
    proposalQuery.data === undefined
      ? proposalQuery.error
      : null);

  const retry = () => {
    void eventsQuery.refetch();
    void refetchSort();
    void cardsQuery.refetch();
    if (isProposalEnabled) void refetchProposal();
  };

  const outfieldPerTeam =
    published?.outfieldPerTeam ??
    event?.outfieldPerTeam ??
    racha?.rules.outfieldPerTeam ??
    null;
  // outro Admin também marca "veio": a contagem e o motivo do rodapé saem da lista
  const { data: attendance, refetch: refetchAttendance } = useEventAttendance(
    id,
    eventId,
    isProposalEnabled
  );
  useEffect(() => {
    if (!isProposalEnabled) return;
    const timer = setInterval(() => {
      // com um check gravando, a leitura traria o valor antigo dele
      const isSaving =
        queryClient.isMutating({
          mutationKey: attendanceCheckKey(id, eventId),
        }) > 0;
      if (!isSaving) void refetchAttendance();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refetchAttendance, isProposalEnabled, queryClient, id, eventId]);
  // a nota diz "há N min": o relógio se atualiza de tempos em tempos
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const when = event ? formatEventWhen(event.startsOn, event.startsAt) : "";
  const place = event?.place ?? racha?.place ?? "";

  const guard = async (
    action: () => Promise<unknown>,
    failureText?: string
  ): Promise<boolean> => {
    setFailureMessage(null);
    try {
      await action();
      return true;
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      // confirmado em outro aparelho: relê para abrir os Times publicados
      if (code === "already_confirmed" || code === "event_not_upcoming") {
        void refetchSort();
        return false;
      }
      // o rascunho caiu e a tela já mostra “A lista mudou”
      if (code === "roster_changed" || code === "proposal_outdated")
        return false;
      // a Presença daqui pode estar velha: relê para mostrar quem está pendente
      if (code === "position_detail_pending" || code === "not_enough_players")
        void refetchAttendance();
      if (code === "not_conductor") {
        const events = await eventsQuery.refetch();
        const now = events.data?.find((item) => item.id === eventId);
        showToast(conductionLostText(now?.conductorName ?? null), "danger");
        return false;
      }
      const message = failureText ?? sortFailureMessage(error);
      // o toast já anuncia ao leitor de tela: a mensagem vai para um lugar só
      if (hasFooterNow()) setFailureMessage(message);
      else showToast(message, "danger");
      return false;
    }
  };

  /** Abre a folha de aviso se a ação desfaz trocas; true quando abriu. */
  const asksBefore = (
    action: TRerunAction,
    choices?: TTodayChoiceInput[]
  ): boolean => {
    if (!proposal || !rerunNotice(action, proposal)) return false;
    setFailureMessage(null);
    router.push(
      `/racha/${id}/event/${eventId}/sort-rerun?${rerunQuery(action, proposal, choices)}`
    );
    return true;
  };

  const sort = async () => {
    if (pending || !actionLock.acquire()) return;
    try {
      // sortear de novo apaga as trocas, também com o rascunho desatualizado
      if (asksBefore({ kind: "sort" })) return;
      setPending("sort");
      const isSorted = await guard(() =>
        isConductor ? draft.prepareEventSort() : draft.startEventSort()
      );
      setPending(null);
      if (isSorted) onSorted();
    } finally {
      actionLock.release();
    }
  };

  const readyProposal = proposal?.state === "ready" ? proposal : null;

  const changeToday = async (
    action: TRerunAction,
    change: () => Promise<unknown>,
    choices?: TTodayChoiceInput[]
  ) => {
    if (pending || isOffline || !actionLock.acquire()) return;
    try {
      if (asksBefore(action, choices)) return;
      setPending("today");
      await guard(change, TODAY_FAILED);
      setPending(null);
    } finally {
      actionLock.release();
    }
  };
  const undoToday = async (personId: string) => {
    const after = await draft.clearTodayPosition(personId);
    // em Times o resultado já aparece; quem só apaga não muda a versão
    const isSortedAgain =
      after.state === "ready" && after.version !== readyProposal?.version;
    if (isSortedAgain && !hasFooterNow())
      showToast(TODAY_SORTED_AGAIN, "success");
  };
  const today = useTodayPositions({
    proposal,
    outfieldPerTeam,
    people: attendance?.people ?? [],
    isBusy: pending !== null || isOffline,
    isApplying: pending === "today",
    onApply: (choices) => {
      if (!readyProposal) return;
      const { version } = readyProposal;
      void changeToday(
        { kind: "apply" },
        () => draft.applyTodayPositions({ version, choices }),
        choices
      );
    },
    onUndo: (action) =>
      void changeToday(action, () => undoToday(action.personId)),
  });

  const selectedPicks =
    readyProposal && swapSelection?.version === readyProposal.version
      ? swapSelection.picks
      : [];

  // goleiro marcado só troca com outro goleiro
  const marked =
    readyProposal?.considerPosition && selectedPicks[0]?.role === "line"
      ? selectedPicks[0]
      : null;

  const tapPerson = async (tapped: TSwapPick) => {
    if (!readyProposal || pending || isOffline) return;
    const { version } = readyProposal;
    const [a, b] = tapSwap(selectedPicks, tapped);
    if (!a || !b) {
      setFailureMessage(null);
      setSwapSelection({ version, picks: a ? [a] : [] });
      return;
    }
    if (!actionLock.acquire()) return;
    setSwapSelection(null);
    setPending("swap");
    await guard(() =>
      a.role === "goalkeeper"
        ? draft.swapEventSortGoalkeepers({
            version,
            goalkeeperA: a.id,
            goalkeeperB: b.id,
          })
        : draft.swapEventSortPlayers({ version, personA: a.id, personB: b.id })
    );
    setPending(null);
    actionLock.release();
  };

  const runOperation = async (key: string, action: () => Promise<unknown>) => {
    setBusyKey(key);
    try {
      await action();
      // o botão muda de sentido com o Sorteio: só libera depois da recarga
      await queryClient.refetchQueries({
        queryKey: eventSortKey(id, eventId),
        exact: true,
      });
    } catch (error) {
      showToast(sortFailureMessage(error), "danger");
    } finally {
      setBusyKey(null);
    }
  };

  const leaveActionFor: TSortLeaveActionFor = (person) => {
    if (!published) return null;
    const isMe = person.profileId !== null && person.profileId === userId;
    const canLeave =
      published.viewer.canLeaveAny || (published.viewer.canLeaveSelf && isMe);
    if (!canLeave) return null;
    const query = person.profileId
      ? `profileId=${person.profileId}`
      : `guestId=${person.guestId}`;
    // em campo com a Partida rolando, a Saída do Condutor oferece Reforço (R1)
    const fieldTeamId = published.viewer.canLeaveAny
      ? [openMatch?.home, openMatch?.away]
          .flatMap((side) => side?.lineup ?? [])
          .find(
            (entry) =>
              entry.role === "OUTFIELD" &&
              entry.leftAt === null &&
              (entry.person.profileId ?? entry.person.guestId) ===
                (person.profileId ?? person.guestId)
          )?.teamId
      : undefined;
    const name = encodeURIComponent(person.displayName);
    return {
      label: isMe ? SORT_LEAVE_SELF : SORT_LEAVE_OTHER,
      icon: "leave",
      accessibilityLabel: isMe
        ? SORT_LEAVE_SELF_LABEL
        : sortLeaveOtherLabel(person.displayName),
      isDisabled: busyKey !== null || isOffline,
      onPress: () =>
        router.push(
          fieldTeamId
            ? `/racha/${id}/event/${eventId}/match-leave?teamId=${fieldTeamId}&${query}&name=${name}`
            : `/racha/${id}/event/${eventId}/sort-leave?${query}&name=${name}`
        ),
    } satisfies TSortRowAction;
  };

  const noLeaveAction: TSortLeaveActionFor = () => null;

  const buildProposal = () => {
    if (!kept) return null;
    const isStale = readyProposal === null;
    const swap = {
      candidates: isStale
        ? []
        : swapCandidates(kept.teams, kept.goalkeeperQueue),
      selected: selectedPicks,
      isDisabled: pending !== null || isOffline,
      onTap: (pick: TSwapPick) => void tapPerson(pick),
    };
    const warnings = superWarningNames(kept.superWarning, kept.teams).map(
      (names) => sortSuperWarningText(joinNames(names))
    );
    return {
      isStale,
      ruleText: sortRuleText(outfieldPerTeam, kept.considerPosition),
      balance: isStale
        ? null
        : {
            scoreText: `${Math.round(kept.balance.score)}%`,
            label: kept.balance.label,
            caption: SORT_BALANCE_PROPOSAL,
            accessibilityLabel: `${sortScoreLabel(kept.balance.score, kept.balance.label)}. ${SORT_BALANCE_PROPOSAL}`,
          },
      positionCard: today.positionCard,
      choicesCard: today.choicesCard,
      swapHint: isStale
        ? null
        : kept.considerPosition
          ? TODAY_SWAP_HINT
          : SWAP_PLAYERS_HINT,
      superWarnings: warnings,
      swapBadge:
        !isStale && kept.swapCount > 0 ? swapCountLabel(kept.swapCount) : null,
      teams: withSwapSelection(
        highlightMoved(
          buildTeamCards(
            kept.teams,
            outfieldPerTeam,
            noLeaveAction,
            cardsQuery.data,
            new Set(
              kept.considerPosition
                ? kept.todayChoices.flatMap((choice) =>
                    choice.isPrimary ? [choice.personId] : []
                  )
                : []
            )
          ),
          kept.swapped,
          swapCameFrom
        ),
        swap
      ),
      goalkeeperRows: buildGoalkeeperRows(
        kept.teams,
        kept.goalkeeperQueue,
        swap,
        cardsQuery.data
      ),
    };
  };

  const buildChangeNote = (latest: TLatestChange): TChangeNote => {
    const ago = bolinhasAgo(
      Math.max(
        0,
        Math.floor((nowMs - Date.parse(latest.change.createdAt)) / 60_000)
      )
    );
    if (latest.kind === "swap") {
      const [a, b] = latest.change.moved;
      return { kind: "swap", title: swapNoteTitle(a, b), caption: ago };
    }
    const { allMove, moved, receiverTeamNumber, giverTeamNumber } =
      latest.change;
    return {
      kind: "bolinhas",
      title: allMove
        ? bolinhasNoteAllMoveTitle(moved.length, receiverTeamNumber)
        : bolinhasNoteTitle(
            joinNames(moved.map((person) => person.displayName)),
            receiverTeamNumber,
            moved.length > 1
          ),
      caption: bolinhasNoteCaption(giverTeamNumber, ago),
    };
  };

  const buildPublished = () => {
    if (!published) return null;
    const { viewer } = published;
    const isBusy = busyKey !== null || isOffline;
    const balanceCaption = sortBalanceConfirmed(published.swapCount);
    const latest = latestChange(published.lastSwap, published.lastBolinhas);
    const destination = matchArrivalText(
      published.nextArrival.kind,
      published.nextArrival.teamNumber
    );
    const queueRows: TSortPersonListRow[] = [...published.goalkeeperQueue]
      .sort((a, b) => a.queueOrder - b.queueOrder)
      .map((entry) => ({
        key: `gk:${sortPersonId(entry)}`,
        name: entry.displayName,
        photoUrl: entry.photoUrl,
        overall: cardOverall(cardsQuery.data, entry.profileId),
        detail: sortGoalkeeperQueuePosition(entry.queueOrder),
        accessibilityLabel: `${entry.displayName}, ${sortGoalkeeperQueuePosition(entry.queueOrder)}`,
        isSelected: false,
        onPress: null,
        actions: [leaveActionFor(entry)].flatMap((item) =>
          item ? [item] : []
        ),
      }));
    const waitingRows: TSortPersonListRow[] = published.waitingForInclusion.map(
      (person) => {
        const detail =
          person.reason === "not_attended"
            ? SORT_WAITING_NOT_ATTENDED
            : ATTENDANCE_QUEUE_HINT(person.queuePosition ?? 0);
        return {
          key: `wait:${person.profileId}`,
          name: person.displayName,
          photoUrl: person.photoUrl,
          overall: cardOverall(cardsQuery.data, person.profileId),
          detail: detail,
          accessibilityLabel: `${person.displayName}, ${detail}. ${destination}`,
          isSelected: false,
          onPress: null,
          actions: viewer.canInclude
            ? [
                {
                  label: SORT_INCLUDE,
                  accessibilityLabel: `${sortIncludeLabel(person.displayName)}, ${destination}`,
                  isDisabled: isBusy,
                  onPress: () =>
                    void runOperation(`include:${person.profileId}`, () =>
                      operations.includeEventSortMember(person.profileId)
                    ),
                },
              ]
            : [],
        };
      }
    );
    const leftRows: TSortPersonListRow[] = published.left.map((person) => {
      const target = targetOf(person);
      const { profileId } = person;
      const includes = person.needsInclusion && profileId !== null;
      return {
        key: `left:${sortPersonId(person)}`,
        name: person.displayName,
        photoUrl: person.photoUrl,
        overall: cardOverall(cardsQuery.data, person.profileId),
        detail: SORT_LEFT_DETAIL,
        accessibilityLabel: `${person.displayName}, ${SORT_LEFT_DETAIL}. ${destination}`,
        isSelected: false,
        onPress: null,
        actions: includes
          ? viewer.canInclude
            ? [
                {
                  label: SORT_INCLUDE,
                  accessibilityLabel: `${sortIncludeLabel(person.displayName)}, ${destination}`,
                  isDisabled: isBusy,
                  onPress: () =>
                    void runOperation(`include:${profileId}`, () =>
                      operations.includeEventSortMember(profileId)
                    ),
                },
              ]
            : []
          : viewer.canReturn && target
            ? [
                {
                  label: SORT_RETURN,
                  accessibilityLabel: `${sortReturnLabel(person.displayName)}, ${destination}`,
                  isDisabled: isBusy,
                  onPress: () =>
                    void runOperation(`return:${sortPersonId(person)}`, () =>
                      operations.returnEventSortPlayer(target)
                    ),
                },
              ]
            : [],
      };
    });
    const sections: TSortPublishedSection[] = [
      { key: "queue", title: SORT_GOALKEEPER_QUEUE, rows: queueRows },
      {
        key: "waiting",
        title: sortWaitingTitle(waitingRows.length),
        hint: destination,
        rows: waitingRows,
      },
      {
        key: "left",
        title: sortLeftTitle(leftRows.length),
        hint: destination,
        helpTerm: "return" as const,
        rows: leftRows,
      },
    ].filter((section) => section.rows.length > 0);
    const warnings = superWarningNames(
      published.superWarning,
      published.teams
    ).map((names) => sortSuperWarningText(joinNames(names)));
    return {
      when,
      place,
      scoreText: `${Math.round(published.balance.score)}%`,
      scoreLabel: published.balance.label,
      scoreCaption: balanceCaption,
      scoreAccessibilityLabel: `${sortScoreLabel(published.balance.score, published.balance.label)}. ${balanceCaption}`,
      superWarnings: warnings,
      teams: highlightMoved(
        buildTeamCards(
          published.teams,
          outfieldPerTeam,
          leaveActionFor,
          cardsQuery.data
        ),
        latest?.kind === "bolinhas"
          ? latest.change.moved.map((person) => ({
              ...person,
              toTeamNumber: latest.change.receiverTeamNumber,
            }))
          : (latest?.change.moved ?? []),
        latest?.kind === "bolinhas" ? bolinhasCameFrom : swapCameFrom
      ),
      sections,
      isOffline,
      onOpenBolinhas: isConductor
        ? () => router.push(`/racha/${id}/event/${eventId}/bolinhas`)
        : null,
      bolinhasDisabledReason: !isConductor
        ? null
        : published.bolinhasAvailability === "no_receiver"
          ? BOLINHAS_UNAVAILABLE
          : published.bolinhasAvailability === "no_giver"
            ? BOLINHAS_NO_GIVER_UNAVAILABLE
            : null,
      onOpenSwap:
        isConductor && published.eventStatus === "active"
          ? () => router.push(`/racha/${id}/event/${eventId}/swap`)
          : null,
      swapDisabledReason: openMatch ? SWAP_MATCH_OPEN : null,
      changeNote: latest ? buildChangeNote(latest) : null,
    };
  };

  // a resposta guardada pode ser de antes de os Times saírem: espera a nova
  const isRecheckingSort =
    sortQuery.isFetching && !sortQuery.isFetchedAfterMount;
  const hasDraft = proposal?.state === "ready" || proposal?.state === "stale";
  const status: TTeamsStatus =
    published || hasDraft
      ? "shown"
      : loadError
        ? "error"
        : isLoading || isRecheckingSort
          ? "loading"
          : "none";

  return {
    status,
    // o que o rodapé precisa saber; null enquanto não dá para saber
    footerTeams: published
      ? ("published" as const)
      : status === "loading" || status === "error"
        ? null
        : (proposal?.state ?? ("none" as const)),
    draftVersion: readyProposal?.version ?? null,
    isDraftFresh: readyProposal !== null && readyProposal.swapCount === 0,
    canInclude: published?.viewer.canInclude ?? false,
    isBusy: pending !== null,
    isSorting: pending === "sort",
    failureMessage,
    marked: marked?.name ?? null,
    unmark: () => {
      setFailureMessage(null);
      setSwapSelection(null);
    },
    changePosition: () => {
      if (!readyProposal || !marked) return;
      setFailureMessage(null);
      router.push(
        `/racha/${id}/event/${eventId}/today-position?version=${readyProposal.version}&person=${marked.id}`
      );
    },
    listToday: today.list,
    sort: () => void sort(),
    openConfirm: () => {
      setFailureMessage(null);
      router.push(`/racha/${id}/event/${eventId}/sort-confirm`);
    },
    openInclude: () =>
      router.push(`/racha/${id}/event/${eventId}/sort-include`),
    openMatch: () => router.push(`/racha/${id}/event/${eventId}/match`),
    view: {
      isLoading: status === "loading",
      loadErrorText:
        status === "error" && loadError ? sortFailureMessage(loadError) : null,
      isRetrying:
        eventsQuery.isRefetching ||
        sortQuery.isRefetching ||
        proposalQuery.isRefetching,
      retry,
      published: buildPublished(),
      proposal: buildProposal(),
      // desatualizado e sem a cópia: a pessoa saiu da tela ou reabriu o app
      isDraftGone: proposal?.state === "stale" && kept === null,
    },
  };
}
