import { formatEventWhen } from "@meu-racha/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useState } from "react";
import { useSession } from "@/features/auth";
import { useToast } from "@/ui/components";
import { eventMatchKey, useEventMatch } from "../../hooks/use-event-match";
import { useEventSort } from "../../hooks/use-event-sort";
import { useEventSortSwap } from "../../hooks/use-event-sort-swap";
import { useOpenEvents } from "../../hooks/use-open-events";
import { useRachaCards } from "../../hooks/use-racha-cards";
import {
  BOLINHAS_BACK_TO_TEAMS,
  conductionLostText,
  SORT_EVENT_NOT_ACTIVE,
  SORT_LOAD_FAILED_TEXT,
  SORT_LOAD_FAILED_TITLE,
  SORT_NOT_CONDUCTOR,
  SORT_RETRY,
  sortFailureMessage,
  SWAP_MATCH_STARTED,
  SWAP_PLAYERS,
  swapDoneToast,
  swapMovedText,
  swapNotifiedText,
  swapPairText,
  swapStarsText,
} from "../../utils/racha-messages";
import { createActionLock } from "../../utils/action-lock";
import {
  movedSwapPick,
  swapCandidates,
  swapNotifiedNames,
  swapStarSums,
  tapSwap,
  type TSwapPick,
} from "../../utils/swap-view";
import { pendingKeepersKey } from "../match/pending-keepers";
import {
  buildGoalkeeperRows,
  buildTeamCards,
  withSwapSelection,
} from "../sort/build-sort-views";
import type { TSwapFooterProps } from "./swap-footer";

export function useSwapScreen() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const { session } = useSession();
  const showToast = useToast();
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const sortQuery = useEventSort(id, eventId);
  const matchQuery = useEventMatch(id, eventId);
  const eventsQuery = useOpenEvents(id);
  const cardsQuery = useRachaCards(id);
  const { swapPeople, applySwapped } = useEventSortSwap(id, eventId);

  const [picks, setPicks] = useState<TSwapPick[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // goleiros trocados duas vezes voltam ao lugar: o segundo toque não pode passar
  const [sendLock] = useState(createActionLock);
  // depois de uma falha não se sabe se a troca valeu: relê antes de mandar de novo
  const [mustReload, setMustReload] = useState(false);

  const published =
    sortQuery.data?.state === "published" ? sortQuery.data : null;
  const teams = published?.teams ?? [];
  const queue = published?.goalkeeperQueue ?? [];
  const candidates = swapCandidates(teams, queue);
  const isMatchOpen = (matchQuery.data?.match ?? null) !== null;

  // a própria troca também tira os dois do lugar: enviando, não é aviso
  const moved = isBusy ? null : movedSwapPick(picks, candidates);
  const selected = moved ? [] : picks;
  const [a, b] = selected;

  const release = () => {
    sendLock.release();
    setIsBusy(false);
  };

  const confirm = async () => {
    if (!a || !b || isMatchOpen || !sendLock.acquire()) return;
    setIsBusy(true);
    setError(null);
    try {
      if (mustReload) {
        const fresh = await sortQuery.refetch();
        if (fresh.isError) throw fresh.error;
        setMustReload(false);
        const now =
          fresh.data?.state === "published"
            ? swapCandidates(fresh.data.teams, fresh.data.goalkeeperQueue)
            : [];
        if (movedSwapPick([a, b], now)) {
          release();
          return;
        }
      }
      const swapped = await swapPeople({ a, b });
      showToast(swapDoneToast(a, b), "success");
      if (navigation.isFocused()) router.back();
      applySwapped(swapped);
      // o goleiro escolhido à mão antes da troca pode já não estar na fila do gol
      if (a.role === "goalkeeper") {
        queryClient.setQueryData(pendingKeepersKey(id, eventId), {});
      }
    } catch (caught) {
      setMustReload(true);
      const code = caught instanceof Error ? caught.message : "";
      if (code === "not_conductor") {
        const events = await eventsQuery.refetch();
        const now = events.data?.find((item) => item.id === eventId);
        showToast(conductionLostText(now?.conductorName ?? null), "danger");
        if (navigation.isFocused()) router.back();
        void sortQuery.refetch();
        return;
      }
      // sem rede a recarga também falharia; ela fica para o próximo Confirmar
      if (code !== "network_error") {
        void queryClient.invalidateQueries({
          queryKey: eventMatchKey(id, eventId),
        });
        await sortQuery.refetch();
      }
      if (navigation.isFocused()) setError(sortFailureMessage(caught));
      else showToast(sortFailureMessage(caught), "danger");
      release();
    }
  };

  const swap = {
    candidates,
    selected,
    isDisabled: isBusy || isMatchOpen,
    onTap: (pick: TSwapPick) => {
      if (isBusy) return;
      setError(null);
      setPicks(tapSwap(selected, pick));
    },
  };

  const buildSummary = (): TSwapFooterProps | null => {
    if (!a || !b) return null;
    const sums = swapStarSums(a, b, teams);
    return {
      pairText: swapPairText(a, b),
      starsText: sums ? swapStarsText(sums) : null,
      notifiedText: swapNotifiedText(
        swapNotifiedNames(a, b, teams, queue, session?.userId ?? null)
      ),
      isBusy,
      isDisabled: isMatchOpen,
      onConfirm: () => void confirm(),
    };
  };

  const blockedText =
    !published || isBusy
      ? null
      : !published.isConductor
        ? SORT_NOT_CONDUCTOR
        : published.eventStatus !== "active"
          ? SORT_EVENT_NOT_ACTIVE
          : null;
  const event = eventsQuery.data?.find((item) => item.id === eventId);

  return {
    isLoading: sortQuery.isPending || matchQuery.isPending,
    unavailable: !published
      ? {
          title: SORT_LOAD_FAILED_TITLE,
          text: SORT_LOAD_FAILED_TEXT,
          actionLabel: SORT_RETRY,
          onAction: () => void sortQuery.refetch(),
          isLoading: sortQuery.isRefetching,
        }
      : blockedText
        ? {
            title: SWAP_PLAYERS,
            text: blockedText,
            actionLabel: BOLINHAS_BACK_TO_TEAMS,
            onAction: () => router.back(),
          }
        : null,
    subtitle: event
      ? `${formatEventWhen(event.startsOn, event.startsAt)} · ${event.place}`
      : "",
    notice: moved
      ? swapMovedText(moved)
      : isMatchOpen
        ? SWAP_MATCH_STARTED
        : error,
    teams: withSwapSelection(
      buildTeamCards(
        teams,
        published?.outfieldPerTeam ?? null,
        () => null,
        cardsQuery.data
      ),
      swap
    ),
    goalkeeperRows: buildGoalkeeperRows(teams, queue, swap, cardsQuery.data),
    summary: buildSummary(),
  };
}
