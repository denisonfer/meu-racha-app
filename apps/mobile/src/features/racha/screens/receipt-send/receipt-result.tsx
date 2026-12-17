import { StyleSheet, View } from "react-native";
import { Icon, Text, type TIconName } from "@/ui/components";
import type { TThemeColor } from "@/ui/theme";
import { theme } from "@/ui/theme";
import {
  RECEIPT_APPROVED_TEXT,
  RECEIPT_APPROVED_TITLE,
  RECEIPT_QUEUED_TEXT,
  RECEIPT_QUEUED_TITLE,
  RECEIPT_SLOW_TEXT,
  RECEIPT_SLOW_TITLE,
} from "../../utils/racha-messages";

export type TReceiptResultProps = {
  kind: "approved" | "queued" | "slow";
  /** Só no validado (CPA4): o valor e o Racha · data. */
  amountText: string;
  context: string;
};

const content: Record<
  TReceiptResultProps["kind"],
  { icon: TIconName; color: TThemeColor; title: string; text: string }
> = {
  approved: {
    icon: "success",
    color: "success",
    title: RECEIPT_APPROVED_TITLE,
    text: RECEIPT_APPROVED_TEXT,
  },
  queued: {
    icon: "receipt",
    color: "foreground",
    title: RECEIPT_QUEUED_TITLE,
    text: RECEIPT_QUEUED_TEXT,
  },
  slow: {
    icon: "clock",
    color: "foreground",
    title: RECEIPT_SLOW_TITLE,
    text: RECEIPT_SLOW_TEXT,
  },
};

export const ReceiptResult = ({
  kind,
  amountText,
  context,
}: TReceiptResultProps) => {
  const { icon, color, title, text } = content[kind];
  return (
    <View style={styles.box} accessibilityRole="alert">
      <View style={styles.iconCircle}>
        <Icon name={icon} color={color} size={kind === "approved" ? 44 : 38} />
      </View>
      <Text preset="h2" style={styles.center}>
        {title}
      </Text>
      {kind === "approved" ? (
        <>
          <Text preset="overall" color="action" style={styles.amount}>
            {amountText}
          </Text>
          <Text preset="small" color="muted" style={styles.bold}>
            {context}
          </Text>
        </>
      ) : null}
      <Text color="muted" style={styles.center}>
        {text}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: theme.space[8],
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surface,
  },
  center: { textAlign: "center" },
  amount: { fontVariant: ["tabular-nums"] },
  bold: { fontFamily: "Manrope-Bold" },
});
