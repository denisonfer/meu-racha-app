import { replacementCandidates } from "@meu-racha/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useEventAttendance } from "../../hooks/use-event-attendance";
import { useRachaCards } from "../../hooks/use-racha-cards";
import { useSheetNavigation } from "../../hooks/use-sheet-navigation";
import { useTodaySheet } from "../../hooks/use-today-sheet";
import { cardOverall } from "../../utils/member-card";
import { todayCandidateText, todayWhoTitle } from "../../utils/racha-messages";
import { sortPersonId } from "../../utils/sort-view";
import {
  arrivalOrderOf,
  parsePicks,
  todaySuggestion,
} from "../../utils/today-position";

/** Quem ocupa a linha do cartão; escolher só troca o nome, ainda não sorteia. */
export function useTodayWhoSheet() {
  const { row, picks: picksParam } = useLocalSearchParams<{
    row?: string;
    picks?: string;
  }>();
  const { id, eventId, draft, outfieldPerTeam, isLoading } = useTodaySheet();
  const attendance = useEventAttendance(id, eventId);
  const cards = useRachaCards(id).data;

  const picks = parsePicks(picksParam);
  const arrivalOrder = arrivalOrderOf(attendance.data?.people ?? []);
  const suggestion =
    draft && outfieldPerTeam !== null
      ? todaySuggestion({ ...draft, outfieldPerTeam, arrivalOrder, picks })
      : null;
  const layer = suggestion?.rows[Number(row)]?.layer;
  const isWaiting = isLoading || attendance.isPending;
  const { close } = useSheetNavigation(!isWaiting && !layer);

  const people =
    draft && suggestion && layer && outfieldPerTeam !== null
      ? replacementCandidates(
          draft.teams,
          suggestion.gaps,
          Number(row),
          suggestion.rows,
          arrivalOrder
        ).map((player) => {
          const key = sortPersonId(player);
          return {
            key,
            name: player.displayName,
            photoUrl: player.photoUrl,
            overall: cardOverall(cards, player.profileId),
            detail: todayCandidateText(player, outfieldPerTeam),
            onPress: () => {
              const next = encodeURIComponent(
                JSON.stringify({ ...picks, [Number(row)]: key })
              );
              router.dismissTo(
                `/racha/${id}/event/${eventId}/attendance?tab=times&version=${draft.version}&picks=${next}`
              );
            },
          };
        })
      : [];

  return {
    title:
      layer && outfieldPerTeam !== null
        ? todayWhoTitle(layer, outfieldPerTeam)
        : null,
    people,
    close,
  };
}
