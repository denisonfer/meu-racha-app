import { dateMaskToISO } from "@meu-racha/domain";
import { expect, test } from "bun:test";
import {
  initialEventDate,
  localPickerDate,
  pickerDateToMask,
} from "./event-date";
import { buildEventSchema } from "./event-schema";

const december19 = "2026-12-19";

test("Android: a data local entregue após a seleção do Material 3 mantém o dia ao gravar", () => {
  const initial = localPickerDate("2026-12-18");
  expect(initial.getDate()).toBe(18);
  // O wrapper traduz a meia-noite UTC do Material 3 para o dia local.
  const selected = new Date(initial);
  const utcDay = new Date("2026-12-19T00:00:00Z");
  selected.setFullYear(
    utcDay.getUTCFullYear(),
    utcDay.getUTCMonth(),
    utcDay.getUTCDate()
  );
  expect(pickerDateToMask(selected)).toBe("19/12/2026");
  expect(dateMaskToISO(pickerDateToMask(selected))).toBe(december19);
});

test("iOS: a data local do SwiftUI mantém o dia ao gravar ou reabrir a edição", () => {
  const selected = new Date(2026, 11, 19, 1);
  const mask = pickerDateToMask(selected);
  expect(mask).toBe("19/12/2026");
  expect(dateMaskToISO(mask)).toBe(december19);
  expect(pickerDateToMask(localPickerDate(december19))).toBe(mask);
});

test("Novo Evento usa o dia civil de Brasília no limite da meia-noite", () => {
  expect(initialEventDate(23, 59, "2026-12-19T00:00:00")).toBe("19/12/2026");
  expect(initialEventDate(23, 59, "2026-12-20T00:00:00")).toBe("20/12/2026");
});

test("Novo Evento abre em hoje enquanto o horário padrão não passou", () => {
  expect(initialEventDate(20, 30, "2026-12-19T20:29:59")).toBe("19/12/2026");
});

test.each([
  ["no minuto exato", "2026-12-19T20:30:00", "20/12/2026"],
  ["depois do horário", "2026-12-19T21:00:00", "20/12/2026"],
  ["na virada de mês", "2026-11-30T21:00:00", "01/12/2026"],
  ["na virada de ano", "2026-12-31T21:00:00", "01/01/2027"],
])("Novo Evento abre em amanhã %s", (_, now, expected) => {
  const startsOn = initialEventDate(20, 30, now);
  expect(startsOn).toBe(expected);
  const parsed = buildEventSchema(5, now).safeParse({
    startsOn,
    kickoffHour: 20,
    kickoffMinute: 30,
    place: "Arena",
    isPaid: false,
    price: null,
    spotLimit: null,
    payerTarget: null,
  });
  expect(parsed.success).toBe(true);
});
