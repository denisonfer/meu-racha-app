import { StyleSheet, View } from "react-native";
import { Icon, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  RECEIPT_FIELD_DIVERGED_A11Y,
  RECEIPT_FIELD_OK_A11Y,
  RECEIPT_READ_TITLE,
} from "../../utils/racha-messages";
import type { TReceiptFieldRow } from "../../utils/receipt-fields";

export type TReceiptFieldListProps = {
  rows: TReceiptFieldRow[];
};

export const ReceiptFieldList = ({ rows }: TReceiptFieldListProps) => (
  <View style={styles.section}>
    <Text
      preset="small"
      color="muted"
      style={styles.title}
      accessibilityRole="header"
    >
      {RECEIPT_READ_TITLE}
    </Text>
    <View style={styles.card}>
      {rows.map((row, index) => (
        <View
          key={row.label}
          style={[styles.row, index > 0 && styles.divider]}
          accessible
          accessibilityLabel={[
            row.label,
            row.value,
            row.expected,
            row.expected ? RECEIPT_FIELD_DIVERGED_A11Y : RECEIPT_FIELD_OK_A11Y,
          ]
            .filter(Boolean)
            .join(". ")}
        >
          <Text preset="small" color="muted" style={styles.label}>
            {row.label}
          </Text>
          <View style={styles.values}>
            <Text
              preset={row.isNumber ? "stat" : "body"}
              style={row.isNumber ? styles.number : styles.value}
            >
              {row.value}
            </Text>
            {row.expected ? (
              <Text preset="small" color="warning" style={styles.expected}>
                {row.expected}
              </Text>
            ) : null}
          </View>
          {row.expected ? (
            <Icon name="alert" color="warning" size={22} />
          ) : (
            <Icon name="check" color="muted" size={22} />
          )}
        </View>
      ))}
    </View>
  </View>
);

const styles = StyleSheet.create({
  section: { gap: theme.space[8] },
  title: { fontFamily: "Manrope-Bold" },
  card: {
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 10,
    paddingLeft: theme.space[16],
    paddingRight: 14,
  },
  divider: { borderTopWidth: 1, borderColor: theme.colors.divider },
  label: { width: 84, paddingTop: 3, fontFamily: "Manrope-Bold" },
  values: { flex: 1, minWidth: 0, gap: 2 },
  value: { fontFamily: "Manrope-Bold" },
  number: { fontSize: 24, lineHeight: 26 },
  expected: { fontFamily: "Manrope-Bold" },
});
