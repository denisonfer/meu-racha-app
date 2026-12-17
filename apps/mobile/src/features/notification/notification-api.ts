import {
  NOTIFICATION_KINDS,
  NOTIFICATION_PAYLOAD_INVALID,
  NOTIFICATION_TARGETS,
  parseNotifications,
  type TNotification,
} from "@meu-racha/domain";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import { supabase } from "@/lib/supabase";

// status 0 = o pedido nem chegou ao servidor; o resto vira o código do banco
function toCodedError(error: PostgrestError, status: number): Error {
  if (status === 0) return new Error("network_error");
  return new Error(error.code || error.message);
}

async function getNotifications(): Promise<TNotification[]> {
  const { data, error, status } = await supabase.rpc("get_notifications");
  if (error) throw toCodedError(error, status);
  return parseNotifications(data);
}

async function getUnseenNotificationsCount(): Promise<number> {
  const { data, error, status } = await supabase.rpc(
    "get_unseen_notifications_count"
  );
  if (error) throw toCodedError(error, status);
  return data ?? 0;
}

async function markNotificationsSeen(): Promise<void> {
  const { error, status } = await supabase.rpc("mark_notifications_seen");
  if (error) throw toCodedError(error, status);
}

async function registerPushToken(
  token: string,
  platform: "ios" | "android"
): Promise<void> {
  const { error, status } = await supabase.rpc("register_push_token", {
    p_token: token,
    p_platform: platform,
  });
  if (error) throw toCodedError(error, status);
}

async function unregisterPushToken(token: string): Promise<void> {
  const { error, status } = await supabase.rpc("unregister_push_token", {
    p_token: token,
  });
  if (error) throw toCodedError(error, status);
}

// a policy do Perfil só deixa ler a própria linha
async function getPushEnabled(): Promise<boolean> {
  const { data, error, status } = await supabase
    .from("profile")
    .select("push_enabled")
    .single();
  if (error) throw toCodedError(error, status);
  return data.push_enabled;
}

export async function setPushEnabled(enabled: boolean): Promise<void> {
  const { error, status } = await supabase.rpc("set_push_enabled", {
    p_enabled: enabled,
  });
  if (error) throw toCodedError(error, status);
}

const openedNotificationSchema = z.object({
  kind: z.string(),
  racha_id: z.string(),
  event_id: z.string().nullable(),
  // só o receipt_queued traz; o banco omite a chave nos outros
  receipt_id: z.string().nullable().optional(),
  target: z.string(),
});

export type TOpenedNotification =
  | {
      kind: TNotification["kind"];
      target: TNotification["target"];
      rachaId: string;
      eventId: string | null;
      receiptId: string | null;
    }
  | { kind: "unknown" };

const isOneOf = <T extends string>(
  values: readonly T[],
  value: string
): value is T => (values as readonly string[]).includes(value);

// kind ou target de um servidor mais novo: o toque abre a aba Avisos em vez de falhar
export function toOpenedNotification(data: unknown): TOpenedNotification {
  const parsed = openedNotificationSchema.safeParse(data);
  if (!parsed.success) throw new Error(NOTIFICATION_PAYLOAD_INVALID);
  const { kind, target, racha_id, event_id, receipt_id } = parsed.data;
  if (
    !isOneOf(NOTIFICATION_KINDS, kind) ||
    !isOneOf(NOTIFICATION_TARGETS, target)
  )
    return { kind: "unknown" };
  return {
    kind,
    target,
    rachaId: racha_id,
    eventId: event_id,
    receiptId: receipt_id ?? null,
  };
}

// marca só este Aviso como visto e devolve o destino calculado agora
async function openNotification(id: string): Promise<TOpenedNotification> {
  const { data, error, status } = await supabase.rpc("open_notification", {
    p_id: id,
  });
  if (error) throw toCodedError(error, status);
  return toOpenedNotification(data);
}

export const notificationApi = {
  getNotifications,
  getUnseenNotificationsCount,
  markNotificationsSeen,
  registerPushToken,
  unregisterPushToken,
  getPushEnabled,
  setPushEnabled,
  openNotification,
};
