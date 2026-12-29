import { ActivityIndicator } from "react-native";
import {
  Button,
  EmptyState,
  NoticeBanner,
  Screen,
  Text,
} from "@/ui/components";
import { theme } from "@/ui/theme";
import { SortPage } from "../../components/sort-page";
import {
  MATCH_LOADING,
  QUEUE_ORDER,
  QUEUE_ORDER_SAVE,
} from "../../utils/racha-messages";
import { SortableTeams } from "./sortable-teams";
import { useQueueOrderScreen } from "./use-queue-order-screen";

export const QueueOrderScreen = () => {
  const {
    isLoading,
    unavailable,
    notice,
    teams,
    isListDisabled,
    onMove,
    streakLoss,
    isSaving,
    isSaveDisabled,
    save,
  } = useQueueOrderScreen();

  return (
    <Screen title={QUEUE_ORDER} canGoBack>
      {isLoading ? (
        <ActivityIndicator
          color={theme.colors.foreground}
          accessibilityLabel={MATCH_LOADING}
        />
      ) : unavailable ? (
        <EmptyState {...unavailable} />
      ) : (
        <SortPage
          footer={
            <>
              {streakLoss ? (
                <Text preset="small" color="warning" accessibilityRole="alert">
                  {streakLoss}
                </Text>
              ) : null}
              <Button
                title={QUEUE_ORDER_SAVE}
                onPress={save}
                isDisabled={isSaveDisabled}
                isLoading={isSaving}
              />
            </>
          }
        >
          {notice ? <NoticeBanner tone="warning" text={notice} /> : null}
          <SortableTeams
            teams={teams}
            isDisabled={isListDisabled}
            onMove={onMove}
          />
        </SortPage>
      )}
    </Screen>
  );
};
