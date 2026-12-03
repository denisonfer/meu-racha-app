import { describe, expect, test } from "bun:test";
import { reminderHoursFromDb, reminderHoursToDb } from "./reminder-hours";

const PAIRS = [
  ["12", [12]],
  ["24", [24]],
  ["48", [48]],
  ["all", [12, 24, 48]],
] as const;

describe("reminder-hours", () => {
  test.each(PAIRS)("%s <-> array do banco", (value, hours) => {
    expect(reminderHoursToDb(value)).toEqual([...hours]);
    expect(reminderHoursFromDb([...hours])).toBe(value);
  });

  test("array fora dos quatro valores lança", () => {
    expect(() => reminderHoursFromDb([])).toThrow();
    expect(() => reminderHoursFromDb([6])).toThrow();
    expect(() => reminderHoursFromDb([12, 24])).toThrow();
    expect(() => reminderHoursFromDb([48, 24, 12])).toThrow();
  });
});
