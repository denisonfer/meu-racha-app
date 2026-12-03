import { StyleSheet, View } from "react-native";
import { Button, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  NUDGE_LIMIT_REACHED,
  NUDGE_NOBODY,
  NUDGE_TITLE,
  nudgePendingLine,
} from "../../utils/racha-messages";

export type TPresenceNudgeCardProps = {
  pending: number;
  left: number;
  limit: number;
  onPress: () => void;
};

export const PresenceNudgeCard = ({
  pending,
  left,
  limit,
  onPress,
}: TPresenceNudgeCardProps) => {
  // sem pendentes a cota não importa: "Todos já responderam" vem primeiro
  const blockedText =
    pending === 0 ? NUDGE_NOBODY : left === 0 ? NUDGE_LIMIT_REACHED : null;

  return (
    <View style={styles.card}>
      <Button
        title={NUDGE_TITLE}
        preset="secondary"
        onPress={onPress}
        isDisabled={blockedText !== null}
        accessibilityLabel={NUDGE_TITLE}
      />
      <Text preset="small" color="muted" style={styles.line}>
        {blockedText ?? nudgePendingLine(pending, left, limit)}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  line: { fontFamily: "Manrope-Bold" },
});
