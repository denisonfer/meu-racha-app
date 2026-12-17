import { Image } from "expo-image";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  RECEIPT_READING_LEAVE,
  RECEIPT_READING_TEXT,
  RECEIPT_READING_TITLE,
} from "../../utils/racha-messages";

export type TReceiptReadingProps = { uri: string };

/** CPA3: a miniatura do print enquanto a leitura não volta. */
export const ReceiptReading = ({ uri }: TReceiptReadingProps) => (
  <View style={styles.box}>
    <View style={styles.card}>
      <Image
        source={{ uri }}
        contentFit="cover"
        style={styles.thumb}
        cachePolicy="memory"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
      <View
        style={styles.status}
        accessible
        accessibilityRole="progressbar"
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${RECEIPT_READING_TITLE}. ${RECEIPT_READING_TEXT}`}
      >
        <ActivityIndicator color={theme.colors.action} style={styles.spinner} />
        <Text preset="h3">{RECEIPT_READING_TITLE}</Text>
        <Text preset="small" color="muted">
          {RECEIPT_READING_TEXT}
        </Text>
      </View>
    </View>
    <Text>{RECEIPT_READING_LEAVE}</Text>
  </View>
);

const styles = StyleSheet.create({
  box: { gap: theme.space[16] },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[16],
    padding: 12,
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
  },
  thumb: { width: 72, height: 128, borderRadius: 10 },
  status: { flex: 1, gap: theme.space[8] },
  spinner: { alignSelf: "flex-start" },
});
