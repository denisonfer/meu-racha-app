import type { PostgrestError } from "@supabase/supabase-js";
import {
  initialsOf,
  normalizeInviteCode,
  OVERALL_MIN,
  parseDrawnBolinhas,
  parseEventMatch,
  parseEventResenha,
  parseMatchFinishPreview,
  parseMyProfileCard,
  parsePublishedSort,
  parseRachaCards,
  parseRachaLastResenha,
  parseSeasonEvents,
  parseSeasonRanking,
  parseSortProposal,
  toPositionLayer,
  type TDrawnBolinhas,
  type TEventMatch,
  type TMatchFinishPreview,
  type TMemberCard,
  type TMyProfileCard,
  type TPixKeyType,
  type TPositionDetail,
  type TPublishedSort,
  type TRachaRules,
  type TResenha,
  type TResenhaSummary,
  type TSortProposal,
} from "@meu-racha/domain";
import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";
import type { TPickedImage } from "@/lib/image-picker";
import { AVATAR_BUCKET, RECEIPT_BUCKET } from "@/lib/storage-buckets";
import {
  TAttendanceList,
  TAttendancePerson,
  TAttendanceStatus,
  TAttendanceTarget,
  TCreatedRacha,
  TEventInput,
  TGuestInput,
  TInvite,
  TInviteStatus,
  TJoinRequest,
  TMyJoinRequest,
  TMemberUpdate,
  TMemberUpdateResult,
  TMyRacha,
  TMyRachaEvent,
  TOpenEvent,
  TPositionDetailPendingError,
  TPositionDetails,
  TRacha,
  TRachaMember,
  TRachaLogistics,
  TRachaNotice,
  TRachaSettings,
  TMatchListState,
  TRachaPixKey,
  TPayment,
  TReceipt,
  TReceiptDecision,
  TReceiptFieldCheck,
  TReceiptReason,
  TReceiptStatus,
  TReminderHours,
} from "./racha-types";
import type { TPositionValues } from "./utils/position-schema";
import { attendancePaymentNote } from "./utils/racha-messages";
import type { TTodayChoiceInput } from "./utils/today-position";
import { reminderHoursFromDb, reminderHoursToDb } from "./utils/reminder-hours";

// raise exception chega na message, não no code
const RAISE_EXCEPTION_CODES = [
  "not_authenticated",
  "name_not_allowed",
  "email_not_verified",
  "not_owner",
  "invalid_pix_key",
  "invalid_pix_key_holder",
  "not_in_event",
  "event_closed",
  "plan_owner_limit",
  "already_resolved",
  "not_allowed",
  "stars_required",
  "not_member",
  "admin_limit",
  "owner_cannot_leave",
  "past_date",
  "event_exists",
  "event_active",
  "conductor",
  "spot_limit",
  "spot_limit_below_occupancy",
  "event_month_locked",
  "not_confirmed",
  "mensalista_paid",
  "monthly_price_required",
  "payer_target_required",
  "payer_target_invalid",
  "credit_already_used",
  "not_conductor",
  "already_confirmed",
  "event_not_upcoming",
  "not_enough_players",
  "no_proposal",
  "roster_changed",
  "proposal_outdated",
  "invalid_today_position",
  "goalkeeper_not_found",
  "player_not_found",
  "same_team",
  "team_full",
  "sort_confirmed",
  "sort_not_confirmed",
  "event_not_active",
  "already_participating",
  "use_return",
  "not_left",
  "payments_not_reviewed",
  "position_required",
  "position_invalid",
  "position_detail_required",
  "position_detail_mismatch",
  "queue_changed",
  "invalid_queue",
  "match_open",
  "no_open_match",
  "not_enough_teams",
  "match_locked",
  "penalty_winner_required",
  "invalid_goalkeeper",
  "invalid_scorer",
  "not_on_field",
  "already_reinforced",
  "invalid_donor",
  "no_donor",
  "entering_not_active",
  "invalid_pair",
  "choice_not_allowed",
  "wrong_choice_count",
  "player_not_in_team",
  "nudge_limit_reached",
  "nobody_to_nudge",
  "event_started",
  "invalid_reminder_hours",
  "payment_exempt",
  "receipt_unavailable",
  "receipt_event_closed",
  "receipt_event_free",
  "receipt_no_pix_key",
  "receipt_owner_not_pro",
  "receipt_not_in_event",
  "receipt_nothing_due",
  "receipt_already_paid",
  "receipt_open",
  "receipt_daily_limit",
  "receipt_bad_path",
  "receipt_not_queued",
  "receipt_paid_locked",
  "receipt_pending",
];

// o detail é texto com um array JSON de nomes; formato estranho não derruba a mensagem
function pendingNamesOf(details: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(details ?? "");
    return Array.isArray(parsed)
      ? parsed.filter((name): name is string => typeof name === "string")
      : [];
  } catch {
    return [];
  }
}

// status 0 = o pedido nem chegou ao servidor; o resto vira o código do banco
function toCodedError(error: PostgrestError, status: number): Error {
  if (status === 0) return new Error("network_error");
  if (error.message === "position_detail_pending") {
    const pending: TPositionDetailPendingError = Object.assign(
      new Error(error.message),
      { pendingNames: pendingNamesOf(error.details) }
    );
    return pending;
  }
  if (RAISE_EXCEPTION_CODES.includes(error.message))
    return new Error(error.message);
  return new Error(error.code || error.message);
}

// os parâmetros de subdivisão têm default null no banco: ausentes quando não há
function positionDetailArgs(
  primary: TPositionDetail | null,
  secondary: TPositionDetail | null
): {
  p_primary_position_detail?: TPositionDetail;
  p_secondary_position_detail?: TPositionDetail;
} {
  return {
    ...(primary ? { p_primary_position_detail: primary } : {}),
    ...(secondary ? { p_secondary_position_detail: secondary } : {}),
  };
}

// o grupo inteiro; nulo fica ausente porque o banco já trata a falta como nulo
function positionArgs(position: TPositionValues) {
  return {
    p_plays_as: position.playsAs,
    ...(position.primaryPosition
      ? { p_primary_position: position.primaryPosition }
      : {}),
    ...(position.secondaryPosition
      ? { p_secondary_position: position.secondaryPosition }
      : {}),
    ...positionDetailArgs(
      position.primaryPositionDetail,
      position.secondaryPositionDetail
    ),
  };
}

function toPhotoUrl(avatarPath: string | null): string | null {
  return avatarPath
    ? supabase.storage.from(AVATAR_BUCKET).getPublicUrl(avatarPath).data
        .publicUrl
    : null;
}

function toMatchListState(value: string): TMatchListState {
  return value === "open" || value === "between" || value === "none"
    ? value
    : "none";
}

function matchListFields(row: {
  match_state: string;
  match_home_score: number;
  match_away_score: number;
  next_home_team_number: number;
  next_away_team_number: number;
}) {
  return {
    matchState: toMatchListState(row.match_state),
    // o tipo gerado diz number; sem Partida / sem próximo confronto vem null
    matchHomeScore: row.match_home_score ?? null,
    matchAwayScore: row.match_away_score ?? null,
    nextHomeTeamNumber: row.next_home_team_number ?? null,
    nextAwayTeamNumber: row.next_away_team_number ?? null,
  };
}

function parseMatchJson(data: unknown): TEventMatch {
  return parseEventMatch(data, toPhotoUrl);
}

function goalRequestKey(): string {
  return String(Date.now()) + Math.random();
}

function toInviteStatus(value: string | null): TInviteStatus | null {
  return value === "MEMBER" || value === "PENDING" ? value : null;
}

function toAttendanceStatus(value: string | null): TAttendanceStatus | null {
  return value === "confirmed" ||
    value === "waitlisted" ||
    value === "cancelled" ||
    value === "left"
    ? value
    : null;
}

function throwYellowCheckViolation(error: PostgrestError): void {
  if (
    error.code === "23514" &&
    error.message.includes("racha_yellow_shorter_than_match")
  ) {
    throw new Error("yellow_shorter_than_match");
  }
}

function throwSpotLimitCheckViolation(error: PostgrestError): void {
  if (
    error.code === "23514" &&
    error.message.includes("spot_limit_fits_two_teams")
  ) {
    throw new Error("spot_limit_fits_two_teams");
  }
}

function throwEventConstraintViolation(error: PostgrestError): void {
  if (error.code === "23514" && error.message.includes("event_place_text")) {
    throw new Error("event_place_text");
  }
  if (
    error.code === "23514" &&
    error.message.includes("event_spot_limit_fits_two_teams")
  ) {
    throw new Error("spot_limit_fits_two_teams");
  }
  if (error.code === "23505" && error.message.includes("event_one_upcoming")) {
    throw new Error("event_exists");
  }
}

function parseKickoffTime(kickoffTime: string | null): {
  kickoffHour: number | null;
  kickoffMinute: number | null;
} {
  if (kickoffTime === null) {
    return { kickoffHour: null, kickoffMinute: null };
  }
  const [hour, minute] = kickoffTime.split(":");
  return { kickoffHour: Number(hour), kickoffMinute: Number(minute) };
}

function formatKickoffTimeForRpc(
  kickoffHour: number | null,
  kickoffMinute: number | null
): string | null {
  if (kickoffHour === null || kickoffMinute === null) return null;
  const hour = String(kickoffHour).padStart(2, "0");
  const minute = String(kickoffMinute).padStart(2, "0");
  return `${hour}:${minute}:00`;
}

async function createRacha(
  name: string,
  place: string,
  rules: TRachaRules,
  minAge: number | null,
  position: TPositionValues
): Promise<TCreatedRacha> {
  const { data, error, status } = await supabase.rpc("create_racha", {
    p_name: name,
    p_place: place,
    p_outfield_per_team: rules.outfieldPerTeam,
    p_game_mode: rules.gameMode,
    p_max_consecutive_wins: rules.maxConsecutiveWins,
    p_tie_rule: rules.tieRule,
    p_tie_return_order: rules.tieReturnOrder,
    p_consider_position: rules.considerPosition,
    ...(rules.matchDurationMin === null
      ? {}
      : { p_match_duration_min: rules.matchDurationMin }),
    ...(minAge === null ? {} : { p_min_age: minAge }),
    p_sort_by_arrival: rules.sortByArrival,
    p_yellow_card_mode: rules.yellowCardMode,
    p_yellow_out_min: rules.yellowOutMin,
    ...positionArgs(position),
  });
  if (error) {
    throwYellowCheckViolation(error);
    throw toCodedError(error, status);
  }

  const created = data[0];
  if (!created) throw new Error("create_racha_empty");
  return { id: created.id, inviteCode: created.invite_code };
}

async function listMyRachas(userId: string): Promise<TMyRacha[]> {
  const { data, error, status } = await supabase
    .from("member")
    .select("role, racha(id, name, member(count), join_request(count))")
    .eq("profile_id", userId)
    .eq("is_active", true)
    .eq("racha.member.is_active", true)
    .eq("racha.join_request.status", "PENDING")
    .order("joined_at");
  if (error) throw toCodedError(error, status);

  return data.map((row) => ({
    id: row.racha.id,
    name: row.racha.name,
    role: row.role,
    memberCount: row.racha.member[0]?.count ?? 0,
    pendingCount: row.racha.join_request[0]?.count ?? 0,
  }));
}

async function getRacha(id: string, userId: string): Promise<TRacha> {
  const { data, error, status } = await supabase
    .from("racha")
    .select(
      "id, name, invite_code, place, weekday, kickoff_time, is_paid, price, monthly_price, spot_limit, payer_target, goalkeeper_pays, outfield_per_team, game_mode, max_consecutive_wins, tie_rule, tie_return_order, consider_position, sort_by_arrival, match_duration_min, yellow_card_mode, yellow_out_min, min_age, admin_limit, reminder_hours, owner_is_pro, members:member(count), me:member(role), pending:join_request(count)"
    )
    .eq("id", id)
    .eq("members.is_active", true)
    .eq("me.profile_id", userId)
    .eq("pending.status", "PENDING")
    .single();
  if (error) throw toCodedError(error, status);

  const me = data.me[0];

  if (!me) throw new Error("not_a_member");

  const { kickoffHour, kickoffMinute } = parseKickoffTime(data.kickoff_time);

  return {
    id: data.id,
    name: data.name,
    inviteCode: data.invite_code,
    role: me.role,
    memberCount: data.members[0]?.count ?? 0,
    pendingCount: data.pending[0]?.count ?? 0,
    minAge: data.min_age,
    adminLimit: data.admin_limit,
    place: data.place,
    weekday: data.weekday,
    kickoffHour,
    kickoffMinute,
    isPaid: data.is_paid,
    price: data.price,
    monthlyPrice: data.monthly_price,
    spotLimit: data.spot_limit,
    payerTarget: data.payer_target,
    goalkeeperPays: data.goalkeeper_pays,
    reminderHours: reminderHoursFromDb(data.reminder_hours),
    ownerIsPro: data.owner_is_pro ?? false,
    rules: {
      outfieldPerTeam: data.outfield_per_team,
      gameMode: data.game_mode,
      maxConsecutiveWins: data.max_consecutive_wins,
      tieRule: data.tie_rule,
      tieReturnOrder: data.tie_return_order,
      considerPosition: data.consider_position,
      matchDurationMin: data.match_duration_min,
      sortByArrival: data.sort_by_arrival,
      yellowCardMode: data.yellow_card_mode,
      yellowOutMin: data.yellow_out_min,
    },
  };
}

async function getInvite(code: string): Promise<TInvite | null> {
  const { data, error, status } = await supabase.rpc("get_invite", {
    p_code: normalizeInviteCode(code),
  });
  if (error) throw toCodedError(error, status);

  const row = data[0];
  if (!row) return null;

  return {
    rachaId: row.racha_id,
    name: row.name,
    memberCount: row.member_count,
    ownerName: row.owner_name,
    // o tipo gerado diz not-null, mas min_age e my_status vêm null
    minAge: row.min_age ?? null,
    myStatus: toInviteStatus(row.my_status),
    outfieldPerTeam: row.outfield_per_team,
  };
}

// o gatilho do banco valida a posição e decide se o Racha pede subdivisão
async function requestJoin(
  rachaId: string,
  position: TPositionValues
): Promise<void> {
  const { error, status } = await supabase.from("join_request").insert({
    racha_id: rachaId,
    plays_as: position.playsAs,
    primary_position: position.primaryPosition,
    secondary_position: position.secondaryPosition,
    primary_position_detail: position.primaryPositionDetail,
    secondary_position_detail: position.secondaryPositionDetail,
  });
  if (error) {
    if (error.code === "23505") throw new Error("already_requested");
    throw toCodedError(error, status);
  }
}

async function cancelJoinRequest(rachaId: string): Promise<void> {
  const { data, error, status } = await supabase
    .from("join_request")
    .delete()
    .eq("racha_id", rachaId)
    .select("id");
  if (error) throw toCodedError(error, status);
  // a RLS só apaga pedido pendente: 0 linhas = já não estava pendente
  if (data.length === 0) throw new Error("join_request_not_pending");
}

async function listMyJoinRequests(): Promise<TMyJoinRequest[]> {
  const { data, error, status } = await supabase.rpc("list_my_join_requests");
  if (error) throw toCodedError(error, status);

  return data.map((row) => ({
    rachaId: row.racha_id,
    rachaName: row.racha_name,
  }));
}

async function listJoinRequests(rachaId: string): Promise<TJoinRequest[]> {
  const { data, error, status } = await supabase.rpc("list_join_requests", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);

  return data.map((row) => ({
    id: row.id,
    displayName: row.display_name,
    photoUrl: toPhotoUrl(row.avatar_path),
    age: row.age,
    playsAs: row.plays_as,
    // o tipo gerado diz not-null; o Goleiro vem sem posição, e pedido antigo sem subdivisão
    primaryPosition: row.primary_position ?? null,
    secondaryPosition: row.secondary_position ?? null,
    primaryPositionDetail: row.primary_position_detail ?? null,
    secondaryPositionDetail: row.secondary_position_detail ?? null,
  }));
}

async function approveJoinRequest(
  requestId: string,
  stars: number | null,
  isSuperStar: boolean,
  details: TPositionDetails
): Promise<void> {
  const { error, status } = await supabase.rpc("approve_join_request", {
    p_request_id: requestId,
    // null pro Goleiro; o tipo gerado diz number
    p_stars: stars as number,
    p_super_star: isSuperStar,
    ...positionDetailArgs(details.primary, details.secondary),
  });
  if (error) throw toCodedError(error, status);
}

async function refuseJoinRequest(requestId: string): Promise<void> {
  const { error, status } = await supabase.rpc("refuse_join_request", {
    p_request_id: requestId,
  });
  if (error) throw toCodedError(error, status);
}

async function listRachaMembers(rachaId: string): Promise<TRachaMember[]> {
  const { data, error, status } = await supabase.rpc("list_racha_members", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);

  return data.map((row) => ({
    profileId: row.profile_id,
    displayName: row.display_name,
    photoUrl: toPhotoUrl(row.avatar_path),
    role: row.role,
    playsAs: row.plays_as,
    // o tipo gerado diz not-null; o Goleiro vem sem posição e sem Estrelas
    primaryPosition: row.primary_position,
    secondaryPosition: row.secondary_position,
    stars: row.stars,
    isSuperStar: row.is_super_star,
    // o tipo gerado diz not-null; sem subdivisão vem null
    primaryPositionDetail: row.primary_position_detail ?? null,
    secondaryPositionDetail: row.secondary_position_detail ?? null,
    isBlocked: row.is_blocked,
  }));
}

async function setMemberPositionDetails(
  rachaId: string,
  profileId: string,
  details: TPositionDetails
): Promise<void> {
  const { error, status } = await supabase.rpc("set_member_position_details", {
    p_racha_id: rachaId,
    p_profile_id: profileId,
    // null apaga a subdivisão daquela zona; o tipo gerado diz obrigatório
    p_primary: details.primary as TPositionDetail,
    p_secondary: details.secondary as TPositionDetail,
  });
  if (error) throw toCodedError(error, status);
}

async function updateRacha(
  id: string,
  settings: TRachaSettings
): Promise<void> {
  const { data, error, status } = await supabase
    .from("racha")
    .update({
      name: settings.name,
      outfield_per_team: settings.rules.outfieldPerTeam,
      game_mode: settings.rules.gameMode,
      max_consecutive_wins: settings.rules.maxConsecutiveWins,
      tie_rule: settings.rules.tieRule,
      tie_return_order: settings.rules.tieReturnOrder,
      consider_position: settings.rules.considerPosition,
      match_duration_min: settings.rules.matchDurationMin,
      sort_by_arrival: settings.rules.sortByArrival,
      yellow_card_mode: settings.rules.yellowCardMode,
      yellow_out_min: settings.rules.yellowOutMin,
    })
    .eq("id", id)
    .select("id");
  if (error) {
    throwSpotLimitCheckViolation(error);
    throwYellowCheckViolation(error);
    throw toCodedError(error, status);
  }
  // a RLS filtra quem não é Dono: 0 linhas, sem erro
  if (data.length === 0) throw new Error("not_allowed");
}

async function updateRachaLogistics(
  id: string,
  logistics: TRachaLogistics
): Promise<void> {
  const kickoffTime = formatKickoffTimeForRpc(
    logistics.kickoffHour,
    logistics.kickoffMinute
  );
  const { error, status } = await supabase.rpc("update_racha_logistics", {
    p_racha_id: id,
    p_place: logistics.place,
    // o tipo gerado diz not-null; null quando não recorrente
    p_weekday: logistics.weekday as number,
    p_kickoff_time: kickoffTime as string,
    p_min_age: logistics.minAge as number,
    p_is_paid: logistics.isPaid,
    p_price: logistics.price as number,
    p_monthly_price: logistics.monthlyPrice as number,
    p_spot_limit: logistics.spotLimit as number,
    p_payer_target: logistics.payerTarget as number,
    p_goalkeeper_pays: logistics.goalkeeperPays,
  });
  if (error) {
    throwSpotLimitCheckViolation(error);
    throw toCodedError(error, status);
  }
}

async function deleteRacha(id: string): Promise<void> {
  const { data, error, status } = await supabase
    .from("racha")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw toCodedError(error, status);
  // 0 linhas também é evento rolando; a tela distingue pela leitura, não por outro código
  if (data.length === 0) throw new Error("not_allowed");
}

async function listOpenEvents(rachaId: string): Promise<TOpenEvent[]> {
  const { data, error, status } = await supabase.rpc("list_open_events", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);

  return data.map((row) => ({
    id: row.id,
    status: row.status,
    startsOn: row.starts_on,
    startsAt: row.starts_at,
    place: row.place,
    isPaid: row.is_paid,
    outfieldPerTeam: row.outfield_per_team,
    // o tipo gerado diz not-null; preço, vagas e condutor vêm null
    price: row.price ?? null,
    spotLimit: row.spot_limit ?? null,
    payerTarget: row.payer_target ?? null,
    goalkeeperPays: row.goalkeeper_pays,
    // o tipo gerado diz string; só Dono e Admin recebem, e sem chave vem null
    pixKey: row.pix_key ?? null,
    pixKeyHolder: row.pix_key_holder ?? null,
    conductorId: row.conductor_id ?? null,
    conductorName: row.conductor_name ?? null,
    confirmedCount: row.confirmed_count,
    confirmedTotal: row.confirmed_total,
    // o tipo gerado diz string; sem linha de presença vem null
    myStatus: toAttendanceStatus(row.my_status ?? null),
    myQueuePosition: row.my_queue_position ?? null,
    sortConfirmed: row.sort_confirmed,
    ...matchListFields(row),
  }));
}

async function listMyRachaEvents(): Promise<TMyRachaEvent[]> {
  const { data, error, status } = await supabase.rpc("list_my_racha_events");
  if (error) throw toCodedError(error, status);

  return data.map((row) => ({
    rachaId: row.racha_id,
    id: row.id,
    status: row.status,
    startsOn: row.starts_on,
    startsAt: row.starts_at,
    place: row.place,
    confirmedCount: row.confirmed_count,
    confirmedTotal: row.confirmed_total,
    spotLimit: row.spot_limit,
    // o tipo gerado diz string; sem linha de presença vem null
    myStatus: toAttendanceStatus(row.my_status ?? null),
    myQueuePosition: row.my_queue_position ?? null,
    sortConfirmed: row.sort_confirmed,
    ...matchListFields(row),
  }));
}

async function createEvent(
  rachaId: string,
  input: TEventInput
): Promise<string> {
  const startsAt = formatKickoffTimeForRpc(
    input.kickoffHour,
    input.kickoffMinute
  );
  const { data, error, status } = await supabase.rpc("create_event", {
    p_racha_id: rachaId,
    p_starts_on: input.startsOn,
    // hora 0 é horário; null numa das metades fica null. o tipo gerado diz string/number
    p_starts_at: startsAt as string,
    p_place: input.place,
    p_is_paid: input.isPaid,
    p_price: input.price as number,
    p_spot_limit: input.spotLimit as number,
    p_payer_target: input.payerTarget as number,
  });
  if (error) {
    throwEventConstraintViolation(error);
    throw toCodedError(error, status);
  }
  if (!data) throw new Error("create_event_empty");
  return data;
}

async function updateEvent(eventId: string, input: TEventInput): Promise<void> {
  const startsAt = formatKickoffTimeForRpc(
    input.kickoffHour,
    input.kickoffMinute
  );
  const { error, status } = await supabase.rpc("update_event", {
    p_event_id: eventId,
    p_starts_on: input.startsOn,
    // hora 0 é horário; null numa das metades fica null. o tipo gerado diz string/number
    p_starts_at: startsAt as string,
    p_place: input.place,
    p_is_paid: input.isPaid,
    p_price: input.price as number,
    p_spot_limit: input.spotLimit as number,
    p_payer_target: input.payerTarget as number,
  });
  if (error) {
    throwEventConstraintViolation(error);
    throw toCodedError(error, status);
  }
}

async function getRachaPixKey(rachaId: string): Promise<TRachaPixKey> {
  const { data, error, status } = await supabase.rpc("get_racha_pix_key", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);
  const row = data[0];
  // o tipo gerado diz string; sem chave vem null
  return {
    pixKey: row?.pix_key ?? null,
    pixKeyHolder: row?.pix_key_holder ?? null,
    hasOpenEventKey: row?.has_open_event_key ?? false,
  };
}

async function getPayment(eventId: string): Promise<TPayment> {
  const { data, error, status } = await supabase.rpc("get_payment", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  const row = data[0];
  if (!row) throw new Error("not_in_event");
  // o tipo gerado diz string; sem chave vem null
  return {
    dailyPrice: row.daily_price,
    creditAvailable: row.credit_available,
    creditBalance: row.credit_balance,
    amountDue: row.amount_due,
    isPaid: row.is_paid,
    isWaitlisted: row.is_waitlisted,
    isOwner: row.is_owner,
    recipientName: row.recipient_name,
    pixKey: row.pix_key ?? null,
    pixKeyType: (row.pix_key_type ?? null) as TPixKeyType | null,
    receiptBlockReason: row.receipt_block_reason ?? null,
    receiptId: row.receipt_id ?? null,
    receiptStatus: (row.receipt_status ?? null) as TReceiptStatus | null,
    receiptsLeftToday: row.receipts_left_today,
  };
}

/** Sobe o print para `<profile_id>/<chave única>.jpg` e devolve o `object_path` para o `start_receipt`. */
async function uploadReceipt(
  profileId: string,
  image: TPickedImage
): Promise<string> {
  const path = `${profileId}/${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`;
  const body = await (await fetch(image.uri)).arrayBuffer();
  const { error } = await supabase.storage
    .from(RECEIPT_BUCKET)
    .upload(path, body, { contentType: image.mimeType });
  if (error) throw new Error("network_error");
  return path;
}

async function startReceipt(
  eventId: string,
  objectPath: string
): Promise<string> {
  const { data, error, status } = await supabase.rpc("start_receipt", {
    p_event_id: eventId,
    p_object_path: objectPath,
  });
  if (error) throw toCodedError(error, status);
  return data;
}

type TReceiptJson = {
  id: string;
  status: TReceiptStatus;
  // o check de payment_receipt.reason garante um dos valores da união
  reason: TReceiptReason | null;
  created_at: string;
  object_path: string | null;
  image_deleted_at: string | null;
  expected: {
    amount: number;
    pix_key: string;
    pix_key_type: TPixKeyType;
    holder: string;
  };
  extraction: {
    is_pix_receipt: boolean | null;
    amount_cents: number | null;
    paid_at: string | null;
    is_scheduled: boolean | null;
    payer_name: string | null;
    recipient_name: string | null;
    recipient_key: string | null;
    recipient_document_masked: string | null;
    recipient_institution: string | null;
    end_to_end_id: string | null;
    uncertain_fields: string[] | null;
  } | null;
  checks: {
    fields: {
      amount: TReceiptFieldCheck;
      date: TReceiptFieldCheck;
      recipient: TReceiptFieldCheck;
      scheduled: TReceiptFieldCheck;
      payer: TReceiptFieldCheck;
      e2e_format: TReceiptFieldCheck;
    };
    first_reason: string | null;
    is_unreadable: boolean;
  } | null;
  player: { id: string; name: string };
  used_by: {
    player_name?: string;
    event_starts_on?: string;
    other_racha?: boolean;
  } | null;
  event: { id: string; state: TReceipt["eventState"] };
};

async function getReceipt(receiptId: string): Promise<TReceipt> {
  const { data, error, status } = await supabase.rpc("get_receipt", {
    p_receipt_id: receiptId,
  });
  if (error) throw toCodedError(error, status);
  // o tipo gerado é Json; o formato é o do get_receipt na migration
  const r = data as unknown as TReceiptJson;
  const x = r.extraction;
  const c = r.checks;
  return {
    id: r.id,
    status: r.status,
    reason: r.reason ?? null,
    createdAt: r.created_at,
    objectPath: r.object_path ?? null,
    imageDeletedAt: r.image_deleted_at ?? null,
    expected: {
      amount: r.expected.amount,
      pixKey: r.expected.pix_key,
      pixKeyType: r.expected.pix_key_type,
      holder: r.expected.holder,
    },
    extraction: x && {
      isPixReceipt: x.is_pix_receipt ?? null,
      amountCents: x.amount_cents ?? null,
      paidAt: x.paid_at ?? null,
      isScheduled: x.is_scheduled ?? null,
      payerName: x.payer_name ?? null,
      recipientName: x.recipient_name ?? null,
      recipientKey: x.recipient_key ?? null,
      recipientDocumentMasked: x.recipient_document_masked ?? null,
      recipientInstitution: x.recipient_institution ?? null,
      endToEndId: x.end_to_end_id ?? null,
      uncertainFields: x.uncertain_fields ?? [],
    },
    checks: c && {
      fields: {
        amount: c.fields.amount,
        date: c.fields.date,
        recipient: c.fields.recipient,
        scheduled: c.fields.scheduled,
        payer: c.fields.payer,
        e2eFormat: c.fields.e2e_format,
      },
      firstReason: c.first_reason ?? null,
      isUnreadable: c.is_unreadable,
    },
    player: r.player,
    usedBy: r.used_by?.other_racha
      ? { otherRacha: true }
      : r.used_by?.player_name != null && r.used_by.event_starts_on != null
        ? {
            playerName: r.used_by.player_name,
            eventStartsOn: r.used_by.event_starts_on,
          }
        : null,
    eventId: r.event.id,
    eventState: r.event.state,
  };
}

/** A policy do bucket deixa só o Dono do Racha (e quem enviou) ler o print. */
async function getReceiptImageUrl(objectPath: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(RECEIPT_BUCKET)
    .createSignedUrl(objectPath, 60 * 60);
  if (error) throw new Error("network_error");
  return data.signedUrl;
}

async function decideReceipt(
  receiptId: string,
  decision: TReceiptDecision
): Promise<void> {
  const { error, status } = await supabase.rpc("decide_receipt", {
    p_receipt_id: receiptId,
    p_decision: decision,
  });
  if (error) throw toCodedError(error, status);
}

async function setRachaReminderHours(
  rachaId: string,
  hours: TReminderHours
): Promise<void> {
  const { error, status } = await supabase.rpc("set_racha_reminder_hours", {
    p_racha_id: rachaId,
    p_hours: reminderHoursToDb(hours),
  });
  if (error) throw toCodedError(error, status);
}

async function nudgeEventPresence(eventId: string): Promise<number> {
  const { data, error, status } = await supabase.rpc("nudge_event_presence", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  return data;
}

async function getPresenceNudge(
  eventId: string
): Promise<{ left: number; limit: number; pending: number }> {
  const { data, error, status } = await supabase.rpc("get_presence_nudge", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  const row = data[0];
  if (!row) throw new Error("not_allowed");
  return {
    left: row.nudges_left,
    limit: row.nudges_limit,
    pending: row.pending_count,
  };
}

async function setRachaPixKey(
  rachaId: string,
  key: string,
  holder: string
): Promise<void> {
  const { error, status } = await supabase.rpc("set_racha_pix_key", {
    p_racha_id: rachaId,
    p_key: key,
    p_holder: holder,
  });
  if (error) throw toCodedError(error, status);
}

async function setEventPixKey(
  eventId: string,
  key: string,
  holder: string
): Promise<void> {
  const { error, status } = await supabase.rpc("set_event_pix_key", {
    p_event_id: eventId,
    p_key: key,
    p_holder: holder,
  });
  if (error) throw toCodedError(error, status);
}

async function cancelEvent(eventId: string): Promise<void> {
  const { error, status } = await supabase.rpc("cancel_event", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
}

async function assumeEventConduction(eventId: string): Promise<void> {
  const { error, status } = await supabase.rpc("assume_event_conduction", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
}

async function finishEvent(
  eventId: string,
  paymentsReviewed: boolean
): Promise<void> {
  const { error, status } = await supabase.rpc("finish_event", {
    p_event_id: eventId,
    p_payments_reviewed: paymentsReviewed,
  });
  if (error) throw toCodedError(error, status);
}

async function listEventAttendance(eventId: string): Promise<TAttendanceList> {
  const { data, error, status } = await supabase.rpc("list_event_attendance", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);

  const head = data[0];
  const people: TAttendancePerson[] = data.map((row) => {
    const kind = row.kind === "guest" ? "guest" : "member";
    return {
      kind,
      profileId: row.profile_id ?? null,
      guestId: row.guest_id ?? null,
      name: row.display_name,
      photoUrl: toPhotoUrl(row.avatar_path),
      initials: initialsOf(row.display_name),
      overall: OVERALL_MIN,
      // Avulso: confirmed implícito — a UI usa o chip Avulso, não o status;
      // só a Saída (left) precisa chegar
      status: kind === "guest" && row.status !== "left" ? null : row.status,
      queuePosition: row.queue_position ?? null,
      didAttend: row.did_attend,
      arrivedAt: row.arrived_at ?? null,
      isPaidEffective: row.is_paid_effective,
      isPaymentExempt: row.is_payment_exempt,
      isMonthlyPass: row.is_monthly_pass,
      playsAs: row.plays_as,
      primaryPosition: row.primary_position ?? null,
      secondaryPosition: row.secondary_position ?? null,
      primaryLayer: toPositionLayer(row.primary_layer),
      // o tipo gerado diz que não são nulas; sem posição de hoje vem null
      todayPosition: row.today_position ?? null,
      todayLayer: toPositionLayer(row.today_layer),
      role: row.role ?? null,
      stars: row.stars ?? null,
      isSuperStar: row.is_super_star,
      paymentNote: attendancePaymentNote(
        row.credit_applied_amount ?? null,
        row.cash_paid_amount ?? null,
        {
          paidViaReceipt: row.paid_via_receipt ?? false,
          openStatus:
            row.open_receipt_status === "reading" ||
            row.open_receipt_status === "queued"
              ? row.open_receipt_status
              : null,
          openSentAt: row.open_receipt_sent_at ?? null,
          payerName: row.receipt_payer_name ?? null,
          personName: row.display_name,
        }
      ),
      paidViaReceipt: row.paid_via_receipt ?? false,
      openReceiptStatus:
        row.open_receipt_status === "reading" ||
        row.open_receipt_status === "queued"
          ? row.open_receipt_status
          : null,
      openReceiptSentAt: row.open_receipt_sent_at ?? null,
      receiptId: row.receipt_id ?? null,
      receiptPayerName: row.receipt_payer_name ?? null,
      creditBalance: row.credit_balance ?? null,
    };
  });

  return {
    eventStatus: head?.event_status ?? "upcoming",
    payerTarget: head?.payer_target ?? null,
    presentPayerCount: head?.present_payer_count ?? 0,
    myCreditBalance: head?.my_credit_balance ?? 0,
    sortConfirmed: head?.sort_confirmed ?? false,
    people,
  };
}

async function confirmAttendance(eventId: string): Promise<void> {
  const { error, status } = await supabase.rpc("confirm_attendance", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
}

async function cancelAttendance(eventId: string): Promise<void> {
  const { error, status } = await supabase.rpc("cancel_attendance", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
}

async function setAttendanceForMember(
  eventId: string,
  profileId: string,
  attendanceStatus: Extract<TAttendanceStatus, "confirmed" | "cancelled">
): Promise<void> {
  const { error, status } = await supabase.rpc("set_attendance_for_member", {
    p_event_id: eventId,
    p_profile_id: profileId,
    p_status: attendanceStatus,
  });
  if (error) throw toCodedError(error, status);
}

function attendanceTargetArgs(target: TAttendanceTarget): {
  p_profile_id: string;
  p_guest_id: string;
} {
  // exatamente um dos dois; o tipo gerado diz string obrigatória
  if (target.kind === "member") {
    return {
      p_profile_id: target.profileId,
      p_guest_id: null as unknown as string,
    };
  }
  return {
    p_profile_id: null as unknown as string,
    p_guest_id: target.guestId,
  };
}

async function setAttendanceAttended(
  eventId: string,
  target: TAttendanceTarget,
  didAttend: boolean
): Promise<void> {
  const { error, status } = await supabase.rpc("set_attendance_attended", {
    p_event_id: eventId,
    ...attendanceTargetArgs(target),
    p_did_attend: didAttend,
  });
  if (error) throw toCodedError(error, status);
}

async function setAttendancePaid(
  eventId: string,
  target: TAttendanceTarget,
  paid: boolean
): Promise<void> {
  const { error, status } = await supabase.rpc("set_attendance_paid", {
    p_event_id: eventId,
    ...attendanceTargetArgs(target),
    p_paid: paid,
  });
  if (error) throw toCodedError(error, status);
}

async function addGuest(eventId: string, input: TGuestInput): Promise<string> {
  const { data, error, status } = await supabase.rpc("add_guest", {
    p_event_id: eventId,
    p_display_name: input.displayName,
    p_plays_as: input.playsAs,
    // null pro Goleiro; o tipo gerado diz obrigatório
    p_primary_position: input.primaryPosition as NonNullable<
      typeof input.primaryPosition
    >,
    p_secondary_position: input.secondaryPosition as NonNullable<
      typeof input.secondaryPosition
    >,
    p_stars: input.stars as number,
    p_is_super_star: input.isSuperStar,
    ...positionDetailArgs(
      input.primaryPositionDetail,
      input.secondaryPositionDetail
    ),
  });
  if (error) throw toCodedError(error, status);
  if (!data) throw new Error("add_guest_empty");
  return data;
}

async function removeGuest(guestId: string): Promise<void> {
  const { error, status } = await supabase.rpc("remove_guest", {
    p_guest_id: guestId,
  });
  if (error) throw toCodedError(error, status);
}

async function setMonthlyPass(
  rachaId: string,
  profileId: string,
  yearMonth: string,
  enabled: boolean
): Promise<void> {
  const { error, status } = await supabase.rpc("set_monthly_pass", {
    p_racha_id: rachaId,
    p_profile_id: profileId,
    p_year_month: yearMonth,
    p_enabled: enabled,
  });
  if (error) throw toCodedError(error, status);
}

async function updateMember(
  rachaId: string,
  profileId: string,
  update: TMemberUpdate
): Promise<TMemberUpdateResult> {
  // campo ausente = não mudou: não desfaz a edição de outra pessoa
  const { data, error, status } = await supabase.rpc("update_member", {
    p_racha_id: rachaId,
    p_profile_id: profileId,
    ...(update.stars === undefined ? {} : { p_stars: update.stars }),
    ...(update.isSuperStar === undefined
      ? {}
      : { p_super_star: update.isSuperStar }),
    ...(update.role === undefined ? {} : { p_role: update.role }),
    ...(update.position ? positionArgs(update.position) : {}),
  });
  if (error) throw toCodedError(error, status);

  const row = data as {
    previous_status: string | null;
    new_status: string | null;
    teams_published: boolean;
  };
  return {
    previousStatus: toAttendanceStatus(row.previous_status),
    newStatus: toAttendanceStatus(row.new_status),
    teamsPublished: row.teams_published,
  };
}

async function expelMember(rachaId: string, profileId: string): Promise<void> {
  const { error, status } = await supabase.rpc("expel_member", {
    p_racha_id: rachaId,
    p_profile_id: profileId,
  });
  if (error) throw toCodedError(error, status);
}

async function transferOwnership(
  rachaId: string,
  profileId: string
): Promise<void> {
  const { error, status } = await supabase.rpc("transfer_ownership", {
    p_racha_id: rachaId,
    p_profile_id: profileId,
  });
  if (error) throw toCodedError(error, status);
}

async function leaveRacha(rachaId: string): Promise<void> {
  const { error, status } = await supabase.rpc("leave_racha", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);
}

async function listRachaNotices(): Promise<TRachaNotice[]> {
  const { data, error, status } = await supabase
    .from("racha_notice")
    .select("id, racha_name, kind")
    .order("created_at", { ascending: false });
  if (error) throw toCodedError(error, status);
  return data.map((row) => ({
    id: row.id,
    rachaName: row.racha_name,
    kind: row.kind,
  }));
}

async function dismissRachaNotice(id: string): Promise<void> {
  const { error, status } = await supabase
    .from("racha_notice")
    .delete()
    .eq("id", id);
  if (error) throw toCodedError(error, status);
}

// --- Sorteio: a regra mora no banco; aqui só chamar e traduzir o jsonb ---

async function prepareEventSort(eventId: string): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc("prepare_event_sort", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

/** Assume a condução e sorteia de uma vez; se o Sorteio falhar, ninguém assume. */
async function startEventSort(eventId: string): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc("start_event_sort", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

async function swapEventSortGoalkeepers(
  eventId: string,
  version: number,
  goalkeeperA: string,
  goalkeeperB: string
): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc(
    "swap_event_sort_goalkeepers",
    {
      p_event_id: eventId,
      p_version: version,
      p_goalkeeper_a: goalkeeperA,
      p_goalkeeper_b: goalkeeperB,
    }
  );
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

async function swapEventSortPlayers(
  eventId: string,
  version: number,
  personA: string,
  personB: string
): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc(
    "swap_event_sort_players",
    {
      p_event_id: eventId,
      p_version: version,
      p_person_a: personA,
      p_person_b: personB,
    }
  );
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

/** O Time de cada um é o que a tela mostrou: se mudou, o banco recusa. */
async function swapEventSortPlayersConfirmed(input: {
  eventId: string;
  personA: string;
  teamA: string;
  personB: string;
  teamB: string;
}): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc(
    "swap_event_sort_players_confirmed",
    {
      p_event_id: input.eventId,
      p_person_a: input.personA,
      p_team_a: input.teamA,
      p_person_b: input.personB,
      p_team_b: input.teamB,
    }
  );
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

/** Sem o lugar de cada um: o mesmo pedido duas vezes desfaz a troca. */
async function swapEventSortGoalkeepersConfirmed(input: {
  eventId: string;
  goalkeeperA: string;
  goalkeeperB: string;
}): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc(
    "swap_event_sort_goalkeepers_confirmed",
    {
      p_event_id: input.eventId,
      p_goalkeeper_a: input.goalkeeperA,
      p_goalkeeper_b: input.goalkeeperB,
    }
  );
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

/** Grava as posições de hoje e sorteia uma vez, com a mesma gente em cada lado. */
async function applyEventTodayPositions(
  eventId: string,
  version: number,
  choices: TTodayChoiceInput[]
): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc(
    "apply_event_today_positions",
    {
      p_event_id: eventId,
      p_version: version,
      p_choices: choices.map(({ personId, position, detail }) => ({
        person_id: personId,
        position,
        detail,
      })),
    }
  );
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

/** Apaga a posição de hoje; só sorteia se o rascunho ainda vale e a pessoa está nele. */
async function clearEventTodayPosition(
  eventId: string,
  personId: string
): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc(
    "clear_event_today_position",
    { p_event_id: eventId, p_person_id: personId }
  );
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

async function confirmEventSort(
  eventId: string,
  version: number
): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc("confirm_event_sort", {
    p_event_id: eventId,
    p_version: version,
  });
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

async function getEventSortProposal(eventId: string): Promise<TSortProposal> {
  const { data, error, status } = await supabase.rpc(
    "get_event_sort_proposal",
    { p_event_id: eventId }
  );
  if (error) throw toCodedError(error, status);
  return parseSortProposal(data, toPhotoUrl);
}

async function getEventSort(eventId: string): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc("get_event_sort", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

// os parâmetros opcionais ficam de fora quando não se aplicam; o banco assume null
function sortTargetArgs(target: TAttendanceTarget): {
  p_profile_id?: string;
  p_guest_id?: string;
} {
  return target.kind === "member"
    ? { p_profile_id: target.profileId }
    : { p_guest_id: target.guestId };
}

async function leaveEventSort(
  eventId: string,
  target: TAttendanceTarget
): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc("leave_event_sort", {
    p_event_id: eventId,
    ...sortTargetArgs(target),
  });
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

async function returnEventSortPlayer(
  eventId: string,
  target: TAttendanceTarget
): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc(
    "return_event_sort_player",
    { p_event_id: eventId, ...sortTargetArgs(target) }
  );
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

async function drawEventBolinhas(input: {
  eventId: string;
  giverTeamId: string;
  receiverTeamId: string;
  // null: o saco sorteia
  chosen: string[] | null;
}): Promise<TDrawnBolinhas> {
  const { data, error, status } = await supabase.rpc("draw_event_bolinhas", {
    p_event_id: input.eventId,
    p_giver_team_id: input.giverTeamId,
    p_receiver_team_id: input.receiverTeamId,
    ...(input.chosen ? { p_chosen: input.chosen } : {}),
  });
  if (error) throw toCodedError(error, status);
  return parseDrawnBolinhas(data, toPhotoUrl);
}

async function includeEventSortMember(
  eventId: string,
  profileId: string
): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc(
    "include_event_sort_member",
    { p_event_id: eventId, p_profile_id: profileId }
  );
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

async function getEventMatch(eventId: string): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("get_event_match", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function getEventResenha(eventId: string): Promise<TResenha> {
  const { data, error, status } = await supabase.rpc("get_event_resenha", {
    p_event_id: eventId,
  });
  if (error) throw toCodedError(error, status);
  return parseEventResenha(data, toPhotoUrl);
}

async function getRachaCards(rachaId: string): Promise<TMemberCard[]> {
  const { data, error, status } = await supabase.rpc("get_racha_cards", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);
  return parseRachaCards(data);
}

async function getMyProfileCard(): Promise<TMyProfileCard | null> {
  const { data, error, status } = await supabase.rpc("get_my_profile_card");
  if (error) throw toCodedError(error, status);
  return parseMyProfileCard(data);
}

async function getRachaLastResenha(
  rachaId: string
): Promise<TResenhaSummary | null> {
  const { data, error, status } = await supabase.rpc("get_racha_last_resenha", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);
  return parseRachaLastResenha(data, toPhotoUrl);
}

async function getSeasonRanking(rachaId: string) {
  const { data, error, status } = await supabase.rpc("get_season_ranking", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);
  return parseSeasonRanking(data, toPhotoUrl);
}

async function getSeasonEvents(rachaId: string) {
  const { data, error, status } = await supabase.rpc("get_season_events", {
    p_racha_id: rachaId,
  });
  if (error) throw toCodedError(error, status);
  return parseSeasonEvents(data);
}

async function startEventMatch(
  eventId: string,
  homeGoalkeeperId?: string | null,
  awayGoalkeeperId?: string | null
): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("start_event_match", {
    p_event_id: eventId,
    ...(homeGoalkeeperId ? { p_home_goalkeeper: homeGoalkeeperId } : {}),
    ...(awayGoalkeeperId ? { p_away_goalkeeper: awayGoalkeeperId } : {}),
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

/** `expected` é a ordem que a tela mostrou: se a fila mudou, o banco recusa. */
async function setEventQueueOrder(input: {
  eventId: string;
  expected: string[];
  order: string[];
}): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("set_event_queue_order", {
    p_event_id: input.eventId,
    p_expected: input.expected,
    p_order: input.order,
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function pauseEventMatch(matchId: string): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("pause_event_match", {
    p_match_id: matchId,
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function resumeEventMatch(matchId: string): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("resume_event_match", {
    p_match_id: matchId,
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function addEventMatchGoal(
  matchId: string,
  teamId: string,
  input: {
    scorerId?: string | null;
    assistId?: string | null;
    ownGoal?: boolean;
  } = {}
): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("add_event_match_goal", {
    p_match_id: matchId,
    p_request_key: goalRequestKey(),
    p_team_id: teamId,
    ...(input.scorerId ? { p_scorer: input.scorerId } : {}),
    ...(input.assistId ? { p_assist: input.assistId } : {}),
    ...(input.ownGoal ? { p_own_goal: true } : {}),
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function updateEventMatchGoal(
  goalId: string,
  scorerId: string,
  assistId?: string | null
): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc(
    "update_event_match_goal",
    {
      p_goal_id: goalId,
      p_scorer: scorerId,
      ...(assistId ? { p_assist: assistId } : {}),
    }
  );
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function addEventMatchCard(
  matchId: string,
  person: { profileId: string | null; guestId: string | null },
  color: "yellow" | "red"
): Promise<TEventMatch> {
  // O tipo gerado marca os dois ids como string obrigatória: a RPC não tem default null.
  const args = {
    p_match_id: matchId,
    p_profile_id: person.profileId,
    p_guest_id: person.guestId,
    p_color: color,
  } as Database["public"]["Functions"]["add_event_match_card"]["Args"];
  const { data, error, status } = await supabase.rpc(
    "add_event_match_card",
    args
  );
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function deleteEventMatchCard(cardId: string): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc(
    "delete_event_match_card",
    { p_card_id: cardId }
  );
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function deleteEventMatchGoal(goalId: string): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc(
    "delete_event_match_goal",
    {
      p_goal_id: goalId,
    }
  );
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function swapEventMatchGoalkeeper(
  matchId: string,
  teamId: string,
  goalkeeperId: string
): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc(
    "swap_event_match_goalkeeper",
    {
      p_match_id: matchId,
      p_team_id: teamId,
      p_goalkeeper: goalkeeperId,
    }
  );
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function previewFinishEventMatch(
  matchId: string,
  penaltyWinnerId?: string | null
): Promise<TMatchFinishPreview> {
  const { data, error, status } = await supabase.rpc(
    "preview_finish_event_match",
    {
      p_match_id: matchId,
      ...(penaltyWinnerId ? { p_penalty_winner: penaltyWinnerId } : {}),
    }
  );
  if (error) throw toCodedError(error, status);
  return parseMatchFinishPreview(data);
}

async function finishEventMatch(
  matchId: string,
  penaltyWinnerId?: string | null
): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("finish_event_match", {
    p_match_id: matchId,
    ...(penaltyWinnerId ? { p_penalty_winner: penaltyWinnerId } : {}),
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function discardEventMatch(matchId: string): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("discard_event_match", {
    p_match_id: matchId,
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

async function reinforceEventMatch(input: {
  matchId: string;
  profileId?: string | null;
  guestId?: string | null;
  donorTeamId?: string | null;
  enteringProfileId?: string | null;
  enteringGuestId?: string | null;
}): Promise<TEventMatch> {
  const { data, error, status } = await supabase.rpc("reinforce_event_match", {
    p_match_id: input.matchId,
    ...(input.profileId ? { p_profile_id: input.profileId } : {}),
    ...(input.guestId ? { p_guest_id: input.guestId } : {}),
    ...(input.donorTeamId ? { p_donor_team_id: input.donorTeamId } : {}),
    ...(input.enteringProfileId
      ? { p_entering_profile_id: input.enteringProfileId }
      : {}),
    ...(input.enteringGuestId
      ? { p_entering_guest_id: input.enteringGuestId }
      : {}),
  });
  if (error) throw toCodedError(error, status);
  return parseMatchJson(data);
}

export type TEventMatchLive = {
  isConductorPresent: () => boolean;
  track: () => Promise<void>;
  untrack: () => Promise<void>;
  unsubscribe: () => void;
};

type TEventMatchHandlers = {
  onMatchChanged: (seq: number) => void;
  onSubscribed: () => void;
  onPresenceSync: () => void;
};

// supabase.channel() devolve o mesmo canal para o mesmo tópico (realtime-js 2.117.1,
// RealtimeClient.channel): Times e Partida montadas juntas dividem um canal só, e ele
// só pode sair quando a última tela soltar.
const eventChannels = new Map<
  string,
  {
    channel: ReturnType<typeof supabase.channel>;
    subscribers: Set<TEventMatchHandlers>;
    isSubscribed: boolean;
  }
>();

/** Canal privado event:<id>. setAuth + private:true: tipos realtime-js 2.117.1. */
async function subscribeEventMatch(
  eventId: string,
  handlers: TEventMatchHandlers
): Promise<TEventMatchLive> {
  await supabase.realtime.setAuth();
  const topic = "event:" + eventId;
  let entry = eventChannels.get(topic);
  if (!entry) {
    const channel = supabase.channel(topic, {
      config: { private: true, presence: { enabled: true } },
    });
    const created = {
      channel,
      subscribers: new Set<TEventMatchHandlers>(),
      isSubscribed: false,
    };
    channel.on(
      "broadcast",
      { event: "match_changed" },
      (message: { payload?: { seq?: unknown } }) => {
        const seq = Number(message.payload?.seq);
        if (!Number.isFinite(seq)) return;
        created.subscribers.forEach((s) => s.onMatchChanged(seq));
      }
    );
    channel.on("presence", { event: "sync" }, () => {
      created.subscribers.forEach((s) => s.onPresenceSync());
    });
    channel.subscribe((status) => {
      created.isSubscribed = status === "SUBSCRIBED";
      if (created.isSubscribed) {
        created.subscribers.forEach((s) => s.onSubscribed());
      }
    });
    eventChannels.set(topic, created);
    entry = created;
  }
  const shared = entry;
  shared.subscribers.add(handlers);
  if (shared.isSubscribed) handlers.onSubscribed();

  return {
    isConductorPresent: () =>
      Object.keys(shared.channel.presenceState()).length > 0,
    track: async () => {
      await shared.channel.track({});
    },
    untrack: async () => {
      await shared.channel.untrack();
    },
    unsubscribe: () => {
      shared.subscribers.delete(handlers);
      if (shared.subscribers.size > 0) return;
      eventChannels.delete(topic);
      void supabase.removeChannel(shared.channel);
    },
  };
}

async function includeEventSortGuest(
  eventId: string,
  input: TGuestInput
): Promise<TPublishedSort> {
  const { data, error, status } = await supabase.rpc(
    "include_event_sort_guest",
    {
      p_event_id: eventId,
      p_display_name: input.displayName,
      p_plays_as: input.playsAs,
      // null pro Goleiro; o tipo gerado diz obrigatório
      p_primary_position: input.primaryPosition as NonNullable<
        typeof input.primaryPosition
      >,
      p_secondary_position: input.secondaryPosition as NonNullable<
        typeof input.secondaryPosition
      >,
      p_stars: input.stars as number,
      p_is_super_star: input.isSuperStar,
      ...positionDetailArgs(
        input.primaryPositionDetail,
        input.secondaryPositionDetail
      ),
    }
  );
  if (error) throw toCodedError(error, status);
  return parsePublishedSort(data, toPhotoUrl);
}

export const rachaApi = {
  createRacha,
  listMyRachas,
  getRacha,
  getInvite,
  requestJoin,
  cancelJoinRequest,
  listMyJoinRequests,
  listJoinRequests,
  approveJoinRequest,
  refuseJoinRequest,
  listRachaMembers,
  setMemberPositionDetails,
  updateMember,
  expelMember,
  transferOwnership,
  leaveRacha,
  listRachaNotices,
  dismissRachaNotice,
  updateRacha,
  updateRachaLogistics,
  deleteRacha,
  listOpenEvents,
  listMyRachaEvents,
  createEvent,
  updateEvent,
  getRachaPixKey,
  getPayment,
  uploadReceipt,
  startReceipt,
  getReceipt,
  getReceiptImageUrl,
  decideReceipt,
  setRachaReminderHours,
  nudgeEventPresence,
  getPresenceNudge,
  setRachaPixKey,
  setEventPixKey,
  cancelEvent,
  assumeEventConduction,
  finishEvent,
  listEventAttendance,
  confirmAttendance,
  cancelAttendance,
  setAttendanceForMember,
  setAttendanceAttended,
  setAttendancePaid,
  addGuest,
  removeGuest,
  setMonthlyPass,
  prepareEventSort,
  startEventSort,
  swapEventSortGoalkeepers,
  swapEventSortPlayers,
  swapEventSortPlayersConfirmed,
  swapEventSortGoalkeepersConfirmed,
  applyEventTodayPositions,
  clearEventTodayPosition,
  confirmEventSort,
  getEventSortProposal,
  getEventSort,
  leaveEventSort,
  returnEventSortPlayer,
  drawEventBolinhas,
  includeEventSortMember,
  includeEventSortGuest,
  getEventMatch,
  getEventResenha,
  getRachaCards,
  getMyProfileCard,
  getRachaLastResenha,
  getSeasonRanking,
  getSeasonEvents,
  startEventMatch,
  setEventQueueOrder,
  pauseEventMatch,
  resumeEventMatch,
  addEventMatchGoal,
  updateEventMatchGoal,
  addEventMatchCard,
  deleteEventMatchCard,
  deleteEventMatchGoal,
  swapEventMatchGoalkeeper,
  previewFinishEventMatch,
  finishEventMatch,
  discardEventMatch,
  reinforceEventMatch,
  subscribeEventMatch,
};
