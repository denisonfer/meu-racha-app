import { StyleSheet, View } from "react-native";
import { Button, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { SWAP_CONFIRM } from "../../utils/racha-messages";

export type TSwapFooterProps = {
  pairText: string;
  // null para goleiros: não entram nas Estrelas do Time
  starsText: string | null;
  // null quando ninguém é avisado
  notifiedText: string | null;
  isBusy: boolean;
  isDisabled: boolean;
  onConfirm: () => void;
};

/** O que a troca faz, antes de valer: os Times já são públicos. */
export const SwapFooter = ({
  pairText,
  starsText,
  notifiedText,
  isBusy,
  isDisabled,
  onConfirm,
}: TSwapFooterProps) => (
  <>
    <View accessibilityLiveRegion="polite" style={styles.card}>
      <Text style={styles.title}>{pairText}</Text>
      {starsText ? <Text preset="small">{starsText}</Text> : null}
      {notifiedText ? (
        <Text preset="small" color="muted">
          {notifiedText}
        </Text>
      ) : null}
    </View>
    <Button
      title={SWAP_CONFIRM}
      isLoading={isBusy}
      isDisabled={isDisabled}
      onPress={onConfirm}
    />
  </>
);

const styles = StyleSheet.create({
  card: {
    gap: 6,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  title: { fontFamily: "Manrope-Bold", lineHeight: 22 },
});
