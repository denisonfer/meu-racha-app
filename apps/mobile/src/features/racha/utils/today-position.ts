import {
  allowedPositions,
  positionGaps,
  replacementCandidates,
  suggestTodayPositions,
  usedLayer,
  type TArrivalOrder,
  type TPosition,
  type TPositionDetail,
  type TPositionGaps,
  type TPositionLayer,
  type TSortPlayer,
  type TSortTeam,
  type TSortTodayChoice,
  type TTodaySuggestion,
} from "@meu-racha/domain";
import type { TAttendancePerson } from "../racha-types";
import {
  TODAY_NOW,
  TODAY_PRIMARY,
  TODAY_SECONDARY,
  todayLayerName,
  todayOnlyText,
} from "./racha-messages";
import { sortPersonId, sortPositionText } from "./sort-view";

/** Escolhas à mão, por linha do cartão; valem só para a versão em que foram feitas. */
export type TTodayPicks = Readonly<Record<string, string>>;

export type TTodayChoiceInput = {
  personId: string;
  position: TPosition;
  detail: TPositionDetail | null;
};

/** Onde a pessoa joga só neste Evento, como as duas abas mostram. */
export type TTodayPosition = {
  position: TPosition;
  layer: TPositionLayer;
  // o Condutor a manteve na principal
  isPrimary: boolean;
  // escolha do Condutor, que tem Desfazer; a secundária usada pelo Sorteio não tem
  isChoice: boolean;
};

const parseJson = (raw: string | undefined): unknown => {
  try {
    return JSON.parse(raw ?? "");
  } catch {
    return null;
  }
};

/** Vem da rota, que um link de fora também pode montar. */
export function parsePicks(raw: string | undefined): TTodayPicks {
  const value = parseJson(raw);
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return {};
  return Object.values(value).every((item) => typeof item === "string")
    ? (value as TTodayPicks)
    : {};
}

/** O banco valida cada escolha; aqui só importa ser uma lista. */
export function parseChoices(raw: string | undefined): TTodayChoiceInput[] {
  const value = parseJson(raw);
  return Array.isArray(value) ? value : [];
}

type TSuggestionInput = {
  teams: TSortTeam[];
  outfieldPerTeam: number;
  todayChoices: TSortTodayChoice[];
  arrivalOrder: TArrivalOrder;
  picks: TTodayPicks;
};

export type TTodaySuggestionView = {
  gaps: TPositionGaps;
  rows: TTodaySuggestion[];
  teamCount: number;
  // muda com a gente do rascunho ou com a falta, não com o Time de cada um
  key: string;
};

/** O cartão de Times: uma linha por vaga que falta; null quando não falta nada. */
export function todaySuggestion({
  teams,
  outfieldPerTeam,
  todayChoices,
  arrivalOrder,
  picks,
}: TSuggestionInput): TTodaySuggestionView | null {
  const gaps = positionGaps(teams, outfieldPerTeam, todayChoices);
  if (gaps.missing.length === 0) return null;
  let rows = suggestTodayPositions(teams, gaps, arrivalOrder, todayChoices);
  for (const [row, personId] of Object.entries(picks)) {
    const index = Number(row);
    const isCandidate = replacementCandidates(
      teams,
      gaps,
      index,
      rows,
      arrivalOrder
    ).some((player) => sortPersonId(player) === personId);
    if (isCandidate) {
      rows = rows.map((item, i) =>
        i === index ? { ...item, personId } : item
      );
    }
  }
  const people = teams.flatMap((team) => team.players.map(sortPersonId)).sort();
  return {
    gaps,
    rows,
    teamCount: teams.filter((team) => team.isComplete).length,
    key: JSON.stringify([people, gaps.missing]),
  };
}

const choiceInput = (
  personId: string,
  layer: TPositionLayer,
  outfieldPerTeam: number
): TTodayChoiceInput[] =>
  allowedPositions(outfieldPerTeam)
    .filter((option) => option.layer === layer)
    .map(({ position, detail }) => ({ personId, position, detail }));

export const todayChoicesToSend = (
  rows: TTodaySuggestion[],
  outfieldPerTeam: number
): TTodayChoiceInput[] =>
  rows.flatMap(({ personId, layer }) =>
    personId ? choiceInput(personId, layer, outfieldPerTeam) : []
  );

/** `teams` vazio quando o rascunho não vale: aí só contam as escolhas do Condutor. */
export function todayByPerson(
  teams: TSortTeam[],
  choices: TSortTodayChoice[]
): ReadonlyMap<string, TTodayPosition> {
  const used = teams.flatMap((team) =>
    team.players.flatMap((player): [string, TTodayPosition][] =>
      player.todayPosition && player.todayLayer
        ? [
            [
              sortPersonId(player),
              {
                position: player.todayPosition,
                layer: player.todayLayer,
                isPrimary: false,
                isChoice: false,
              },
            ],
          ]
        : []
    )
  );
  return new Map([
    ...used,
    ...choices.map(
      ({ personId, position, layer, isPrimary }) =>
        [personId, { position, layer, isPrimary, isChoice: true }] as const
    ),
  ]);
}

/** "Volante só hoje" no lugar das posições do cadastro. */
export const playerPositionText = (
  player: TSortPlayer,
  outfieldPerTeam: number | null
): string =>
  player.todayLayer
    ? todayOnlyText(player.todayLayer, outfieldPerTeam ?? 0)
    : sortPositionText(player);

/** As posições possíveis para uma pessoa, com o que ela já faz na segunda linha. */
export function todayPositionOptions(
  player: TSortPlayer,
  outfieldPerTeam: number
): { value: TPositionLayer; title: string; description?: string }[] {
  const now = usedLayer(player);
  return allowedPositions(outfieldPerTeam).map(({ layer }) => {
    const role =
      layer === player.primaryLayer
        ? TODAY_PRIMARY
        : layer === player.secondaryLayer
          ? TODAY_SECONDARY
          : null;
    const isNow = layer === now;
    const description = role
      ? isNow
        ? `${role} · ${TODAY_NOW.toLowerCase()}`
        : role
      : isNow
        ? TODAY_NOW
        : undefined;
    return {
      value: layer,
      title: todayLayerName(layer, outfieldPerTeam),
      description,
    };
  });
}

/** A hora do "veio" por pessoa, para a sugestão começar por quem chegou por último. */
export const arrivalOrderOf = (people: TAttendancePerson[]): TArrivalOrder =>
  new Map(
    people.map((person) => [
      person.profileId ?? person.guestId ?? "",
      person.arrivedAt,
    ])
  );
