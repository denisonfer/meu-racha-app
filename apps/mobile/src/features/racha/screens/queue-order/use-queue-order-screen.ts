import { moveTeam, queueStreakLoss } from "@meu-racha/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useToast } from "@/ui/components";
import { useEventMatch } from "../../hooks/use-event-match";
import { useEventMatchActions } from "../../hooks/use-event-match-actions";
import { createActionLock } from "../../utils/action-lock";
import {
  conductionLostText,
  MATCH_LOAD_FAILED_TITLE,
  matchFailureMessage,
  QUEUE_ORDER,
  QUEUE_ORDER_BACK,
  QUEUE_ORDER_CHANGED,
  QUEUE_ORDER_MATCH_STARTED,
  QUEUE_ORDER_TWO_TEAMS,
  queueOrderFailureMessage,
  queueStreakLossText,
  SORT_EVENT_NOT_ACTIVE,
  SORT_NOT_CONDUCTOR,
  SORT_RETRY,
  sortTeamTitle,
} from "../../utils/racha-messages";
import { pendingKeepersKey } from "../match/pending-keepers";
import { useDiscardGuard } from "./use-discard-guard";

const isSameOrder = (a: string[], b: string[]) =>
  a.length === b.length && a.every((teamId, index) => teamId === b[index]);

export function useQueueOrderScreen() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const matchQuery = useEventMatch(id, eventId);
  const { setEventQueueOrder } = useEventMatchActions(id, eventId);

  // base é a ordem do banco sobre a qual a pessoa mexeu; order, a da tela
  const [draft, setDraft] = useState<{
    base: string[];
    order: string[];
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [saveLock] = useState(createActionLock);

  const portrait = matchQuery.data;
  const teams = (portrait?.teams ?? [])
    .slice()
    .sort((a, b) => a.queueOrder - b.queueOrder);
  const current = teams.map((team) => team.teamId);

  // a própria ordem salva também muda a leitura: enviando ou saindo, não é aviso
  if (
    portrait &&
    !isSaving &&
    !isLeaving &&
    !(draft && isSameOrder(draft.base, current))
  ) {
    setDraft({ base: current, order: current });
    if (draft) setNotice(QUEUE_ORDER_CHANGED);
  }

  const base = draft?.base ?? current;
  const order = draft?.order ?? current;
  const isDirty = !isSameOrder(base, order);
  const isMatchOpen = (portrait?.match ?? null) !== null;
  const isListDisabled = isSaving || isLeaving || isMatchOpen;
  const isSaveDisabled = !isDirty || isMatchOpen;

  const blockedText =
    !portrait || isSaving || isLeaving
      ? null
      : !portrait.viewer.canConduct
        ? SORT_NOT_CONDUCTOR
        : portrait.eventStatus !== "active"
          ? SORT_EVENT_NOT_ACTIVE
          : teams.length < 3
            ? QUEUE_ORDER_TWO_TEAMS
            : null;

  useDiscardGuard({ isDirty: isDirty && !blockedText, isSaving, isLeaving });

  const clearPendingKeepers = () =>
    queryClient.setQueryData(pendingKeepersKey(id, eventId), {});

  const save = async () => {
    if (isSaveDisabled || isListDisabled || !saveLock.acquire()) return;
    setIsSaving(true);
    setNotice(null);
    try {
      await setEventQueueOrder({ expected: base, order });
      clearPendingKeepers();
      setIsLeaving(true);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const fresh =
        code === "network_error" ? null : (await matchQuery.refetch()).data;
      // pode ser a própria ordem, gravada numa tentativa que ficou sem resposta
      if (code === "queue_changed") clearPendingKeepers();
      if (code === "not_conductor") {
        showToast(conductionLostText(fresh?.conductorName ?? null), "danger");
        setIsLeaving(true);
      } else {
        setNotice(queueOrderFailureMessage(error));
      }
    }
    setIsSaving(false);
    saveLock.release();
  };

  const loss = queueStreakLoss(teams, order, portrait?.gameMode ?? null);

  return {
    isLoading: matchQuery.isPending,
    unavailable: !portrait
      ? {
          title: MATCH_LOAD_FAILED_TITLE,
          text: matchFailureMessage(matchQuery.error),
          actionLabel: SORT_RETRY,
          onAction: () => void matchQuery.refetch(),
          isLoading: matchQuery.isRefetching,
        }
      : blockedText
        ? {
            title: QUEUE_ORDER,
            text: blockedText,
            actionLabel: QUEUE_ORDER_BACK,
            onAction: () => router.back(),
          }
        : null,
    notice: isMatchOpen ? QUEUE_ORDER_MATCH_STARTED : notice,
    teams: order.flatMap((teamId) => {
      const team = teams.find((item) => item.teamId === teamId);
      return team
        ? [
            {
              teamId,
              title: sortTeamTitle(team.teamNumber),
              isComplete: team.isComplete,
            },
          ]
        : [];
    }),
    isListDisabled,
    onMove: (teamId: string, to: number) => {
      if (isListDisabled) return;
      setNotice(null);
      setDraft({ base, order: moveTeam(order, order.indexOf(teamId), to) });
    },
    streakLoss: loss ? queueStreakLossText(loss) : null,
    isSaving,
    isSaveDisabled,
    save: () => void save(),
  };
}
