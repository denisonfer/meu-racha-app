import { useLocalSearchParams } from "expo-router";
import { TodayChooseSheet } from "./today-choose-sheet";
import { TodayWhoSheet } from "./today-who-sheet";

/** A mesma rota serve às duas folhas: a posição de uma pessoa ou quem ocupa uma vaga. */
export const TodayPositionScreen = () => {
  const { person } = useLocalSearchParams<{ person?: string }>();
  return person ? <TodayChooseSheet /> : <TodayWhoSheet />;
};
