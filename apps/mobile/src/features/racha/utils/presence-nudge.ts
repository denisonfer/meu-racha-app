import { isEventStartNotFuture } from "@meu-racha/domain";
import type { TEventStatus, TMemberRole } from "../racha-types";
import { ACTION_FAILED } from "./racha-messages";

/** O cartão Cobrar presença: Dono ou Admin, Evento upcoming, antes do início. */
export function showsPresenceNudge(
  role: TMemberRole | null | undefined,
  event:
    { status: TEventStatus; startsOn: string; startsAt: string } | undefined,
  nowCivil: string
): boolean {
  if (role !== "OWNER" && role !== "ADMIN") return false;
  if (!event || event.status !== "upcoming") return false;
  return !isEventStartNotFuture(
    event.startsOn,
    Number(event.startsAt.slice(0, 2)),
    Number(event.startsAt.slice(3, 5)),
    nowCivil
  );
}

/** Quando a folha de confirmação fecha sozinha e com qual toast (null = sem toast). */
export function nudgeSheetExit(input: {
  isForbidden: boolean;
  isSending: boolean;
  query: { isError: boolean; data?: { pending: number; left: number } };
}): { close: boolean; toast: string | null } {
  const { isForbidden, isSending, query } = input;
  if (isForbidden) return { close: true, toast: null };
  if (isSending) return { close: false, toast: null };
  if (query.isError && !query.data)
    return { close: true, toast: ACTION_FAILED };
  // sem ninguém para avisar ou sem cota, o cartão já está travado
  if (query.data && (query.data.pending === 0 || query.data.left === 0)) {
    return { close: true, toast: null };
  }
  return { close: false, toast: null };
}
