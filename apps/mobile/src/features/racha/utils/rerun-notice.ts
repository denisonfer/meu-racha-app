import type { TSortProposal } from "@meu-racha/domain";
import { rerunSortText, todayRerunText } from "./racha-messages";
import { sortPersonId } from "./sort-view";
import type { TTodayChoiceInput } from "./today-position";

export type TRerunAction =
  { kind: "sort" } | { kind: "apply" } | { kind: "clear"; personId: string };

/**
 * O que se perde ao sortear por cima das trocas; null quando não há o que
 * confirmar. Decide tanto abrir a folha quanto mantê-la aberta.
 */
export function rerunNotice(
  action: TRerunAction,
  proposal: TSortProposal
): string | null {
  if (action.kind === "sort") {
    return proposal.swapCount > 0 || proposal.leftoverEdited
      ? rerunSortText(proposal.swapCount, proposal.leftoverEdited)
      : null;
  }
  if (proposal.state !== "ready" || !proposal.hasCompleteSwap) return null;
  // fora dos Times o banco só apaga a escolha, sem sortear
  if (
    action.kind === "clear" &&
    !proposal.teams.some((team) =>
      team.players.some((player) => sortPersonId(player) === action.personId)
    )
  )
    return null;
  return todayRerunText(proposal.mode === "split", proposal.leftoverEdited);
}

/** Parâmetros da folha de aviso; sem versão quando o rascunho já não vale. */
export const rerunQuery = (
  action: TRerunAction,
  proposal: TSortProposal,
  choices: TTodayChoiceInput[] = []
): string =>
  [
    `action=${action.kind}`,
    proposal.state === "ready" ? `version=${proposal.version}` : null,
    action.kind === "apply"
      ? `choices=${encodeURIComponent(JSON.stringify(choices))}`
      : null,
    action.kind === "clear" ? `person=${action.personId}` : null,
  ]
    .filter(Boolean)
    .join("&");
