import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { TODAY_CHOICES_TITLE, TODAY_UNDO } from "../utils/racha-messages";
import { TodayCardRow } from "./today-card-row";

export type TTodayChoicesCardProps = {
  text: string;
  rows: {
    key: string;
    name: string;
    // “Lateral Direito → Volante” ou “Mantido em Lateral Direito”
    detail: string;
    accessibilityLabel: string;
    undoAccessibilityLabel: string;
    onUndo: () => void;
  }[];
  isBusy: boolean;
};

/** As posições que o Condutor escolheu só para este Evento. */
export const TodayChoicesCard = ({
  text,
  rows,
  isBusy,
}: TTodayChoicesCardProps) => (
  <View style={styles.card}>
    <View style={styles.texts}>
      <Text preset="h3" accessibilityRole="header">
        {TODAY_CHOICES_TITLE}
      </Text>
      <Text preset="small" color="muted">
        {text}
      </Text>
    </View>
    <View>
      {rows.map((row) => (
        <TodayCardRow
          key={row.key}
          title={row.name}
          detail={row.detail}
          accessibilityLabel={row.accessibilityLabel}
          actionLabel={TODAY_UNDO}
          actionAccessibilityLabel={row.undoAccessibilityLabel}
          onPress={row.onUndo}
          isDisabled={isBusy}
        />
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  card: {
    gap: 8,
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  texts: { gap: 4 },
});
