// arquivo próprio: a Presença invalida o rascunho, que já importa a Presença
export const eventSortProposalKey = (rachaId: string, eventId: string) =>
  ["racha", rachaId, "event", eventId, "sort-proposal"] as const;

// a última falha dos Times: as folhas se fecham e deixam a mensagem para o rodapé
export const sortFailureKey = (rachaId: string, eventId: string) =>
  ["racha", rachaId, "event", eventId, "sort-failure"] as const;
