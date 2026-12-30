import {
  CONDUCTION_ASSUME,
  eventDayAttendedCount,
  eventDayConducting,
  EVENT_DAY_STALE,
  EVENT_DAY_WILL_CONDUCT,
  MATCH_VIEW,
  POSITION_DETAIL_BLOCKED,
  SORT_CONFIRM_NOTE,
  SORT_CONFIRM_TEAMS,
  SORT_INCLUDE_PERSON,
  SORT_RERUN,
  SORT_RUN,
  sortMissingLinePlayers,
  TODAY_CHANGE,
  TODAY_UNMARK,
  todayChangeLabel,
} from "../../utils/racha-messages";
import type { TEventDayTab } from "./event-day-tab";

// o mesmo mínimo de prepare_event_sort: quem não conduz não lê o rascunho, que o traz
const MIN_LINE_PLAYERS = 6;

export type TEventDayFooterInput = {
  tab: TEventDayTab;
  isAdmin: boolean;
  isUpcoming: boolean;
  conductor: "none" | "me" | "other";
  conductorName: string | null;
  // `none` também para quem não conduz: o rascunho é só do Condutor
  teams: "none" | "ready" | "stale" | "published";
  lineCount: number;
  goalkeeperCount: number;
  notAttendedCount: number;
  pendingCount: number;
  canInclude: boolean;
  // jogador de linha marcado nos Times, que pode mudar de posição
  marked: string | null;
};

export type TEventDayAction =
  | "sort"
  | "confirm"
  | "assume"
  | "include"
  | "openMatch"
  | "unmark"
  | "changePosition";

export type TEventDayFooterButton = {
  action: TEventDayAction;
  title: string;
  accessibilityLabel?: string;
  preset: "primary" | "outline";
  // o motivo está em `lines`
  isBlocked: boolean;
};

export type TEventDayFooter = {
  lines: string[];
  marked?: string;
  buttons: TEventDayFooterButton[];
  note: string | null;
};

const button = (
  action: TEventDayAction,
  title: string,
  preset: TEventDayFooterButton["preset"] = "primary",
  isBlocked = false
): TEventDayFooterButton => ({ action, title, preset, isBlocked });

const footer = (
  lines: string[],
  buttons: TEventDayFooterButton[],
  note: string | null = null
): TEventDayFooter => ({ lines, buttons, note });

/** O próximo passo do Evento, pela tabela do handoff; null: sem rodapé. */
export function eventDayFooter(
  input: TEventDayFooterInput
): TEventDayFooter | null {
  const { tab, teams, conductor } = input;

  if (teams === "published") {
    if (tab === "lista") return null;
    return footer(
      [],
      [
        ...(input.canInclude
          ? [button("include", SORT_INCLUDE_PERSON, "outline")]
          : []),
        button("openMatch", MATCH_VIEW),
      ]
    );
  }

  if (!input.isAdmin || !input.isUpcoming) return null;

  if (teams === "ready") {
    if (tab === "lista") return null;
    if (input.marked !== null) {
      return {
        ...footer(
          [],
          [
            button("unmark", TODAY_UNMARK, "outline"),
            {
              ...button("changePosition", TODAY_CHANGE),
              accessibilityLabel: todayChangeLabel(input.marked),
            },
          ]
        ),
        marked: input.marked,
      };
    }
    return footer(
      [],
      [
        button("sort", SORT_RERUN, "outline"),
        button("confirm", SORT_CONFIRM_TEAMS),
      ],
      SORT_CONFIRM_NOTE
    );
  }

  const blockedReason =
    input.lineCount < MIN_LINE_PLAYERS
      ? sortMissingLinePlayers(MIN_LINE_PLAYERS - input.lineCount)
      : input.pendingCount > 0
        ? POSITION_DETAIL_BLOCKED
        : null;

  if (teams === "stale") {
    return footer(
      [
        // em Times o aviso do topo já diz que a lista mudou
        ...(tab === "lista" ? [EVENT_DAY_STALE] : []),
        ...(blockedReason ? [blockedReason] : []),
      ],
      [button("sort", SORT_RERUN, "primary", blockedReason !== null)]
    );
  }

  if (tab === "times") return null;

  if (conductor === "other") {
    return footer(
      [eventDayConducting(input.conductorName)],
      [button("assume", CONDUCTION_ASSUME, "outline")]
    );
  }

  return footer(
    blockedReason
      ? [blockedReason]
      : [
          eventDayAttendedCount(
            input.lineCount,
            input.goalkeeperCount,
            input.notAttendedCount
          ),
          ...(conductor === "none" ? [EVENT_DAY_WILL_CONDUCT] : []),
        ],
    [button("sort", SORT_RUN, "primary", blockedReason !== null)]
  );
}
