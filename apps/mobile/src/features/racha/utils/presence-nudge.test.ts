import { describe, expect, test } from "bun:test";
import { ACTION_FAILED } from "./racha-messages";
import { nudgeSheetExit, showsPresenceNudge } from "./presence-nudge";

const event = (status: "upcoming" | "active" = "upcoming") => ({
  status,
  startsOn: "2026-12-05",
  startsAt: "20:00:00",
});
const BEFORE = "2026-12-05T19:59:59";

describe("showsPresenceNudge", () => {
  test("Dono e Admin veem com o Evento upcoming antes do início", () => {
    expect(showsPresenceNudge("OWNER", event(), BEFORE)).toBe(true);
    expect(showsPresenceNudge("ADMIN", event(), BEFORE)).toBe(true);
  });

  test("Jogador não vê", () => {
    expect(showsPresenceNudge("MEMBER", event(), BEFORE)).toBe(false);
  });

  test("Evento active não mostra", () => {
    expect(showsPresenceNudge("OWNER", event("active"), BEFORE)).toBe(false);
  });

  test("some no horário de início e depois", () => {
    expect(showsPresenceNudge("OWNER", event(), "2026-12-05T20:00:00")).toBe(
      false
    );
    expect(showsPresenceNudge("OWNER", event(), "2026-12-06T08:00:00")).toBe(
      false
    );
  });

  test("sem Evento ou sem Cargo não mostra", () => {
    expect(showsPresenceNudge("OWNER", undefined, BEFORE)).toBe(false);
    expect(showsPresenceNudge(undefined, event(), BEFORE)).toBe(false);
  });
});

describe("nudgeSheetExit", () => {
  const ok = { isError: false, data: { pending: 2, left: 1 } };
  const base = { isForbidden: false, isSending: false, query: ok };

  test("com pendentes e cota fica aberta", () => {
    expect(nudgeSheetExit(base)).toEqual({ close: false, toast: null });
  });

  test("sem permissão fecha sem toast", () => {
    expect(nudgeSheetExit({ ...base, isForbidden: true })).toEqual({
      close: true,
      toast: null,
    });
  });

  test("sem pendentes ou sem cota fecha sem toast", () => {
    for (const data of [
      { pending: 0, left: 1 },
      { pending: 2, left: 0 },
    ]) {
      expect(
        nudgeSheetExit({ ...base, query: { isError: false, data } })
      ).toEqual({ close: true, toast: null });
    }
  });

  test("enviando nunca fecha por aqui, nem com a cota zerada pelo refetch", () => {
    expect(
      nudgeSheetExit({
        ...base,
        isSending: true,
        query: { isError: false, data: { pending: 0, left: 0 } },
      })
    ).toEqual({ close: false, toast: null });
  });

  test("falha da leitura fecha com o toast de erro", () => {
    expect(nudgeSheetExit({ ...base, query: { isError: true } }).toast).toBe(
      ACTION_FAILED
    );
  });
});
