import { describe, expect, test } from "bun:test";
import type { TAttendanceList, TAttendancePerson } from "../racha-types";
import { withAttended, withPaid } from "./attendance-optimistic";

const person = (over: Partial<TAttendancePerson>): TAttendancePerson =>
  ({
    kind: "member",
    profileId: null,
    guestId: null,
    didAttend: false,
    arrivedAt: null,
    isPaidEffective: false,
    ...over,
  }) as TAttendancePerson;

const list: TAttendanceList = {
  eventStatus: "open",
  payerTarget: 10,
  presentPayerCount: 3,
  myCreditBalance: 0,
  sortConfirmed: false,
  people: [
    person({ kind: "member", profileId: "x" }),
    person({ kind: "guest", guestId: "x" }),
    person({ kind: "member", profileId: "y", didAttend: true }),
  ],
} as TAttendanceList;

describe("attendance-optimistic", () => {
  test("marca e desmarca Membro", () => {
    const on = withAttended(list, { kind: "member", profileId: "x" }, true);
    expect(on.people[0].didAttend).toBe(true);
    const off = withAttended(on, { kind: "member", profileId: "x" }, false);
    expect(off.people[0].didAttend).toBe(false);
  });

  test("marca e desmarca Avulso", () => {
    const on = withPaid(list, { kind: "guest", guestId: "x" }, true);
    expect(on.people[1].isPaidEffective).toBe(true);
    const off = withPaid(on, { kind: "guest", guestId: "x" }, false);
    expect(off.people[1].isPaidEffective).toBe(false);
  });

  test("não altera outra pessoa, nem a de mesmo id em outro kind", () => {
    const next = withPaid(list, { kind: "member", profileId: "x" }, true);
    expect(next.people[1].isPaidEffective).toBe(false);
    expect(next.people[2]).toBe(list.people[2]);
  });

  test("não muda contadores nem muta a lista", () => {
    const next = withAttended(list, { kind: "member", profileId: "x" }, true);
    expect(next.presentPayerCount).toBe(3);
    expect(list.people[0].didAttend).toBe(false);
  });

  test("pessoa ausente: lista igual", () => {
    const next = withPaid(list, { kind: "member", profileId: "zz" }, true);
    expect(next.people).toEqual(list.people);
  });
});
