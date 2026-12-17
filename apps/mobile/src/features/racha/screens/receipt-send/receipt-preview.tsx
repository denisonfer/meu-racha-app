import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";
import { Icon, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  RECEIPT_PREVIEW_HINT,
  RECEIPT_UNREADABLE_TEXT,
  RECEIPT_UNREADABLE_TITLE,
} from "../../utils/racha-messages";

export type TReceiptPreviewProps = {
  uri: string;
  /** `failed` (CPA9) traz `errorText`; `unreadable` (CPA7) troca a dica pelo alerta. */
  variant: "preview" | "failed" | "unreadable";
  errorText?: string;
};

export const ReceiptPreview = ({
  uri,
  variant,
  errorText,
}: TReceiptPreviewProps) => (
  <View style={styles.box}>
    <View
      style={[styles.frame, variant === "unreadable" && styles.frameDanger]}
    >
      <Image
        source={{ uri }}
        contentFit="contain"
        style={styles.image}
        cachePolicy="memory"
        accessibilityLabel="Print do comprovante escolhido"
      />
    </View>

    {variant === "unreadable" ? (
      <View style={styles.alert} accessibilityRole="alert">
        <View style={styles.alertTitle}>
          <Icon name="error" color="danger" />
          <Text color="errorText" style={styles.bold}>
            {RECEIPT_UNREADABLE_TITLE}
          </Text>
        </View>
        <Text preset="small">{RECEIPT_UNREADABLE_TEXT}</Text>
      </View>
    ) : (
      <Text preset="small" color="muted">
        {RECEIPT_PREVIEW_HINT}
      </Text>
    )}

    {variant === "failed" && errorText ? (
      <Text preset="small" color="errorText" accessibilityRole="alert">
        {errorText}
      </Text>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  box: { gap: theme.space[16] },
  frame: {
    alignItems: "center",
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  frameDanger: { borderWidth: 1, borderColor: theme.colors.danger },
  image: { width: 200, height: 360, borderRadius: 10 },
  alert: { gap: theme.space[4] },
  alertTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[8],
    flexShrink: 1,
  },
  bold: { fontFamily: "Manrope-Bold", flexShrink: 1 },
});
