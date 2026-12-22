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

export function initialEventDate(nowCivil = brasiliaNow()): string {
  return isoDateToMask(nowCivil.slice(0, 10));
}
