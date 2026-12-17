import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Text } from "@/ui/components";
import { theme } from "@/ui/theme";

export type TReceiptQueueBannerProps = {
  text: string;
  hint: string;
  /** Só o Dono confere: sem isto o resumo é só informação (Admin). */
  onPress?: () => void;
};

export const ReceiptQueueBanner = ({
  text,
  hint,
  onPress,
}: TReceiptQueueBannerProps) => {
  const content = (
    <>
      <Icon name="receipt" color="warning" />
      <View style={styles.texts}>
        <Text style={styles.bold}>{text}</Text>
        <Text preset="small">{hint}</Text>
      </View>
      {onPress ? <Icon name="chevron-right" /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        style={styles.banner}
        accessible
        accessibilityLabel={`${text}. ${hint}`}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${text}. Conferir o primeiro`}
      style={styles.banner}
    >
      {content}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  banner: {
    minHeight: theme.minTouch,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    borderColor: theme.colors.warning,
    backgroundColor: theme.colors.warningSurface,
  },
  texts: { flex: 1 },
  bold: { fontFamily: "Manrope-Bold" },
});
