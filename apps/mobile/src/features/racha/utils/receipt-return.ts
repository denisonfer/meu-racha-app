import type { TReceipt } from "../racha-types";

/**
 * Para onde a conferência volta depois de uma ação: a Presença só existe para o
 * Evento aberto (CPC6); nulo = a tela de origem.
 */
export const receiptReturnHref = (
  rachaId: string,
  eventId: string,
  eventState: TReceipt["eventState"]
): `/racha/${string}/event/${string}/attendance` | null =>
  eventState === "open"
    ? `/racha/${rachaId}/event/${eventId}/attendance`
    : null;

/**
 * Quantas telas a folha de desfazer fecha para voltar à origem: aberta da
 * conferência (`from: "review"`), fecha as duas; da Presença, só ela.
 */
export const receiptUndoDismissCount = (from: string | undefined): 1 | 2 =>
  from === "review" ? 2 : 1;
