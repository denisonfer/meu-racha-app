import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { useSession } from "@/features/auth";
import { useOffline } from "../../hooks/use-offline";
import { useOpenEvents } from "../../hooks/use-open-events";
import { MATCH_OFFLINE } from "../../utils/racha-messages";
import { useAttendanceScreen } from "../attendance/use-attendance-screen";
import { useSortScreen } from "../sort/use-sort-screen";
import { eventDayFooter, type TEventDayAction } from "./event-day-footer";
import { eventDayTab } from "./event-day-tab";
import { useSetEventDayTab } from "./use-set-event-day-tab";

/** Junta a Lista e os Times: decide a aba, o rodapé e quem vê o quê. */
export function useEventDayScreen() {
  const {
    id,
    eventId,
    tab: tabParam,
  } = useLocalSearchParams<{ id: string; eventId: string; tab?: string }>();
  const showTab = useSetEventDayTab();
  const { session } = useSession();
  const userId = session?.userId ?? null;
  const isOffline = useOffline(id, eventId);
  const event = useOpenEvents(id).data?.find((item) => item.id === eventId);

  const hasFooterRef = useRef(false);
  const teams = useSortScreen({
    isOffline,
    hasFooterNow: () => hasFooterRef.current,
    onSorted: () => showTab("times"),
  });
  const attendance = useAttendanceScreen({
    isOffline,
    today: teams.listToday,
  });

  const { tab, hasTabs, rewritesToList } = eventDayTab(tabParam, teams.status);
  useEffect(() => {
    if (rewritesToList) showTab("lista");
  }, [rewritesToList, showTab]);

  // os Times saíram em outro aparelho: a Lista ainda mostra o que valia antes
  const isListBehind =
    teams.footerTeams === "published" && attendance.isSortConfirmed === false;
  const { refreshAttendance } = attendance;
  useEffect(() => {
    if (isListBehind) void refreshAttendance();
  }, [isListBehind, refreshAttendance]);

  const footer =
    teams.footerTeams === null
      ? null
      : eventDayFooter({
          tab,
          isAdmin: attendance.isAdmin,
          isUpcoming: attendance.isUpcoming,
          conductor: !event?.conductorId
            ? "none"
            : event.conductorId === userId
              ? "me"
              : "other",
          conductorName: event?.conductorName ?? null,
          teams: teams.footerTeams,
          ...attendance.rosterCounts,
          canInclude: teams.canInclude,
          marked: teams.marked,
        });

  const hasFooter = footer !== null;
  useEffect(() => {
    hasFooterRef.current = hasFooter;
  }, [hasFooter]);

  const handlers: Record<TEventDayAction, () => void> = {
    sort: teams.sort,
    confirm: teams.openConfirm,
    assume: () => router.push(`/racha/${id}/event/${eventId}/assume`),
    include: teams.openInclude,
    openMatch: teams.openMatch,
    unmark: teams.unmark,
    changePosition: teams.changePosition,
  };

  return {
    isMissingEvent: attendance.isMissingEvent,
    backToRacha: attendance.backToRacha,
    tab,
    hasTabs,
    onChangeTab: showTab,
    attendance,
    teams: teams.view,
    offlineText: isOffline ? MATCH_OFFLINE : null,
    footer: footer && {
      lines: footer.lines,
      marked: footer.marked,
      note: footer.note,
      failureMessage: teams.failureMessage,
      buttons: footer.buttons.map(({ action, isBlocked, ...button }) => {
        const isLoading = action === "sort" && teams.isSorting;
        return {
          ...button,
          key: action,
          isLoading,
          isDisabled:
            isBlocked ||
            (teams.isBusy && !isLoading) ||
            (isOffline && action !== "openMatch" && action !== "unmark"),
          onPress: handlers[action],
        };
      }),
    },
    // para o leitor de tela: o Sorteio que acabou de sair e a lista que mudou
    isStale: teams.footerTeams === "stale",
    sortedVersion: teams.isDraftFresh ? teams.draftVersion : null,
    isTeamsKnown: teams.footerTeams !== null,
    marked: footer?.marked ?? null,
    failureMessage: teams.failureMessage,
  };
}
