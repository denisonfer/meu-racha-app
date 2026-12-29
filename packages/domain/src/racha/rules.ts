import type { TYellowCardMode } from "../match/types";

export type TGameMode = "WINNER_STAYS" | "ROTATION" | "MAX_WINS";
export type TTieRule =
  "BOTH_OUT" | "BOTH_STAY" | "PENALTIES" | "CHALLENGER_WINS";
export type TTieReturnOrder = "RANDOM" | "TEAM_ORDER";

export type TRachaRules = {
  outfieldPerTeam: number;
  gameMode: TGameMode;
  maxConsecutiveWins: number; // só vale em MAX_WINS, mas fica guardado
  tieRule: TTieRule; // não vale em ROTATION, mas fica guardado
  tieReturnOrder: TTieReturnOrder; // só vale quando os dois Times saem: tieReturnOrderApplies
  considerPosition: boolean;
  sortByArrival: boolean;
  matchDurationMin: number | null; // null = sem relógio
  yellowCardMode: TYellowCardMode;
  yellowOutMin: number; // só vale em timed, mas fica guardado
};

// faixas espelham os checks da tabela racha: o banco é quem garante
export const OUTFIELD_PER_TEAM_MIN = 3;
export const OUTFIELD_PER_TEAM_MAX = 10;
export const MAX_WINS_MIN = 2;
export const MAX_WINS_MAX = 10;
export const MATCH_DURATION_MIN = 1;
export const MATCH_DURATION_MAX = 90;
export const YELLOW_OUT_MIN = 1;
export const YELLOW_OUT_MAX = 90;
export const RACHA_NAME_MIN = 2;
export const RACHA_NAME_MAX = 40;
export const RACHA_NAME_PATTERN = /^\p{L}[\p{L}\d '.-]*$/u;

// 16 é o mínimo do app; 90, o teto do Cadastro
export const MIN_AGE_MIN = 16;
export const MIN_AGE_MAX = 90;
export const DEFAULT_MIN_AGE = 30;

export const PLACE_MAX = 120;
export const PRICE_MIN = 1;
export const PRICE_MAX = 9999;
export const HOUR_MIN = 0;
export const HOUR_MAX = 23;
export const MINUTE_MIN = 0;
export const MINUTE_MAX = 59;
export const SPOT_LIMIT_MAX = 32767; // teto do smallint
export const spotLimitFloor = (outfieldPerTeam: number) => 2 * outfieldPerTeam;

export const DEFAULT_RACHA_RULES: TRachaRules = {
  outfieldPerTeam: 5,
  gameMode: "WINNER_STAYS",
  maxConsecutiveWins: 2,
  tieRule: "BOTH_OUT",
  tieReturnOrder: "RANDOM",
  considerPosition: false,
  sortByArrival: true,
  matchDurationMin: 10,
  yellowCardMode: "timed",
  yellowOutMin: 2,
};

const TIE_RULE_LABEL: Record<TTieRule, string> = {
  BOTH_OUT: "Sai ambos",
  BOTH_STAY: "Fica ambos",
  PENALTIES: "Pênaltis",
  CHALLENGER_WINS: "Desafiante leva",
};

/** Rotação sempre tira os dois; nos outros modos, só Pênaltis nunca tira. */
export const tieReturnOrderApplies = (
  rules: Pick<TRachaRules, "gameMode" | "tieRule">
) => rules.gameMode === "ROTATION" || rules.tieRule !== "PENALTIES";

export const isSameRules = (a: TRachaRules, b: TRachaRules) =>
  (Object.keys(a) as (keyof TRachaRules)[]).every((key) => a[key] === b[key]);

export function formatRulesSummary(rules: TRachaRules): string[] {
  const parts = [`${rules.outfieldPerTeam} na linha`];

  if (rules.gameMode === "WINNER_STAYS") parts.push("Rei da Quadra");
  if (rules.gameMode === "ROTATION") parts.push("Rotação");
  if (rules.gameMode === "MAX_WINS")
    parts.push(`Máx. ${rules.maxConsecutiveWins} vitórias`);

  if (rules.gameMode !== "ROTATION") parts.push(TIE_RULE_LABEL[rules.tieRule]);
  if (rules.considerPosition) parts.push("Posição no sorteio");
  parts.push(
    rules.matchDurationMin ? `${rules.matchDurationMin} min` : "sem relógio"
  );
  parts.push(
    rules.yellowCardMode === "timed"
      ? `Amarelo ${rules.yellowOutMin} min fora`
      : "Amarelo advertência"
  );

  return parts;
}
