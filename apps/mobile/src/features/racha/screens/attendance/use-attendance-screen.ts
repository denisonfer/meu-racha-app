import {
  asksPositionDetail,
  formatEventWhen,
  formatPlaysAs,
  isLayerPending,
  memberPermissions,
  sortConfirmedByArrival,
} from "@meu-racha/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "@/ui/components";
import { useSession } from "@/features/auth";
import { PRO_IOS_UNAVAILABLE, purchaseAvailable } from "@/features/plan";
import { useConfirmAttendance } from "../../hooks/use-confirm-attendance";
import {
  useAttendanceAdmin,
  useEventAttendance,
} from "../../hooks/use-event-attendance";
import { usePayment } from "../../hooks/use-payment";
import { usePresenceNudge } from "../../hooks/use-presence-nudge";
import { useLeaveOnNoAccess } from "../../hooks/use-leave-on-no-access";
import { openEventsKey, useOpenEvents } from "../../hooks/use-open-events";
import { useRacha } from "../../hooks/use-racha";
import { cardOverall, useRachaCards } from "../../hooks/use-racha-cards";
import {
  TAttendancePerson,
  TAttendanceTarget,
  TOpenEvent,
} from "../../racha-types";
import { attendanceCta } from "../../utils/attendance-cta";
import { groupAttendance } from "../../utils/attendance-groups";
import { buildAttendanceListItems } from "../../utils/attendance-list-items";
import { brasiliaNow } from "../../utils/brasilia-now";
import { eventKicker } from "../../utils/racha-labels";
import { busyKeyOf, isRowBusy } from "../../utils/attendance-busy";
import { isPaidLocked } from "../../utils/attendance-paid-lock";
import { isNetworkError } from "../../utils/watch-offline";
import { paymentView } from "../../utils/payment-view";
import { sortRosterCounts } from "../../utils/sort-view";
import { showsPresenceNudge } from "../../utils/presence-nudge";
import {
  ACTION_FAILED,
  ATTENDANCE_CANCEL,
  ATTENDANCE_CONFIRM,
  ATTENDANCE_EXEMPT_PAID,
  ATTENDANCE_LEAVE_QUEUE,
  ATTENDANCE_MENSALISTA_PAID,
  ATTENDANCE_MONTHLY_ACTION,
  ATTENDANCE_MONTHLY_PRICE_REQUIRED,
  ATTENDANCE_NOT_CONFIRMED,
  ATTENDANCE_REMOVE_GUEST,
  ATTENDANCE_SPOT_LIMIT,
  attendanceCapacity,
  ATTENDANCE_CREDIT_ALREADY_USED,
  ATTENDANCE_CREDIT_BALANCE,
  ATTENDANCE_PRESENT_PAYERS,
  ATTENDANCE_QUEUE_PAY_NOTE,
  ATTENDANCE_WAITLISTED,
  sortLeftTitle,
  RECEIPT_AWAITING_OWNER,
  RECEIPT_PAID_LOCKED_A11Y,
  RECEIPT_QUEUE_ADMIN_HINT,
  RECEIPT_QUEUE_OWNER_HINT,
  RECEIPT_REVIEW,
  RECEIPT_VIEW,
  receiptErrorMessage,
  receiptQueueText,
  receiptReviewA11y,
  POSITION_DETAIL_COMPLETE,
  POSITION_DETAIL_PRESENCE_TEXT,
  POSITION_DETAIL_SELF_TITLE,
  positionDetailCompleteLabel,
  positionDetailPendingTitle,
  positionDetailSelfText,
  SORT_LEFT_ATTENDANCE_NOTE,
  SORT_WAITING_TITLE,
  TODAY_KEPT,
  TODAY_UNDO,
  todayOnlyText,
  todayUndoLabel,
} from "../../utils/racha-messages";
import type { TTodayPosition } from "../../utils/today-position";
import type { TListToday } from "../sort/use-today-positions";

// a regra pura mora em utils (testável sem React Native); sai daqui por pedido da spec
export { isPaidLocked };

function attendanceErrorMessage(code: string): string {
  switch (code) {
    case "spot_limit":
      return ATTENDANCE_SPOT_LIMIT;
    case "mensalista_paid":
      return ATTENDANCE_MENSALISTA_PAID;
    case "not_confirmed":
      return ATTENDANCE_NOT_CONFIRMED;
    case "credit_already_used":
      return ATTENDANCE_CREDIT_ALREADY_USED;
    case "monthly_price_required":
      return ATTENDANCE_MONTHLY_PRICE_REQUIRED;
    case "receipt_paid_locked":
      return receiptErrorMessage(new Error(code));
    default:
      return ACTION_FAILED;
  }
}

function withAwaitingOwner(note: string | null, isAwaiting: boolean) {
  if (!isAwaiting) return note;
  return note ? `${note} · ${RECEIPT_AWAITING_OWNER}` : RECEIPT_AWAITING_OWNER;
}

function formatPosition(person: TAttendancePerson): string {
  return formatPlaysAs(
    person.playsAs,
    person.primaryPosition,
    person.secondaryPosition
  ).replace(/^Linha · /, "");
}

function targetOf(person: TAttendancePerson): TAttendanceTarget | null {
  if (person.kind === "guest" && person.guestId) {
    return { kind: "guest", guestId: person.guestId };
  }
  if (person.kind === "member" && person.profileId) {
    return { kind: "member", profileId: person.profileId };
  }
  return null;
}

type TAttendanceSection = "confirmed" | "waitlisted" | "cancelled" | "left";

type TRowAction = {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
};

// o que a linha dispara fica aqui e não nas props, para as props não mudarem
type TRowHandlers = {
  onOpen?: () => void;
  onDidAttendChange?: (value: boolean) => void;
  onPaidChange?: (value: boolean) => void;
  actions: TRowAction[];
};

export function useAttendanceScreen({
  isOffline,
  today,
}: {
  isOffline: boolean;
  // posições de hoje do rascunho; null para quem não conduz
  today: TListToday | null;
}) {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const {
    data: racha,
    isPending: isRachaPending,
    error: rachaError,
    fetchStatus: rachaFetchStatus,
    refetch: refetchRacha,
    isRefetching: isRachaRefetching,
  } = useRacha(id);
  const eventsQuery = useOpenEvents(id);
  // a carta é só visual aqui: sem ela, a mini mostra 40 e a Presença segue
  const cardsQuery = useRachaCards(id);
  const attendanceQuery = useEventAttendance(id, eventId);
  const admin = useAttendanceAdmin(id, eventId);
  const { confirmAttendance, cancelAttendance, isAttendanceBusy } =
    useConfirmAttendance();
  const { session } = useSession();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const isNoAccess = useLeaveOnNoAccess(rachaError, rachaFetchStatus, id);

  const [isCancelledOpen, setIsCancelledOpen] = useState(false);
  const [isMyPressRunning, setIsMyPressRunning] = useState(false);
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set());
  const userId = session?.userId ?? null;

  const eventsIdle = eventsQuery.fetchStatus === "idle";
  const event = eventsQuery.data?.find((item) => item.id === eventId);
  const attendance = attendanceQuery.data;
  const isFinished = attendance?.eventStatus === "finished";
  const eventIsPaid = !!event?.isPaid || (isFinished && !!racha?.isPaid);
  // com o Sorteio confirmado a Presença livre acabou: Saída e Inclusão vivem nos Times
  const sortConfirmed = attendance?.sortConfirmed ?? false;
  // finished some da lista aberta; a RPC de presença ainda serve
  const isMissingEvent =
    eventsIdle &&
    eventsQuery.isSuccess &&
    event === undefined &&
    // sem conexão não prova que sumiu: o encerrado também sai da lista aberta
    attendanceQuery.isError &&
    !isNetworkError(attendanceQuery.error);

  const isAdmin =
    racha != null && (racha.role === "OWNER" || racha.role === "ADMIN");
  const isOwner = racha?.role === "OWNER";
  const canMonthlyPass = isAdmin && racha?.monthlyPrice != null && !isFinished;

  // o Evento encerrado some da lista aberta; a regra do Racha é a melhor pista
  const outfieldPerTeam =
    event?.outfieldPerTeam ?? racha?.rules.outfieldPerTeam ?? null;
  const isLayered =
    outfieldPerTeam !== null && asksPositionDetail(outfieldPerTeam);
  // publicado o Sorteio, a camada nula é de quem ficou fora dos Times, não pendência
  const asksPending = isLayered && !sortConfirmed;

  const people = attendance?.people ?? [];
  const confirmed = people.filter(
    (person) =>
      person.status !== "left" &&
      (person.kind === "guest" ||
        person.status === "confirmed" ||
        (isAdmin && person.kind === "member" && person.status === null))
  );
  const left = people.filter((person) => person.status === "left");
  const waitlisted = people
    .filter((person) => person.status === "waitlisted")
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  const cancelled = isAdmin
    ? people.filter((person) => person.status === "cancelled")
    : [];

  const capacity = attendanceCapacity({
    spotLimit: event?.spotLimit ?? null,
    lineCount: event?.confirmedCount ?? confirmed.length,
    total: confirmed.length,
  });

  // confirmado, a de hoje vem na própria Presença, e todos veem
  const todayOf = (person: TAttendancePerson): TTodayPosition | null => {
    if (!sortConfirmed)
      return (
        today?.byPerson.get(person.profileId ?? person.guestId ?? "") ?? null
      );
    return person.todayPosition && person.todayLayer
      ? {
          position: person.todayPosition,
          layer: person.todayLayer,
          isPrimary: false,
          isChoice: false,
        }
      : null;
  };

  const runCheck = async (key: string, action: () => Promise<void>) => {
    setBusyKeys((keys) => new Set(keys).add(key));
    try {
      await action();
    } catch (error) {
      showToast(attendanceErrorMessage((error as Error).message), "danger");
    } finally {
      setBusyKeys((keys) => {
        const next = new Set(keys);
        next.delete(key);
        return next;
      });
    }
  };

  // os dispatchers estáveis abaixo chamam os handlers da última renderização
  // confirmada, publicados no efeito depois que a lista é montada
  const latestHandlers = useRef(new Map<string, TRowHandlers>());

  const buildActions = (
    person: TAttendancePerson,
    section: TAttendanceSection
  ): TRowAction[] => {
    const actions: TRowAction[] = [];

    // Avulso não tem onde completar: a subdivisão dele nasce no cadastro do Evento
    if (
      isAdmin &&
      asksPending &&
      !isFinished &&
      section === "confirmed" &&
      person.profileId &&
      isLayerPending(person)
    ) {
      const profileId = person.profileId;
      actions.push({
        label: POSITION_DETAIL_COMPLETE,
        accessibilityLabel: positionDetailCompleteLabel(person.name),
        onPress: () =>
          router.push(`/racha/${id}/position-detail?profileId=${profileId}`),
      });
    }

    const personId = person.profileId ?? person.guestId;
    if (today && personId && todayOf(person)?.isChoice) {
      actions.push({
        label: TODAY_UNDO,
        accessibilityLabel: todayUndoLabel(person.name),
        onPress: () => today.undo(personId),
      });
    }

    // só o Dono recebe o id do comprovante; o Admin não tem ação aqui
    if (
      isOwner &&
      person.receiptId &&
      (section === "confirmed" || section === "waitlisted")
    ) {
      const receiptId = person.receiptId;
      if (person.openReceiptStatus === "queued") {
        actions.push({
          label: RECEIPT_REVIEW,
          accessibilityLabel: receiptReviewA11y(person.name),
          onPress: () => router.push(`/racha/${id}/receipt/${receiptId}`),
        });
      } else if (person.paidViaReceipt && person.isPaidEffective) {
        actions.push({
          label: RECEIPT_VIEW,
          accessibilityLabel: `${RECEIPT_VIEW} de ${person.name}`,
          onPress: () => router.push(`/racha/${id}/receipt/${receiptId}`),
        });
      }
    }

    if (
      isAdmin &&
      !isFinished &&
      !sortConfirmed &&
      person.kind === "guest" &&
      person.guestId
    ) {
      actions.push({
        label: ATTENDANCE_REMOVE_GUEST,
        accessibilityLabel: `Remover ${person.name}`,
        onPress: () =>
          router.push(
            `/racha/${id}/event/${eventId}/remove-guest?guestId=${person.guestId}&name=${encodeURIComponent(person.name)}`
          ),
      });
    }

    if (
      isAdmin &&
      !isFinished &&
      !sortConfirmed &&
      person.kind === "member" &&
      person.profileId &&
      person.profileId !== userId
    ) {
      const profileId = person.profileId;
      const setStatus = (status: "confirmed" | "cancelled", label: string) => ({
        label,
        onPress: () =>
          // a ação muda de sentido com a seção: só solta depois da lista nova
          void runCheck(busyKeyOf("status", person), async () => {
            await admin.setAttendanceForMember({ profileId, status });
            await admin.refreshList();
          }),
      });
      if (section === "cancelled") {
        actions.push(setStatus("confirmed", ATTENDANCE_CONFIRM));
      } else if (section === "waitlisted") {
        actions.push(
          setStatus("confirmed", ATTENDANCE_CONFIRM),
          setStatus("cancelled", ATTENDANCE_LEAVE_QUEUE)
        );
      } else {
        actions.push(setStatus("cancelled", ATTENDANCE_CANCEL));
      }
    }

    if (
      canMonthlyPass &&
      person.kind === "member" &&
      person.profileId != null
    ) {
      actions.push({
        label: ATTENDANCE_MONTHLY_ACTION,
        onPress: () =>
          router.push(
            `/racha/${id}/event/${eventId}/monthly-pass?profileId=${person.profileId}`
          ),
      });
    }

    return actions;
  };

  const memberOpenPress = (person: TAttendancePerson) => {
    if (
      person.kind !== "member" ||
      !person.profileId ||
      !person.role ||
      !racha
    ) {
      return undefined;
    }
    const isMe = person.profileId === userId;
    const canOpen = memberPermissions(
      racha.role,
      person.role,
      isMe,
      person.playsAs === "GOALKEEPER"
    ).canOpen;
    if (!canOpen) return undefined;
    return () => router.push(`/racha/${id}/member/${person.profileId}`);
  };

  const toRow = (person: TAttendancePerson, section: TAttendanceSection) => {
    const showChecks =
      isAdmin && (section === "confirmed" || section === "left");
    const isExemptPaid = person.isPaymentExempt && person.isPaidEffective;
    // o banco recusa marcar o goleiro que não paga, mas aceita desmarcar o que já pagou
    const showPaid =
      showChecks &&
      !!event?.isPaid &&
      (!person.isPaymentExempt || isExemptPaid);
    const paidLocked = isPaidLocked(person, isOwner);
    const target = targetOf(person);
    const actions = buildActions(person, section);
    const key =
      person.kind === "guest"
        ? `guest:${person.guestId}`
        : `member:${person.profileId}`;
    const onOpen = memberOpenPress(person);
    const todayPosition = todayOf(person);
    const todayText = !todayPosition
      ? null
      : todayPosition.isPrimary
        ? TODAY_KEPT
        : todayOnlyText(todayPosition.layer, outfieldPerTeam ?? 0);

    const handlers: TRowHandlers = {
      onOpen,
      actions,
      onDidAttendChange:
        showChecks && target
          ? (didAttend: boolean) =>
              void runCheck(busyKeyOf("attended", person), () =>
                admin.setAttendanceAttended({ target, didAttend })
              )
          : undefined,
      onPaidChange:
        showPaid && target && !paidLocked
          ? (paid: boolean) => {
              // desmarcar o pago de origem comprovante passa pela folha do Dono
              if (!paid && person.paidViaReceipt && person.receiptId) {
                router.push(`/racha/${id}/receipt/${person.receiptId}/undo`);
                return;
              }
              void runCheck(busyKeyOf("paid", person), () =>
                admin.setAttendancePaid({ target, paid })
              );
            }
          : undefined,
    };

    const view = {
      name: person.name,
      initials: person.initials,
      photoUrl: person.photoUrl,
      overall: cardOverall(cardsQuery.data, person.profileId),
      chip:
        person.kind === "guest"
          ? ("guest" as const)
          : person.isMonthlyPass
            ? ("monthly" as const)
            : null,
      positionText: todayText ?? formatPosition(person),
      isToday: todayText !== null,
      paymentNote: withAwaitingOwner(
        person.paymentNote ??
          (isExemptPaid ? ATTENDANCE_EXEMPT_PAID : null) ??
          (section === "waitlisted" &&
          (event?.isPaid || (isFinished && !!racha?.isPaid)) &&
          !person.isPaidEffective
            ? ATTENDANCE_QUEUE_PAY_NOTE
            : person.creditBalance != null && person.creditBalance > 0
              ? ATTENDANCE_CREDIT_BALANCE(person.creditBalance)
              : null),
        !isOwner && person.openReceiptStatus === "queued"
      ),
      queuePosition: section === "waitlisted" ? person.queuePosition : null,
      stars: person.stars,
      isSuperStar: person.isSuperStar,
      isGoalkeeper: person.playsAs === "GOALKEEPER",
      showChecks,
      didAttend: person.didAttend,
      isPaid: person.isPaidEffective,
      showPaid,
      hasPaidColumn: eventIsPaid,
      isPaidLocked: paidLocked,
      paidLockedLabel:
        paidLocked && person.paidViaReceipt
          ? RECEIPT_PAID_LOCKED_A11Y
          : undefined,
      isAttendedDisabled: false,
      isPaidDisabled: false,
      isChecksBusy:
        isOffline ||
        isRowBusy(busyKeys, person) ||
        (!!todayPosition?.isChoice && !!today?.isBusy),
      accessibilityLabel: todayText
        ? `${person.name}, ${todayText}`
        : person.name,
      actions:
        actions.length > 0
          ? actions.map(({ label, accessibilityLabel }) => ({
              label,
              accessibilityLabel,
            }))
          : undefined,
      isOpenable: onOpen !== undefined,
    };

    return { key, view, handlers };
  };

  const groupPeople = (
    list: TAttendancePerson[],
    section: TAttendanceSection
  ) => {
    const forGroup = list.map((person) => ({
      ...person,
      id: person.profileId ?? person.guestId ?? "",
      displayName: person.name,
      today: todayOf(person),
    }));
    const groups = groupAttendance(forGroup, {
      isLayered,
      sortConfirmed,
      gaps: section === "confirmed" && !sortConfirmed ? today?.gaps : null,
    });
    const ordered =
      section === "confirmed" && asksPending
        ? // quem trava o Sorteio aparece primeiro
          [
            ...groups.filter((group) => group.key === "PENDING"),
            ...groups.filter((group) => group.key !== "PENDING"),
          ]
        : groups;
    return ordered.map((group) => ({
      key: group.key,
      label: group.label,
      note: group.note,
      isPending: asksPending && group.key === "PENDING",
      // o agrupamento ordena por nome; nos Confirmados vale a chegada
      rows: (section === "confirmed"
        ? sortConfirmedByArrival(group.members)
        : group.members
      ).map((person) => toRow(person, section)),
    }));
  };

  const rowHandlers = {
    onOpen: useCallback(
      (key: string) => latestHandlers.current.get(key)?.onOpen?.(),
      []
    ),
    onDidAttendChange: useCallback(
      (key: string, value: boolean) =>
        latestHandlers.current.get(key)?.onDidAttendChange?.(value),
      []
    ),
    onPaidChange: useCallback(
      (key: string, value: boolean) =>
        latestHandlers.current.get(key)?.onPaidChange?.(value),
      []
    ),
    onAction: useCallback(
      (key: string, label: string) =>
        latestHandlers.current
          .get(key)
          ?.actions.find((action) => action.label === label)
          ?.onPress(),
      []
    ),
  };

  // pendente só existe em Evento 8+; quem saiu ou cancelou não vai ao Sorteio
  const pendingCount = asksPending
    ? confirmed.filter(isLayerPending).length
    : 0;
  const me = people.find(
    (person) => person.kind === "member" && person.profileId === userId
  );
  const isMePending =
    asksPending && !isFinished && me !== undefined && isLayerPending(me);
  const isMeCountedPending =
    isMePending && me !== undefined && confirmed.includes(me);

  // o cartão só existe para quem ainda deve: o Dono recebe, não paga. Pago pelo
  // comprovante também fica, para mostrar de onde veio o pago (CPA10)
  const showPayment =
    !!event?.isPaid &&
    (event.status === "upcoming" || event.status === "active") &&
    racha?.role !== "OWNER" &&
    // goleiro que não paga ainda vê o que já pagou ou enviou
    (!me?.isPaymentExempt ||
      me.isPaidEffective ||
      me.openReceiptStatus !== null) &&
    (me?.status === "confirmed" || me?.status === "waitlisted") &&
    (!me.isPaidEffective || me.paidViaReceipt);
  const payment = usePayment(id, eventId, showPayment).data;

  const paymentCardState = payment
    ? paymentView(payment).receiptCard
    : "hidden";

  // sem timer: o cartão some no primeiro render depois do início, e a RPC recusa
  const showNudge = showsPresenceNudge(racha?.role, event, brasiliaNow());
  const nudge = usePresenceNudge(id, eventId, showNudge).data;

  // a fila é dos comprovantes que o Dono ainda não decidiu; o Admin só a vê
  const queued = people.filter(
    (person) => person.openReceiptStatus === "queued"
  );
  const firstQueuedId = queued.find((person) => person.receiptId)?.receiptId;
  const canLearnPro =
    isOwner && !racha?.ownerIsPro && !isFinished && !!event?.isPaid;

  const myCta =
    isFinished || sortConfirmed ? null : attendanceCta(event?.myStatus ?? null);

  const isMyAttendanceBusy = isMyPressRunning || isAttendanceBusy(eventId);

  const onMyAttendancePress = async () => {
    if (!myCta || isMyAttendanceBusy) return;
    // o botão muda de sentido com a agenda: segue em carregando até ela chegar,
    // senão o segundo toque age sobre o status velho (confirmar de novo tira a vaga)
    setIsMyPressRunning(true);
    try {
      if (myCta.kind === "confirm") {
        await confirmAttendance(id, eventId);
        // só aqui espera: o aviso de fila lê a posição da agenda recarregada
        await queryClient.refetchQueries({
          queryKey: openEventsKey(id),
          exact: true,
        });
        const fresh = queryClient
          .getQueryData<TOpenEvent[]>(openEventsKey(id))
          ?.find((item) => item.id === eventId);
        if (fresh?.myStatus === "waitlisted" && fresh.myQueuePosition != null) {
          showToast(ATTENDANCE_WAITLISTED(fresh.myQueuePosition), "success");
        }
      } else {
        await cancelAttendance(id, eventId);
        await queryClient.refetchQueries({
          queryKey: openEventsKey(id),
          exact: true,
        });
      }
    } catch (error) {
      showToast(attendanceErrorMessage((error as Error).message), "danger");
    } finally {
      setIsMyPressRunning(false);
    }
  };

  const list = buildAttendanceListItems({
    isAdmin,
    confirmedGroups: groupPeople(confirmed, "confirmed"),
    // em Evento 8+ o grupo "Posição pendente" precisa aparecer mesmo sozinho
    showConfirmedGroupTitles: isLayered || confirmed.length > 1,
    waitlistedRows: waitlisted.map((person) => toRow(person, "waitlisted")),
    waitlistedTitle: `${sortConfirmed ? SORT_WAITING_TITLE : "Lista de espera"} · ${waitlisted.length}`,
    leftGroups: groupPeople(left, "left"),
    leftTitle: sortLeftTitle(left.length),
    showLeftGroupTitles: isLayered || left.length > 1,
    cancelledCount: cancelled.length,
    cancelledGroups: groupPeople(cancelled, "cancelled"),
    showCancelledGroupTitles: isLayered || cancelled.length > 1,
    isCancelledOpen,
  });

  useEffect(() => {
    latestHandlers.current = new Map(
      list.items.flatMap((item) =>
        item.type === "row" ? [[item.row.key, item.row.handlers] as const] : []
      )
    );
  });

  const isLoading =
    isNoAccess ||
    isRachaPending ||
    eventsQuery.isPending ||
    (!isMissingEvent && attendanceQuery.isPending);

  const isError =
    !isLoading &&
    !isMissingEvent &&
    // com a lista na tela, uma releitura que falha não apaga o que já se vê
    ((eventsQuery.isError && !eventsQuery.data) ||
      (attendanceQuery.isError && !attendance) ||
      (!!rachaError && !racha && !isNoAccess));

  return {
    isLoading,
    isError,
    isMissingEvent,
    summary:
      racha && (event || isFinished)
        ? {
            top: `${racha.name} · ${
              isFinished
                ? "Evento encerrado"
                : eventKicker(event?.status ?? "upcoming", sortConfirmed)
            }`,
            when: event
              ? formatEventWhen(event.startsOn, event.startsAt)
              : "Encerrado",
            place: event?.place ?? racha.place,
            capacityCount: capacity.count,
            capacityLabel: capacity.label,
          }
        : null,
    isAdmin,
    isUpcoming: event?.status === "upcoming",
    rosterCounts: sortRosterCounts(people),
    isSortConfirmed: attendance?.sortConfirmed ?? null,
    refreshAttendance: attendanceQuery.refetch,
    eventIsPaid,
    isOffline,
    canAddGuest: isAdmin && !isFinished && !sortConfirmed,
    presentPayersText:
      isAdmin && (event?.isPaid || (isFinished && racha?.isPaid))
        ? ATTENDANCE_PRESENT_PAYERS(
            attendance?.presentPayerCount ?? 0,
            attendance?.payerTarget ?? null
          )
        : null,
    myCreditText:
      !isAdmin && (attendance?.myCreditBalance ?? 0) > 0
        ? `Seu crédito: R$ ${attendance?.myCreditBalance}`
        : null,
    myAttendance: myCta
      ? {
          title: myCta.title,
          preset: myCta.preset,
          isLoading: isMyAttendanceBusy,
          onPress: () => void onMyAttendancePress(),
        }
      : null,
    paymentCard:
      showPayment &&
      payment &&
      !payment.isOwner &&
      paymentCardState !== "hidden"
        ? {
            state: paymentCardState,
            amountDue: payment.amountDue,
            // para o goleiro que não paga o banco manda diária zero
            dailyPrice: me?.isPaymentExempt
              ? (event?.price ?? 0)
              : payment.dailyPrice,
            hasCredit: payment.amountDue < payment.dailyPrice,
            onPress: () => router.push(`/racha/${id}/event/${eventId}/pay`),
          }
        : null,
    receiptQueue:
      isAdmin && queued.length > 0
        ? {
            text: receiptQueueText(queued.length),
            hint: isOwner ? RECEIPT_QUEUE_OWNER_HINT : RECEIPT_QUEUE_ADMIN_HINT,
            onPress:
              isOwner && firstQueuedId
                ? () => router.push(`/racha/${id}/receipt/${firstQueuedId}`)
                : undefined,
          }
        : null,
    proReceiptEntry: canLearnPro
      ? {
          unavailableText: purchaseAvailable() ? null : PRO_IOS_UNAVAILABLE,
          onOpenPro: () => router.push("/settings/pro"),
        }
      : null,
    nudgeCard:
      showNudge && nudge
        ? {
            pending: nudge.pending,
            left: nudge.left,
            limit: nudge.limit,
            onPress: () => router.push(`/racha/${id}/event/${eventId}/nudge`),
          }
        : null,
    sortNotice: sortConfirmed ? SORT_LEFT_ATTENDANCE_NOTE : null,
    selfPositionNotice:
      isMePending && outfieldPerTeam !== null
        ? {
            title: POSITION_DETAIL_SELF_TITLE,
            text: positionDetailSelfText(outfieldPerTeam),
            actionLabel: POSITION_DETAIL_COMPLETE,
            onPress: () => router.push(`/racha/${id}/position-detail`),
          }
        : null,
    // se o único pendente é quem olha, o aviso dele já diz tudo
    pendingNotice:
      isAdmin && pendingCount > (isMeCountedPending ? 1 : 0)
        ? {
            title: positionDetailPendingTitle(pendingCount),
            text: POSITION_DETAIL_PRESENCE_TEXT,
          }
        : null,
    confirmedCount: confirmed.length,
    listItems: list.items,
    listTail: list.tail,
    rowHandlers,
    cancelledCount: cancelled.length,
    isCancelledOpen,
    toggleCancelled: () => setIsCancelledOpen((open) => !open),
    openGuest: () => router.push(`/racha/${id}/event/${eventId}/guest`),
    backToRacha: () => router.dismissTo(`/racha/${id}`),
    retry: () => {
      void refetchRacha();
      void eventsQuery.refetch();
      void cardsQuery.refetch();
      void attendanceQuery.refetch();
    },
    isRetrying:
      isRachaRefetching ||
      eventsQuery.isRefetching ||
      attendanceQuery.isRefetching,
  };
}
