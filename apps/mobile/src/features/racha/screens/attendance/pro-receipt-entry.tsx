import { StyleSheet, View } from "react-native";
import { Icon, Text, TextLink } from "@/ui/components";
import { PRO_LEARN, RECEIPT_PRO_ENTRY } from "../../utils/racha-messages";

export type TProReceiptEntryProps = {
  /** Sem compra disponível (iPhone), no lugar do link vai este aviso. */
  unavailableText: string | null;
  onOpenPro: () => void;
};

export const ProReceiptEntry = ({
  unavailableText,
  onOpenPro,
}: TProReceiptEntryProps) => (
  <View style={styles.row}>
    <Icon name="receipt" size={18} color="muted" />
    <Text preset="small" color="muted">
      {RECEIPT_PRO_ENTRY}
    </Text>
    {unavailableText ? (
      <Text preset="small" color="muted">
        {unavailableText}
      </Text>
    ) : (
      <TextLink preset="small" onPress={onOpenPro}>
        {PRO_LEARN}
      </TextLink>
    )}
  </View>
);

const styles = StyleSheet.create({
  row: {
    minHeight: 44,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
});
