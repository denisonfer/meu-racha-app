import { StyleSheet, View } from "react-native";
import { Button, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { TODAY_LEAVE, TODAY_USE } from "../utils/racha-messages";
import { TodayCardLink } from "./today-card-link";
import { TodayCardRow } from "./today-card-row";

export type TTodayPositionCardProps = {
  // “Falta 1 volante para 2 Times”
  title: string;
  text: string;
  rows: {
    key: string;
    title: string;
    detail: string;
    accessibilityLabel: string;
    actionLabel: string;
    actionAccessibilityLabel: string;
    onPress: () => void;
  }[];
  // nenhuma linha tem nome
  isApplyDisabled: boolean;
  isBusy: boolean;
  isApplying: boolean;
  onApply: () => void;
  onDismiss: () => void;
};

/** Posições que faltam nos Times completos e quem pode ocupá-las só hoje. */
export const TodayPositionCard = ({
  title,
  text,
  rows,
  isApplyDisabled,
  isBusy,
  isApplying,
  onApply,
  onDismiss,
}: TTodayPositionCardProps) => (
  <View style={styles.card}>
    <View style={styles.texts}>
      <Text preset="h3" accessibilityRole="header">
        {title}
      </Text>
      <Text preset="small" color="muted">
        {text}
      </Text>
    </View>
    <View>
      {rows.map(({ key, ...row }) => (
        <TodayCardRow key={key} {...row} isDisabled={isBusy} />
      ))}
    </View>
    <Button
      title={TODAY_USE}
      preset="secondary"
      onPress={onApply}
      isLoading={isApplying}
      isDisabled={isApplyDisabled || (isBusy && !isApplying)}
      accessibilityLabel={TODAY_USE}
    />
    <View style={styles.dismiss}>
      <TodayCardLink
        label={TODAY_LEAVE}
        isDisabled={isBusy}
        onPress={onDismiss}
      />
    </View>
  </View>
);

const styles = StyleSheet.create({
  card: {
    gap: 12,
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  texts: { gap: 4 },
  dismiss: { alignItems: "center" },
});
