import { ballPlan, canGive, canReceive } from "@meu-racha/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { useToast } from "@/ui/components";
import type { TTeamQueueOptionProps } from "../../components/team-queue-option";
import { eventMatchKey } from "../../hooks/use-event-match";
import { useEventBolinhas } from "../../hooks/use-event-bolinhas";
import { eventSortKey } from "../../hooks/use-event-sort";
import { useOpenEvents } from "../../hooks/use-open-events";
import { cardOverall, useRachaCards } from "../../hooks/use-racha-cards";
import {
  BOLINHAS_FULL,
  BOLINHAS_IS_GIVER,
  BOLINHAS_NO_OTHER_RECEIVER,
  BOLINHAS_ON_FIELD,
  bolinhasAllMoveRow,
  bolinhasBalls,
  bolinhasGives,
  bolinhasInBag,
  bolinhasMovedToast,
  bolinhasSpots,
  leftTeamText,
  sortFailureMessage,
} from "../../utils/racha-messages";
import {
  bolinhasChoice,
  toggleBolinhasChoice,
  type TBolinhasChosen,
} from "../../utils/bolinhas-choice";
import { joinNames, sortPersonId } from "../../utils/sort-view";
import { playerPositionText } from "../../utils/today-position";
import type { TBolinhasChooseProps } from "./bolinhas-choose";
import { useBolinhasView, type TBolinhasQueueTeam } from "./use-bolinhas-view";

// conduction guarda o nome de quem conduz agora (null: o Evento nem o informou)
type TError =
  | { kind: "network" }
  | { kind: "conduction"; conductorName: string | null }
  | { kind: "changed" }
  | { kind: "other"; message: string };

export type TBolinhasRow = Omit<TTeamQueueOptionProps, "onPress"> & {
  key: string;
  onPress: () => void;
};

export function useBolinhasScreen() {
  const {
    id,
    eventId,
    rachaName,
    capacity,
    isMatchOpen,
    isLoading,
    queue,
    onField,
    availability,
  } = useBolinhasView();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const eventsQuery = useOpenEvents(id);
  const { drawBolinhas, applyDrawn, setReveal } = useEventBolinhas(id, eventId);
  const [giverNumber, setGiverNumber] = useState<number | null>(null);
  const [receiverNumber, setReceiverNumber] = useState<number | null>(null);
  const [error, setError] = useState<TError | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // a carta é só visual: sem ela, a mini mostra 40
  const cardsQuery = useRachaCards(id);
  const [isChoosing, setIsChoosing] = useState(false);
  const [marked, setMarked] = useState<TBolinhasChosen[]>([]);

  const firstWaiting = queue.find((t) => (t.queueOrder ?? 0) > 2);
  const giver = queue.find((t) => t.teamNumber === giverNumber) ?? null;
  const receiver = queue.find((t) => t.teamNumber === receiverNumber) ?? null;
  const spots = receiver ? Math.max(0, capacity - receiver.activeCount) : 0;

  const baseRow = (team: TBolinhasQueueTeam) => {
    const position = team.queueOrder ?? 0;
    const badges: TTeamQueueOptionProps["badges"] = [];
    if (position <= 2) badges.push(isMatchOpen ? "onField" : "nextMatch");
    if (team.teamNumber === firstWaiting?.teamNumber) badges.push("next");
    return {
      key: `team:${team.teamNumber}`,
      position,
      teamNumber: team.teamNumber,
      count: team.activeCount,
      capacity,
      badges,
    };
  };

  const stopChoosing = () => {
    setIsChoosing(false);
    setMarked([]);
    setError(null);
  };
  const pickGiver = (teamNumber: number) => {
    stopChoosing();
    setGiverNumber(teamNumber);
    setReceiverNumber(null);
  };
  const pickReceiver = (teamNumber: number) => {
    stopChoosing();
    setReceiverNumber(teamNumber);
  };

  const giverRows: TBolinhasRow[] = giver
    ? [
        {
          ...baseRow(giver),
          sub: bolinhasGives(giver.activeCount),
          subTone: "action",
          isSelected: true,
          isDisabled: false,
          onPress: () => {},
        },
      ]
    : queue.map((team) => {
        const isOnField = onField.has(team.teamNumber);
        // cede só quem tem para quem ceder: algum outro Time fora de campo com vaga
        const hasReceiver = queue.some(
          (other) =>
            other.teamNumber !== team.teamNumber &&
            canReceive(other, capacity, onField)
        );
        const isOpen = canGive(team, null, onField) && hasReceiver;
        return {
          ...baseRow(team),
          sub: isOnField
            ? BOLINHAS_ON_FIELD
            : hasReceiver
              ? bolinhasInBag(team.activeCount)
              : BOLINHAS_NO_OTHER_RECEIVER,
          subTone: "muted",
          isSelected: false,
          isDisabled: !isOpen,
          onPress: () => pickGiver(team.teamNumber),
        };
      });

  const receiverRows: TBolinhasRow[] = giver
    ? queue.map((team) => {
        const isGiver = team.teamNumber === giver.teamNumber;
        const isOnField = onField.has(team.teamNumber);
        const isOpen = !isGiver && canReceive(team, capacity, onField);
        const teamSpots = Math.max(0, capacity - team.activeCount);
        const teamPlan = ballPlan(giver.activeCount, teamSpots);
        const sub = isGiver
          ? BOLINHAS_IS_GIVER
          : isOnField
            ? BOLINHAS_ON_FIELD
            : !isOpen
              ? BOLINHAS_FULL
              : teamPlan.allMove
                ? bolinhasAllMoveRow(giver.teamNumber)
                : `${bolinhasSpots(teamSpots)} · ${bolinhasBalls(teamPlan.blue, teamPlan.red)}`;
        return {
          ...baseRow(team),
          sub,
          subTone: teamPlan.allMove && isOpen ? "warning" : "muted",
          isSelected: team.teamNumber === receiverNumber,
          isDisabled: !isOpen,
          onPress: () => pickReceiver(team.teamNumber),
        };
      })
    : [];

  const plan = giver ? ballPlan(giver.activeCount, spots) : null;
  const summary =
    receiver && giver && plan
      ? {
          giverNumber: giver.teamNumber,
          receiverNumber: receiver.teamNumber,
          count: giver.activeCount,
          receiverCount: receiver.activeCount,
          blue: plan.blue,
          red: plan.red,
          allMove: plan.allMove,
          names: giver.players.map((player) => player.displayName),
          capacity,
        }
      : null;

  const canChoose = plan !== null && receiver !== null && !plan.allMove;
  const giverPlayers = (giver?.players ?? []).map((player) => ({
    id: sortPersonId(player),
    player,
  }));
  const choice = bolinhasChoice(marked, giverPlayers, spots);

  const buildChoose = (): TBolinhasChooseProps | null => {
    // se as vagas mudaram e agora todos vão, não há o que escolher
    if (!isChoosing || !canChoose || !giver || !receiver) return null;
    return {
      giverNumber: giver.teamNumber,
      receiverNumber: receiver.teamNumber,
      chosenCount: choice.chosen.length,
      spots,
      people: giverPlayers.map(({ id: personId, player }) => {
        const isChecked = choice.chosen.some((item) => item.id === personId);
        return {
          key: personId,
          name: player.displayName,
          detail: playerPositionText(player, capacity),
          photoUrl: player.photoUrl,
          overall: cardOverall(cardsQuery.data, player.profileId),
          isChecked,
          isDisabled: isBusy || (choice.isFull && !isChecked),
          onChange: () => {
            setError(null);
            setMarked(
              toggleBolinhasChoice(
                choice.chosen,
                { id: personId, name: player.displayName },
                spots
              )
            );
          },
        };
      }),
    };
  };
  const choose = buildChoose();

  const refreshTeams = () => {
    void queryClient.invalidateQueries({ queryKey: eventSortKey(id, eventId) });
    void queryClient.invalidateQueries({
      queryKey: eventMatchKey(id, eventId),
    });
  };

  // null: o saco sorteia
  const draw = async (chosen: string[] | null) => {
    if (!giver || !receiver || isBusy) return;
    setError(null);
    // sem o id do Time na fila da Partida a escolha já ficou velha: relê e pede de novo
    if (!giver.teamId || !receiver.teamId) {
      refreshTeams();
      setGiverNumber(null);
      setReceiverNumber(null);
      setError({ kind: "changed" });
      return;
    }
    setIsBusy(true);
    try {
      const drawn = await drawBolinhas({
        giverTeamId: giver.teamId,
        receiverTeamId: receiver.teamId,
        chosen,
      });
      // escolhidos vão como no "todos vão": o banco responde allMove false para eles
      if (drawn.allMove || chosen) {
        const names = drawn.order.map((pick) => pick.displayName);
        showToast(
          bolinhasMovedToast(
            joinNames(names),
            receiver.teamNumber,
            names.length > 1
          ),
          "success"
        );
        router.back();
        applyDrawn(drawn);
        return;
      }
      setReveal({
        giverTeamNumber: giver.teamNumber,
        receiverTeamNumber: receiver.teamNumber,
        drawn,
      });
      // replace: o Fechar do resultado volta direto para a tela de Times
      router.replace(`/racha/${id}/event/${eventId}/bolinhas-reveal`);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      if (code === "network_error") {
        setError({ kind: "network" });
      } else if (code === "not_conductor") {
        const events = await eventsQuery.refetch();
        const conductor =
          events.data?.find((item) => item.id === eventId)?.conductorName ??
          null;
        refreshTeams();
        setError({ kind: "conduction", conductorName: conductor });
      } else if (code === "player_not_in_team") {
        // a recarga mostra quem saiu; se ninguém marcado saiu, fica o texto geral
        await queryClient.refetchQueries({
          queryKey: eventSortKey(id, eventId),
          exact: true,
        });
        setError({ kind: "other", message: sortFailureMessage(caught) });
      } else if (
        ["invalid_pair", "wrong_choice_count", "choice_not_allowed"].includes(
          code
        )
      ) {
        refreshTeams();
        setIsChoosing(false);
        setMarked([]);
        setGiverNumber(null);
        setReceiverNumber(null);
        setError({ kind: "changed" });
      } else {
        setError({ kind: "other", message: sortFailureMessage(caught) });
      }
      // só no erro: no sucesso a tela sai, e destravar antes mostraria os Times já mudados
      setIsBusy(false);
    }
  };

  const primary =
    error?.kind === "conduction"
      ? { isDisabled: false, onPress: () => router.back() }
      : choose
        ? {
            isDisabled: !choice.isComplete,
            onPress: () => void draw(choice.chosen.map((item) => item.id)),
          }
        : { isDisabled: summary === null, onPress: () => void draw(null) };

  return {
    isLoading,
    rachaName,
    capacity,
    availability,
    giverRows,
    receiverRows,
    hasGiver: giver !== null,
    onChangeGiver: () => {
      setGiverNumber(null);
      setReceiverNumber(null);
      setError(null);
    },
    summary,
    choose,
    onChoose:
      canChoose && error?.kind !== "conduction"
        ? () => {
            setError(null);
            setIsChoosing(true);
          }
        : null,
    onStopChoosing: stopChoosing,
    // enviando, os escolhidos saem do Time pela própria mudança
    choiceLostText:
      choose && choice.missing && giver && !isBusy
        ? leftTeamText(choice.missing.name, giver.teamNumber)
        : null,
    error,
    isBusy,
    primary,
    goBack: () => router.back(),
  };
}
