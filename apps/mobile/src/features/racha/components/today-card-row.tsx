import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { useIsLargeText } from "../hooks/use-is-large-text";
import { TodayCardLink } from "./today-card-link";

type TTodayCardRowProps = {
  title: string;
  detail: string;
  accessibilityLabel: string;
  actionLabel: string;
  actionAccessibilityLabel: string;
  isDisabled: boolean;
  onPress: () => void;
};

/** Uma pessoa, ou uma vaga sem ninguém, com a ação ao lado. */
export const TodayCardRow = ({
  title,
  detail,
  accessibilityLabel,
  actionLabel,
  actionAccessibilityLabel,
  isDisabled,
  onPress,
}: TTodayCardRowProps) => {
  // em texto grande a ação desce, para o nome não ficar espremido
  const isLargeText = useIsLargeText();
  return (
    <View style={[styles.row, isLargeText && styles.stacked]}>
      <View
        accessible
        accessibilityLabel={accessibilityLabel}
        style={isLargeText ? undefined : styles.info}
      >
        <Text style={styles.title}>{title}</Text>
        <Text preset="small" color="muted">
          {detail}
        </Text>
      </View>
      <TodayCardLink
        label={actionLabel}
        accessibilityLabel={actionAccessibilityLabel}
        isDisabled={isDisabled}
        onPress={onPress}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  stacked: { flexDirection: "column", alignItems: "stretch", gap: 0 },
  info: { flex: 1, minWidth: 0 },
  title: { fontFamily: "Manrope-Bold", fontSize: 15, lineHeight: 20 },
});
