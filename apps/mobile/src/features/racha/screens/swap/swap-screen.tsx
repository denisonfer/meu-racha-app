import { ActivityIndicator } from "react-native";
import { EmptyState, NoticeBanner, Screen, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { SortPage } from "../../components/sort-page";
import { SortPersonList } from "../../components/sort-person-list";
import { SortTeams } from "../../components/sort-teams";
import {
  SORT_GOALKEEPERS_HINT,
  SORT_GOALKEEPERS_TITLE,
  SORT_LOADING,
  SWAP_PLAYERS,
  SWAP_PLAYERS_HINT,
} from "../../utils/racha-messages";
import { SwapFooter } from "./swap-footer";
import { useSwapScreen } from "./use-swap-screen";

/** Troca 1 por 1 depois de confirmado: marca dois, confere o resumo e confirma. */
export const SwapScreen = () => {
  const {
    isLoading,
    unavailable,
    subtitle,
    notice,
    teams,
    goalkeeperRows,
    summary,
  } = useSwapScreen();

  return (
    <Screen title={SWAP_PLAYERS} canGoBack>
      {isLoading ? (
        <ActivityIndicator
          color={theme.colors.foreground}
          accessibilityLabel={SORT_LOADING}
        />
      ) : unavailable ? (
        <EmptyState {...unavailable} />
      ) : (
        <SortPage footer={summary ? <SwapFooter {...summary} /> : null}>
          <Text color="muted">{subtitle}</Text>
          {notice ? <NoticeBanner tone="warning" text={notice} /> : null}
          <Text preset="small" color="muted">
            {SWAP_PLAYERS_HINT}
          </Text>
          <SortTeams superWarnings={[]} teams={teams} />
          {goalkeeperRows.length > 0 ? (
            <SortPersonList
              title={SORT_GOALKEEPERS_TITLE}
              hint={
                goalkeeperRows.length > 1 ? SORT_GOALKEEPERS_HINT : undefined
              }
              rows={goalkeeperRows}
            />
          ) : null}
        </SortPage>
      )}
    </Screen>
  );
};
