import type { TPlaysAs } from "@meu-racha/domain";
import type { TMemberUpdateResult } from "../racha-types";
import { MEMBER_SAVED } from "./racha-messages";

export type TPositionChangeNoticeInput = {
  from: TPlaysAs;
  to: TPlaysAs;
  /** Nome de quem é editado; nulo quando a pessoa edita a si mesma. */
  name: string | null;
  /** O Evento sem Sorteio confirmado em que a pessoa tem Presença. */
  event: {
    status: "confirmed" | "waitlisted";
    didAttend: boolean;
    spotLimit: number | null;
    /** Vagas de linha ocupadas; goleiro não conta. */
    occupancy: number;
    isPaid: boolean;
    /** Goleiro não paga neste Evento. */
    isGoalkeeperExempt: boolean;
  } | null;
};

/**
 * O que a edição faz na Presença e no dinheiro, dito antes de salvar. É previsão:
 * quem decide é o banco, e `memberSavedMessage` conta o que aconteceu.
 */
export function positionChangeNotice({
  from,
  to,
  name,
  event,
}: TPositionChangeNoticeInput): string[] {
  if (from === to || event === null) return [];
  const who = name ?? "Você";
  const { status, spotLimit } = event;

  if (to === "OUTFIELD") {
    if (spotLimit === null) return [];
    if (event.occupancy < spotLimit) {
      return [`${who} continua no próximo Evento e ocupa uma vaga de linha.`];
    }
    return [
      `As vagas de linha estão cheias: ${name ?? "você"} vai para a Lista de espera.${
        event.didAttend ? " O “veio” sai." : ""
      }`,
    ];
  }

  const lines = [
    status === "waitlisted"
      ? `${who} sai da Lista de espera e fica com a Presença confirmada no gol.`
      : spotLimit === null
        ? `${who} continua no próximo Evento, agora no gol.`
        : `${who} continua no próximo Evento, agora no gol, e libera a vaga de linha.`,
  ];
  if (event.isPaid && event.isGoalkeeperExempt) {
    lines.push(
      "Goleiro não paga esse Evento: diária já paga não conta na Meta nem no Crédito, e o app não aceita novo pagamento. Valor já enviado se acerta direto com o Dono."
    );
  }
  return lines;
}

/** O resultado real, dito depois de salvar. */
export function memberSavedMessage(
  result: TMemberUpdateResult | null,
  change: {
    isPositionChanged: boolean;
    isPlaysAsChanged: boolean;
    name: string | null;
  }
): string {
  if (!result || !change.isPositionChanged) return MEMBER_SAVED;
  const who = change.name ?? "Você";
  const parts: string[] = [];
  if (change.isPlaysAsChanged && result.newStatus === "waitlisted") {
    parts.push(`${who} foi para a Lista de espera.`);
  } else if (change.isPlaysAsChanged && result.newStatus === "confirmed") {
    parts.push(
      result.previousStatus === "waitlisted"
        ? `${who} saiu da Lista de espera e está com a Presença confirmada.`
        : `${who} continua com a Presença confirmada.`
    );
  }
  if (result.teamsPublished) {
    parts.push("Os Times já saíram. A mudança vale nos próximos Eventos.");
  }
  return [MEMBER_SAVED, ...parts].join(" ");
}
