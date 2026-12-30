import {
  positionGaps,
  usedLayer,
  type TPositionGaps,
  type TSortProposal,
} from "@meu-racha/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import type { TTodayChoicesCardProps } from "../../components/today-choices-card";
import type { TTodayPositionCardProps } from "../../components/today-position-card";
import type { TAttendancePerson } from "../../racha-types";
import {
  TODAY_CHOICES_TEXT,
  TODAY_CHOICES_UNDO_TEXT,
  TODAY_NOBODY,
  TODAY_OTHER,
  TODAY_PICK,
  todayKeptText,
  todayLayerName,
  todayMissingText,
  todayMissingTitle,
  todayMoveA11y,
  todayMoveText,
  todayOtherLabel,
  todayPickLabel,
  todayUndoLabel,
} from "../../utils/racha-messages";
import type { TRerunAction } from "../../utils/rerun-notice";
import { sortPersonId } from "../../utils/sort-view";
import {
  arrivalOrderOf,
  parsePicks,
  todayByPerson,
  todayChoicesToSend,
  todaySuggestion,
  type TTodayChoiceInput,
  type TTodayPosition,
} from "../../utils/today-position";

/** O que a Lista mostra da posição de hoje; só o Condutor recebe. */
export type TListToday = {
  byPerson: ReadonlyMap<string, TTodayPosition>;
  // null com o rascunho desatualizado
  gaps: TPositionGaps | null;
  isBusy: boolean;
  undo: (personId: string) => void;
};

type TArgs = {
  // só do Condutor; undefined para os demais
  proposal: TSortProposal | undefined;
  outfieldPerTeam: number | null;
  people: TAttendancePerson[];
  isBusy: boolean;
  isApplying: boolean;
  onApply: (choices: TTodayChoiceInput[]) => void;
  onUndo: (action: Extract<TRerunAction, { kind: "clear" }>) => void;
};

/** Posição só de hoje: a sugestão, as escolhas já feitas e o que a Lista marca. */
export function useTodayPositions({
  proposal,
  outfieldPerTeam,
  people,
  isBusy,
  isApplying,
  onApply,
  onUndo,
}: TArgs) {
  const { id, eventId, version, picks } = useLocalSearchParams<{
    id: string;
    eventId: string;
    version?: string;
    picks?: string;
  }>();
  // "Deixar assim" vale até a gente ou a falta mudar, ou a tela reabrir
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  if (!proposal?.considerPosition || outfieldPerTeam === null) {
    return { list: null, positionCard: null, choicesCard: null };
  }

  const ready = proposal.state === "ready" ? proposal : null;
  const undo = (personId: string) => onUndo({ kind: "clear", personId });

  const suggestion =
    ready &&
    todaySuggestion({
      ...ready,
      outfieldPerTeam,
      arrivalOrder: arrivalOrderOf(people),
      picks: Number(version) === ready.version ? parsePicks(picks) : {},
    });
  // a dispensa cai quando a sugestão deixa de ser a dispensada, senão a falta
  // que muda e volta ficaria escondida
  if (dismissedKey !== null && suggestion?.key !== dismissedKey) {
    setDismissedKey(null);
  }

  const buildPositionCard = (): TTodayPositionCardProps | null => {
    if (!ready) return null;
    if (!suggestion || suggestion.key === dismissedKey) return null;
    const { gaps, rows, teamCount, key } = suggestion;
    const players = ready.teams.flatMap((team) => team.players);
    const picksParam = encodeURIComponent(
      Number(version) === ready.version && picks ? picks : "{}"
    );
    return {
      title: todayMissingTitle(gaps, teamCount, outfieldPerTeam),
      text: todayMissingText(gaps, outfieldPerTeam),
      rows: rows.map(({ layer, personId }, index) => {
        const player = players.find((item) => sortPersonId(item) === personId);
        const from = player ? usedLayer(player) : null;
        return {
          key: `${layer}:${index}`,
          title: player?.displayName ?? todayLayerName(layer, outfieldPerTeam),
          detail: player
            ? todayMoveText(from, layer, outfieldPerTeam)
            : TODAY_NOBODY,
          accessibilityLabel: player
            ? `${player.displayName}, ${todayMoveA11y(from, layer, outfieldPerTeam)}`
            : `${todayLayerName(layer, outfieldPerTeam)}, ${TODAY_NOBODY}`,
          actionLabel: player ? TODAY_OTHER : TODAY_PICK,
          actionAccessibilityLabel: player
            ? todayOtherLabel(player.displayName)
            : todayPickLabel(layer, outfieldPerTeam),
          onPress: () =>
            router.push(
              `/racha/${id}/event/${eventId}/today-position?version=${ready.version}&row=${index}&picks=${picksParam}`
            ),
        };
      }),
      isApplyDisabled: rows.every((row) => row.personId === null),
      isBusy,
      isApplying,
      onApply: () => onApply(todayChoicesToSend(rows, outfieldPerTeam)),
      onDismiss: () => setDismissedKey(key),
    };
  };

  const choiceRows = proposal.todayChoices.flatMap((choice) => {
    const person = people.find(
      (item) => (item.profileId ?? item.guestId) === choice.personId
    );
    if (!person) return [];
    const detail = choice.isPrimary
      ? todayKeptText(choice.layer, outfieldPerTeam)
      : todayMoveText(person.primaryLayer, choice.layer, outfieldPerTeam);
    return [
      {
        key: choice.personId,
        name: person.name,
        detail,
        accessibilityLabel: `${person.name}, ${detail.replace(" → ", " para ")}`,
        undoAccessibilityLabel: todayUndoLabel(person.name),
        onUndo: () => undo(choice.personId),
      },
    ];
  });
  const choicesCard: TTodayChoicesCardProps | null =
    choiceRows.length > 0
      ? {
          text: ready
            ? `${TODAY_CHOICES_TEXT} ${TODAY_CHOICES_UNDO_TEXT}`
            : TODAY_CHOICES_TEXT,
          rows: choiceRows,
          isBusy,
        }
      : null;

  const list: TListToday = {
    byPerson: todayByPerson(ready?.teams ?? [], proposal.todayChoices),
    gaps: ready
      ? positionGaps(ready.teams, outfieldPerTeam, proposal.todayChoices)
      : null,
    isBusy,
    undo,
  };

  return { list, positionCard: buildPositionCard(), choicesCard };
}
