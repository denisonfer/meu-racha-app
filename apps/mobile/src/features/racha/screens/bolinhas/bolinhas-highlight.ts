import type { TSortMovedPerson } from "@meu-racha/domain";
import type { TSortTeamsProps } from "../../components/sort-teams";
import { sortPersonId } from "../../utils/sort-view";
import { mapCardPlayers } from "../sort/build-sort-views";

/** Quem mudou de Time fica em destaque, com a origem na linha de detalhe. */
export function highlightMoved(
  teams: TSortTeamsProps["teams"],
  // sem toTeamNumber, vale o Time em que a pessoa estiver
  moved: (TSortMovedPerson & { toTeamNumber?: number })[],
  detailOf: (fromTeamNumber: number) => string
): TSortTeamsProps["teams"] {
  const byId = new Map(moved.map((person) => [sortPersonId(person), person]));
  return mapCardPlayers(teams, (person, teamKey) => {
    const found = byId.get(person.key);
    if (
      !found ||
      (found.toTeamNumber !== undefined &&
        teamKey !== `team:${found.toTeamNumber}`)
    ) {
      return person;
    }
    const cameFrom = detailOf(found.fromTeamNumber);
    return {
      ...person,
      isHighlighted: true,
      // a posição só de hoje continua à vista em quem trocou de Time
      detail: person.isToday ? `${person.detail} · ${cameFrom}` : cameFrom,
      accessibilityLabel: `${person.accessibilityLabel}, ${cameFrom}`,
    };
  });
}
