import { StyleSheet, View } from "react-native";
import { Button, ScreenFooter, Text } from "@/ui/components";
import { TODAY_MARKED_HINT, todayMarked } from "../../utils/racha-messages";
import type { TEventDayFooterButton } from "./event-day-footer";
import { SortFailure } from "../../components/sort-failure";

type TEventDayFooterBarProps = {
  // em texto grande sobem para o início da rolagem e aqui chegam vazias
  lines: string[];
  // nome do jogador marcado; em texto grande fica só o nome
  marked?: string;
  note: string | null;
  failureMessage: string | null;
  buttons: {
    key: string;
    title: string;
    accessibilityLabel?: string;
    preset: TEventDayFooterButton["preset"];
    isLoading: boolean;
    isDisabled: boolean;
    onPress: () => void;
  }[];
  isStacked: boolean;
};

/** O próximo passo do Evento, fixo embaixo das abas. */
export const EventDayFooterBar = ({
  lines,
  marked,
  note,
  failureMessage,
  buttons,
  isStacked,
}: TEventDayFooterBarProps) => (
  <ScreenFooter>
    {failureMessage ? <SortFailure message={failureMessage} /> : null}
    {lines.map((line) => (
      <Text
        key={line}
        preset="small"
        color="muted"
        accessibilityLiveRegion="polite"
      >
        {line}
      </Text>
    ))}
    {marked ? (
      <Text preset="small" color="muted">
        <Text
          preset="small"
          style={styles.marked}
        >{`${todayMarked(marked)}.`}</Text>
        {isStacked ? null : ` ${TODAY_MARKED_HINT}`}
      </Text>
    ) : null}
    <View style={isStacked ? styles.stack : styles.pair}>
      {buttons.map(({ key, ...button }) => (
        <Button
          key={key}
          {...button}
          accessibilityLabel={button.accessibilityLabel ?? button.title}
          style={isStacked ? undefined : styles.button}
        />
      ))}
    </View>
    {note ? (
      <Text preset="caption" color="muted" style={styles.note}>
        {note}
      </Text>
    ) : null}
  </ScreenFooter>
);

const styles = StyleSheet.create({
  pair: { flexDirection: "row", gap: 10 },
  stack: { gap: 10 },
  button: { flex: 1, paddingHorizontal: 12 },
  marked: { fontFamily: "Manrope-Bold" },
  note: { textAlign: "center" },
});
