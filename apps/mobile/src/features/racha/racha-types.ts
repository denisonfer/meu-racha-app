import type {
  TPixKeyType,
  TPlaysAs,
  TPosition,
  TPositionDetail,
  TPositionLayer,
  TRachaRules,
} from "@meu-racha/domain";
import type { Database } from "@/lib/database.types";
import type { TPositionValues } from "./utils/position-schema";

export type {
  TEventMatch,
  TMatchFinishPreview,
  TMatchGoal,
  TMatchItem,
  TMatchPerson,
} from "@meu-racha/domain";

export type TMatchListState = "none" | "open" | "between";

export type TReminderHours = "12" | "24" | "48" | "all";

export type TMemberRole = Database["public"]["Enums"]["member_role"];

export type TMyRacha = {
  id: string;
  name: string;
  role: TMemberRole;
  memberCount: number;
  pendingCount: number;
};

export type TRacha = {
  id: string;
  name: string;
  inviteCode: string;
  rules: TRachaRules;
  role: TMemberRole;
  memberCount: number;
  pendingCount: number;
  minAge: number | null;
  // teto de Admins do plano do Dono; null = sem teto (Pro)
  adminLimit: number | null;
  place: string;
  weekday: number | null;
  kickoffHour: number | null;
  kickoffMinute: number | null;
  isPaid: boolean;
  price: number | null;
  monthlyPrice: number | null;
  spotLimit: number | null;
  payerTarget: number | null;
  goalkeeperPays: boolean;
  reminderHours: TReminderHours;
  // o Pro do Dono libera os Lembretes automáticos; vem calculado do banco
  ownerIsPro: boolean;
};

export type TCreatedRacha = {
  id: string;
  inviteCode: string;
};

export type TRachaSettings = {
  name: string;
  rules: TRachaRules;
};

export type TRachaLogistics = {
  place: string;
  weekday: number | null;
  kickoffHour: number | null;
  kickoffMinute: number | null;
  minAge: number | null;
  isPaid: boolean;
  price: number | null;
  monthlyPrice: number | null;
  spotLimit: number | null;
  payerTarget: number | null;
  goalkeeperPays: boolean;
};

export type TRachaPixKey = {
  pixKey: string | null;
  pixKeyHolder: string | null;
  hasOpenEventKey: boolean;
};

export type TPayment = {
  dailyPrice: number;
  creditAvailable: number;
  /** Saldo bruto de Crédito no Racha, sem o teto da diária. */
  creditBalance: number;
  amountDue: number;
  isPaid: boolean;
  isWaitlisted: boolean;
  isOwner: boolean;
  recipientName: string;
  pixKey: string | null;
  pixKeyType: TPixKeyType | null;
  /** Nulo = pode enviar comprovante; senão o código do motivo (`receipt_*`). */
  receiptBlockReason: string | null;
  receiptId: string | null;
  receiptStatus: TReceiptStatus | null;
  receiptsLeftToday: number;
};

export type TInviteStatus = "MEMBER" | "PENDING";

export type TInvite = {
  rachaId: string;
  name: string;
  memberCount: number;
  ownerName: string;
  minAge: number | null;
  myStatus: TInviteStatus | null;
  outfieldPerTeam: number;
};

export type TMyJoinRequest = {
  rachaId: string;
  rachaName: string;
};

export type TJoinRequest = {
  id: string;
  displayName: string;
  photoUrl: string | null;
  age: number;
  playsAs: TPlaysAs;
  primaryPosition: TPosition | null;
  secondaryPosition: TPosition | null;
  // nula em pedido de antes da posição por Racha, ou de quando o Racha era menor
  primaryPositionDetail: TPositionDetail | null;
  secondaryPositionDetail: TPositionDetail | null;
};

export type TRachaMember = {
  profileId: string;
  displayName: string;
  photoUrl: string | null;
  role: TMemberRole;
  playsAs: TPlaysAs;
  primaryPosition: TPosition | null;
  secondaryPosition: TPosition | null;
  stars: number | null;
  isSuperStar: boolean;
  primaryPositionDetail: TPositionDetail | null;
  secondaryPositionDetail: TPositionDetail | null;
  // quem eu bloqueei: some de Membros, continua nas telas do jogo
  isBlocked: boolean;
};

export type TPositionDetails = {
  primary: TPositionDetail | null;
  secondary: TPositionDetail | null;
};

/** Só o que mudou: campo ausente deixa o banco como está. */
export type TMemberUpdate = {
  stars?: number;
  isSuperStar?: boolean;
  role?: TMemberRole;
  // Onde joga, Posição e subdivisão são um grupo só
  position?: TPositionValues;
};

/** O que a edição fez na Presença do Evento sem Sorteio confirmado. */
export type TMemberUpdateResult = {
  previousStatus: TAttendanceStatus | null;
  newStatus: TAttendanceStatus | null;
  // vem verdadeiro em qualquer edição: só interessa quando a posição mudou
  teamsPublished: boolean;
};

export type TRachaNotice = {
  id: string;
  rachaName: string;
  kind: Database["public"]["Enums"]["racha_notice_kind"];
};

export type TEventStatus = Database["public"]["Enums"]["event_status"];

export type TAttendanceStatus =
  Database["public"]["Enums"]["attendance_status"];

export type TMyRachaEvent = {
  rachaId: string;
  id: string;
  status: TEventStatus;
  startsOn: string;
  startsAt: string;
  place: string;
  confirmedCount: number;
  confirmedTotal: number;
  spotLimit: number | null;
  myStatus: TAttendanceStatus | null;
  myQueuePosition: number | null;
  // Sorteio confirmado: a Presença livre acabou
  sortConfirmed: boolean;
  matchState: TMatchListState;
  matchHomeScore: number | null;
  matchAwayScore: number | null;
  nextHomeTeamNumber: number | null;
  nextAwayTeamNumber: number | null;
};

export type TOpenEvent = {
  id: string;
  status: TEventStatus;
  startsOn: string;
  startsAt: string;
  place: string;
  isPaid: boolean;
  price: number | null;
  spotLimit: number | null;
  payerTarget: number | null;
  /** A regra do Evento; a do Racha pode ter mudado depois. */
  goalkeeperPays: boolean;
  /** Só Dono e Admin recebem a chave. */
  pixKey: string | null;
  pixKeyHolder: string | null;
  outfieldPerTeam: number;
  conductorId: string | null;
  conductorName: string | null;
  confirmedCount: number;
  confirmedTotal: number;
  myStatus: TAttendanceStatus | null;
  myQueuePosition: number | null;
  sortConfirmed: boolean;
  matchState: TMatchListState;
  matchHomeScore: number | null;
  matchAwayScore: number | null;
  nextHomeTeamNumber: number | null;
  nextAwayTeamNumber: number | null;
};

export type TEventInput = {
  startsOn: string;
  kickoffHour: number | null;
  kickoffMinute: number | null;
  place: string;
  isPaid: boolean;
  price: number | null;
  spotLimit: number | null;
  payerTarget: number | null;
};

export type TAttendancePerson = {
  kind: "member" | "guest";
  profileId: string | null;
  guestId: string | null;
  name: string;
  photoUrl: string | null;
  initials: string;
  // Membro e Avulso: Overall do Card; fatia sem partidas → OVERALL_MIN (40)
  overall: number;
  // Avulso: confirmed implícito → null (só Saída vem como left)
  status: TAttendanceStatus | null;
  queuePosition: number | null;
  didAttend: boolean;
  arrivedAt: string | null;
  isPaidEffective: boolean;
  // goleiro com "Goleiro paga" desligada: o banco decide, a linha só esconde o pagou
  isPaymentExempt: boolean;
  isMonthlyPass: boolean;
  playsAs: TPlaysAs;
  primaryPosition: TPosition | null;
  secondaryPosition: TPosition | null;
  // camada da principal pelo tamanho de Time do Evento; nula em jogador de linha = pendente
  primaryLayer: TPositionLayer | null;
  // posição só deste Evento; nulas até confirmar o Sorteio, inclusive para o Condutor
  todayPosition: TPosition | null;
  todayLayer: TPositionLayer | null;
  role: TMemberRole | null;
  stars: number | null;
  isSuperStar: boolean;
  paymentNote: string | null;
  paidViaReceipt: boolean;
  openReceiptStatus: "reading" | "queued" | null;
  openReceiptSentAt: string | null;
  receiptId: string | null;
  receiptPayerName: string | null;
  // null = Jogador vendo outro Membro
  creditBalance: number | null;
};

export type TAttendanceList = {
  eventStatus: TEventStatus;
  payerTarget: number | null;
  presentPayerCount: number;
  myCreditBalance: number;
  sortConfirmed: boolean;
  people: TAttendancePerson[];
};

export type TGuestInput = {
  displayName: string;
  playsAs: TPlaysAs;
  primaryPosition: TPosition | null;
  secondaryPosition: TPosition | null;
  primaryPositionDetail: TPositionDetail | null;
  secondaryPositionDetail: TPositionDetail | null;
  stars: number | null;
  isSuperStar: boolean;
};

/** position_detail_pending: o detail da exceção traz os nomes de quem veio e está pendente. */
export type TPositionDetailPendingError = Error & { pendingNames: string[] };

export type TAttendanceTarget =
  { kind: "member"; profileId: string } | { kind: "guest"; guestId: string };

export type TReceiptStatus =
  | "reading"
  | "approved"
  | "unreadable"
  | "queued"
  | "confirmed"
  | "rejected"
  | "undone";

export type TReceiptDecision = "paid" | "not_received";

export type TReceiptFieldCheck = "ok" | "diverged" | "missing";

/** Os valores do check de `payment_receipt.reason` no banco. */
export type TReceiptReason =
  | "amount"
  | "date"
  | "recipient"
  | "scheduled"
  | "payer_is_member"
  | "id_format"
  | "id_used"
  | "changed"
  | "unreadable_twice"
  | "read_failed"
  | "manual_review";

/** Retorno de `get_receipt` (Dono): a conferência da fila "Conferir". */
export type TReceipt = {
  id: string;
  status: TReceiptStatus;
  reason: TReceiptReason | null;
  createdAt: string;
  /** Nulo depois da limpeza dos 30 dias. */
  objectPath: string | null;
  imageDeletedAt: string | null;
  expected: {
    amount: number;
    pixKey: string;
    pixKeyType: TPixKeyType;
    holder: string;
  };
  extraction: {
    isPixReceipt: boolean | null;
    amountCents: number | null;
    paidAt: string | null;
    isScheduled: boolean | null;
    payerName: string | null;
    recipientName: string | null;
    recipientKey: string | null;
    recipientDocumentMasked: string | null;
    recipientInstitution: string | null;
    endToEndId: string | null;
    uncertainFields: string[];
  } | null;
  checks: {
    fields: {
      amount: TReceiptFieldCheck;
      date: TReceiptFieldCheck;
      recipient: TReceiptFieldCheck;
      scheduled: TReceiptFieldCheck;
      payer: TReceiptFieldCheck;
      e2eFormat: TReceiptFieldCheck;
    };
    firstReason: string | null;
    isUnreadable: boolean;
  } | null;
  player: { id: string; name: string };
  /** O mesmo ID já usado: outro jogador do Racha, ou outro Racha. */
  usedBy:
    { playerName: string; eventStartsOn: string } | { otherRacha: true } | null;
  eventId: string;
  eventState: "open" | "finished" | "free" | "deleted";
};
