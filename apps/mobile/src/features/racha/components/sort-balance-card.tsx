import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { useIsLargeText } from "../hooks/use-is-large-text";

export type TSortBalanceCardProps = {
  scoreText: string;
  label: string;
  caption: string;
  accessibilityLabel: string;
};

/** Percentual e rótulo do equilíbrio; o rótulo e o rótulo de acessibilidade dizem o que a cor sozinha não diz. */
export const SortBalanceCard = ({
  scoreText,
  label,
  caption,
  accessibilityLabel,
}: TSortBalanceCardProps) => {
  const isLargeText = useIsLargeText();

  return (
    <View
      style={[styles.card, isLargeText && styles.cardStacked]}
      accessible
      accessibilityLabel={accessibilityLabel}
    >
      <Text preset="score" color="action" style={styles.score}>
        {scoreText}
      </Text>
      <View style={[styles.texts, !isLargeText && styles.textsBeside]}>
        <Text preset="h3">{label}</Text>
        <Text preset="small" color="muted">
          {caption}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[16],
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  cardStacked: {
    flexDirection: "column",
    alignItems: "stretch",
    // no maior texto do iOS, "equilibrado" só cabe inteiro com a margem menor
    paddingHorizontal: theme.space[8],
  },
  score: { fontSize: 48, lineHeight: 48, fontVariant: ["tabular-nums"] },
  texts: { gap: 2 },
  textsBeside: { flex: 1 },
});
