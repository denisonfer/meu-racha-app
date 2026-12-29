import { useEffect } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Icon, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import {
  QUEUE_ORDER_MOVE_DOWN,
  QUEUE_ORDER_MOVE_UP,
  QUEUE_ORDER_NEXT_MATCH,
  QUEUE_ORDER_WAITING,
  queueOrderPosition,
  SORT_INCOMPLETE,
} from "../../utils/racha-messages";

const ROW_HEIGHT = 56;
const ROW_GAP = 8;
const HEADER_HEIGHT = 40;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** Topo do lugar `slot`: os títulos ficam fixos antes do 1º e do 3º. */
function slotTop(slot: number, scale: number) {
  "worklet";
  const headers = slot < 2 ? 1 : 2;
  return (slot * (ROW_HEIGHT + ROW_GAP) + headers * HEADER_HEIGHT) * scale;
}

function nearestSlot(y: number, count: number, scale: number) {
  "worklet";
  let nearest = 0;
  for (let slot = 1; slot < count; slot++) {
    if (
      Math.abs(slotTop(slot, scale) - y) < Math.abs(slotTop(nearest, scale) - y)
    ) {
      nearest = slot;
    }
  }
  return nearest;
}

function movedTo(ids: string[], id: string, to: number) {
  "worklet";
  const next = ids.filter((item) => item !== id);
  next.splice(to, 0, id);
  return next;
}

type TSortableTeam = { teamId: string; title: string; isComplete: boolean };

type TTeamRowProps = TSortableTeam & {
  index: number;
  count: number;
  scale: number;
  isDisabled: boolean;
  /** Ordem durante o arrasto; `committed` é a que a tela já conhece. */
  slots: SharedValue<string[]>;
  committed: SharedValue<string[]>;
  activeId: SharedValue<string | null>;
  onMove: (teamId: string, to: number) => void;
};

const TeamRow = ({
  teamId,
  title,
  isComplete,
  index,
  count,
  scale,
  isDisabled,
  slots,
  committed,
  activeId,
  onMove,
}: TTeamRowProps) => {
  const y = useSharedValue(slotTop(index, scale));
  const startY = useSharedValue(0);
  const touchY = useSharedValue(0);

  // Time que some da fila no meio do arrasto não pode deixar os outros presos
  useEffect(
    () => () => {
      if (activeId.get() === teamId) activeId.set(null);
    },
    [activeId, teamId]
  );

  useAnimatedReaction(
    () => {
      if (activeId.get() === teamId) return null;
      const slot = slots.get().indexOf(teamId);
      return slotTop(slot < 0 ? index : slot, scale);
    },
    (top, previous) => {
      if (top === null || top === previous) return;
      y.set(
        previous === null
          ? withSpring(top, { duration: 400, dampingRatio: 1 })
          : withTiming(top, { duration: 200, easing: EASE_OUT })
      );
    },
    [index, scale, teamId]
  );

  const follow = (fingerY: number) => {
    "worklet";
    const top = Math.min(
      slotTop(count - 1, scale),
      Math.max(slotTop(0, scale), startY.get() + fingerY - touchY.get())
    );
    y.set(top);
    const slot = nearestSlot(top, count, scale);
    if (slots.get().indexOf(teamId) !== slot) {
      slots.set(movedTo(slots.get(), teamId, slot));
    }
  };

  const drag = Gesture.Pan()
    .enabled(!isDisabled)
    .maxPointers(1)
    // ativa já no toque: por distância, um arrasto rápido perderia para a rolagem
    .manualActivation(true)
    .onTouchesDown((event, manager) => {
      // a translação do iOS desconta o que o dedo andou antes de ativar
      if (activeId.get() === null) {
        touchY.set(event.changedTouches[0]?.absoluteY ?? 0);
      }
      manager.activate();
    })
    .onStart(() => {
      if (activeId.get() !== null) return;
      startY.set(y.get());
      activeId.set(teamId);
    })
    .onUpdate((event) => {
      if (activeId.get() === teamId) follow(event.absoluteY);
    })
    .onEnd((event, isSuccess) => {
      if (activeId.get() !== teamId) return;
      if (isSuccess) follow(event.absoluteY);
      else slots.set(committed.get());
      activeId.set(null);
      const slot = slots.get().indexOf(teamId);
      if (committed.get().indexOf(teamId) !== slot) {
        scheduleOnRN(onMove, teamId, slot);
      }
    });

  const style = useAnimatedStyle(() => {
    const isActive = activeId.get() === teamId;
    return {
      transform: [{ translateY: y.get() }],
      zIndex: isActive ? 1 : 0,
      borderColor: isActive ? theme.colors.action : theme.colors.surface,
      backgroundColor: isActive
        ? theme.colors.surfaceRaised
        : theme.colors.surface,
    };
  });

  const position = queueOrderPosition(title, index + 1, count);

  return (
    <Animated.View
      accessible
      accessibilityLabel={
        isComplete ? position : `${position}, ${SORT_INCOMPLETE.toLowerCase()}`
      }
      accessibilityState={{ disabled: isDisabled }}
      accessibilityActions={
        isDisabled
          ? []
          : [
              ...(index > 0
                ? [{ name: "moveUp", label: QUEUE_ORDER_MOVE_UP }]
                : []),
              ...(index < count - 1
                ? [{ name: "moveDown", label: QUEUE_ORDER_MOVE_DOWN }]
                : []),
            ]
      }
      onAccessibilityAction={({ nativeEvent }) => {
        const to = nativeEvent.actionName === "moveUp" ? index - 1 : index + 1;
        onMove(teamId, to);
        AccessibilityInfo.announceForAccessibilityWithOptions(
          queueOrderPosition(title, to + 1, count),
          { queue: true }
        );
      }}
      style={[styles.row, { height: ROW_HEIGHT * scale }, style]}
    >
      <View style={styles.texts}>
        <Text>{title}</Text>
        {isComplete ? null : (
          <Text preset="caption" color="muted">
            {SORT_INCOMPLETE}
          </Text>
        )}
      </View>
      <GestureDetector gesture={drag}>
        <View style={styles.handle}>
          <Icon name="grip" color={isDisabled ? "mutedDisabled" : "muted"} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
};

type TSortableTeamsProps = {
  teams: TSortableTeam[];
  isDisabled: boolean;
  onMove: (teamId: string, to: number) => void;
};

export const SortableTeams = ({
  teams,
  isDisabled,
  onMove,
}: TSortableTeamsProps) => {
  const { fontScale } = useWindowDimensions();
  const scale = Math.max(1, fontScale);
  const orderKey = teams.map((team) => team.teamId).join();
  const slots = useSharedValue(orderKey.split(","));
  const committed = useSharedValue(orderKey.split(","));
  const activeId = useSharedValue<string | null>(null);

  useEffect(() => {
    slots.set(orderKey.split(","));
    committed.set(orderKey.split(","));
  }, [orderKey, slots, committed]);

  const header = (title: string, slot: number) => (
    <View
      key={title}
      style={[
        styles.header,
        {
          top: slotTop(slot, scale) - HEADER_HEIGHT * scale,
          height: HEADER_HEIGHT * scale,
        },
      ]}
    >
      <Text
        preset="h3"
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {title}
      </Text>
    </View>
  );

  return (
    <View style={{ height: slotTop(teams.length, scale) }}>
      {/* uma lista só, com chaves: a linha muda de grupo sem remontar */}
      {teams.flatMap((team, index) => [
        ...(index === 0 ? [header(QUEUE_ORDER_NEXT_MATCH, 0)] : []),
        ...(index === 2 ? [header(QUEUE_ORDER_WAITING, 2)] : []),
        <TeamRow
          key={team.teamId}
          {...team}
          index={index}
          count={teams.length}
          scale={scale}
          isDisabled={isDisabled}
          slots={slots}
          committed={committed}
          activeId={activeId}
          onMove={onMove}
        />,
      ])}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    position: "absolute",
    left: 0,
    right: 0,
    justifyContent: "center",
  },
  row: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.space[8],
    paddingLeft: theme.space[16],
    borderWidth: 1,
    borderRadius: theme.radius.control,
  },
  texts: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
  },
  handle: {
    width: 56,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
  },
});
