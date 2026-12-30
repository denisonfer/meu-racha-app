import {
  asksPositionDetail,
  groupInOrder,
  LAYER_GROUPS,
  usedLayer,
  type TLayerGroupKey,
  type TMemberCard,
  type TSortGoalkeeperQueueEntry,
  type TSortPerson,
  type TSortPlayer,
  type TSortTeam,
} from "@meu-racha/domain";
import type { TSortPersonListRow } from "../../components/sort-person-list";
import type {
  TSortRowAction,
  TSortTeamCardPerson,
} from "../../components/sort-team-card";
import type { TSortTeamsProps } from "../../components/sort-teams";
import { cardOverall } from "../../utils/member-card";
import { starsLabel } from "../../utils/racha-labels";
import {
  sortGoalkeeperQueuePosition,
  sortMissingToComplete,
  sortTeamTitle,
  TODAY_KEPT,
} from "../../utils/racha-messages";
import {
  missingToComplete,
  sortGoalkeeperEntries,
  sortPersonId,
} from "../../utils/sort-view";
import { playerPositionText } from "../../utils/today-position";
import { isSwapDimmed, type TSwapPick } from "../../utils/swap-view";

/** Quem pode agir sobre aquela pessoa; null quando o espectador não tem ação. */
export type TSortLeaveActionFor = (
  person: TSortPerson
) => TSortRowAction | null;

type TPlayerViewContext = {
  outfieldPerTeam: number | null;
  leaveActionFor: TSortLeaveActionFor;
  cards: ReadonlyMap<string, TMemberCard> | undefined;
  // quem o Condutor manteve na principal
  keptIds: ReadonlySet<string>;
};

const playerView = (
  player: TSortPlayer,
  { outfieldPerTeam, leaveActionFor, cards, keptIds }: TPlayerViewContext
): TSortTeamCardPerson => {
  const isKept = keptIds.has(sortPersonId(player));
  const detail = isKept
    ? TODAY_KEPT
    : playerPositionText(player, outfieldPerTeam);
  return {
    key: sortPersonId(player),
    name: player.displayName,
    photoUrl: player.photoUrl,
    overall: cardOverall(cards, player.profileId),
    detail,
    isToday: isKept || player.todayLayer !== null,
    stars: player.stars,
    isSuperStar: player.isSuperStar,
    isGoalkeeper: false,
    accessibilityLabel: [
      player.displayName,
      detail,
      starsLabel(player.stars),
      player.isSuperStar ? "Super Estrela" : null,
    ]
      .filter(Boolean)
      .join(", "),
    action: leaveActionFor(player),
  };
};

const goalkeeperView = (
  person: TSortPerson,
  leaveActionFor: TSortLeaveActionFor,
  cards: ReadonlyMap<string, TMemberCard> | undefined
): TSortTeamCardPerson => ({
  key: `gk:${sortPersonId(person)}`,
  name: person.displayName,
  photoUrl: person.photoUrl,
  overall: cardOverall(cards, person.profileId),
  detail: "Goleiro",
  stars: null,
  isSuperStar: false,
  isGoalkeeper: true,
  accessibilityLabel: `${person.displayName}, goleiro`,
  action: leaveActionFor(person),
});

const playersWord = (count: number) =>
  count === 1 ? "1 jogador" : `${count} jogadores`;

// a ordem do banco (Estrelas) continua dentro de cada camada
const layerGroups = (players: TSortPlayer[], context: TPlayerViewContext) =>
  groupInOrder(
    players,
    LAYER_GROUPS,
    (player): TLayerGroupKey => usedLayer(player) ?? "PENDING"
  ).map((group) => ({
    key: group.key,
    title: `${group.label} · ${group.members.length}`,
    players: group.members.map((player) => playerView(player, context)),
  }));

/** Cartões de Time: a mesma conta para a proposta e para os Times publicados. */
export function buildTeamCards(
  teams: TSortTeam[],
  outfieldPerTeam: number | null,
  leaveActionFor: TSortLeaveActionFor,
  cards?: ReadonlyMap<string, TMemberCard>,
  keptIds: ReadonlySet<string> = new Set()
): TSortTeamsProps["teams"] {
  const context = { outfieldPerTeam, leaveActionFor, cards, keptIds };
  // Time 3–7 não tem subdivisão: o card segue sem grupos
  const isLayered =
    outfieldPerTeam !== null && asksPositionDetail(outfieldPerTeam);
  return teams
    .filter((team) => team.isActive && team.playerCount > 0)
    .map((team) => {
      const isIncomplete = !team.isComplete;
      const missing = isIncomplete
        ? missingToComplete(outfieldPerTeam, team.playerCount)
        : 0;
      const header = [
        sortTeamTitle(team.teamNumber),
        starsLabel(team.starSum),
        playersWord(team.playerCount),
        isIncomplete ? "incompleto" : null,
        missing > 0 ? sortMissingToComplete(missing) : null,
      ]
        .filter(Boolean)
        .join(", ");

      return {
        key: `team:${team.teamNumber}`,
        title: sortTeamTitle(team.teamNumber),
        starSum: team.starSum,
        occupancyText:
          isIncomplete && outfieldPerTeam !== null
            ? `${team.playerCount}/${outfieldPerTeam}`
            : null,
        isIncomplete,
        missingText: missing > 0 ? sortMissingToComplete(missing) : null,
        headerAccessibilityLabel: header,
        players: team.players.map((player) => playerView(player, context)),
        playerGroups: isLayered ? layerGroups(team.players, context) : null,
        goalkeeper: team.goalkeeper
          ? goalkeeperView(team.goalkeeper, leaveActionFor, cards)
          : null,
      };
    });
}

/** Aplica a mesma mudança aos jogadores de linha, com ou sem grupos por subdivisão. */
export const mapCardPlayers = (
  teams: TSortTeamsProps["teams"],
  map: (person: TSortTeamCardPerson, teamKey: string) => TSortTeamCardPerson
): TSortTeamsProps["teams"] =>
  teams.map((team) => ({
    ...team,
    players: team.players.map((person) => map(person, team.key)),
    playerGroups:
      team.playerGroups?.map((group) => ({
        ...group,
        players: group.players.map((person) => map(person, team.key)),
      })) ?? null,
  }));

type TSwapSelection = {
  candidates: TSwapPick[];
  selected: TSwapPick[];
  isDisabled: boolean;
  onTap: (pick: TSwapPick) => void;
};

/** Liga o toque da troca manual a cada jogador de linha dos cartões. */
export const withSwapSelection = (
  teams: TSortTeamsProps["teams"],
  { candidates, selected, isDisabled, onTap }: TSwapSelection
): TSortTeamsProps["teams"] =>
  mapCardPlayers(teams, (person) => {
    const pick = candidates.find(
      (item) => item.role === "line" && item.id === person.key
    );
    if (!pick) return person;
    return {
      ...person,
      accessibilityLabel: `${person.accessibilityLabel}, ${sortTeamTitle(pick.teamNumber ?? 0)}`,
      swap: {
        isSelected: selected.some((item) => item.id === pick.id),
        isDimmed: isSwapDimmed(selected, pick),
        isDisabled,
        onPress: () => onTap(pick),
      },
    };
  });

/** Goleiros dos Times e da fila do gol, para trocar pelo toque. */
export const buildGoalkeeperRows = (
  teams: TSortTeam[],
  queue: TSortGoalkeeperQueueEntry[],
  { candidates, selected, isDisabled, onTap }: TSwapSelection,
  cards?: ReadonlyMap<string, TMemberCard>
): TSortPersonListRow[] =>
  sortGoalkeeperEntries(teams, queue).map((entry) => {
    const where =
      entry.teamNumber !== null
        ? sortTeamTitle(entry.teamNumber)
        : sortGoalkeeperQueuePosition(entry.queueOrder ?? 0);
    const pick = candidates.find(
      (item) => item.role === "goalkeeper" && item.id === entry.id
    );
    return {
      key: entry.id,
      name: entry.person.displayName,
      photoUrl: entry.person.photoUrl,
      overall: cardOverall(cards, entry.person.profileId),
      detail: where,
      accessibilityLabel: `${entry.person.displayName}, ${where}`,
      isSelected: selected.some((item) => item.id === entry.id),
      onPress: pick && !isDisabled ? () => onTap(pick) : null,
      actions: [],
    };
  });
