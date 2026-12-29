import type { TGameMode } from "../racha/rules";
import type { TMatchTeamQueueEntry } from "./types";

export function moveTeam(order: string[], from: number, to: number): string[] {
  const next = order.slice();
  const [moved] = next.splice(from < 0 ? order.length : from, 1);
  if (moved === undefined || to < 0 || to >= order.length) return order.slice();
  next.splice(to, 0, moved);
  return next;
}

/** O Time que perde as vitórias seguidas ao salvar: saiu dos dois primeiros da fila. */
export function queueStreakLoss(
  teams: TMatchTeamQueueEntry[],
  order: string[],
  gameMode: TGameMode | null
): { teamNumber: number; wins: number } | null {
  if (gameMode !== "MAX_WINS") return null;
  const next = order.slice(0, 2);
  const loser = teams.find(
    (team) =>
      team.queueOrder <= 2 && team.winStreak > 0 && !next.includes(team.teamId)
  );
  return loser ? { teamNumber: loser.teamNumber, wins: loser.winStreak } : null;
}
