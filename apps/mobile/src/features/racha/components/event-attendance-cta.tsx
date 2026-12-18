import { StyleSheet, View } from "react-native";
import { Button, Text } from "@/ui/components";
import { TAttendanceStatus } from "../racha-types";
import { attendanceQueueHint } from "../utils/attendance-cta";
import { ATTENDANCE_VIEW_LIST } from "../utils/racha-messages";

type TEventAttendanceCtaProps = {
  /** Vem de `attendanceCapacity`: número grande e o texto que vem depois dele. */
  capacity: { count: number; label: string };
  myStatus: TAttendanceStatus | null;
  myQueuePosition: number | null;
  onOpenAttendance: () => void;
};

/**
 * Contagem informativa + dica de fila + “Ver lista” — telas 7 e 9.
 * Confirmar/cancelar mora na tela 20.
 */
export const EventAttendanceCta = ({
  capacity,
  myStatus,
  myQueuePosition,
  onOpenAttendance,
}: TEventAttendanceCtaProps) => {
  const queueHint = attendanceQueueHint(myStatus, myQueuePosition);

  return (
    <View style={styles.block}>
      <View
        style={styles.countItem}
        accessible
        accessibilityLabel={`${capacity.count} ${capacity.label}`}
      >
        <Text preset="stat" color="action" style={styles.countNum}>
          {capacity.count}
        </Text>
        <Text preset="small" color="muted" style={styles.bold}>
          {capacity.label}
        </Text>
      </View>
      {queueHint ? (
        <Text preset="small" color="muted">
          {queueHint}
        </Text>
      ) : null}
      <Button
        title={ATTENDANCE_VIEW_LIST}
        preset="primary"
        onPress={onOpenAttendance}
        accessibilityLabel={ATTENDANCE_VIEW_LIST}
        accessibilityHint="Abre a lista de presença"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  block: { gap: 12 },
  countItem: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },
  countNum: {
    fontSize: 22,
    lineHeight: 24,
    fontVariant: ["tabular-nums"],
  },
  bold: { fontFamily: "Manrope-Bold" },
});
