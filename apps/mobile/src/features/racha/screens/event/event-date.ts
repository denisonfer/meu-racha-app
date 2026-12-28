import { isEventStartNotFuture } from "@meu-racha/domain";
import { brasiliaNow } from "../../utils/brasilia-now";
import { isoDateToMask } from "./event-schema";

// Os dois wrappers do Expo usam o dia local. Meio-dia evita transições de fuso à meia-noite.
export function localPickerDate(iso: string): Date {
  const [year = 2000, month = 1, day = 1] = iso.split("-").map(Number);
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(year, month - 1, day);
  return date;
}

export function pickerDateToMask(date: Date): string {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = String(date.getFullYear()).padStart(4, "0");
  return `${day}/${month}/${year}`;
}

// Horário padrão que já passou hoje abre em amanhã, pela mesma regra do schema.
export function initialEventDate(
  hour: number | null,
  minute: number | null,
  nowCivil = brasiliaNow()
): string {
  const today = nowCivil.slice(0, 10);
  if (
    hour === null ||
    minute === null ||
    !isEventStartNotFuture(today, hour, minute, nowCivil)
  ) {
    return isoDateToMask(today);
  }
  // meia-noite UTC: somar o dia não depende do fuso do aparelho
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return isoDateToMask(next.toISOString().slice(0, 10));
}
