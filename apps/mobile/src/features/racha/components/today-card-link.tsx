import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/ui/components";
import { theme } from "@/ui/theme";

type TTodayCardLinkProps = {
  label: string;
  accessibilityLabel?: string;
  isDisabled: boolean;
  onPress: () => void;
};

/** Ação em texto dos cartões da posição de hoje. */
export const TodayCardLink = ({
  label,
  accessibilityLabel = label,
  isDisabled,
  onPress,
}: TTodayCardLinkProps) => (
  <Pressable
    onPress={onPress}
    disabled={isDisabled}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
    accessibilityState={{ disabled: isDisabled }}
    style={[styles.link, isDisabled && styles.disabled]}
  >
    <Text preset="small" color="action" style={styles.label}>
      {label}
    </Text>
  </Pressable>
);

const styles = StyleSheet.create({
  link: { minHeight: theme.minTouch, justifyContent: "center" },
  label: { fontFamily: "Manrope-Bold" },
  disabled: { opacity: 0.5 },
});
