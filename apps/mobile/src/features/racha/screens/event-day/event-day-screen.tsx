import type { PropsWithChildren } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { EmptyState, Screen, SegmentedControl } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  ATTENDANCE_EVENT_GONE_ACTION,
  ATTENDANCE_EVENT_GONE_TEXT,
  ATTENDANCE_EVENT_GONE_TITLE,
  EVENT_DAY_TAB_LIST,
  EVENT_DAY_TABS,
  EVENT_DAY_TITLE,
  SORT_TEAMS_TITLE,
} from "../../utils/racha-messages";
import { useIsLargeText } from "../../hooks/use-is-large-text";
import { AttendanceTab } from "../attendance/attendance-tab";
import { TeamsTab } from "../sort/teams-tab";
import { EventDayFooterBar } from "./event-day-footer-bar";
import type { TEventDayTab } from "./event-day-tab";
import { EventDayTop } from "./event-day-top";
import { useEventDayAnnouncements } from "./use-event-day-announcements";
import { useEventDayScreen } from "./use-event-day-screen";

const TABS: { value: TEventDayTab; label: string }[] = [
  { value: "lista", label: EVENT_DAY_TAB_LIST },
  { value: "times", label: SORT_TEAMS_TITLE },
];

// as duas abas ficam montadas para guardar a rolagem; `display: none` a zeraria
const TabPane = ({
  isActive,
  children,
}: PropsWithChildren<{ isActive: boolean }>) => (
  <View
    style={[StyleSheet.absoluteFill, !isActive && styles.hidden]}
    pointerEvents={isActive ? "auto" : "none"}
    accessibilityElementsHidden={!isActive}
    importantForAccessibility={isActive ? "auto" : "no-hide-descendants"}
  >
    {children}
  </View>
);

/** Evento: quem veio e os Times na mesma tela, com o próximo passo no rodapé. */
export const EventDayScreen = () => {
  const {
    isMissingEvent,
    backToRacha,
    tab,
    hasTabs,
    onChangeTab,
    attendance,
    teams,
    offlineText,
    footer,
    ...announcements
  } = useEventDayScreen();
  const teamsRef = useEventDayAnnouncements({ tab, ...announcements });
  // em texto grande, as frases do rodapé tomariam a tela
  const isLargeText = useIsLargeText();

  if (isMissingEvent) {
    return (
      <Screen title={EVENT_DAY_TITLE} canGoBack>
        <EmptyState
          title={ATTENDANCE_EVENT_GONE_TITLE}
          text={ATTENDANCE_EVENT_GONE_TEXT}
          actionLabel={ATTENDANCE_EVENT_GONE_ACTION}
          onAction={backToRacha}
        />
      </Screen>
    );
  }

  const raisedLines =
    footer && isLargeText
      ? [...footer.lines, ...(footer.note ? [footer.note] : [])]
      : [];
  const top = <EventDayTop offlineText={offlineText} lines={raisedLines} />;
  const { summary } = attendance;

  return (
    <Screen title={EVENT_DAY_TITLE} canGoBack>
      <View style={styles.page}>
        {hasTabs ? (
          <SegmentedControl
            options={TABS}
            value={tab}
            onChange={onChangeTab}
            accessibilityLabel={EVENT_DAY_TABS}
          />
        ) : null}
        <View style={styles.panes}>
          <TabPane isActive={tab === "lista"}>
            {attendance.isLoading ? (
              <ActivityIndicator
                color={theme.colors.foreground}
                accessibilityLabel="Carregando presença"
              />
            ) : attendance.isError || !summary ? (
              <EmptyState
                title="Não deu pra abrir a presença"
                text="Confira a internet e tente de novo."
                actionLabel="Tentar de novo"
                onAction={attendance.retry}
                isLoading={attendance.isRetrying}
              />
            ) : (
              <AttendanceTab
                top={top}
                attendance={{ ...attendance, summary }}
              />
            )}
          </TabPane>
          <TabPane isActive={tab === "times"}>
            <View ref={teamsRef} style={styles.teams}>
              <TeamsTab top={top} {...teams} />
            </View>
          </TabPane>
        </View>
        {footer ? (
          <EventDayFooterBar
            {...footer}
            lines={isLargeText ? [] : footer.lines}
            note={isLargeText ? null : footer.note}
            isStacked={isLargeText}
          />
        ) : null}
      </View>
    </Screen>
  );
};

const styles = StyleSheet.create({
  page: { flex: 1, gap: theme.space[16] },
  panes: { flex: 1 },
  hidden: { opacity: 0 },
  teams: { flex: 1 },
});
