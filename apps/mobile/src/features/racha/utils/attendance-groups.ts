import {
  groupMembersByPosition,
  LAYER_GROUPS,
  TPlaysAs,
  TPositionGaps,
  TPosition,
  TPositionLayer,
  ZONE_GROUPS,
} from "@meu-racha/domain";
import {
  SORT_LINE_WITHOUT_POSITION,
  todayMissingNote,
  todaySurplusNote,
} from "./racha-messages";

// publicado o Sorteio, quem é de Linha sem Posição não está pendente: é "Linha"
const LINE_GROUP = {
  key: "PENDING" as const,
  label: SORT_LINE_WITHOUT_POSITION,
};

const PUBLISHED_LAYER_GROUPS = LAYER_GROUPS.map((group) =>
  group.key === "PENDING" ? LINE_GROUP : group
);

const PUBLISHED_ZONE_GROUPS = [...ZONE_GROUPS, LINE_GROUP];

type TAttendanceGrouped = {
  displayName: string;
  playsAs: TPlaysAs;
  primaryPosition: TPosition | null;
  primaryLayer: TPositionLayer | null;
  // onde a pessoa joga só neste Evento
  today?: { position: TPosition; layer: TPositionLayer } | null;
};

type TAttendanceGrouping = {
  isLayered: boolean;
  sortConfirmed: boolean;
  // só para o Condutor com rascunho válido
  gaps?: TPositionGaps | null;
};

const gapNote = (key: string, gaps: TPositionGaps | null) => {
  const surplus = gaps?.surplus.find((item) => item.layer === key);
  if (surplus) return todaySurplusNote(surplus.count);
  const missing = gaps?.missing.find((item) => item.layer === key);
  return missing ? todayMissingNote(missing.count) : null;
};

/** Grupos da Presença: camadas em Evento 8+, zonas em 3–7, antes e depois do Sorteio. */
export function groupAttendance<T extends TAttendanceGrouped>(
  people: T[],
  { isLayered, sortConfirmed, gaps = null }: TAttendanceGrouping
): { key: string; label: string; members: T[]; note: string | null }[] {
  const defs: readonly { key: string; label: string }[] = isLayered
    ? sortConfirmed
      ? PUBLISHED_LAYER_GROUPS
      : LAYER_GROUPS
    : sortConfirmed
      ? PUBLISHED_ZONE_GROUPS
      : ZONE_GROUPS;
  const withoutPosition = isLayered || sortConfirmed ? "PENDING" : "ANY";
  const keyOf = (person: T): string => {
    if (person.playsAs === "GOALKEEPER") return "GOALKEEPER";
    const position = isLayered
      ? (person.today?.layer ?? person.primaryLayer)
      : (person.today?.position ?? person.primaryPosition);
    return position ?? withoutPosition;
  };
  const groups = groupMembersByPosition(people, defs, keyOf);
  // a posição que falta aparece mesmo sem ninguém nela
  return defs.flatMap(({ key, label }) => {
    const note = gapNote(key, gaps);
    const members = groups.find((group) => group.key === key)?.members ?? [];
    return members.length > 0 || note ? [{ key, label, members, note }] : [];
  });
}
