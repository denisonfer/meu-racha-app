import { useNavigation } from "expo-router";
import { useCallback } from "react";
import type { TEventDayTab } from "./event-day-tab";

/**
 * Troca a aba pelo parâmetro da própria rota. `router.setParams` mudaria a rota
 * em foco, que pode ser uma folha aberta por cima.
 */
export function useSetEventDayTab() {
  const navigation = useNavigation<{
    setParams: (params: { tab: TEventDayTab }) => void;
  }>();
  return useCallback(
    (tab: TEventDayTab) => navigation.setParams({ tab }),
    [navigation]
  );
}
