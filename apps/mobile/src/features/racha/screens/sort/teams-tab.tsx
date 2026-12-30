import type { ReactNode } from "react";
import { ActivityIndicator } from "react-native";
import { EmptyState, NoticeBanner } from "@/ui/components";
import { theme } from "@/ui/theme";
import { SortPage } from "../../components/sort-page";
import { SortProposalView } from "../../components/sort-proposal-view";
import { SortPublishedView } from "../../components/sort-published-view";
import {
  EVENT_DAY_STALE_GONE,
  EVENT_DAY_STALE_TITLE,
  SORT_LOAD_FAILED_TITLE,
  SORT_LOADING,
  SORT_RETRY,
} from "../../utils/racha-messages";
import type { useSortScreen } from "./use-sort-screen";

type TTeamsTabProps = ReturnType<typeof useSortScreen>["view"] & {
  // avisos da tela, no início da rolagem
  top: ReactNode;
};

/** Os Times do Evento: o rascunho, só para o Condutor, ou os confirmados. */
export const TeamsTab = ({
  top,
  isLoading,
  loadErrorText,
  isRetrying,
  retry,
  published,
  proposal,
  isDraftGone,
}: TTeamsTabProps) => {
  if (isLoading) {
    return (
      <ActivityIndicator
        color={theme.colors.foreground}
        accessibilityLabel={SORT_LOADING}
      />
    );
  }
  if (loadErrorText) {
    return (
      <EmptyState
        title={SORT_LOAD_FAILED_TITLE}
        text={loadErrorText}
        actionLabel={SORT_RETRY}
        onAction={retry}
        isLoading={isRetrying}
      />
    );
  }
  if (published) return <SortPublishedView top={top} {...published} />;
  if (proposal) return <SortProposalView top={top} {...proposal} />;
  if (!isDraftGone) return null;
  return (
    <SortPage footer={null}>
      {top}
      <NoticeBanner
        tone="warning"
        isAlert
        title={EVENT_DAY_STALE_TITLE}
        text={EVENT_DAY_STALE_GONE}
      />
    </SortPage>
  );
};
