// A lista de Presença vira uma sequência plana para a FlatList. Antes cada bloco
// era filho de um View com gap 12 e margens próprias; a FlatList não tem gap nem
// colapso de margem, então o espaço de cada item vem somado em `spaceBefore`.
const GAP = 12;
const GROUP_BOTTOM = 8;
const COL_HEAD_BOTTOM = 4;
const SECTION_HEAD_TOP = 18;
const SECTION_HEAD_BOTTOM = 10;
const NOTE_TOP = 4;
const NOTE_BOTTOM = 8;
const TOGGLE_TOP = 16;
const TOGGLE_BOTTOM = 8;
// distância entre o título do grupo e o cartão, o antigo gap 2 do grupo
const TITLE_TO_CARD = 2;

type TGroup<TRow> = {
  key: string;
  label: string;
  isPending: boolean;
  // “sobra 1” ou “falta 1”
  note: string | null;
  rows: TRow[];
};

export type TAttendanceListItem<TRow extends { key: string }> =
  | { type: "colHead"; key: string; spaceBefore: number }
  | {
      type: "groupTitle";
      key: string;
      spaceBefore: number;
      text: string;
      note: string | null;
      isPending: boolean;
    }
  | {
      type: "row";
      key: string;
      spaceBefore: number;
      row: TRow;
      isFirst: boolean;
      isLast: boolean;
    }
  | { type: "sectionHead"; key: string; spaceBefore: number; text: string }
  | { type: "note"; key: string; spaceBefore: number }
  | {
      type: "cancelledToggle";
      key: string;
      spaceBefore: number;
      text: string;
      isOpen: boolean;
    };

export type TAttendanceSections<TRow extends { key: string }> = {
  isAdmin: boolean;
  confirmedGroups: TGroup<TRow>[];
  showConfirmedGroupTitles: boolean;
  waitlistedRows: TRow[];
  waitlistedTitle: string;
  leftGroups: TGroup<TRow>[];
  leftTitle: string;
  showLeftGroupTitles: boolean;
  cancelledCount: number;
  cancelledGroups: TGroup<TRow>[];
  showCancelledGroupTitles: boolean;
  isCancelledOpen: boolean;
};

// `tail` é a margem de baixo do último item, que o rodapé da lista repõe
export function buildAttendanceListItems<TRow extends { key: string }>(
  s: TAttendanceSections<TRow>
): { items: TAttendanceListItem<TRow>[]; tail: number } {
  const items: TAttendanceListItem<TRow>[] = [];
  // margem de baixo do item anterior, que o próximo soma ao seu espaço
  let prevBottom = 0;

  const pushRows = (
    prefix: string,
    rows: TRow[],
    firstSpace: number,
    lastBottom: number
  ) => {
    rows.forEach((row, index) => {
      items.push({
        type: "row",
        key: `${prefix}:${row.key}`,
        spaceBefore: index === 0 ? firstSpace : 0,
        row,
        isFirst: index === 0,
        isLast: index === rows.length - 1,
      });
    });
    prevBottom = lastBottom;
  };

  const pushGroups = (
    prefix: string,
    groups: TGroup<TRow>[],
    showTitles: boolean
  ) => {
    for (const group of groups) {
      const groupKey = `${prefix}:${group.key}`;
      const top = GAP + prevBottom;
      if (showTitles) {
        items.push({
          type: "groupTitle",
          key: `title:${groupKey}`,
          spaceBefore: top,
          text: `${group.label} · ${group.rows.length}`,
          note: group.note,
          isPending: group.isPending,
        });
      }
      pushRows(
        groupKey,
        group.rows,
        showTitles ? TITLE_TO_CARD : top,
        GROUP_BOTTOM
      );
    }
  };

  const pushSectionHead = (key: string, text: string) => {
    items.push({
      type: "sectionHead",
      key,
      spaceBefore: GAP + prevBottom + SECTION_HEAD_TOP,
      text,
    });
    prevBottom = SECTION_HEAD_BOTTOM;
  };

  if (s.confirmedGroups.length > 0) {
    if (s.isAdmin) {
      items.push({ type: "colHead", key: "colHead", spaceBefore: GAP });
      prevBottom = COL_HEAD_BOTTOM;
    }
    pushGroups("confirmed", s.confirmedGroups, s.showConfirmedGroupTitles);
  }

  if (s.waitlistedRows.length > 0) {
    pushSectionHead("head:waitlisted", s.waitlistedTitle);
    pushRows("waitlisted", s.waitlistedRows, GAP + prevBottom, 0);
    if (s.isAdmin) {
      items.push({
        type: "note",
        key: "note:queue",
        spaceBefore: GAP + NOTE_TOP,
      });
      prevBottom = NOTE_BOTTOM;
    }
  }

  if (s.leftGroups.length > 0) {
    pushSectionHead("head:left", s.leftTitle);
    pushGroups("left", s.leftGroups, s.showLeftGroupTitles);
  }

  if (s.cancelledCount > 0) {
    items.push({
      type: "cancelledToggle",
      key: "cancelledToggle",
      spaceBefore: GAP + prevBottom + TOGGLE_TOP,
      text: `Cancelados · ${s.cancelledCount} ${s.isCancelledOpen ? "↑" : "↓"}`,
      isOpen: s.isCancelledOpen,
    });
    prevBottom = TOGGLE_BOTTOM;
    if (s.isCancelledOpen) {
      pushGroups("cancelled", s.cancelledGroups, s.showCancelledGroupTitles);
    }
  }

  return { items, tail: prevBottom };
}
