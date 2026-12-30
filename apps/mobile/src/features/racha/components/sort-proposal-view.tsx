import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { NoticeBanner, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  EVENT_DAY_STALE_TEAMS,
  EVENT_DAY_STALE_TITLE,
  SORT_GOALKEEPERS_HINT,
  SORT_GOALKEEPERS_TITLE,
  SORT_NOT_PUBLISHED,
  SORT_OUTDATED,
} from "../utils/racha-messages";
import {
  SortBalanceCard,
  type TSortBalanceCardProps,
} from "./sort-balance-card";
import { SortPage } from "./sort-page";
import { SortPersonList, type TSortPersonListRow } from "./sort-person-list";
import { SortTeams, type TSortTeamsProps } from "./sort-teams";
import {
  TodayChoicesCard,
  type TTodayChoicesCardProps,
} from "./today-choices-card";
import {
  TodayPositionCard,
  type TTodayPositionCardProps,
} from "./today-position-card";

type TSortProposalViewProps = TSortTeamsProps & {
  // avisos da tela, no início da rolagem
  top: ReactNode;
  // a lista mudou: os Times ficam só para consulta
  isStale: boolean;
  // “5 na linha por Time. Equilíbrio por Estrelas e Posição.”
  ruleText: string;
  // null no rascunho desatualizado
  balance: TSortBalanceCardProps | null;
  // posições que faltam e quem pode ocupá-las; null sem falta
  positionCard: TTodayPositionCardProps | null;
  // o que o Condutor já escolheu; null sem nenhuma
  choicesCard: TTodayChoicesCardProps | null;
  // null quando ninguém pode ser marcado
  swapHint: string | null;
  // “2 trocas”; null sem nenhuma
  swapBadge: string | null;
  goalkeeperRows: TSortPersonListRow[];
};

/** Rascunho que só o Condutor vê, com trocas pelo toque. */
export const SortProposalView = ({
  top,
  isStale,
  ruleText,
  balance,
  positionCard,
  choicesCard,
  swapHint,
  superWarnings,
  teams,
  swapBadge,
  goalkeeperRows,
}: TSortProposalViewProps) => (
  <SortPage footer={null}>
    {top}
    <View style={styles.titleBlock}>
      <View style={styles.badges}>
        <View style={[styles.badge, isStale && styles.badgeStale]}>
          <Text
            preset="caption"
            color={isStale ? "warning" : "action"}
            style={styles.badgeLabel}
          >
            {(isStale ? SORT_OUTDATED : SORT_NOT_PUBLISHED).toUpperCase()}
          </Text>
        </View>
        {swapBadge ? (
          <View accessibilityLiveRegion="polite" style={styles.badge}>
            <Text preset="caption" color="action" style={styles.badgeLabel}>
              {swapBadge.toUpperCase()}
            </Text>
          </View>
        ) : null}
      </View>
      <Text preset="small" color="muted">
        {ruleText}
      </Text>
    </View>

    {isStale ? (
      <NoticeBanner
        tone="warning"
        isAlert
        title={EVENT_DAY_STALE_TITLE}
        text={EVENT_DAY_STALE_TEAMS}
      />
    ) : null}

    {positionCard ? <TodayPositionCard {...positionCard} /> : null}
    {choicesCard ? <TodayChoicesCard {...choicesCard} /> : null}

    {balance ? <SortBalanceCard {...balance} /> : null}

    {swapHint ? (
      <Text preset="small" color="muted">
        {swapHint}
      </Text>
    ) : null}

    <SortTeams superWarnings={superWarnings} teams={teams} />

    {goalkeeperRows.length > 0 ? (
      <SortPersonList
        title={SORT_GOALKEEPERS_TITLE}
        hint={
          !isStale && goalkeeperRows.length > 1
            ? SORT_GOALKEEPERS_HINT
            : undefined
        }
        rows={goalkeeperRows}
      />
    ) : null}
  </SortPage>
);

const styles = StyleSheet.create({
  titleBlock: { gap: 6, alignItems: "flex-start" },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.actionDisabled,
  },
  badgeStale: { backgroundColor: theme.colors.warningSurface },
  badgeLabel: { fontFamily: "Manrope-ExtraBold", letterSpacing: 0.6 },
});
