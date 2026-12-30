import type { ReactNode } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { Button, NoticeBanner, Text } from "@/ui/components";
import { theme } from "@/ui/theme";
import { PaymentCard } from "./payment-card";
import { PresenceNudgeCard } from "./presence-nudge-card";
import { ProReceiptEntry } from "./pro-receipt-entry";
import { ReceiptQueueBanner } from "./receipt-queue-banner";
import { AttendanceRow } from "../../components/attendance-row";
import {
  ATTENDANCE_ADD_GUEST,
  ATTENDANCE_EMPTY,
  ATTENDANCE_QUEUE_PAY_NOTE,
} from "../../utils/racha-messages";
import { useIsLargeText } from "../../hooks/use-is-large-text";
import type { useAttendanceScreen } from "./use-attendance-screen";

type TAttendance = ReturnType<typeof useAttendanceScreen>;
type TItem = TAttendance["listItems"][number];

type TAttendanceTabProps = {
  // avisos da tela, no início da rolagem
  top: ReactNode;
  attendance: TAttendance & { summary: NonNullable<TAttendance["summary"]> };
};

/** A Lista do Evento: "veio", pagamento, Avulsos, Lista de espera e Cancelados. */
export const AttendanceTab = ({ top, attendance }: TAttendanceTabProps) => {
  const {
    summary,
    eventIsPaid,
    isOffline,
    canAddGuest,
    presentPayersText,
    myCreditText,
    myAttendance,
    paymentCard,
    nudgeCard,
    receiptQueue,
    proReceiptEntry,
    selfPositionNotice,
    pendingNotice,
    sortNotice,
    confirmedCount,
    listItems,
    listTail,
    rowHandlers,
    toggleCancelled,
    openGuest,
  } = attendance;

  const header = (
    <View style={styles.header}>
      {top}
      <View style={styles.summary}>
        <Text preset="small" color="muted" style={styles.bold}>
          {summary.top}
        </Text>
        <Text preset="stat" style={styles.when}>
          {summary.when}
        </Text>
        <Text style={styles.bold}>{summary.place}</Text>
        <View style={styles.capacity}>
          <Text preset="stat" color="action" style={styles.capacityNum}>
            {summary.capacityCount}
          </Text>
          <Text preset="small" color="muted" style={styles.bold}>
            {summary.capacityLabel}
          </Text>
        </View>
      </View>

      {nudgeCard ? <PresenceNudgeCard {...nudgeCard} /> : null}

      {receiptQueue ? <ReceiptQueueBanner {...receiptQueue} /> : null}
      {proReceiptEntry ? <ProReceiptEntry {...proReceiptEntry} /> : null}

      {presentPayersText ? (
        <Text preset="small" color="muted" style={styles.bold}>
          {presentPayersText}
        </Text>
      ) : null}
      {myCreditText ? (
        <Text preset="small" color="muted" style={styles.bold}>
          {myCreditText}
        </Text>
      ) : null}

      {myAttendance ? (
        <Button
          title={myAttendance.title}
          preset={myAttendance.preset}
          onPress={myAttendance.onPress}
          isLoading={myAttendance.isLoading}
          isDisabled={isOffline}
          accessibilityLabel={myAttendance.title}
        />
      ) : null}

      {paymentCard ? <PaymentCard {...paymentCard} /> : null}

      {selfPositionNotice ? (
        <NoticeBanner
          tone="warning"
          isAlert
          title={selfPositionNotice.title}
          text={selfPositionNotice.text}
          actionLabel={selfPositionNotice.actionLabel}
          onAction={selfPositionNotice.onPress}
        />
      ) : null}
      {pendingNotice ? (
        <NoticeBanner
          tone="warning"
          isAlert
          title={pendingNotice.title}
          text={pendingNotice.text}
        />
      ) : null}

      {sortNotice ? (
        <Text preset="small" color="muted" accessibilityLiveRegion="polite">
          {sortNotice}
        </Text>
      ) : null}

      <View style={styles.sectionHead}>
        <Text preset="h3">Confirmados · {confirmedCount}</Text>
        {canAddGuest ? (
          <Pressable
            onPress={openGuest}
            disabled={isOffline}
            accessibilityRole="button"
            accessibilityState={{ disabled: isOffline }}
            style={isOffline && styles.blocked}
            accessibilityLabel={ATTENDANCE_ADD_GUEST}
          >
            <Text preset="small" color="action" style={styles.bold}>
              + {ATTENDANCE_ADD_GUEST}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {confirmedCount === 0 ? (
        <Text preset="small" color="muted" style={styles.empty}>
          {ATTENDANCE_EMPTY}
        </Text>
      ) : null}
    </View>
  );

  const isLargeText = useIsLargeText();
  const renderItem = ({ item }: { item: TItem }) => {
    const spacing = { marginTop: item.spaceBefore };
    switch (item.type) {
      case "colHead":
        // em texto grande cada check leva o próprio rótulo
        return isLargeText ? null : (
          <View style={[styles.colHead, spacing]}>
            <Text preset="caption" color="muted" style={styles.colLabel}>
              VEIO
            </Text>
            {eventIsPaid ? (
              <Text preset="caption" color="muted" style={styles.colLabel}>
                PAGO
              </Text>
            ) : null}
          </View>
        );
      case "groupTitle":
        return (
          <Text
            preset="small"
            color={item.isPending ? "warning" : "muted"}
            style={[styles.groupTitle, spacing]}
          >
            {item.text}
            {item.note ? (
              <Text preset="small" color="warning" style={styles.groupNote}>
                {`  ${item.note}`}
              </Text>
            ) : null}
          </Text>
        );
      case "row": {
        return (
          <View
            style={[
              styles.rowCard,
              spacing,
              item.isFirst ? styles.rowCardFirst : styles.rowDivider,
              item.isLast && styles.rowCardLast,
            ]}
          >
            <AttendanceRow
              rowKey={item.row.key}
              {...item.row.view}
              {...rowHandlers}
            />
          </View>
        );
      }
      case "sectionHead":
        return (
          <View style={[styles.sectionHeadItem, spacing]}>
            <Text preset="h3">{item.text}</Text>
          </View>
        );
      case "note":
        return (
          <Text preset="small" color="muted" style={[styles.note, spacing]}>
            {ATTENDANCE_QUEUE_PAY_NOTE}
          </Text>
        );
      case "cancelledToggle":
        return (
          <Pressable
            onPress={toggleCancelled}
            accessibilityRole="button"
            accessibilityState={{ expanded: item.isOpen }}
            style={[styles.cancelledToggle, spacing]}
          >
            <Text preset="small" color="muted" style={styles.bold}>
              {item.text}
            </Text>
          </Pressable>
        );
    }
  };

  return (
    <FlatList
      data={listItems}
      keyExtractor={(item) => item.key}
      renderItem={renderItem}
      ListHeaderComponent={header}
      ListFooterComponent={
        <View style={{ height: theme.space[24] + listTail }} />
      }
      showsVerticalScrollIndicator={false}
    />
  );
};

const styles = StyleSheet.create({
  header: { gap: 12 },
  summary: {
    gap: 4,
    padding: theme.space[16],
    borderRadius: theme.radius.card,
    backgroundColor: theme.colors.surface,
    marginBottom: 8,
  },
  bold: { fontFamily: "Manrope-Bold" },
  when: {
    fontSize: 28,
    lineHeight: 30,
    marginTop: 6,
  },
  capacity: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginTop: 12,
  },
  capacityNum: {
    fontSize: 28,
    lineHeight: 28,
    fontVariant: ["tabular-nums"],
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 8,
    marginBottom: 10,
  },
  sectionHeadItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  colHead: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 8,
    paddingRight: 10,
  },
  colLabel: {
    width: 43,
    textAlign: "center",
    fontFamily: "Manrope-ExtraBold",
    letterSpacing: 0.4,
  },
  groupNote: { fontFamily: "Manrope-Bold" },
  groupTitle: {
    paddingTop: 8,
    paddingBottom: 6,
    fontFamily: "Manrope-Bold",
  },
  // cada linha leva o pedaço do cartão: fundo e cantos só nas pontas do grupo
  rowCard: { backgroundColor: theme.colors.surface },
  rowCardFirst: {
    borderTopLeftRadius: theme.radius.card,
    borderTopRightRadius: theme.radius.card,
  },
  rowCardLast: {
    borderBottomLeftRadius: theme.radius.card,
    borderBottomRightRadius: theme.radius.card,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  blocked: { opacity: 0.5 },
  empty: { marginBottom: 12 },
  note: { lineHeight: 17 },
  cancelledToggle: { alignSelf: "flex-start" },
});
