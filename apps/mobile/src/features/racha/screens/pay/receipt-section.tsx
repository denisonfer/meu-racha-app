import { StyleSheet, View } from "react-native";
import { Button, NoticeBanner, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  RECEIPT_LIMIT_TEXT,
  RECEIPT_SECTION_TEXT,
  RECEIPT_SECTION_TITLE,
  RECEIPT_SEND,
} from "../../utils/racha-messages";

export type TReceiptSectionProps = {
  /** Teto do dia (CPA8): o aviso aparece e o botão fica desabilitado. */
  isLimit: boolean;
  onSend: () => void;
};

export const ReceiptSection = ({ isLimit, onSend }: TReceiptSectionProps) => (
  <View style={styles.section}>
    <Text preset="h3" accessibilityRole="header">
      {RECEIPT_SECTION_TITLE}
    </Text>
    <Text preset="small" color="muted">
      {RECEIPT_SECTION_TEXT}
    </Text>
    {isLimit ? <NoticeBanner tone="warning" text={RECEIPT_LIMIT_TEXT} /> : null}
    <Button
      title={RECEIPT_SEND}
      preset="outline"
      icon="receipt"
      onPress={onSend}
      isDisabled={isLimit}
      style={styles.button}
    />
  </View>
);

const styles = StyleSheet.create({
  section: { gap: theme.space[8] },
  button: { marginTop: theme.space[4] },
});
