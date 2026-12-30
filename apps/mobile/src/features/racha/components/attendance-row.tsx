import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Checkbox, Icon, PlayerCardMini, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { useIsLargeText } from "../hooks/use-is-large-text";
import { sameRowProps } from "../utils/attendance-row-equal";
import { TODAY_UNDO } from "../utils/racha-messages";

export type TAttendanceRowAction = {
  label: string;
  accessibilityLabel?: string;
};

type TAttendanceRowProps = {
  /** Identifica a linha nos callbacks: eles são estáveis e recebem a chave. */
  rowKey: string;
  name: string;
  initials: string;
  photoUrl: string | null;
  overall: number;
  /** Chip visual Mensalista/Avulso — semântica distinta de RoleChip. */
  chip: "monthly" | "guest" | null;
  positionText: string;
  /** “Volante só hoje” ou “Mantido na posição”, em destaque. */
  isToday: boolean;
  paymentNote: string | null;
  queuePosition: number | null;
  stars: number | null;
  isSuperStar: boolean;
  isGoalkeeper: boolean;
  showChecks: boolean;
  didAttend: boolean;
  isPaid: boolean;
  showPaid: boolean;
  /** O cabeçalho tem PAGO: sem a caixa, o espaço fica vazio e VEIO não muda de coluna. */
  hasPaidColumn: boolean;
  isPaidLocked: boolean;
  /** Rótulo do Pagou travado quando o motivo não é óbvio (pago pelo comprovante). */
  paidLockedLabel?: string;
  isAttendedDisabled: boolean;
  isPaidDisabled: boolean;
  isChecksBusy: boolean;
  onDidAttendChange: (rowKey: string, value: boolean) => void;
  onPaidChange: (rowKey: string, value: boolean) => void;
  /** Carta + nome abrem o detalhe do Membro (mesmas regras da lista de Membros). */
  isOpenable: boolean;
  onOpen: (rowKey: string) => void;
  onAction: (rowKey: string, label: string) => void;
  actions?: TAttendanceRowAction[];
  accessibilityLabel: string;
};

const AttendanceRowView = ({
  rowKey,
  name,
  initials,
  photoUrl,
  overall,
  chip,
  positionText,
  isToday,
  paymentNote,
  queuePosition,
  stars,
  isSuperStar,
  isGoalkeeper,
  showChecks,
  didAttend,
  isPaid,
  showPaid,
  hasPaidColumn,
  isPaidLocked,
  paidLockedLabel,
  isAttendedDisabled,
  isPaidDisabled,
  isChecksBusy,
  onDidAttendChange,
  onPaidChange,
  isOpenable,
  onOpen,
  onAction,
  actions,
  accessibilityLabel,
}: TAttendanceRowProps) => {
  const isLargeText = useIsLargeText();
  const isQueue = queuePosition != null;
  const hasActions = (actions?.length ?? 0) > 0;
  // “Cancelar presença” age na hora: ao lado dela, “Desfazer” pede folga
  const hasUndo = actions?.some((action) => action.label === TODAY_UNDO);

  const cardOrQueue = isQueue ? (
    <Text
      style={styles.queuePos}
      accessibilityLabel={`Posição ${queuePosition}`}
    >
      {queuePosition}
    </Text>
  ) : (
    <PlayerCardMini
      width={44}
      overall={overall}
      initials={initials}
      photoUri={photoUrl}
    />
  );

  const identity = (
    <View style={styles.info}>
      <View style={styles.nameRow}>
        <Text style={styles.name} numberOfLines={isLargeText ? 2 : 1}>
          {name}
        </Text>
        {chip === "monthly" ? (
          <View style={[styles.chip, styles.chipMonthly]}>
            <Text
              preset="caption"
              style={[styles.chipLabel, styles.chipMonthlyLabel]}
            >
              MENSALISTA
            </Text>
          </View>
        ) : null}
        {chip === "guest" ? (
          <View style={[styles.chip, styles.chipGuest]}>
            <Text preset="caption" style={styles.chipLabel}>
              AVULSO
            </Text>
          </View>
        ) : null}
        {isGoalkeeper || stars != null || isSuperStar ? (
          <View style={styles.divider} />
        ) : null}
        {isGoalkeeper ? (
          <Text style={styles.gol}>GOL</Text>
        ) : stars != null ? (
          <View
            style={styles.starsRow}
            accessibilityLabel={`${stars} estrelas`}
          >
            <Text style={styles.starsNumber}>{stars}</Text>
            <Icon name="star" size={18} color="action" fill="action" />
          </View>
        ) : null}
        {isSuperStar ? (
          <View style={styles.superChip}>
            <Text style={styles.superChipLabel}>SUPER</Text>
          </View>
        ) : null}
      </View>
      <Text
        preset="small"
        color={isToday ? "action" : "muted"}
        style={styles.position}
        numberOfLines={isLargeText ? 2 : 1}
      >
        {positionText}
      </Text>
      {paymentNote ? (
        <Text
          preset="small"
          color="muted"
          numberOfLines={1}
          style={styles.note}
        >
          {paymentNote}
        </Text>
      ) : null}
    </View>
  );

  const identityPress = isOpenable ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint="Abre o detalhe do jogador"
      onPress={() => onOpen(rowKey)}
      style={({ pressed }) => [styles.identityPress, pressed && styles.pressed]}
    >
      {cardOrQueue}
      {identity}
    </Pressable>
  ) : (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={styles.identityPress}
    >
      {cardOrQueue}
      {identity}
    </View>
  );

  // em texto grande o cabeçalho das colunas some: cada check leva o seu rótulo
  const slot = isLargeText ? undefined : styles.checkSlot;
  const checks = showChecks ? (
    <View style={isLargeText ? styles.checksBelow : styles.checks}>
      <View style={slot}>
        <Checkbox
          label={isLargeText ? "Veio" : null}
          accessibilityLabel="Veio"
          isChecked={didAttend}
          onChange={(value) => onDidAttendChange(rowKey, value)}
          isDisabled={isAttendedDisabled || isChecksBusy}
        />
      </View>
      {showPaid ? (
        <View style={slot}>
          <Checkbox
            label={isLargeText ? "Pago" : null}
            accessibilityLabel={
              isPaidLocked ? (paidLockedLabel ?? "Pagou") : "Pagou"
            }
            isChecked={isPaid}
            onChange={(value) => onPaidChange(rowKey, value)}
            isDisabled={isPaidDisabled || isPaidLocked || isChecksBusy}
          />
        </View>
      ) : hasPaidColumn ? (
        <View style={slot} />
      ) : null}
    </View>
  ) : null;

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {identityPress}
        {isLargeText ? null : checks}
      </View>
      {isLargeText ? checks : null}
      {hasActions ? (
        <View style={[styles.inlineActions, hasUndo && styles.actionsWithUndo]}>
          {actions!.map((action) => (
            <Pressable
              key={action.label}
              onPress={() => onAction(rowKey, action.label)}
              disabled={isChecksBusy}
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel ?? action.label}
              accessibilityState={{ disabled: isChecksBusy }}
              hitSlop={hasUndo ? { left: 8, right: 8 } : 8}
              style={hasUndo && styles.tallAction}
            >
              <Text
                preset="small"
                color="action"
                style={[styles.actionLabel, isChecksBusy && styles.actionBusy]}
              >
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
};

// as props de cada linha são estáveis entre renders: só a linha tocada redesenha
export const AttendanceRow = memo(AttendanceRowView, sameRowProps);

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  wrap: { paddingVertical: 10, paddingHorizontal: 10, gap: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 56,
  },
  identityPress: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minWidth: 0,
  },
  queuePos: {
    ...theme.text.stat,
    color: theme.colors.action,
    fontSize: 27,
    lineHeight: 30,
    width: 24,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
  },
  info: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
  },
  name: {
    fontFamily: "Manrope-Bold",
    fontSize: 15,
    lineHeight: 20,
    flexShrink: 1,
  },
  position: { fontFamily: "Manrope-Bold", fontSize: 12, lineHeight: 16 },
  note: { fontSize: 11, lineHeight: 15 },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 16,
    backgroundColor: theme.colors.divider,
    flexShrink: 0,
  },
  starsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    flexShrink: 0,
  },
  starsNumber: {
    ...theme.text.stat,
    fontSize: 22,
    lineHeight: 24,
    fontVariant: ["tabular-nums"],
  },
  gol: {
    ...theme.text.stat,
    fontSize: 18,
    lineHeight: 20,
    letterSpacing: 0.8,
    flexShrink: 0,
  },
  superChip: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
    borderRadius: theme.radius.check,
    borderWidth: 1,
    borderColor: theme.colors.action,
    flexShrink: 0,
  },
  superChipLabel: {
    fontFamily: "Manrope-ExtraBold",
    fontSize: 10,
    letterSpacing: 0.4,
    color: theme.colors.action,
  },
  inlineActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    // duas áreas de toque de 8 cabem aqui sem se sobrepor
    gap: 16,
    paddingLeft: 53,
  },
  actionsWithUndo: { columnGap: 24, rowGap: 0 },
  tallAction: { minHeight: theme.minTouch, justifyContent: "center" },
  actionLabel: { fontFamily: "Manrope-Bold" },
  actionBusy: { opacity: 0.5 },
  chip: {
    justifyContent: "center",
    height: 22,
    paddingHorizontal: 6,
    borderRadius: theme.radius.check,
    borderWidth: 1,
    flexShrink: 0,
  },
  chipMonthly: { borderColor: theme.colors.action },
  chipGuest: { borderColor: theme.colors.muted },
  chipLabel: {
    fontFamily: "Manrope-ExtraBold",
    fontSize: 10,
    letterSpacing: 0.45,
  },
  chipMonthlyLabel: {
    color: theme.colors.action,
  },
  checks: { flexDirection: "row", gap: 8, flexShrink: 0 },
  checksBelow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 20,
    paddingLeft: 53,
  },
  checkSlot: {
    width: 43,
    alignItems: "center",
    justifyContent: "center",
  },
});
