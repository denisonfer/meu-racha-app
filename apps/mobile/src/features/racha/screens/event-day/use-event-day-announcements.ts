import { useEffect, useRef } from "react";
import { AccessibilityInfo, type View } from "react-native";
import { EVENT_DAY_STALE, todayMarked } from "../../utils/racha-messages";
import type { TEventDayTab } from "./event-day-tab";

type TArgs = {
  tab: TEventDayTab;
  isTeamsKnown: boolean;
  isStale: boolean;
  // versão do rascunho sem trocas; muda quando sai um Sorteio novo
  sortedVersion: number | null;
  // jogador marcado nos Times; o foco continua nele
  marked: string | null;
  failureMessage: string | null;
};

/** Leitor de tela: anuncia que a lista mudou e leva o foco aos Times sorteados. */
export function useEventDayAnnouncements({
  tab,
  isTeamsKnown,
  isStale,
  sortedVersion,
  marked,
  failureMessage,
}: TArgs) {
  const teamsRef = useRef<View>(null);
  const seen = useRef<{ isStale: boolean; version: number | null } | null>(
    null
  );

  useEffect(() => {
    if (!isTeamsKnown) return;
    const before = seen.current;
    if (before && isStale && !before.isStale) {
      AccessibilityInfo.announceForAccessibility(EVENT_DAY_STALE);
    }
    const isNewSort =
      before !== null &&
      sortedVersion !== null &&
      sortedVersion !== before.version;
    // o foco espera a aba: o rascunho chega um instante antes dela
    if (isNewSort && tab !== "times") return;
    seen.current = {
      isStale,
      version: sortedVersion ?? before?.version ?? null,
    };
    if (isNewSort && teamsRef.current) {
      AccessibilityInfo.sendAccessibilityEvent(teamsRef.current, "focus");
    }
  }, [tab, isTeamsKnown, isStale, sortedVersion]);

  useEffect(() => {
    if (marked) AccessibilityInfo.announceForAccessibility(todayMarked(marked));
  }, [marked]);
  useEffect(() => {
    if (failureMessage)
      AccessibilityInfo.announceForAccessibility(failureMessage);
  }, [failureMessage]);

  return teamsRef;
}
