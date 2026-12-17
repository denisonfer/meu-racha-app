import { describe, expect, test } from "bun:test";
import type { TAttendancePerson } from "../racha-types";
import { busyKeyOf, isRowBusy } from "./attendance-busy";

const member = (id: string) =>
  ({ kind: "member", profileId: id, guestId: null }) as TAttendancePerson;
const guest = (id: string) =>
  ({ kind: "guest", profileId: null, guestId: id }) as TAttendancePerson;

describe("isRowBusy", () => {
  test("com a chave de A, só A está ocupada", () => {
    const keys = new Set([busyKeyOf("attended", member("A"))]);
    expect(isRowBusy(keys, member("A"))).toBe(true);
    expect(isRowBusy(keys, member("B"))).toBe(false);
  });

  test.each(["attended", "paid", "status"] as const)(
    "a chave %s ocupa a linha de A",
    (kind) => {
      expect(
        isRowBusy(new Set([busyKeyOf(kind, member("A"))]), member("A"))
      ).toBe(true);
    }
  );

  test("sem chaves, ninguém está ocupado", () => {
    expect(isRowBusy(new Set(), member("A"))).toBe(false);
  });

  test("Membro e Avulso com o mesmo id não se confundem", () => {
    const keys = new Set([busyKeyOf("paid", member("X"))]);
    expect(isRowBusy(keys, member("X"))).toBe(true);
    expect(isRowBusy(keys, guest("X"))).toBe(false);
  });
});
