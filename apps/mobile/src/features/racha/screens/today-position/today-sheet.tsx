import type { ReactNode } from "react";
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { BottomSheet, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { useIsLargeText } from "../../hooks/use-is-large-text";

// a partir do dobro do tamanho a lista perde o teto e a folha inteira rola
const HUGE_TEXT_SCALE = 2;

type TTodaySheetProps = {
  title: string;
  supporting: string;
  isBusy?: boolean;
  actions: ReactNode;
  children: ReactNode;
};

/** Folha com lista: a altura tem teto para a saída continuar ao alcance. */
export const TodaySheet = ({
  title,
  supporting,
  isBusy,
  actions,
  children,
}: TTodaySheetProps) => {
  const { height, fontScale } = useWindowDimensions();
  const isLargeText = useIsLargeText();
  const isHugeText = fontScale >= HUGE_TEXT_SCALE;
  const maxHeight = isHugeText
    ? undefined
    : height * (isLargeText ? 0.35 : 0.5);

  return (
    <BottomSheet
      title={title}
      supporting={<Text preset="small">{supporting}</Text>}
      hasCloseButton={false}
      isBusy={isBusy}
    >
      <ScrollView nestedScrollEnabled style={[styles.scroll, { maxHeight }]}>
        {children}
      </ScrollView>
      <View style={styles.actions}>{actions}</View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  actions: { gap: theme.space[8] },
});
