import { describe, expect, test } from "bun:test";
import type { TReceiptReason } from "../racha-types";
import {
  bolinhasChooseAfter,
  sortBalanceConfirmed,
  sortRerunText,
  SWAP_MATCH_STARTED,
  swapCountLabel,
  swapDoneToast,
  swapMovedText,
  swapNoteTitle,
  swapNotifiedText,
  swapPairText,
  swapStarsText,
  ACTION_FAILED,
  ATTENDANCE_CREDIT_ALREADY_USED,
  ATTENDANCE_MENSALISTA_PAID,
  ATTENDANCE_NOT_CONFIRMED,
  attendancePaymentNote,
  PAY_PAID_TEXT,
  payPaidText,
  RECEIPT_LIMIT_TEXT,
  receiptErrorMessage,
  receiptReasonText,
  receiptQueueText,
  receiptUndoText,
  nudgeErrorMessage,
  adminLimitHint,
  planOwnerOver,
  TRANSFER_PLAN_LIMIT,
  ATTENDANCE_SPOT_LIMIT,
  attendanceCapacity,
  FINISH_EVENT_PAYMENTS_NOT_REVIEWED,
  MATCH_ALREADY_OPEN,
  MATCH_ALREADY_REINFORCED,
  MATCH_INVALID_DONOR,
  MATCH_INVALID_GOALKEEPER,
  MATCH_INVALID_SCORER,
  MATCH_LOCKED,
  MATCH_NO_DONOR_TEAM,
  MATCH_NO_OPEN,
  MATCH_NOT_ENOUGH_TEAMS,
  MATCH_NOT_ON_FIELD,
  MATCH_PENALTY_WINNER_REQUIRED,
  SORT_NOT_CONDUCTOR,
  SORT_ROSTER_CHANGED,
  finishEventErrorMessage,
  finishEventPaidSummary,
  matchErrorMessage,
  matchFailureMessage,
  membersHiddenBlocked,
  resenhaSummarySegments,
  positionDetailChoose,
  positionDetailPendingMessage,
  resenhaSummary,
  seasonHomeMine,
  sortAttendanceSummary,
  sortErrorMessage,
  sortFailureMessage,
  sortMissingLinePlayers,
} from "./racha-messages";

// todos os códigos que as RPCs do Sorteio levantam e o app trata
const SORT_ERROR_CODES = [
  "not_conductor",
  "not_member",
  "already_confirmed",
  "event_not_upcoming",
  "not_enough_players",
  "no_proposal",
  "roster_changed",
  "proposal_outdated",
  "goalkeeper_not_found",
  "team_full",
  "sort_confirmed",
  "sort_not_confirmed",
  "event_not_active",
  "not_confirmed",
  "already_participating",
  "use_return",
  "not_left",
  "spot_limit",
  "position_detail_required",
  "position_detail_mismatch",
  "position_detail_pending",
];

describe("sortErrorMessage", () => {
  test.each(SORT_ERROR_CODES)("%s tem mensagem própria", (code) => {
    const message = sortErrorMessage(code);
    expect(message).not.toBe(ACTION_FAILED);
    expect(message.length).toBeGreaterThan(0);
  });

  test("elenco mudou e proposta velha pedem novo Sorteio", () => {
    expect(sortErrorMessage("roster_changed")).toBe(SORT_ROSTER_CHANGED);
    expect(sortErrorMessage("proposal_outdated")).toBe(SORT_ROSTER_CHANGED);
    expect(SORT_ROSTER_CHANGED).toBe("A lista mudou. Sorteie novamente.");
  });

  test("spot_limit reaproveita a mensagem de vaga", () => {
    expect(sortErrorMessage("spot_limit")).toBe(ATTENDANCE_SPOT_LIMIT);
  });

  test("código desconhecido e falha de rede caem na mensagem genérica", () => {
    expect(sortErrorMessage("network_error")).toBe(ACTION_FAILED);
    expect(sortErrorMessage("xyz")).toBe(ACTION_FAILED);
  });
});

describe("encerrar evento pago", () => {
  test("payments_not_reviewed tem mensagem própria; o resto cai no genérico", () => {
    expect(finishEventErrorMessage(new Error("payments_not_reviewed"))).toBe(
      FINISH_EVENT_PAYMENTS_NOT_REVIEWED
    );
    expect(finishEventErrorMessage(new Error("not_allowed"))).toBe(
      ACTION_FAILED
    );
  });

  test("resumo com e sem Meta", () => {
    expect(finishEventPaidSummary(12, 9, 10)).toBe(
      "12 vieram · 9 pagaram · Meta 10"
    );
    expect(finishEventPaidSummary(12, 9, null)).toBe(
      "12 vieram · 9 pagaram · Meta não definida"
    );
  });
});

describe("posição pendente", () => {
  const pendingError = (pendingNames: string[]) =>
    Object.assign(new Error("position_detail_pending"), { pendingNames });

  test("lista os nomes que o banco mandou", () => {
    expect(sortFailureMessage(pendingError(["Rita"]))).toBe(
      "Rita está com a posição pendente. Complete antes de sortear."
    );
    expect(sortFailureMessage(pendingError(["Caio", "Rita", "Zé"]))).toBe(
      "Caio, Rita e Zé estão com a posição pendente. Complete antes de sortear."
    );
  });

  test("sem nomes legíveis, a frase genérica", () => {
    expect(sortFailureMessage(new Error("position_detail_pending"))).toBe(
      positionDetailPendingMessage([])
    );
  });

  test("erro do seletor traz as opções da zona", () => {
    expect(positionDetailChoose(["Volante", "Meia"])).toBe(
      "Escolha Volante ou Meia para continuar."
    );
    expect(
      positionDetailChoose(["Zagueiro", "Lateral Esquerdo", "Lateral Direito"])
    ).toBe(
      "Escolha Zagueiro, Lateral Esquerdo ou Lateral Direito para continuar."
    );
  });
});

describe("S1 do Sorteio", () => {
  test("resumo e bloqueio falam de quem veio", () => {
    expect(sortAttendanceSummary(11, 6)).toBe("11 confirmaram · 6 vieram");
    expect(sortMissingLinePlayers(2)).toContain("que vieram");
  });
});

const MATCH_ERROR_CODES = [
  "match_open",
  "no_open_match",
  "not_enough_teams",
  "match_locked",
  "penalty_winner_required",
  "invalid_goalkeeper",
  "invalid_scorer",
  "not_on_field",
  "already_reinforced",
  "invalid_donor",
  "no_donor",
  "not_conductor",
] as const;

describe("matchErrorMessage", () => {
  test.each(MATCH_ERROR_CODES)("%s tem mensagem própria", (code) => {
    const message = matchErrorMessage(code);
    expect(message).not.toBe(ACTION_FAILED);
    expect(message.length).toBeGreaterThan(0);
  });

  test("códigos da Partida batem com o texto fixo", () => {
    expect(matchErrorMessage("match_open")).toBe(MATCH_ALREADY_OPEN);
    expect(matchErrorMessage("no_open_match")).toBe(MATCH_NO_OPEN);
    expect(matchErrorMessage("not_enough_teams")).toBe(MATCH_NOT_ENOUGH_TEAMS);
    expect(matchErrorMessage("match_locked")).toBe(MATCH_LOCKED);
    expect(matchErrorMessage("penalty_winner_required")).toBe(
      MATCH_PENALTY_WINNER_REQUIRED
    );
    expect(matchErrorMessage("invalid_goalkeeper")).toBe(
      MATCH_INVALID_GOALKEEPER
    );
    expect(matchErrorMessage("invalid_scorer")).toBe(MATCH_INVALID_SCORER);
    expect(matchErrorMessage("not_on_field")).toBe(MATCH_NOT_ON_FIELD);
    expect(matchErrorMessage("already_reinforced")).toBe(
      MATCH_ALREADY_REINFORCED
    );
    expect(matchErrorMessage("invalid_donor")).toBe(MATCH_INVALID_DONOR);
    expect(matchErrorMessage("no_donor")).toBe(MATCH_NO_DONOR_TEAM);
    expect(matchErrorMessage("not_conductor")).toBe(SORT_NOT_CONDUCTOR);
  });

  test("código desconhecido e falha de rede caem na mensagem genérica", () => {
    expect(matchErrorMessage("xyz")).toBe(ACTION_FAILED);
    expect(matchFailureMessage(new Error("network_error"))).not.toBe(
      ACTION_FAILED
    );
    expect(matchFailureMessage(new Error("xyz"))).toBe(ACTION_FAILED);
  });
});

describe("resenhaSummary", () => {
  test("zero Partidas", () => {
    expect(resenhaSummary(0, ["Diego"], 3)).toBe("Nenhuma Partida jogada");
  });

  test("sem gols", () => {
    expect(resenhaSummary(4, [], 0)).toBe("4 Partidas · sem gols");
  });

  test("um nome → artilheiro", () => {
    expect(resenhaSummary(5, ["Diego"], 3)).toBe(
      "5 Partidas · artilheiro Diego, 3 gols"
    );
  });

  test("dois nomes → artilheiros + namesLine", () => {
    expect(resenhaSummary(6, ["Diego", "Rafa"], 2)).toBe(
      "6 Partidas · artilheiros Diego e Rafa, 2 gols"
    );
  });

  test("três nomes → artilheiros + namesLine", () => {
    expect(resenhaSummary(6, ["Diego", "Juninho", "Rafa"], 2)).toBe(
      "6 Partidas · artilheiros Diego, Juninho e Rafa, 2 gols"
    );
  });
});

describe("seasonHomeMine", () => {
  test("gols", () => {
    expect(seasonHomeMine(4, "gols")).toBe("você é 4º em gols");
  });

  test("assistências", () => {
    expect(seasonHomeMine(1, "assistências")).toBe("você é 1º em assistências");
  });

  test("vitórias", () => {
    expect(seasonHomeMine(10, "vitórias")).toBe("você é 10º em vitórias");
  });
});

describe("membersHiddenBlocked", () => {
  test("singular com 1 e plural com N", () => {
    expect(membersHiddenBlocked(1)).toBe(
      "1 pessoa que você bloqueou não aparece aqui."
    );
    expect(membersHiddenBlocked(3)).toBe(
      "3 pessoas que você bloqueou não aparecem aqui."
    );
  });
});

describe("resenhaSummarySegments", () => {
  test("empate: o bloqueado sai do texto e o número fica", () => {
    expect(
      resenhaSummarySegments(5, ["Ana", "Carlos"], [false, true], 2)
    ).toEqual([{ text: "5 Partidas · artilheiro Ana, 2 gols" }]);
  });

  test("artilheiro único bloqueado vira o marcador em muted", () => {
    expect(resenhaSummarySegments(5, ["Carlos"], [true], 1)).toEqual([
      { text: "5 Partidas · artilheiro " },
      { text: "Pessoa bloqueada", isMuted: true },
      { text: ", 1 gol" },
    ]);
  });

  test("sem bloqueado, o texto de sempre", () => {
    expect(
      resenhaSummarySegments(5, ["Ana", "Bia"], [false, false], 2)
    ).toEqual([{ text: "5 Partidas · artilheiros Ana e Bia, 2 gols" }]);
  });
});

describe("textos do plano", () => {
  test("tetos com o número vindo do servidor", () => {
    expect(planOwnerOver(3)).toBe(
      "Você é dono de 3 rachas. No plano grátis o limite é 1."
    );
    expect(adminLimitHint(2)).toBe("Até 2 admins no plano grátis.");
    expect(TRANSFER_PLAN_LIMIT("Ana")).toBe(
      "Ana já é dono de outro racha e não tem o Pro. No plano grátis, cada pessoa é dona de um racha só."
    );
  });
});

describe("nudgeErrorMessage", () => {
  test("event_not_upcoming usa a frase de event_started", () => {
    expect(nudgeErrorMessage("event_not_upcoming")).toBe(
      nudgeErrorMessage("event_started")
    );
  });
});

describe("attendancePaymentNote", () => {
  const receipt = {
    paidViaReceipt: false,
    openStatus: null,
    openSentAt: null,
    payerName: null,
    personName: "Superman",
  } as const;

  test("sem comprovante, mantém crédito e dinheiro", () => {
    expect(attendancePaymentNote(15, 10)).toBe("R$ 15 crédito + R$ 10");
    expect(attendancePaymentNote(null, null, receipt)).toBeNull();
  });

  test("em aberto: a hora do envio em São Paulo vence tudo", () => {
    expect(
      attendancePaymentNote(15, 10, {
        ...receipt,
        paidViaReceipt: true,
        openStatus: "queued",
        openSentAt: "2026-12-09T22:44:00Z",
      })
    ).toBe("Comprovante enviado às 19:44");
  });

  test("pago pelo comprovante: o Dono vê quem fez o PIX quando não é a pessoa", () => {
    const paid = { ...receipt, paidViaReceipt: true };
    expect(attendancePaymentNote(null, 13, paid)).toBe("via comprovante");
    expect(
      attendancePaymentNote(null, 13, { ...paid, payerName: "Maria S." })
    ).toBe("via comprovante · PIX feito por Maria S.");
    expect(
      attendancePaymentNote(null, 13, { ...paid, payerName: "superman" })
    ).toBe("via comprovante");
    expect(
      attendancePaymentNote(null, 13, {
        ...paid,
        payerName: "CARLOS E LIMA",
        personName: "Carlos",
      })
    ).toBe("via comprovante");
  });
});

describe("textos do comprovante", () => {
  test("undo e variante do pago", () => {
    expect(receiptUndoText("Superman")).toBe(
      "Superman volta a ver o Pagar nesta diária."
    );
    expect(payPaidText(false)).toBe(PAY_PAID_TEXT);
    expect(payPaidText(true)).not.toBe(PAY_PAID_TEXT);
  });

  test("erro do código; o resto cai no genérico", () => {
    expect(receiptErrorMessage(new Error("receipt_daily_limit"))).toBe(
      RECEIPT_LIMIT_TEXT
    );
    expect(receiptErrorMessage(new Error("outro"))).toBe(ACTION_FAILED);
  });

  test("erros do desfazer, que vêm do set_attendance_paid", () => {
    expect(receiptErrorMessage(new Error("credit_already_used"))).toBe(
      ATTENDANCE_CREDIT_ALREADY_USED
    );
    expect(receiptErrorMessage(new Error("mensalista_paid"))).toBe(
      ATTENDANCE_MENSALISTA_PAID
    );
    expect(receiptErrorMessage(new Error("not_confirmed"))).toBe(
      ATTENDANCE_NOT_CONFIRMED
    );
  });

  test("resumo da fila no singular e no plural", () => {
    expect(receiptQueueText(1)).toBe("1 comprovante para conferir");
    expect(receiptQueueText(2)).toBe("2 comprovantes para conferir");
  });
});

describe("receiptReasonText", () => {
  // um por valor do check de payment_receipt.reason
  const reasons: TReceiptReason[] = [
    "amount",
    "date",
    "recipient",
    "scheduled",
    "payer_is_member",
    "id_format",
    "id_used",
    "changed",
    "unreadable_twice",
    "read_failed",
    "manual_review",
  ];

  test("todo motivo tem texto próprio e distinto", () => {
    const texts = reasons.map((r) => receiptReasonText(r, "Superman"));
    expect(new Set(texts).size).toBe(reasons.length);
    for (const text of texts) expect(text.length).toBeGreaterThan(10);
  });

  test("agendado cita o nome; ID usado tem a frase do design", () => {
    expect(receiptReasonText("scheduled", "Superman")).toContain("Superman");
    expect(receiptReasonText("id_used", "x")).toBe(
      "Este ID de transação já foi usado em outro pagamento."
    );
  });
});

describe("attendanceCapacity", () => {
  test("com limite e vagas sobrando", () => {
    expect(
      attendanceCapacity({ spotLimit: 10, lineCount: 7, total: 9 })
    ).toEqual({ count: 7, label: "de 10 vagas" });
  });

  test("com limite e cheio, goleiro fora da conta", () => {
    expect(
      attendanceCapacity({ spotLimit: 10, lineCount: 10, total: 12 })
    ).toEqual({ count: 10, label: "de 10 vagas · lotado" });
  });

  test("cheio com limite 1, singular", () => {
    expect(
      attendanceCapacity({ spotLimit: 1, lineCount: 1, total: 1 })
    ).toEqual({ count: 1, label: "de 1 vaga · lotado" });
  });

  test("sem limite, o total inclui o goleiro", () => {
    expect(
      attendanceCapacity({ spotLimit: null, lineCount: 4, total: 5 })
    ).toEqual({ count: 5, label: "confirmados" });
  });

  test("singular", () => {
    expect(
      attendanceCapacity({ spotLimit: null, lineCount: 1, total: 1 })
    ).toEqual({ count: 1, label: "confirmado" });
  });
});

describe("troca manual", () => {
  const at = (
    name: string,
    teamNumber: number | null,
    queueOrder?: number
  ) => ({
    name,
    teamNumber,
    queueOrder: queueOrder ?? null,
  });

  test("singular e plural", () => {
    expect([swapCountLabel(1), swapCountLabel(2)]).toEqual([
      "1 troca",
      "2 trocas",
    ]);
    expect(sortRerunText(1)).toBe("Re-sortear desfaz a troca que você fez.");
    expect(sortRerunText(2)).toBe(
      "Re-sortear desfaz as 2 trocas que você fez."
    );
    expect(sortBalanceConfirmed(0)).toBe("Equilíbrio do Sorteio confirmado");
    expect(sortBalanceConfirmed(1)).toBe(
      "Equilíbrio do Sorteio, antes de 1 troca"
    );
    expect(sortBalanceConfirmed(2)).toBe(
      "Equilíbrio do Sorteio, antes de 2 trocas"
    );
  });

  test("resumo de linha e da fila do gol", () => {
    expect(swapPairText(at("Pedro H.", 1), at("Lucas M.", 2))).toBe(
      "Pedro H. (Time 1) \u2194\uFE0E Lucas M. (Time 2)"
    );
    expect(swapPairText(at("Caio", null, 1), at("João", null, 3))).toBe(
      "Caio (1º da fila) \u2194\uFE0E João (3º da fila)"
    );
    expect(
      swapStarsText([
        { teamNumber: 1, before: 18, after: 17 },
        { teamNumber: 2, before: 16, after: 17 },
      ])
    ).toBe("Time 1: 18 → 17 · Time 2: 16 → 17");
  });

  test("frase de aviso", () => {
    expect(swapNotifiedText([])).toBeNull();
    expect(swapNotifiedText(["Pedro H."])).toBe("Pedro H. vai ser avisado.");
    expect(swapNotifiedText(["Pedro H.", "Lucas M."])).toBe(
      "Os dois vão ser avisados."
    );
  });

  test("sucesso, nota e erros", () => {
    expect(swapDoneToast(at("Pedro H.", 1), at("Lucas M.", 2))).toBe(
      "Pedro H. e Lucas M. trocaram de Time."
    );
    expect(swapDoneToast(at("Caio", null, 1), at("João", 1))).toBe(
      "Caio e João trocaram de lugar."
    );
    expect(
      swapNoteTitle(
        { displayName: "Pedro H.", toTeamNumber: 2 },
        { displayName: "Lucas M.", toTeamNumber: 1 }
      )
    ).toBe("Troca · Pedro H. foi para o Time 2 e Lucas M. para o Time 1.");
    expect(swapMovedText(at("Lucas M.", 2))).toBe(
      "Lucas M. não está mais no Time 2. Escolha de novo."
    );
    expect(sortErrorMessage("match_open")).toBe(SWAP_MATCH_STARTED);
  });

  test("consequência de escolher nas Bolinhas", () => {
    expect(bolinhasChooseAfter(4, 5, 1, 5)).toBe(
      "O Time 4 fica com 5 de 5 e o Time 5 com 1 de 5."
    );
  });
});
