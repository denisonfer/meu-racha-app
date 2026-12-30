import { describe, expect, test } from "bun:test";
import {
  buildAttendanceListItems,
  type TAttendanceSections,
} from "./attendance-list-items";

type TRow = { key: string };
const rows = (...keys: string[]): TRow[] => keys.map((key) => ({ key }));
const group = (key: string, ...keys: string[]) => ({
  key,
  label: key,
  isPending: false,
  note: null,
  rows: rows(...keys),
});

const empty: TAttendanceSections<TRow> = {
  isAdmin: false,
  confirmedGroups: [],
  showConfirmedGroupTitles: false,
  waitlistedRows: [],
  waitlistedTitle: "Lista de espera",
  leftGroups: [],
  leftTitle: "Saíram",
  showLeftGroupTitles: false,
  cancelledCount: 0,
  cancelledGroups: [],
  showCancelledGroupTitles: false,
  isCancelledOpen: false,
};

describe("buildAttendanceListItems", () => {
  test("sem ninguém não há itens", () => {
    expect(buildAttendanceListItems(empty)).toEqual({ items: [], tail: 0 });
  });

  test("Confirmados: primeira linha a 12, demais coladas, cauda 8", () => {
    const { items, tail } = buildAttendanceListItems({
      ...empty,
      confirmedGroups: [group("A", "a1", "a2")],
    });
    expect(items.map((i) => [i.key, i.spaceBefore])).toEqual([
      ["confirmed:A:a1", 12],
      ["confirmed:A:a2", 0],
    ]);
    expect(tail).toBe(8);
  });

  test("título com sobra ou falta aparece mesmo sem linhas", () => {
    const { items } = buildAttendanceListItems({
      ...empty,
      confirmedGroups: [{ ...group("A"), note: "falta 2" }, group("B", "b1")],
      showConfirmedGroupTitles: true,
    });
    expect(items).toMatchObject([
      { type: "groupTitle", text: "A · 0", note: "falta 2" },
      { type: "groupTitle", text: "B · 1", note: null },
      { type: "row" },
    ]);
  });

  test("Admin: colHead, título e grupo seguinte somam as margens", () => {
    const { items } = buildAttendanceListItems({
      ...empty,
      isAdmin: true,
      confirmedGroups: [group("A", "a1"), group("B", "b1")],
      showConfirmedGroupTitles: true,
    });
    expect(items.map((i) => [i.type, i.spaceBefore])).toEqual([
      ["colHead", 12],
      ["groupTitle", 16],
      ["row", 2],
      ["groupTitle", 20],
      ["row", 2],
    ]);
  });

  test("espera, nota do Admin e Saíram encadeiam os espaços", () => {
    const { items } = buildAttendanceListItems({
      ...empty,
      isAdmin: true,
      waitlistedRows: rows("w1", "w2"),
      leftGroups: [group("L", "l1")],
    });
    expect(items.map((i) => [i.type, i.spaceBefore])).toEqual([
      ["sectionHead", 30],
      ["row", 22],
      ["row", 0],
      ["note", 16],
      ["sectionHead", 38],
      ["row", 22],
    ]);
  });

  test("cancelados só listam os grupos com o toggle aberto", () => {
    const base = {
      ...empty,
      cancelledCount: 1,
      cancelledGroups: [group("C", "c1")],
    };
    expect(buildAttendanceListItems(base).items).toHaveLength(1);
    const open = buildAttendanceListItems({ ...base, isCancelledOpen: true });
    expect(open.items.map((i) => [i.type, i.spaceBefore])).toEqual([
      ["cancelledToggle", 28],
      ["row", 20],
    ]);
  });
});
