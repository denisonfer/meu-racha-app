import type { TMatchPerson } from "@meu-racha/domain";

/** Goleiro escolhido à mão por Time, até o Iniciar. */
type TPicks = Record<string, string>;

type TNextSide = { teamId: string; goalkeeper: TMatchPerson | null };

/**
 * Quem o banco porá em cada gol ao iniciar (regra 8.3): espelha
 * private.event_match_place_goalkeeper, que recebe primeiro o Time da casa. Pôr
 * num lado o goleiro previsto para o outro faz os dois trocarem de lado.
 */
export function nextMatchKeepers(
  next: { home: TNextSide; away: TNextSide },
  queue: { person: TMatchPerson }[],
  picks: TPicks
) {
  const keepers = { home: next.home.goalkeeper, away: next.away.goalkeeper };
  const place = (side: "home" | "away", other: "home" | "away") => {
    const pickedId = picks[next[side].teamId];
    const picked = queue.find(({ person }) => person.personId === pickedId);
    if (!picked || keepers[side]?.personId === pickedId) return;
    if (keepers[other]?.personId === pickedId) keepers[other] = keepers[side];
    keepers[side] = picked.person;
  };
  place("home", "away");
  place("away", "home");
  return keepers;
}

/** O banco recusa o mesmo goleiro nos dois lados: vale o último toque. */
export const pickNextKeeper = (
  picks: TPicks,
  teamId: string,
  personId: string
): TPicks => ({
  ...Object.fromEntries(
    Object.entries(picks).filter(([, picked]) => picked !== personId)
  ),
  [teamId]: personId,
});

/**
 * O que o Iniciar manda. A escolha à mão só vale enquanto a pessoa segue na fila
 * do gol: quem foi embora o banco recusa (`invalid_goalkeeper`).
 */
export const startKeeperIds = (
  next: { home: TNextSide; away: TNextSide },
  queue: { person: TMatchPerson }[],
  picks: TPicks
) => {
  const valid = (teamId: string) => {
    const pickedId = picks[teamId];
    return queue.some(({ person }) => person.personId === pickedId)
      ? pickedId!
      : null;
  };
  return {
    homeGoalkeeperId: valid(next.home.teamId),
    awayGoalkeeperId: valid(next.away.teamId),
  };
};
