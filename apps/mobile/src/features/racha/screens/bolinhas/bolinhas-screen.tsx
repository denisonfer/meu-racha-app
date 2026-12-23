import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Button, NoticeBanner, Screen, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { SortPage } from "../../components/sort-page";
import { TermHelp } from "../../components/term-help";
import {
  BOLINHAS,
  BOLINHAS_BACK_TO_TEAMS,
  BOLINHAS_CHANGED_TEXT,
  BOLINHAS_CHANGED_TITLE,
  BOLINHAS_CHOOSE,
  BOLINHAS_CHOOSE_BACK,
  BOLINHAS_DRAW,
  BOLINHAS_FAILED_TEXT,
  BOLINHAS_FAILED_TITLE,
  BOLINHAS_GIVER,
  BOLINHAS_HELP,
  BOLINHAS_MOVE,
  BOLINHAS_MOVE_FAILED_TITLE,
  BOLINHAS_NOT_CONDUCTOR_TITLE,
  BOLINHAS_PICK_GIVER_FIRST,
  BOLINHAS_RECEIVER,
  BOLINHAS_RETRY,
  bolinhasChooseAfter,
  conductionLostText,
} from "../../utils/racha-messages";
import { BolinhasChoose } from "./bolinhas-choose";
import { BolinhasSummary } from "./bolinhas-summary";
import { BolinhasTeamList } from "./bolinhas-team-list";
import { BolinhasUnavailable } from "./bolinhas-unavailable";
import { useBolinhasScreen } from "./use-bolinhas-screen";

type TBolinhasError = ReturnType<typeof useBolinhasScreen>["error"];

const errorTitle = (error: NonNullable<TBolinhasError>, isChoosing: boolean) =>
  error.kind === "conduction"
    ? BOLINHAS_NOT_CONDUCTOR_TITLE
    : error.kind === "changed"
      ? BOLINHAS_CHANGED_TITLE
      : isChoosing
        ? BOLINHAS_MOVE_FAILED_TITLE
        : BOLINHAS_FAILED_TITLE;

const errorText = (error: NonNullable<TBolinhasError>) =>
  error.kind === "network"
    ? BOLINHAS_FAILED_TEXT
    : error.kind === "changed"
      ? BOLINHAS_CHANGED_TEXT
      : error.kind === "other"
        ? error.message
        : conductionLostText(error.conductorName);

/** M1–M4 e R3: o Condutor escolhe quem cede e quem recebe. */
export const BolinhasScreen = () => {
  const s = useBolinhasScreen();

  if (s.isLoading) {
    return (
      <Screen title={BOLINHAS} canGoBack>
        <ActivityIndicator color={theme.colors.foreground} />
      </Screen>
    );
  }
  if (s.availability !== "ok" && !s.isBusy) {
    return (
      <Screen title={BOLINHAS} canGoBack>
        <BolinhasUnavailable reason={s.availability} onBack={s.goBack} />
      </Screen>
    );
  }

  const primaryLabel =
    s.error?.kind === "conduction"
      ? BOLINHAS_BACK_TO_TEAMS
      : s.error?.kind === "network"
        ? BOLINHAS_RETRY
        : s.choose || s.summary?.allMove
          ? BOLINHAS_MOVE
          : BOLINHAS_DRAW;

  return (
    <Screen
      title={BOLINHAS}
      canGoBack
      headerRight={
        <View style={styles.headerRight}>
          <TermHelp term="bolinhas" />
        </View>
      }
    >
      <SortPage
        footer={
          <>
            {s.choose ? (
              <Text preset="small" color="muted">
                {bolinhasChooseAfter(
                  s.choose.receiverNumber,
                  s.choose.giverNumber,
                  s.choose.people.length - s.choose.spots,
                  s.capacity
                )}
              </Text>
            ) : s.summary ? (
              <BolinhasSummary {...s.summary} />
            ) : null}
            <Button
              title={primaryLabel}
              isDisabled={s.primary.isDisabled}
              onPress={s.primary.onPress}
              isLoading={s.isBusy}
            />
            {s.choose ? (
              <Button
                title={BOLINHAS_CHOOSE_BACK}
                preset="outline"
                isDisabled={s.isBusy}
                onPress={s.onStopChoosing}
              />
            ) : s.onChoose ? (
              <Button
                title={BOLINHAS_CHOOSE}
                preset="outline"
                isDisabled={s.isBusy}
                onPress={s.onChoose}
              />
            ) : null}
          </>
        }
      >
        {s.choose ? null : (
          <Text preset="small" color="muted">
            {BOLINHAS_HELP}
          </Text>
        )}
        {s.choiceLostText ? (
          <NoticeBanner tone="warning" text={s.choiceLostText} />
        ) : s.error ? (
          <NoticeBanner
            tone="warning"
            isAlert
            title={errorTitle(s.error, s.choose !== null)}
            text={errorText(s.error)}
          />
        ) : null}
        {s.choose ? (
          <BolinhasChoose {...s.choose} />
        ) : (
          <>
            <BolinhasTeamList
              title={BOLINHAS_GIVER}
              rows={s.giverRows}
              onChange={s.hasGiver ? s.onChangeGiver : undefined}
            />
            <BolinhasTeamList
              title={BOLINHAS_RECEIVER}
              rows={s.receiverRows}
              isMuted={!s.hasGiver}
              helper={s.hasGiver ? undefined : BOLINHAS_PICK_GIVER_FIRST}
            />
          </>
        )}
      </SortPage>
    </Screen>
  );
};

const styles = StyleSheet.create({
  headerRight: { marginVertical: -10, marginRight: -10 },
});
