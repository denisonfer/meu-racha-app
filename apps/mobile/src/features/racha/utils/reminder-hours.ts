import type { TReminderHours } from "../racha-types";

// o banco só aceita estes quatro arrays (check invalid_reminder_hours)
const HOURS: Record<TReminderHours, number[]> = {
  "12": [12],
  "24": [24],
  "48": [48],
  all: [12, 24, 48],
};

export function reminderHoursToDb(value: TReminderHours): number[] {
  return [...HOURS[value]];
}

export function reminderHoursFromDb(hours: number[]): TReminderHours {
  const found = (Object.keys(HOURS) as TReminderHours[]).find(
    (key) =>
      HOURS[key].length === hours.length &&
      HOURS[key].every((hour, i) => hour === hours[i])
  );
  if (!found) throw new Error("invalid_reminder_hours");
  return found;
}
