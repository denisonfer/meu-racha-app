import {
  groupMembersByPosition,
  LAYER_GROUPS,
  layerGroupKey,
  TPlaysAs,
  TPosition,
  TPositionLayer,
  ZONE_GROUPS,
} from "@meu-racha/domain";
import { SORT_LINE_WITHOUT_POSITION } from "./racha-messages";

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
};

/** Grupos da Presença: camadas em Evento 8+, zonas em 3–7, antes e depois do Sorteio. */
export function groupAttendance<T extends TAttendanceGrouped>(
  people: T[],
  { isLayered, sortConfirmed }: { isLayered: boolean; sortConfirmed: boolean }
): { key: string; label: string; members: T[] }[] {
  if (isLayered) {
    return groupMembersByPosition(
      people,
      sortConfirmed ? PUBLISHED_LAYER_GROUPS : LAYER_GROUPS,
      layerGroupKey
    );
  }
  if (!sortConfirmed) return groupMembersByPosition(people);
  return groupMembersByPosition(people, PUBLISHED_ZONE_GROUPS, (person) =>
    person.playsAs === "GOALKEEPER"
      ? "GOALKEEPER"
      : (person.primaryPosition ?? "PENDING")
  );
}
