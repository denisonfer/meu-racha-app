import { Image } from "expo-image";
import { Modal, StyleSheet, View } from "react-native";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { IconButton, Text } from "@/ui/components";
import { useAppSafeArea } from "@/ui/hooks/use-app-safe-area";
import { theme } from "@/ui/theme";
import {
  RECEIPT_IMAGE_A11Y,
  RECEIPT_ZOOM_HINT,
} from "../../utils/racha-messages";

export type TReceiptImageViewerProps = {
  uri: string;
  onClose: () => void;
};

const MAX_SCALE = 5;

/** CPC1z: o print em tela preta, com pinça para ampliar e arrasto para andar nele. */
export const ReceiptImageViewer = ({
  uri,
  onClose,
}: TReceiptImageViewerProps) => {
  const { top, bottom } = useAppSafeArea();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  const pinch = Gesture.Pinch()
    .onUpdate((event) => {
      scale.value = Math.min(
        MAX_SCALE,
        Math.max(0.5, savedScale.value * event.scale)
      );
    })
    .onEnd(() => {
      if (scale.value <= 1) {
        scale.value = withTiming(1);
        x.value = withTiming(0);
        y.value = withTiming(0);
        savedX.value = 0;
        savedY.value = 0;
      }
      savedScale.value = Math.max(1, scale.value);
    });

  const pan = Gesture.Pan()
    .onUpdate((event) => {
      if (savedScale.value <= 1 && scale.value <= 1) return;
      x.value = savedX.value + event.translationX;
      y.value = savedY.value + event.translationY;
    })
    .onEnd(() => {
      savedX.value = x.value;
      savedY.value = y.value;
    });

  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: scale.value },
    ],
  }));

  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      {/* no Android o Modal é outra raiz: o gesto precisa da sua própria */}
      <GestureHandlerRootView
        style={[styles.root, { paddingTop: top, paddingBottom: bottom }]}
      >
        <View style={styles.header}>
          <IconButton
            icon="close"
            accessibilityLabel="Fechar"
            onPress={onClose}
          />
        </View>
        <GestureDetector gesture={Gesture.Simultaneous(pinch, pan)}>
          <Animated.View style={[styles.stage, imageStyle]}>
            <Image
              source={{ uri }}
              contentFit="contain"
              // dado pessoal: nada do print no disco do aparelho
              cachePolicy="memory"
              style={styles.image}
              accessibilityLabel={RECEIPT_IMAGE_A11Y}
            />
          </Animated.View>
        </GestureDetector>
        <Text preset="small" color="muted" style={styles.hint}>
          {RECEIPT_ZOOM_HINT}
        </Text>
      </GestureHandlerRootView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000000" },
  header: {
    height: 56,
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    paddingHorizontal: theme.space[8],
  },
  stage: { flex: 1 },
  image: { flex: 1 },
  hint: {
    textAlign: "center",
    paddingHorizontal: theme.space[24],
    paddingTop: theme.space[16],
  },
});
