import {
  usedLayer,
  type TPositionLayer,
  type TSortPlayer,
} from "@meu-racha/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useEventSortDraft } from "../../hooks/use-event-sort-proposal";
import { useSheetNavigation } from "../../hooks/use-sheet-navigation";
import { useSortSheetExit } from "../../hooks/use-sort-sheet-exit";
import { useTodaySheet } from "../../hooks/use-today-sheet";
import { createActionLock } from "../../utils/action-lock";
import { todayPositionTitle } from "../../utils/racha-messages";
import { rerunNotice, rerunQuery } from "../../utils/rerun-notice";
import { sortPersonId } from "../../utils/sort-view";
import {
  todayChoicesToSend,
  todayPositionOptions,
} from "../../utils/today-position";

/** Muda a posição de quem foi marcado nos Times, só neste Evento. */
export function useTodayChooseSheet() {
  const { person: personId } = useLocalSearchParams<{ person?: string }>();
  const { id, eventId, draft, outfieldPerTeam, isLoading } = useTodaySheet();
  const { applyTodayPositions } = useEventSortDraft(id, eventId);
  const { showTimes, leaveOnTodayFailure } = useSortSheetExit(id, eventId);
  const [picked, setPicked] = useState<TPositionLayer | null>(null);
  // a resposta traz outra versão antes de a folha sair: até lá, ela mostra esta pessoa
  const [applying, setApplying] = useState<TSortPlayer | null>(null);
  const [actionLock] = useState(createActionLock);

  const player =
    applying ??
    draft?.teams
      .flatMap((team) => team.players)
      .find((item) => sortPersonId(item) === personId) ??
    null;
  const options =
    player && outfieldPerTeam !== null
      ? todayPositionOptions(player, outfieldPerTeam)
      : [];
  const { close } = useSheetNavigation(!isLoading && !player);

  // quem joga em Todas abre sem nada marcado
  const now = player ? usedLayer(player) : null;
  const value =
    picked ?? options.find((option) => option.value === now)?.value ?? null;
  const saved = draft?.todayChoices.find(
    (choice) => choice.personId === personId
  );

  const apply = async () => {
    if (!draft || !player || !value || outfieldPerTeam === null) return;
    if (!actionLock.acquire()) return;
    const choices = todayChoicesToSend(
      [{ layer: value, personId: sortPersonId(player) }],
      outfieldPerTeam
    );
    const action = { kind: "apply" } as const;
    if (rerunNotice(action, draft)) {
      router.replace(
        `/racha/${id}/event/${eventId}/sort-rerun?${rerunQuery(action, draft, choices)}`
      );
      return;
    }
    setApplying(player);
    try {
      await applyTodayPositions({ version: draft.version, choices });
      showTimes();
    } catch (error) {
      leaveOnTodayFailure(error);
    }
  };

  return {
    title: player ? todayPositionTitle(player.displayName) : null,
    options,
    value,
    onChange: setPicked,
    isApplyDisabled: value === null || value === saved?.layer,
    isApplying: applying !== null,
    apply: () => void apply(),
    close,
  };
}
