import {
  asksPositionDetail,
  MATCH_DURATION_MAX,
  MATCH_DURATION_MIN,
  YELLOW_OUT_MAX,
  YELLOW_OUT_MIN,
  MIN_AGE_MAX,
  MIN_AGE_MIN,
  nameMatches,
  namesLine,
  POSITION_DETAIL_LABELS,
  RACHA_NAME_MIN,
  type TPositionLayer,
  visibleScorers,
} from "@meu-racha/domain";
import type { TReceiptReason } from "../racha-types";
import { joinNames } from "./sort-view";

/**
 * Todo pt-BR de erro do Racha mora aqui; a api fala em código, a tela fala em
 * português.
 */
export const NAME_REQUIRED =
  "Falta o nome do racha. Digite um nome para criar.";
export const NAME_TOO_SHORT = `Mínimo de ${RACHA_NAME_MIN} caracteres.`;
export const NAME_INVALID = "Use letras e números, começando por letra.";
export const MATCH_DURATION_INVALID = `De ${MATCH_DURATION_MIN} a ${MATCH_DURATION_MAX} minutos, ou Sem relógio.`;
export const YELLOW_OUT_INVALID = `De ${YELLOW_OUT_MIN} a ${YELLOW_OUT_MAX} minutos.`;
export const yellowShorterThanMatch = (durationMin: number) =>
  `O amarelo precisa ser menor que a Duração da partida (${durationMin} min).`;
export const MIN_AGE_INVALID = `De ${MIN_AGE_MIN} a ${MIN_AGE_MAX} anos, ou Sem idade mínima.`;

// sem compra disponível o texto promete o Pro para depois
export const PLAN_OWNER_LIMIT =
  "No plano grátis você pode ser dono de 1 racha. O Pro chega em breve.";
export const PLAN_OWNER_LIMIT_FREE = "No plano grátis você é dono de 1 racha.";
export const planOwnerOver = (count: number) =>
  `Você é dono de ${count} rachas. No plano grátis o limite é 1.`;
export const PRO_LEARN = "Conhecer o Pro";

export const CREATE_RACHA_FAILED =
  "Não criou o racha. Toque em Criar racha para tentar de novo.";

export const isPlanOwnerLimit = (code: string | null) =>
  code === "plan_owner_limit";

export const INVITE_CODE_INVALID =
  "Código inválido. Confira com quem te convidou.";
export const INVITE_CHECK_FAILED =
  "Não deu pra verificar. Confira a internet e toque em Continuar de novo.";
export const REQUEST_JOIN_FAILED =
  "Não enviou o pedido. Toque em Solicitar entrada para tentar de novo.";
export const CANCEL_JOIN_REQUEST_FAILED =
  "Não cancelou o pedido. Toque em Cancelar pedido para tentar de novo.";
export const JOIN_REQUEST_CANCELLED = "Pedido cancelado.";
export const JOIN_REQUEST_ALREADY_ANSWERED = "Este pedido já foi respondido.";

export const JOIN_REQUEST_APPROVED = (name: string) =>
  `${name} entrou no racha.`;
export const JOIN_REQUEST_REFUSED = "Pedido recusado.";
export const JOIN_REQUEST_ALREADY_RESOLVED = "Este pedido já foi resolvido.";
export const APPROVE_NOW_OUTFIELD =
  "Esta pessoa agora joga na linha. Escolha as Estrelas.";
export const JOIN_REQUEST_ACTION_FAILED =
  "Não deu pra concluir. Confira a internet e tente de novo.";

export const NAME_REQUIRED_TO_SAVE =
  "Falta o nome do racha. Digite um nome para salvar.";
export const RACHA_SAVED = "Alterações salvas.";
export const SAVE_RACHA_FAILED =
  "Não salvou. Toque em Salvar para tentar de novo.";
export const DISCARD_CHANGES_TITLE = "Descartar alterações?";
export const RACHA_DELETED = "Racha excluído.";
export const DELETE_RACHA_FAILED = JOIN_REQUEST_ACTION_FAILED;
export const NOT_OWNER = "Só o dono pode mudar o racha.";

export const adminLimitHint = (limit: number) =>
  `Até ${limit} admins no plano grátis.`;
export const adminLimitReached = (limit: number) =>
  `Já são ${limit} admins, o máximo no plano grátis.`;
export const MEMBER_SAVED = RACHA_SAVED;
export const MEMBER_BACK_TO_OUTFIELD =
  "Ao salvar, voltam as Estrelas e a Super Estrela da última vez na linha. Quem nunca foi avaliado começa com 3 Estrelas. Depois dá para mudar.";
export const SAVE_MEMBER_FAILED = SAVE_RACHA_FAILED;
export const MEMBER_EXPELLED = (name: string) =>
  `${name} foi removido do racha.`;
export const MEMBER_GONE = "Este membro não está mais no racha.";
export const REQUESTS_NOT_ALLOWED =
  "Você não pode mais responder pedidos neste racha.";
export const MEMBER_NOT_ALLOWED = "Você não pode mais mudar este membro.";
export const OWNERSHIP_TRANSFERRED = (name: string) =>
  `${name} agora é o dono do racha.`;
export const TRANSFER_PLAN_LIMIT = (name: string) =>
  `${name} já é dono de outro racha e não tem o Pro. No plano grátis, cada pessoa é dona de um racha só.`;
export const OWNER_HINT_TO_LEAVE =
  "Para sair do racha, passe ele para outro membro em Membros.";
export const OWNER_CANNOT_LEAVE =
  "Você agora é o dono. Para sair, passe o racha para outro membro.";
export const NOTICE_OWNERSHIP_RECEIVED = "Você agora é o dono deste racha.";
export const LEFT_RACHA = "Você saiu do racha.";
export const ACTION_FAILED = JOIN_REQUEST_ACTION_FAILED;
export const NOTICE_RACHA_DELETED = "O dono excluiu este racha.";
export const NOTICE_REMOVED =
  "Você não faz mais parte deste racha. Se quiser voltar, peça de novo com o código.";

export const PLACE_REQUIRED = "Informe o local.";
export const PLACE_TOO_LONG = "Máximo de 120 caracteres.";
export const KICKOFF_REQUIRED = "Informe o horário.";
export const WEEKDAY_REQUIRED = "Escolha o dia.";
export const HOUR_INVALID = "De 0 a 23.";
export const MINUTE_INVALID = "De 0 a 59.";
export const PRICE_REQUIRED = "Informe o valor.";
export const PRICE_INVALID = "De 1 a 9999 reais.";
export const MONTHLY_PRICE_INVALID = "De 1 a 9999 reais, ou vazio.";
export const spotLimitTooSmall = (floor: number) =>
  `O limite precisa ser de pelo menos ${floor}, o dobro da linha por time.`;
export const LINE_TOO_BIG_FOR_SPOT_LIMIT =
  "O limite de vagas ficou pequeno para essa linha. Aumente ou apague o limite na logística.";
export const PIX_KEY_LABEL = "Chave PIX";
export const PIX_KEY_PLACEHOLDER = "Cole ou digite a chave";
export const PIX_KEY_HINT = "CPF, CNPJ, e-mail, celular ou chave aleatória.";
export const pixKeyTypeHint = (type: string) =>
  `Chave de ${type}. O dinheiro das diárias vai direto para ela.`;
export const PIX_KEY_RACHA_HINT = "Vale também para os eventos já marcados.";
export const PIX_KEY_INVALID =
  "Chave inválida. Use CPF, CNPJ, e-mail, celular ou chave aleatória.";
export const PIX_KEY_HOLDER_LABEL = "Titular da chave";
export const PIX_KEY_HOLDER_HINT =
  "Nome de quem recebe o PIX. Aparece para quem paga.";
export const PIX_KEY_HOLDER_INVALID =
  "Informe o nome do titular (2 a 60 caracteres).";
export const PIX_LOCKED_TITLE = "Confirme seu e-mail";
export const PIX_LOCKED =
  "Só com o e-mail confirmado dá para cadastrar a chave PIX.";
export const PIX_LOCKED_ACTION = "Confirmar e-mail";
export const PIX_ONLY_OWNER_CHANGES = "Só o Dono do racha muda a chave PIX.";
export const PIX_ONLY_OWNER_SETS = "Só o Dono do racha cadastra a chave PIX.";
export const PIX_NO_KEY = "Nenhuma chave cadastrada";
export const PIX_EVENT_HINT =
  "Veio da Logística do racha. Trocar aqui vale só para este evento.";
export const PIX_TRANSFER_TITLE = "A sua chave PIX sai do racha";
export const pixTransferText = (name: string) =>
  `Ela é apagada do racha e dos eventos ainda abertos. ${name} vai precisar cadastrar a dele.`;
export const PAYMENT_CARD_LABEL = "Seu pagamento";
export const PAYMENT_CARD_DAILY = "diária";
export const PAYMENT_CARD_WITH_CREDIT = "já com o crédito";
export const PAY = "Pagar";
export const PAY_DUE = "A pagar";
export const payRecipient = (name: string) => `para ${name}`;
export const payKeyLine = (typeLabel: string, masked: string) =>
  `Chave de ${typeLabel} · ${masked}`;
export const PAY_COPY = "Copiar código PIX";
export const PAY_COPY_HINT = "No app do banco: PIX › Copia e Cola.";
export const PAY_COPIED = "Código copiado. Cole no app do banco.";
export const PAY_REMINDER =
  "O app não confirma pagamentos. Quem marca que você pagou é o organizador, na Presença.";
export const PAY_WAITLIST_TITLE = "Você está na lista de espera";
export const PAY_WAITLIST_TEXT =
  "Pagar não garante a vaga. Se não abrir vaga, o valor vira Crédito neste racha.";
export const PAY_COVERED_CREDIT = "Coberto pelo Crédito";
export const payCoveredCreditText = (left: number) =>
  `Seu crédito paga esta diária. Sobram R$ ${left}.`;
export const PAY_NO_KEY_TITLE = "Este evento não tem chave PIX";
export const PAY_NO_KEY_TEXT = "Combine o pagamento com o organizador.";
export const PAY_QR_FAILED_TITLE = "Não deu para mostrar o QR Code";
export const PAY_QR_FAILED_TEXT = "Use o código abaixo no app do banco.";
export const PAY_PAID_TITLE = "Diária paga";
export const PAY_PAID_TEXT =
  "O organizador marcou o seu pagamento. Nada a fazer.";
export const PAY_PAID_VIA_RECEIPT_TEXT =
  "Seu comprovante foi aceito e o pagamento está registrado. Nada a fazer.";
export const payPaidText = (viaReceipt: boolean) =>
  viaReceipt ? PAY_PAID_VIA_RECEIPT_TEXT : PAY_PAID_TEXT;
export const PAY_EXEMPT_TITLE = "Goleiro não paga este Evento";
export const PAY_EXEMPT_TEXT =
  "O app não aceita pagamento nem comprovante seu aqui. Se você já enviou algum valor, acerte com o Dono.";
export const PAY_EXEMPT_RECEIPT_TEXT =
  "Seu comprovante foi enviado e o Dono ainda vai conferir.";
export const PAY_EXEMPT_PAID_TEXT =
  "Sua diária está registrada. Goleiro não paga este Evento, então qualquer acerto é direto com o Dono.";
export const ATTENDANCE_EXEMPT_PAID = "Diária paga";
export const SORT_LINE_WITHOUT_POSITION = "Linha";
export const PAY_ROW_DAILY = "Diária";
export const PAY_ROW_CREDIT = "Crédito";
export const PAY_ERROR_TITLE = "Não deu pra abrir o pagamento";
export const PAY_ERROR_TEXT = "Confira a internet e tente de novo.";
export const LOGISTICS_NOT_ALLOWED =
  "Você não pode mais mudar a logística deste racha.";
export const SLOT_HINT = "Os dois ou nenhum. Vazio: o racha não é recorrente.";
export const PRICE_HINT = "Reais inteiros, no mínimo 1.";
export const MONTHLY_PRICE_HINT = "Sem ele, o racha não tem mensalista.";
export const SPOT_LIMIT_HINT =
  "Opcional. No mínimo o dobro da linha por time. Goleiros não contam nas vagas.";
export const GOALKEEPER_PAYS_HINT = "Desligada, goleiro não paga a diária.";
export const SPOT_LIMIT_TOO_BIG = "No máximo 32767.";

export const EVENT_PLACE_REQUIRED = "Informe o local deste jogo.";
export const EVENT_DATE_PAST = "A data não pode ser no passado.";
export const EVENT_TIME_PAST = "O horário precisa ser no futuro.";
export const EVENT_START_PAST = "Escolha uma data e um horário futuros.";
export const EVENT_DATE_INVALID = "Confira a data.";
export const eventSpotLimitTooSmall = (floor: number) => `O mínimo é ${floor}.`;
export const MOTOR_LOCKED =
  "O motor fica travado enquanto o evento está em curso. Encerre o evento para mudar.";
export const DELETE_LOCKED =
  "Encerre o evento em andamento para excluir o racha.";
export const CONDUCTOR_CANNOT_LEAVE =
  "Passe a condução ou encerre o evento para sair do racha.";
export const conductorName = (name: string) => `${name} está conduzindo.`;
export const EVENT_NOT_ALLOWED = "Você não pode mais editar este evento.";
export const CANCEL_EVENT_TITLE = "Cancelar este evento?";
export const FINISH_EVENT_TITLE = "Encerrar este evento?";
export const FINISH_EVENT_NOT_UNDONE = "Não dá para desfazer.";
export const FINISH_EVENT_REVIEWED = "Conferi, encerrar evento";
export const FINISH_EVENT_PAYMENTS_NOT_REVIEWED =
  "Confira os pagamentos na lista de Presença antes de encerrar.";
export const finishEventPaidSummary = (
  attended: number,
  paid: number,
  target: number | null
) =>
  `${attended} vieram · ${paid} pagaram · ${target == null ? "Meta não definida" : `Meta ${target}`}`;

/** Erro de encerrar evento → texto; só a conferência tem mensagem própria. */
export const finishEventErrorMessage = (error: unknown): string =>
  error instanceof Error && error.message === "payments_not_reviewed"
    ? FINISH_EVENT_PAYMENTS_NOT_REVIEWED
    : ACTION_FAILED;

export const ATTENDANCE_EMPTY = "Ninguém confirmou ainda.";
export const ATTENDANCE_WAITLISTED = (position: number) =>
  `Você está na fila · posição ${position}.`;
export const ATTENDANCE_SPOT_LIMIT = "Não há vaga.";
/**
 * Cabeçalho da Presença. Com limite, só a linha conta (`lineCount` vem do banco);
 * sem limite, `total` é todo mundo, goleiro incluso, igual ao título da lista.
 * `count` é o número grande; `label` vem depois dele.
 */
export const attendanceCapacity = ({
  spotLimit,
  lineCount,
  total,
}: {
  spotLimit: number | null;
  lineCount: number;
  total: number;
}) => {
  if (spotLimit === null)
    return {
      count: total,
      label: total === 1 ? "confirmado" : "confirmados",
    };
  const spots = `de ${spotLimit} ${spotLimit === 1 ? "vaga" : "vagas"}`;
  return {
    count: lineCount,
    label: lineCount >= spotLimit ? `${spots} · lotado` : spots,
  };
};
export const ATTENDANCE_SPOT_LIMIT_BELOW_OCCUPANCY =
  "O limite não pode ser menor que o número de participantes confirmados.";
export const ATTENDANCE_EVENT_MONTH_LOCKED =
  "Este evento já tem pagamento registrado. Cancele e crie outro para mudar de mês.";
export const ATTENDANCE_MENSALISTA_PAID =
  "Mensalista permanece como pago neste mês.";
export const ATTENDANCE_MONTHLY_PRICE_REQUIRED =
  "Configure o valor mensal na logística para marcar Mensalista.";
export const ATTENDANCE_NOT_CONFIRMED =
  "Só quem está confirmado pode marcar veio ou pagou.";
export const ATTENDANCE_GUEST_AGE_NOTICE =
  "A idade mínima do Racha não é verificada para Avulso.";
export const ATTENDANCE_CONFIRM = "Confirmar presença";
export const ATTENDANCE_CANCEL = "Cancelar presença";
export const ATTENDANCE_LEAVE_QUEUE = "Sair da fila";
export const ATTENDANCE_VIEW_LIST = "Ver lista";
export const ATTENDANCE_MONTHLY_ACTION = "Mensalista";
export const ATTENDANCE_ADD_GUEST = "Adicionar avulso";
export const ATTENDANCE_REMOVE_GUEST = "Remover";
export const ATTENDANCE_REMOVE_GUEST_TITLE = (name: string) =>
  `Remover ${name}?`;
export const ATTENDANCE_REMOVE_GUEST_MESSAGE =
  "A vaga abre e quem estiver na fila pode entrar.";
export const ATTENDANCE_REMOVE_GUEST_BUSY = "Removendo";
export const ATTENDANCE_GUEST_GONE = "Esse avulso já não está na lista.";
export const ATTENDANCE_EVENT_GONE_TITLE = "Sumiu";
export const ATTENDANCE_EVENT_GONE_TEXT =
  "Este evento não está mais na agenda. Volte para a home do racha.";
export const ATTENDANCE_EVENT_GONE_ACTION = "Voltar ao racha";
export const ATTENDANCE_QUEUE_PAY_NOTE =
  "Pagar não garante vaga. Se não entrar, o valor pago pode virar Crédito.";
export const ATTENDANCE_CREDIT_ALREADY_USED =
  "Esse crédito já foi usado em outro Evento. A correção não foi aplicada.";
export const ATTENDANCE_PRESENT_PAYERS = (
  count: number,
  target: number | null
) =>
  target == null
    ? `Pagantes presentes: ${count} · Meta não definida`
    : `Pagantes presentes: ${count}/${target}`;
export const ATTENDANCE_CREDIT_BALANCE = (amount: number) =>
  `Crédito: R$ ${amount}`;
export const PAYER_TARGET_REQUIRED =
  "Informe a Meta de pagantes (quantos pagantes que vieram cobrem o dia).";
export const PAYER_TARGET_INVALID =
  "A Meta precisa ser um número maior que zero.";
export const ATTENDANCE_MONTHLY_HINT =
  "Cobertura do mês do Evento. Outubro não quita novembro.";
export const ATTENDANCE_MONTHLY_SAVE = "Salvar";
export const ATTENDANCE_GUEST_NAME_REQUIRED = "Como querem chamar o avulso?";
export const ATTENDANCE_GUEST_STARS_REQUIRED = "Escolha as Estrelas";
export const POSITION_PRIMARY_REQUIRED = "Escolha a posição principal";
export const POSITION_SECONDARY_REQUIRED =
  "Escolha uma secundária diferente da principal";

export const SORT_ROSTER_CHANGED = "A lista mudou. Sorteie novamente.";
export const SORT_NOT_CONDUCTOR = "Só quem está conduzindo pode fazer isso.";
export const SORT_NOT_MEMBER = "Você não faz mais parte deste racha.";
export const SORT_ALREADY_CONFIRMED = "Os times já foram confirmados.";
export const SORT_EVENT_NOT_UPCOMING =
  "Este evento já começou. Não dá mais para sortear.";
export const SORT_NOT_ENOUGH_PLAYERS =
  "Faltam jogadores de linha para sortear.";
export const SORT_NO_PROPOSAL =
  "Ainda não há times sorteados. Sorteie primeiro.";
export const SORT_GOALKEEPER_NOT_FOUND =
  "Esse goleiro não está mais no sorteio. Sorteie novamente.";
export const SORT_TEAM_FULL = "Esse time já está completo.";
export const SORT_PRESENCE_LOCKED =
  "Os times já foram sorteados. A presença não muda mais por aqui.";
export const SORT_NOT_CONFIRMED = "Os times ainda não foram confirmados.";
export const SORT_EVENT_NOT_ACTIVE = "Este evento não está em andamento.";
export const SORT_NOT_PARTICIPATING = "Só quem está jogando pode sair.";
export const SORT_ALREADY_PARTICIPATING = "Essa pessoa já está jogando.";
export const SORT_USE_RETURN = "Essa pessoa saiu. Use Voltar para trazê-la.";
export const SORT_NOT_LEFT = "Essa pessoa não saiu deste evento.";

// --- Subdivisão de posição (Times de 8+ na linha) ---
export const POSITION_DETAIL_REQUIRED =
  "Escolha a subdivisão de cada posição para continuar.";
export const POSITION_DETAIL_MISMATCH =
  "A posição mudou enquanto você escolhia. Confira e tente de novo.";
export const POSITION_DETAIL_SAVE_FAILED =
  "Não salvou a posição. Toque em Salvar para tentar de novo.";
export const POSITION_DETAIL_SAVED = "Posição salva";
export const POSITION_DETAIL_BLOCKED =
  "Complete as posições pendentes para sortear.";
export const POSITION_DETAIL_GUEST_HINT =
  "A subdivisão do Avulso vale só para este Evento.";
export const POSITION_OWN_HINT =
  "Vale só para este Racha. Depois você muda em Membros, no seu nome.";
export const POSITION_INCOMPLETE = "Complete a posição para continuar.";
export const positionDetailWhy = (outfieldPerTeam: number) =>
  `São ${outfieldPerTeam} na linha por Time, então defesa e meio-campo se dividem.`;
export const POSITION_DETAIL_MEMBER_HINT = "Vale só para este Racha.";
export const POSITION_APPROVE_MISSING =
  "Falta a subdivisão neste pedido. Escolha para aprovar.";
export const POSITION_DETAIL_SECTION = "Posição neste Racha";
export const POSITION_DETAIL_COMPLETE = "Completar";
export const POSITION_DETAIL_SELF_TITLE = "Complete sua posição.";
export const POSITION_DETAIL_PRESENCE_TEXT =
  "O Sorteio não sai enquanto quem veio estiver pendente.";
export const positionDetailSelfText = (outfieldPerTeam: number) =>
  `Este Racha tem ${outfieldPerTeam} na linha por Time e divide defesa e meio-campo.`;
export const POSITION_DETAIL_SHEET_TITLE = "Sua posição neste Racha";
export const positionDetailPendingTitle = (count: number) =>
  count === 1
    ? "1 jogador sem subdivisão."
    : `${count} jogadores sem subdivisão.`;
export const positionDetailMemberPending = (name: string) =>
  `Sem a subdivisão, ${name} não entra no Sorteio quando vier.`;
/** Erro junto ao seletor: as opções da zona, "A, B ou C". */
export const positionDetailChoose = (labels: string[]) =>
  `Escolha ${[labels.slice(0, -1).join(", "), labels.at(-1)].filter(Boolean).join(" ou ")} para continuar.`;
export const positionDetailCompleteLabel = (name: string) =>
  `Completar a posição de ${name}`;
/** position_detail_pending: o banco manda os nomes de quem veio e está pendente. */
export const positionDetailPendingMessage = (names: string[]) =>
  names.length === 0
    ? "Há jogadores com a posição pendente. Complete antes de sortear."
    : names.length === 1
      ? `${names[0]} está com a posição pendente. Complete antes de sortear.`
      : `${joinNames(names)} estão com a posição pendente. Complete antes de sortear.`;

/** Código de erro das RPCs do Sorteio → pt-BR; desconhecido cai em ACTION_FAILED. */
export function sortErrorMessage(code: string): string {
  switch (code) {
    case "roster_changed":
    case "proposal_outdated":
      return SORT_ROSTER_CHANGED;
    case "not_conductor":
      return SORT_NOT_CONDUCTOR;
    case "not_member":
      return SORT_NOT_MEMBER;
    case "already_confirmed":
      return SORT_ALREADY_CONFIRMED;
    case "event_not_upcoming":
      return SORT_EVENT_NOT_UPCOMING;
    case "not_enough_players":
      return SORT_NOT_ENOUGH_PLAYERS;
    case "no_proposal":
      return SORT_NO_PROPOSAL;
    case "goalkeeper_not_found":
      return SORT_GOALKEEPER_NOT_FOUND;
    case "player_not_found":
    case "player_not_in_team":
    case "same_team":
      return SWAP_TEAMS_CHANGED;
    case "match_open":
      return SWAP_MATCH_STARTED;
    case "team_full":
      return SORT_TEAM_FULL;
    case "sort_confirmed":
      return SORT_PRESENCE_LOCKED;
    case "sort_not_confirmed":
      return SORT_NOT_CONFIRMED;
    case "event_not_active":
      return SORT_EVENT_NOT_ACTIVE;
    case "not_confirmed":
      return SORT_NOT_PARTICIPATING;
    case "already_participating":
      return SORT_ALREADY_PARTICIPATING;
    case "use_return":
      return SORT_USE_RETURN;
    case "not_left":
      return SORT_NOT_LEFT;
    case "spot_limit":
      return ATTENDANCE_SPOT_LIMIT;
    case "position_detail_required":
      return POSITION_DETAIL_REQUIRED;
    case "position_required":
    case "position_invalid":
      return POSITION_INCOMPLETE;
    case "position_detail_mismatch":
      return POSITION_DETAIL_MISMATCH;
    case "position_detail_pending":
      return positionDetailPendingMessage([]);
    case "invalid_today_position":
      return TODAY_FAILED;
    default:
      return ACTION_FAILED;
  }
}

/** Nomes do detail de position_detail_pending; vazio para qualquer outro erro. */
export function pendingNamesOf(error: unknown): string[] {
  if (!(error instanceof Error) || error.message !== "position_detail_pending")
    return [];
  const names = (error as { pendingNames?: unknown }).pendingNames;
  return Array.isArray(names)
    ? names.filter((name): name is string => typeof name === "string")
    : [];
}

// --- Telas do Sorteio ---
export const SORT_TEAMS_TITLE = "Times";
export const SORT_PREPARE = "Preparar sorteio";
export const SORT_RUN = "Sortear times";
export const SORT_RERUN = "Sortear de novo";
export const SORT_CONFIRM_TEAMS = "Confirmar times";
export const SORT_VIEW_TEAMS = "Ver times";
export const SORT_TEAMS_DEFINED = "Times definidos";
export const SORT_NOT_PUBLISHED = "Ainda não publicado";
export const SORT_BALANCE_PROPOSAL = "Equilíbrio dos Times completos";
export const SORT_BALANCE_CONFIRMED = "Equilíbrio do Sorteio confirmado";
export const SORT_CONFIRM_NOTE =
  "Depois de confirmar, não dá para sortear de novo.";
export const SORT_CONFIRM_SHEET_TITLE = "Publicar estes Times?";
export const SORT_CONFIRM_SHEET_TEXT =
  "Depois não será possível sortear de novo. Todos os Membros passam a ver os Times.";
export const SORT_BACK = "Voltar";
export const SORT_SUPER_WARNING_TITLE = "Super Estrelas no mesmo Time";
export const SORT_GOALKEEPERS_TITLE = "Goleiros";
export const SORT_GOALKEEPERS_HINT =
  "Toque em um goleiro e depois em outro para trocá-los de lugar.";
export const SORT_GOALKEEPER_QUEUE = "Fila do gol";
export const SORT_WAITING_TITLE = "Aguardando inclusão";
export const SORT_LEFT_TITLE = "Saíram";
export const SORT_LEFT_DETAIL = "Saiu do jogo";
export const SORT_WAITING_NOT_ATTENDED = "Confirmou, não veio";
export const SORT_INCLUDE = "Incluir";
export const SORT_INCLUDE_PERSON = "Incluir pessoa";
export const SORT_RETURN = "Volta";
export const SORT_LEAVE_OTHER = "Marcar saída";
export const SORT_LEAVE_SELF = "Minha saída";
export const SORT_LEAVE_CONFIRM = "Registrar saída";
export const SORT_LEAVE_BUSY = "Registrando";
export const SORT_LEAVE_SELF_TITLE = "Registrar a sua saída?";
export const SORT_LEAVE_SELF_TEXT =
  "Você sai do Time. Só quem está conduzindo pode trazer você de volta.";
export const SORT_LEAVE_OTHER_TEXT =
  "A pessoa sai do Time. Só quem está conduzindo pode trazê-la de volta.";
export const SORT_INCLUDE_TITLE = "Incluir pessoa";
export const SORT_INCLUDE_MEMBERS = "Membros do racha";
export const SORT_INCLUDE_NO_MEMBERS = "Nenhum Membro disponível para incluir.";
export const SORT_INCLUDE_GUEST = "Adicionar avulso";
export const SORT_INCLUDE_BACK_TO_LIST = "Voltar à lista";
export const SORT_ASSUME_UPCOMING_TITLE = "Assumir a preparação?";
export const SORT_ASSUME_UPCOMING_STAY = "Continuar aqui";
export const SORT_LOAD_FAILED_TITLE = "Não deu pra abrir o sorteio";
export const SORT_LOAD_FAILED_TEXT = "Confira a internet e tente de novo.";
export const SORT_RETRY = "Tentar de novo";
export const SORT_LOADING = "Carregando o sorteio";
export const SORT_LEFT_ATTENDANCE_NOTE =
  "Os times já foram definidos. Para sair do jogo, use a aba Times.";

// --- Tela Evento: Lista e Times ---
export const EVENT_DAY_TITLE = "Evento";
export const EVENT_DAY_TABS = "Lista ou Times";
export const EVENT_DAY_TAB_LIST = "Lista";
export const EVENT_DAY_WILL_CONDUCT =
  "Ao sortear, você passa a conduzir este Evento.";
export const EVENT_DAY_STALE =
  "A lista mudou. Os Times sorteados não valem mais.";
export const EVENT_DAY_STALE_TITLE = "A lista mudou.";
export const EVENT_DAY_STALE_TEAMS =
  "Estes Times são do Sorteio anterior e não valem mais.";
export const EVENT_DAY_STALE_GONE =
  "O Sorteio anterior não vale mais. Sorteie de novo para ver os Times.";
export const SORT_OUTDATED = "Desatualizado";
export const CONDUCTION_ASSUME = "Assumir condução";
export const eventDayConducting = (name: string | null) =>
  `${name ?? "Outra pessoa"} está conduzindo este Evento.`;
export const eventDayAttendedCount = (
  line: number,
  goalkeepers: number,
  notAttended: number
) => {
  const people =
    goalkeepers > 0
      ? `${line} na linha e ${goalkeepers} ${sortGoalkeeperCountLabel(goalkeepers)}`
      : `${line} na linha`;
  const missing =
    notAttended === 0
      ? ""
      : ` ${notAttended} ${notAttended === 1 ? "confirmado" : "confirmados"} sem “veio”.`;
  return `${people} vieram.${missing}`;
};
export const sortRuleText = (
  outfieldPerTeam: number | null,
  considerPosition: boolean
) =>
  [
    outfieldPerTeam === null ? null : `${outfieldPerTeam} na linha por Time.`,
    considerPosition
      ? "Equilíbrio por Estrelas e Posição."
      : "Equilíbrio por Estrelas.",
  ]
    .filter(Boolean)
    .join(" ");

// --- Posição só de hoje ---
export const TODAY_FAILED =
  "Não deu para mudar a posição. Confira os Times e tente de novo.";
export const TODAY_SORTED_AGAIN = "Times sorteados de novo.";
export const TODAY_SWAP_HINT =
  "Toque em um jogador para trocá-lo de Time ou mudar a posição de hoje.";
export const TODAY_USE = "Usar e sortear de novo";
export const TODAY_LEAVE = "Deixar assim";
export const TODAY_OTHER = "Outra pessoa";
export const TODAY_PICK = "Escolher";
export const TODAY_NOBODY = "Ninguém tem como secundária";
export const TODAY_CHOICES_TITLE = "Posições de hoje";
export const TODAY_CHOICES_TEXT = "Valem só neste Evento.";
export const TODAY_CHOICES_UNDO_TEXT = "Desfazer sorteia de novo.";
export const TODAY_UNDO = "Desfazer";
export const TODAY_KEPT = "Mantido na posição";
export const TODAY_UNMARK = "Desmarcar";
export const TODAY_CHANGE = "Mudar posição";
export const TODAY_APPLY = "Aplicar e sortear de novo";
export const TODAY_ONLY_HERE = "Vale só neste Evento.";
export const TODAY_PRIMARY = "Principal";
export const TODAY_SECONDARY = "Secundária";
export const TODAY_NOW = "Posição agora";

// de 3 a 7 na linha a posição é a zona; de 8 a 10, a subdivisão
const LAYER_WORDS: Record<
  TPositionLayer,
  { one: string; many: string; where: string }
> = {
  CENTER_BACK: { one: "zagueiro", many: "zagueiros", where: "de zagueiro" },
  LEFT_BACK: {
    one: "lateral esquerdo",
    many: "laterais esquerdos",
    where: "de lateral esquerdo",
  },
  RIGHT_BACK: {
    one: "lateral direito",
    many: "laterais direitos",
    where: "de lateral direito",
  },
  DEFENDER: { one: "na defesa", many: "na defesa", where: "na defesa" },
  DEFENSIVE_MID: { one: "volante", many: "volantes", where: "de volante" },
  ATTACKING_MID: { one: "meia", many: "meias", where: "de meia" },
  MIDFIELDER: { one: "no meio", many: "no meio", where: "no meio" },
  FORWARD: { one: "atacante", many: "atacantes", where: "de atacante" },
  ANY: { one: "em todas", many: "em todas", where: "em todas" },
};
const ATTACK_ZONE = { one: "no ataque", many: "no ataque", where: "no ataque" };

const layerWords = (layer: TPositionLayer, outfieldPerTeam: number) =>
  layer === "FORWARD" && !asksPositionDetail(outfieldPerTeam)
    ? ATTACK_ZONE
    : LAYER_WORDS[layer];

const layerCount = (
  { layer, count }: { layer: TPositionLayer; count: number },
  outfieldPerTeam: number
) =>
  `${count} ${layerWords(layer, outfieldPerTeam)[count === 1 ? "one" : "many"]}`;

/** "Lateral Direito"; até 7 na linha, "Defesa", "Meio" e "Ataque". */
export function todayLayerName(
  layer: TPositionLayer,
  outfieldPerTeam: number
): string {
  switch (layer) {
    case "DEFENDER":
      return "Defesa";
    case "MIDFIELDER":
      return "Meio";
    case "FORWARD":
      return asksPositionDetail(outfieldPerTeam) ? "Atacante" : "Ataque";
    case "ANY":
      return "Todas";
    default:
      return POSITION_DETAIL_LABELS[layer];
  }
}

type TGapCounts = {
  surplus: { layer: TPositionLayer; count: number }[];
  missing: { layer: TPositionLayer; count: number }[];
};
const totalOf = (counts: { count: number }[]) =>
  counts.reduce((total, item) => total + item.count, 0);

export const todayMissingTitle = (
  { missing }: TGapCounts,
  teamCount: number,
  outfieldPerTeam: number
) => {
  const [only] = missing;
  return only && missing.length === 1
    ? `${only.count === 1 ? "Falta" : "Faltam"} ${layerCount(only, outfieldPerTeam)} para ${teamCount} Times`
    : `Faltam posições para ${teamCount} Times`;
};
export const todayMissingText = (
  { surplus, missing }: TGapCounts,
  outfieldPerTeam: number
) => {
  const list = (counts: TGapCounts["missing"]) =>
    joinNames(counts.map((item) => layerCount(item, outfieldPerTeam)));
  return [
    // com uma posição só, o título já diz qual falta
    missing.length > 1 ? `Faltam ${list(missing)}.` : null,
    surplus.length > 0
      ? `${totalOf(surplus) === 1 ? "Sobra" : "Sobram"} ${list(surplus)}.`
      : null,
    "A mudança vale só neste Evento.",
  ]
    .filter(Boolean)
    .join(" ");
};
export const todayOnlyText = (layer: TPositionLayer, outfieldPerTeam: number) =>
  `${todayLayerName(layer, outfieldPerTeam)} só hoje`;
export const todayMoveText = (
  from: TPositionLayer | null,
  to: TPositionLayer,
  outfieldPerTeam: number
) =>
  from
    ? `${todayLayerName(from, outfieldPerTeam)} → ${todayLayerName(to, outfieldPerTeam)}`
    : todayLayerName(to, outfieldPerTeam);
export const todayMoveA11y = (
  from: TPositionLayer | null,
  to: TPositionLayer,
  outfieldPerTeam: number
) => todayMoveText(from, to, outfieldPerTeam).replace(" → ", " para ");
export const todayKeptText = (layer: TPositionLayer, outfieldPerTeam: number) =>
  `Mantido em ${todayLayerName(layer, outfieldPerTeam)}`;
export const todayWhoTitle = (layer: TPositionLayer, outfieldPerTeam: number) =>
  `Quem joga ${layerWords(layer, outfieldPerTeam).where} hoje?`;
export const todayPickLabel = (
  layer: TPositionLayer,
  outfieldPerTeam: number
) => `Escolher quem joga ${layerWords(layer, outfieldPerTeam).where} hoje`;
export const todayOtherLabel = (name: string) =>
  `Escolher outra pessoa no lugar de ${name}`;
export const todayUndoLabel = (name: string) =>
  `Desfazer a posição de hoje de ${name}`;
export const todayPositionTitle = (name: string) => `Posição de ${name} hoje`;
export const TODAY_POSITION_TEXT = "Vale só neste Evento. O cadastro não muda.";
export const todayChangeLabel = (name: string) =>
  `Mudar a posição de hoje de ${name}`;
export const todayMarked = (name: string) => `${name} marcado`;
export const TODAY_MARKED_HINT = "Toque em alguém de outro Time para trocar.";
export const todaySurplusNote = (count: number) => `sobra ${count}`;
export const todayMissingNote = (count: number) => `falta ${count}`;
/** Onde a pessoa joga agora e a outra posição que ela tem no cadastro. */
export const todayCandidateText = (
  player: {
    primaryLayer: TPositionLayer | null;
    secondaryLayer: TPositionLayer | null;
    todayLayer: TPositionLayer | null;
  },
  outfieldPerTeam: number
) => {
  const name = (layer: TPositionLayer) =>
    todayLayerName(layer, outfieldPerTeam);
  const { primaryLayer, secondaryLayer, todayLayer } = player;
  const now = todayLayer ?? primaryLayer;
  const other =
    primaryLayer && primaryLayer !== now
      ? `principal ${name(primaryLayer)}`
      : secondaryLayer && secondaryLayer !== now
        ? `secundária ${name(secondaryLayer)}`
        : null;
  return [now ? name(now) : null, other].filter(Boolean).join(", ");
};

export const sortAssumeUpcomingText = (name: string) =>
  `${name} está conduzindo este evento. Quer assumir a preparação do Sorteio?`;
export const sortMissingLinePlayers = (missing: number) =>
  missing === 1
    ? "Falta 1 jogador de linha que veio para sortear."
    : `Faltam ${missing} jogadores de linha que vieram para sortear.`;
export const sortGoalkeeperCountLabel = (count: number) =>
  count === 1 ? "goleiro" : "goleiros";
export const sortTeamTitle = (teamNumber: number) => `Time ${teamNumber}`;
export const SORT_INCOMPLETE = "INCOMPLETO";
export const sortMissingToComplete = (missing: number) =>
  missing === 1
    ? "Falta 1 jogador para completar este Time."
    : `Faltam ${missing} jogadores para completar este Time.`;
export const sortLeaveOtherTitle = (name: string) =>
  `Registrar a saída de ${name}?`;
export const sortLeaveOtherLabel = (name: string) => `Marcar saída de ${name}`;
export const SORT_LEAVE_SELF_LABEL = "Registrar a minha saída";
export const sortIncludeLabel = (name: string) => `Incluir ${name}`;
export const sortReturnLabel = (name: string) => `Trazer ${name} de volta`;
export const sortSuperWarningText = (names: string) =>
  `Não foi possível separar ${names}.`;
export const sortGoalkeeperQueuePosition = (position: number) =>
  `Fila do gol · ${position}`;
export const sortWaitingTitle = (count: number) =>
  `${SORT_WAITING_TITLE} · ${count}`;
export const sortLeftTitle = (count: number) => `${SORT_LEFT_TITLE} · ${count}`;
export const sortScoreLabel = (score: number, label: string) =>
  `${Math.round(score)}%, ${label}`;

export const MATCH_ALREADY_OPEN = "Já existe uma partida em andamento.";
export const MATCH_NO_OPEN = "Não há partida em andamento.";
export const MATCH_NOT_ENOUGH_TEAMS =
  "Faltam times na fila para iniciar a partida.";
export const MATCH_LOCKED =
  "Essa partida já foi encerrada. Não dá para apagar o gol.";
export const MATCH_PENALTY_WINNER_REQUIRED =
  "Empate nos pênaltis: escolha o vencedor.";
export const MATCH_INVALID_GOALKEEPER =
  "Esse goleiro não pode entrar neste time agora.";
export const MATCH_INVALID_SCORER =
  "Esse jogador não pode ser o autor deste gol.";
export const MATCH_NOT_ON_FIELD =
  "Essa pessoa não está em campo nesta partida.";
export const MATCH_ALREADY_REINFORCED = "Essa saída já teve Reforço.";
export const MATCH_INVALID_DONOR = "Esse Time não pode ceder o Reforço.";
export const MATCH_NO_DONOR_TEAM = "Não há Time na fila para ceder.";

export const MATCH_TITLE = "Partida";
export const MATCH_VIEW = "Ver partida";
export const MATCH_LIVE = "Partida rolando";
export const MATCH_LOADING = "Carregando a partida";
export const MATCH_LOAD_FAILED_TITLE = "Não deu pra abrir a partida";
export const MATCH_PAUSE = "Pausar";
export const MATCH_RESUME = "Retomar";
export const MATCH_START = "Iniciar";
export const MATCH_FINISH = "Encerrar";
export const MATCH_DISCARD = "Descartar";
export const MATCH_SWAP_KEEPER = "Trocar goleiro";
export const MATCH_PAUSED = "pausado";
export const MATCH_OVERTIME = "acrésc.";
export const MATCH_DELETE_GOAL = "apagar";
export const MATCH_CORRECT = "Corrigir";
export const MATCH_OWN_GOAL = "Gol contra";
export const MATCH_NO_ASSIST = "Sem assistência";
export const MATCH_ASSIST_TITLE = "Assistência";
export const MATCH_GOALS_TITLE = "Gols desta partida";
export const MATCH_TEAMS_QUEUE = "Fila de times";
export const MATCH_FINISHED_TITLE = "Partidas encerradas";
export const MATCH_TAP_GOAL = "toque p/ gol";
export const MATCH_REMATCH = "Revanche";
export const MATCH_CONDUCTOR_OFFLINE = "O Condutor está sem conexão.";
export const MATCH_ASSUME = "Assumir condução";
export const conductorAssumed = (name: string) => `${name} assumiu a condução.`;
export const ASSUME_ACTIVE_TITLE = "Assumir condução?";
export const ASSUME_ACTIVE_BACK = "Voltar";
export const assumeActiveText = (name: string | null) =>
  `${name ?? "O Condutor atual"} deixa de conduzir. Você passa a gravar placar, cartões, Reforço e Bolinhas e a encerrar o Evento. O relógio e os cronômetros seguem como estão.`;
export const MATCH_OFFLINE =
  "Sem conexão. Os botões ficam bloqueados até a rede voltar.";
export const MATCH_DISCARD_TITLE = "Descartar partida?";
export const MATCH_DISCARD_TEXT =
  "Gols somem, ninguém recebe crédito e a fila volta ao estado de antes do apito.";
export const MATCH_DISCARD_CONFIRM = "Descartar";
export const MATCH_DISCARD_BUSY = "Descartando";
export const MATCH_FINISH_TITLE = "Encerrar partida?";
export const MATCH_FINISH_CONFIRM = "Confirmar";
export const MATCH_FINISH_BUSY = "Encerrando";
export const MATCH_WINNER_PICK = "Quem venceu nos pênaltis?";
export const MATCH_KEEPER_FIRST = "Primeiro da fila";
export const MATCH_QUEUE_NEXT = "PRÓXIMO";
export const MATCH_QUEUE_EMPTY = "Ninguém esperando na fila";
export const MATCH_QUEUE_OPEN = "Ver fila";
export const MATCH_QUEUE_SHEET_TITLE = "Fila";
export const MATCH_MY_TEAM_NEXT = "Seu Time joga na próxima";
export const matchMyTeamPosition = (position: number) =>
  `Seu Time é o ${position}º na fila`;
const queueTeamLabel = (teamNumber: number, isComplete: boolean) =>
  isComplete
    ? sortTeamTitle(teamNumber)
    : `${sortTeamTitle(teamNumber)} (incompleto)`;
export const matchQueueStrip = (
  next: { teamNumber: number; isComplete: boolean },
  after: { teamNumber: number; isComplete: boolean } | null
) =>
  after
    ? `Próxima: ${queueTeamLabel(next.teamNumber, next.isComplete)} · depois ${queueTeamLabel(after.teamNumber, after.isComplete)}`
    : `Próxima: ${queueTeamLabel(next.teamNumber, next.isComplete)}`;

export const MATCH_LEAVE_REINFORCE = "Chamar Reforço";
export const MATCH_LEAVE_ONLY = "Só marcar saída";
export const MATCH_ROSTER_TEXT =
  "Toque em Marcar saída quando alguém parar de jogar.";
export const MATCH_ROSTER = "Elenco";
export const MATCH_EVENTS_TITLE = "Últimos lances";
export const MATCH_REINFORCE_TITLE = "Quem cede o Reforço?";
export const MATCH_REINFORCE_DRAW_TEAM = "Sortear o Time";
export const MATCH_REINFORCE_DRAW_TEAM_TEXT =
  "O app escolhe entre os Times da fila.";
export const MATCH_REINFORCE_DRAW_TEAM_RESULT =
  "O Time sorteado fica com um jogador a menos.";
export const MATCH_REINFORCE_DRAW = "Sortear jogador";
export const MATCH_REINFORCE_BACK = "Voltar à partida";
export const MATCH_REINFORCE_PICK = "Escolher quem entra";
export const MATCH_REINFORCE_PICK_TITLE = "Quem entra?";
export const MATCH_REINFORCE_PICK_CONFIRM = "Confirmar entrada";
export const MATCH_REINFORCE_PICK_BACK = "Voltar";
export const MATCH_EVENT_REINFORCEMENT = "Reforço";
export const MATCH_EVENT_LEAVE = "Saída";
export const MATCH_EVENT_INCLUSION = "Inclusão";
export const MATCH_EVENT_RETURN = "Volta";
export const MATCH_LEFT_BY_SELF = "Registrou a própria saída.";
export const MATCH_GOL_DETAIL = "GOL";
export const ARRIVAL_FIELD_DRAW =
  "Entra agora num dos Times em campo (sorteio)";

export const matchRosterTitle = (team: string) => `${team} em campo`;
export const matchRosterLabel = (team: number, n: number, cap: number) =>
  `Elenco do Time ${team}, ${n} de ${cap}${n < cap ? ", incompleto" : ""}`;
export const matchLeaveOnField = (team: string) => `${team} · em campo`;
export const matchLinePlayers = (n: number, cap: number) =>
  `Na linha · ${n} de ${cap} + goleiro`;

export const MATCH_CARD = "Cartão";
export const MATCH_CARD_YELLOW = "Amarelo";
export const MATCH_CARD_RED = "Vermelho";
export const MATCH_CARD_NO_REINFORCE =
  "Nenhum cartão chama Reforço: o Time joga com menos de propósito.";
export const MATCH_CARD_MARK_NO_REINFORCE = "Nenhum cartão chama Reforço.";
export const MATCH_CARD_KEEPER_NOTE =
  "Nenhum cartão chama Reforço. O app não pede quem vai para o gol, e gols sofridos nesse tempo não contam para goleiro nenhum.";
export const MATCH_CARD_MARK_KEEPER_NOTE =
  "Nenhum cartão chama Reforço. Os gols sofridos continuam contando para o goleiro.";
export const MATCH_CARD_REGISTER_YELLOW = "Registrar amarelo";
export const MATCH_CARD_REGISTER_RED = "Registrar vermelho";
export const MATCH_CARD_REGISTER_SECOND = "Registrar segundo amarelo";
export const MATCH_CARD_SECOND_TITLE = "Amarelo · segundo, vira vermelho";
export const MATCH_CARD_RED_TEXT =
  "Fora do resto da Partida. Volta a jogar na próxima.";
export const MATCH_CARD_MARK_DETAIL = "Continua em campo, marcado de amarelo";
export const MATCH_CARD_MARK_KEEPER_DETAIL =
  "Goleiro · continua no gol, marcado de amarelo";
export const MATCH_CARD_MARK_ROW = "Amarelo";
export const minutesOut = (n: number) =>
  `${n} ${n === 1 ? "minuto" : "minutos"} fora`;
export const MATCH_CARD_EXPELLED_ROW = "Expulso · volta na próxima Partida";
export const matchCardTitle = (name: string) => `Cartão para ${name}`;
export const matchCardFor = (name: string) => `Cartão para ${name}`;
export const matchCardTarget = (team: number, isKeeper: boolean) =>
  `Time ${team} · ${isKeeper ? "goleiro" : "em campo"}`;
export const matchCardYellowText = (
  outMin: number,
  team: number,
  n: number,
  until: string
) => `${minutesOut(outMin)}. O Time ${team} joga com ${n} até ${until}.`;
export const MATCH_CARD_MARK_TEXT =
  "Continua em campo, marcado de amarelo. O segundo amarelo nesta Partida vira vermelho.";
export const MATCH_CARD_MARK_KEEPER_TEXT =
  "Continua no gol, marcado de amarelo. O segundo amarelo nesta Partida vira vermelho.";
export const matchCardRedOutfieldText = (team: number, n: number) =>
  `Fora do resto da Partida. O Time ${team} joga com ${n} até o fim. Volta a jogar na próxima.`;
export const matchCardKeeperYellowText = (
  outMin: number,
  team: number,
  n: number,
  until: string
) =>
  `${minutesOut(outMin)}. Alguém da linha cobre o gol e o Time ${team} fica com ${n} na linha até ${until}.`;
export const matchCardKeeperRedText = (team: number, n: number) =>
  `Fora do resto da Partida. Alguém da linha cobre o gol; o Time ${team} fica com ${n} na linha até o fim.`;
export const matchCardHasYellow = (name: string, at: string) =>
  `${name} já tem um amarelo nesta Partida (${at}).`;
export const matchCardSecondText = (name: string, team: number, n: number) =>
  `${name} fica fora do resto da Partida. O Time ${team} joga com ${n} até o fim.`;
export const matchCardYellowRow = (
  remaining: string | null,
  isKeeper: boolean
) =>
  `${isKeeper ? "GOL · " : ""}Amarelo${remaining ? ` · volta em ${remaining}` : ""}`;
export const matchCardBack = (name: string, isKeeper: boolean) =>
  `${name} pode voltar${isKeeper ? " ao gol" : ""}`;
export const matchCardPillA11y = (
  name: string,
  team: number,
  remaining: string,
  paused: boolean
) =>
  `${name}, Time ${team}, amarelo, volta em ${remaining}${paused ? ", parado" : ""}`;
export const matchCardEventSecond =
  "Segundo amarelo · fora do resto da Partida";
export const matchCardEventDirect = "Direto · fora do resto da Partida";
export const matchCardEventKeeper = (outMin: number) =>
  `Goleiro · ${minutesOut(outMin)}, a linha cobre o gol`;
export const matchRosterOnField = (line: number, keeperIn: boolean) =>
  `Em campo agora · ${line} na linha${keeperIn ? " + goleiro" : ", a linha cobre o gol"}`;
export const matchReinforceOptionText = (team: number, cap: number) =>
  `Um jogador de um Time da fila entra no lugar. O Time ${team} segue com ${cap}.`;
export const matchLeaveOnlyText = (team: number, n: number, cap: number) =>
  `O Time ${team} joga com ${n} de ${cap}. Quem chegar depois entra nele.`;
export const matchTeamPlaysWith = (team: number, n: number, cap: number) =>
  `O Time ${team} joga com ${n} de ${cap}.`;
export const matchReinforceSubtitle = (team: number, name: string) =>
  `Entra no Time ${team}, no lugar de ${name}. O app sorteia a pessoa, ou você escolhe quem se ofereceu.`;
export const matchReinforcePickSubtitle = (
  from: number,
  to: number,
  name: string
) => `Do Time ${from} para o Time ${to}, no lugar de ${name}.`;
export const matchReinforcePickGone = (name: string, team: number) =>
  `${name} não está mais no Time ${team}. Escolha outra pessoa.`;
export const matchQueueOption = (
  pos: number,
  n: number,
  cap: number,
  incomplete: boolean
) =>
  `${pos}º na fila · ${n} de ${cap}${incomplete ? ` · ${SORT_INCOMPLETE}` : ""}`;
export const matchTeamLeftWith = (team: number, n: number, cap: number) =>
  `O Time ${team} fica com ${n} de ${cap}.`;
export const matchTeamLeavesQueue = (team: number) =>
  `O Time ${team} sai da fila.`;
export const matchReinforceResult = (name: string, from: number, to: number) =>
  `${name} (Time ${from}) entra no Time ${to}.`;
export const matchNoDonor = (team: number, n: number, cap: number) =>
  `Não há Time na fila para ceder. O Time ${team} segue com ${n} de ${cap}.`;
export const matchSelfLeftTitle = (name: string, team: number) =>
  `${name} saiu do Time ${team}`;
export const matchTeamNowWith = (team: number, n: number, cap: number) =>
  `O Time ${team} está com ${n} de ${cap}.`;
export const arrivalField = (team: number) =>
  `Entra agora no Time ${team} (em campo)`;
export const arrivalQueue = (team: number) =>
  `Vai para o Time ${team}, na fila`;
export const arrivalNewTeam = (team: number) =>
  `Vai para o Time ${team}, um Time novo no fim da fila`;
export const matchEventReinforceText = (name: string, team: number) =>
  `${name} entra no Time ${team}`;
export const matchEventReinforceDetail = (from: number, left: string) =>
  `Veio do Time ${from}, no lugar de ${left}.`;
export const matchEventLeaveText = (name: string, team: number) =>
  `${name} · Time ${team}`;
export const matchEventEnterText = (name: string, team: number) =>
  `${name} entra no Time ${team}`;
export const matchOccupancy = (n: number, cap: number) => `${n}/${cap}`;

export function matchArrivalText(
  kind: "field" | "field_draw" | "queue" | "new_team",
  teamNumber: number | null
): string {
  switch (kind) {
    case "field":
      return arrivalField(teamNumber ?? 0);
    case "field_draw":
      return ARRIVAL_FIELD_DRAW;
    case "queue":
      return arrivalQueue(teamNumber ?? 0);
    case "new_team":
      return arrivalNewTeam(teamNumber ?? 0);
  }
}

export const matchScoreLine = (home: number, away: number) =>
  `${home} × ${away}`;
export const matchDurationLine = (clock: string) => `Duração ${clock}`;
export const matchKeeperLine = (name: string) => `Goleiro · ${name}`;
export const MATCH_PICK_KEEPER = "Escolher goleiro";
export const matchKeeperSwapA11y = (team: string, name: string) =>
  `Goleiro do ${team}: ${name}. Trocar goleiro`;
export const matchPickKeeperA11y = (team: string) =>
  `Escolher goleiro do ${team}`;
export const matchSwapKeeperOf = (team: string) => `Trocar goleiro · ${team}`;
export const matchGoalScorerTitle = (team: string) => `Autor do gol — ${team}`;
export const matchAssistHint = (name: string) => `Gol de ${name} — opcional`;
export const matchVsLine = (home: number, away: number) =>
  `Time ${home} × Time ${away}`;
export const matchNumberLabel = (number: number) => `Partida ${number}`;

/** Consequência do preview: o banco manda o código, a tela fala em português. */
export function matchFinishConsequence(
  consequence: string,
  fallback: string | null,
  nextIsRematch: boolean
): string {
  const fallbackText =
    fallback === "REMATCH_TIED_AGAIN"
      ? "A revanche empatou de novo: os dois Times saem."
      : fallback === "NO_CHALLENGER"
        ? "Sem desafiante: os dois Times saem."
        : null;
  const main =
    fallbackText ??
    (consequence === "WINNER_STAYS"
      ? "O vencedor fica. O perdedor vai para o fim da fila."
      : consequence === "ROTATION"
        ? "Os dois Times saem. O próximo da fila entra."
        : consequence === "MAX_WINS_OUT"
          ? "O vencedor atingiu o máximo de vitórias e sai com o perdedor."
          : consequence === "REMATCH"
            ? "Empate: revanche. Os dois Times ficam."
            : consequence === "CHALLENGER_STAYS"
              ? "Empate: o desafiante fica. O outro Time sai."
              : consequence === "BOTH_OUT"
                ? "Empate: os dois Times saem."
                : consequence);
  return nextIsRematch && consequence !== "REMATCH"
    ? `${main} Próxima é a revanche.`
    : main;
}

/** Código de erro das RPCs da Partida → pt-BR; desconhecido cai em ACTION_FAILED. */
export function matchErrorMessage(code: string): string {
  switch (code) {
    case "match_open":
      return MATCH_ALREADY_OPEN;
    case "no_open_match":
      return MATCH_NO_OPEN;
    case "not_enough_teams":
      return MATCH_NOT_ENOUGH_TEAMS;
    case "match_locked":
      return MATCH_LOCKED;
    case "penalty_winner_required":
      return MATCH_PENALTY_WINNER_REQUIRED;
    case "invalid_goalkeeper":
      return MATCH_INVALID_GOALKEEPER;
    case "invalid_scorer":
      return MATCH_INVALID_SCORER;
    case "not_on_field":
      return MATCH_NOT_ON_FIELD;
    case "already_reinforced":
      return MATCH_ALREADY_REINFORCED;
    case "invalid_donor":
      return MATCH_INVALID_DONOR;
    case "no_donor":
      return MATCH_NO_DONOR_TEAM;
    case "not_conductor":
      return SORT_NOT_CONDUCTOR;
    case "not_member":
      return SORT_NOT_MEMBER;
    case "event_not_active":
      return SORT_EVENT_NOT_ACTIVE;
    default:
      return ACTION_FAILED;
  }
}

/** Erro de uma ação da Partida → texto; sem rede, o convite a tentar de novo. */
export function matchFailureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  return code === "network_error"
    ? SORT_LOAD_FAILED_TEXT
    : matchErrorMessage(code);
}

/** Erro de uma ação do Sorteio → texto; sem rede, o convite a tentar de novo. */
export function sortFailureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  if (code === "position_detail_pending") {
    return positionDetailPendingMessage(pendingNamesOf(error));
  }
  return code === "network_error"
    ? SORT_LOAD_FAILED_TEXT
    : sortErrorMessage(code);
}

/** Posição na fila no cartão — distinto do toast de entrada. */
export const ATTENDANCE_QUEUE_HINT = (position: number) =>
  `Fila · posição ${position}`;

const YEAR_MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

/** `2026-11` → `novembro de 2026` */
export const yearMonthLong = (yearMonth: string): string => {
  const [year, month] = yearMonth.split("-");
  const name = YEAR_MONTH_NAMES[Number(month) - 1];
  if (!year || !name) return yearMonth;
  return `${name} de ${year}`;
};

export const monthlyPassChipLabel = (yearMonth: string) =>
  `Mensalista · ${yearMonthLong(yearMonth)}`;

// Brasil sem horário de verão desde 2019: São Paulo é UTC−3 fixo, sem depender de Intl no Hermes
const SAO_PAULO_OFFSET_MS = -3 * 60 * 60 * 1000;

/** `2026-12-09T22:44:00Z` → `19:44` (São Paulo). */
export const receiptSentTime = (iso: string): string => {
  const date = new Date(new Date(iso).getTime() + SAO_PAULO_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
};

/** `2026-12-09T22:44:00Z` → `09/12` (São Paulo). */
export const receiptSentDate = (iso: string): string => {
  const date = new Date(new Date(iso).getTime() + SAO_PAULO_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}`;
};

export type TReceiptNoteInput = {
  paidViaReceipt: boolean;
  openStatus: "reading" | "queued" | null;
  openSentAt: string | null;
  /** Só o Dono recebe o nome lido; para os outros chega nulo. */
  payerName: string | null;
  personName: string;
};

/**
 * Ex.: `R$ 15 crédito + R$ 10` — valores em reais inteiros do fato.
 * Com comprovante, a nota dele vence: em aberto, "enviado às {hora}"; pago por
 * ele, "via comprovante" (e, ao Dono, quem fez o PIX quando não é a pessoa).
 */
export const attendancePaymentNote = (
  creditApplied: number | null,
  cashPaid: number | null,
  receipt?: TReceiptNoteInput
): string | null => {
  if (receipt?.openStatus && receipt.openSentAt) {
    return `Comprovante enviado às ${receiptSentTime(receipt.openSentAt)}`;
  }
  if (receipt?.paidViaReceipt) {
    return receipt.payerName &&
      !nameMatches(receipt.payerName, receipt.personName)
      ? `via comprovante · PIX feito por ${receipt.payerName}`
      : "via comprovante";
  }
  const parts: string[] = [];
  if (creditApplied != null && creditApplied > 0) {
    parts.push(`R$ ${creditApplied} crédito`);
  }
  if (cashPaid != null && cashPaid > 0) {
    parts.push(`R$ ${cashPaid}`);
  }
  return parts.length > 0 ? parts.join(" + ") : null;
};

// --- Bolinhas ---
export const BOLINHAS = "Bolinhas";
export const BOLINHAS_UNAVAILABLE =
  "Bolinhas: nenhum Time fora de campo precisa de jogador.";
export const BOLINHAS_NO_GIVER_UNAVAILABLE =
  "Bolinhas: nenhum Time pode ceder agora.";
export const BOLINHAS_UNAVAILABLE_A11Y =
  "Bolinhas, indisponível: nenhum Time fora de campo precisa de jogador";
export const BOLINHAS_HELP =
  "Escolha quem cede e depois quem recebe. Azul vai para quem recebe; vermelha fica onde está. Goleiro não entra no saco.";
export const BOLINHAS_RECEIVER = "Quem recebe";
export const BOLINHAS_GIVER = "Quem cede";
export const BOLINHAS_PICK_GIVER_FIRST =
  "Escolha antes quem cede. Cada Time mostra quantas azuis e vermelhas vão para o saco.";
export const BOLINHAS_CHANGE = "Trocar";
export const BOLINHAS_FULL = "Completo: sem vaga para receber.";
export const BOLINHAS_ON_FIELD = "Em campo: não cede nem recebe.";
export const BOLINHAS_IS_GIVER = "Vai ceder.";
export const BOLINHAS_NO_OTHER_RECEIVER = "Nenhum outro Time pode receber.";
export const BOLINHAS_DRAW = "Sortear";
export const BOLINHAS_MOVE = "Mover jogadores";
export const BOLINHAS_INTO_BAG = "vão para o saco";
export const BOLINHAS_SHAKING = "Sacudindo o saco…";
export const BOLINHAS_CLOSE = "Fechar";
export const BOLINHAS_NO_RECEIVER_TITLE = "Nenhum Time pode receber";
export const BOLINHAS_NO_RECEIVER_TEXT =
  "Todos os Times fora de campo estão completos. As Bolinhas servem para completar um Time incompleto.";
export const BOLINHAS_NO_GIVER_TITLE = "Nenhum Time pode ceder";
export const BOLINHAS_NO_GIVER_TEXT = "Os Times com jogadores estão em campo.";
export const BOLINHAS_BACK_TO_TEAMS = "Voltar aos Times";
export const BOLINHAS_FAILED_TITLE = "Não deu pra sortear";
export const BOLINHAS_FAILED_TEXT =
  "Sem conexão. Nada mudou nos Times. Confira a internet e tente de novo.";
export const BOLINHAS_RETRY = "Tentar de novo";
export const BOLINHAS_CHANGED_TITLE = "A situação mudou";
export const BOLINHAS_CHANGED_TEXT =
  "Os Times foram atualizados. Escolha de novo quem cede e quem recebe.";
export const BOLINHAS_NOT_CONDUCTOR_NO_NAME =
  "Outra pessoa assumiu a condução. Nada mudou nos Times.";
export const BOLINHAS_NOT_CONDUCTOR_TITLE = "Você não conduz mais este Evento";
export const BOLINHAS_REMINDER_TEXT =
  "O próximo confronto tem Time incompleto. Dá para completar antes de iniciar.";
export const BOLINHAS_REMINDER_ACTION = "Ajustar com Bolinhas";
export const MATCH_NEXT_MATCH = "PRÓXIMO CONFRONTO";
export const MATCH_ON_FIELD = "EM CAMPO";
export const bolinhasReminderTitle = (team: number, n: number, cap: number) =>
  `Time ${team} está com ${n}/${cap}`;
export const bolinhasReminderTitleMany = (teams: number[]) =>
  `${teams.map((team) => `Time ${team}`).join(" e ")} estão incompletos`;
export const bolinhasSpots = (n: number) => (n === 1 ? "1 vaga" : `${n} vagas`);
export const bolinhasInBag = (n: number) =>
  n === 1 ? "1 bolinha no saco" : `${n} bolinhas no saco`;
export const bolinhasGives = (n: number) => `Cede · ${bolinhasInBag(n)}`;
export const bolinhasBalls = (blue: number, red: number) =>
  `${blue} ${blue === 1 ? "azul" : "azuis"} · ${red} ${red === 1 ? "vermelha" : "vermelhas"}`;
export const bolinhasAllMoveRow = (team: number) =>
  `Todos vão, sem sorteio · o Time ${team} sai da fila`;
export const bolinhasSummary = (
  giver: number,
  receiver: number,
  blue: number,
  red: number
) =>
  `O Time ${giver} cede para o Time ${receiver} · ${blue} ${blue === 1 ? "azul" : "azuis"}, ${red} ${red === 1 ? "vermelha" : "vermelhas"}`;
export const bolinhasAfter = (
  receiver: number,
  giver: number,
  giverLeft: number,
  cap: number
) =>
  `Depois: o Time ${receiver} fica com ${cap} de ${cap} e o Time ${giver} fica com ${giverLeft} de ${cap}.`;
export const bolinhasAllMoveTitle = (
  n: number,
  giver: number,
  receiver: number
) =>
  `Os ${n} do Time ${giver} vão para o Time ${receiver}. O Time ${giver} sai da fila.`;
export const bolinhasAllMoveText = (
  giver: number,
  receiver: number,
  total: number,
  cap: number
) =>
  `Sem sorteio: o Time ${giver} tem menos jogadores que as vagas. O Time ${receiver} fica com ${total} de ${cap}.`;
export const bolinhasMovedRow = (name: string, receiver: number) =>
  `${name} → Time ${receiver}`;
export const bolinhasMovedToast = (
  names: string,
  receiver: number,
  plural: boolean
) => `${names} ${plural ? "foram" : "foi"} para o Time ${receiver}.`;
export const bolinhasGiverToReceiver = (giver: number, receiver: number) =>
  `O Time ${giver} cede para o Time ${receiver}`;
export const bolinhasStays = (team: number) => `Fica no Time ${team}`;
export const bolinhasGoes = (team: number) => `Vai para o Time ${team}`;
export const bolinhasProgress = (i: number, n: number) =>
  `Bolinha ${i} de ${n}`;
export const bolinhasResultTitle = (
  names: string,
  team: number,
  plural: boolean
) => `${names} ${plural ? "vão" : "vai"} para o Time ${team}`;
export const bolinhasRevealA11y = (name: string, blue: boolean, team: number) =>
  `${name}, ${blue ? "azul, vai para o Time" : "vermelha, fica no Time"} ${team}`;
export const bolinhasNoteTitle = (
  names: string,
  team: number,
  plural: boolean
) => `Bolinhas: ${names} ${plural ? "foram" : "foi"} para o Time ${team}`;
export const bolinhasNoteAllMoveTitle = (n: number, team: number) =>
  `Bolinhas: os ${n} foram para o Time ${team}`;
export const bolinhasNoteCaption = (giver: number, ago: string) =>
  `O Time ${giver} cedeu · ${ago}`;
export const bolinhasAgo = (minutes: number) =>
  minutes < 1 ? "agora" : `há ${minutes} min`;
export const bolinhasCameFrom = (team: number) =>
  `Bolinhas · veio do Time ${team}`;
export const BOLINHAS_CHOOSE = "Escolher quem vai";
export const BOLINHAS_CHOOSE_BACK = "Voltar";
export const BOLINHAS_MOVE_FAILED_TITLE = "Não deu pra mover os jogadores";
export const bolinhasChooseTitle = (receiver: number) =>
  `Quem vai para o Time ${receiver}?`;
export const bolinhasChooseCount = (chosen: number, spots: number) =>
  `${chosen} de ${spots}`;
export const bolinhasChooseAfter = (
  receiver: number,
  giver: number,
  giverLeft: number,
  cap: number
) =>
  `O Time ${receiver} fica com ${cap} de ${cap} e o Time ${giver} com ${giverLeft} de ${cap}.`;
export const bolinhasNotConductorText = (name: string) =>
  `${name} assumiu a condução. Nada mudou nos Times.`;
export const bolinhasLegend = (n: number, blue: boolean) =>
  blue
    ? `${n} ${n === 1 ? "AZUL" : "AZUIS"}`
    : `${n} ${n === 1 ? "VERMELHA" : "VERMELHAS"}`;
export const bolinhasColumnCount = (n: number, total: number) =>
  `${n}/${total}`;

// --- Troca manual ---
export const SWAP_PLAYERS = "Trocar jogadores";
export const SWAP_PLAYERS_HINT =
  "Toque em um jogador e depois em outro de outro Time para trocá-los.";
export const SWAP_CONFIRM = "Confirmar troca";
export const SWAP_MATCH_OPEN = "Termine a Partida para trocar jogadores.";
export const SWAP_MATCH_STARTED = `Uma Partida começou. ${SWAP_MATCH_OPEN}`;
export const SWAP_TEAMS_CHANGED = "Os Times mudaram. Escolha de novo.";
export const SORT_RERUN_TITLE = "Sortear de novo?";
export const swapCountLabel = (n: number) =>
  n === 1 ? "1 troca" : `${n} trocas`;
/** Sortear de novo por cima das trocas; mexer no Time incompleto conta à parte. */
export const rerunSortText = (swaps: number, isLeftoverEdited: boolean) =>
  isLeftoverEdited
    ? "Sortear de novo desfaz as trocas que você fez, inclusive com o Time incompleto."
    : swaps === 1
      ? "Sortear de novo desfaz a troca que você fez."
      : `Sortear de novo desfaz as ${swaps} trocas que você fez.`;
/** Aplicar ou desfazer uma posição de hoje só perde as trocas entre completos. */
export const todayRerunText = (
  isSmallTeams: boolean,
  isLeftoverEdited: boolean
) =>
  [
    isSmallTeams
      ? "As trocas entre os Times serão desfeitas."
      : "As trocas entre os Times completos serão desfeitas.",
    isLeftoverEdited
      ? "Quem você passou para o Time incompleto continua nele."
      : null,
  ]
    .filter(Boolean)
    .join(" ");
export const sortBalanceConfirmed = (swaps: number) =>
  swaps === 0
    ? SORT_BALANCE_CONFIRMED
    : `Equilíbrio do Sorteio, antes de ${swapCountLabel(swaps)}`;
export const swapCameFrom = (team: number) => `veio do Time ${team}`;

type TSwapPlace = {
  name: string;
  teamNumber: number | null;
  queueOrder: number | null;
};
const swapWithPlace = ({ name, teamNumber, queueOrder }: TSwapPlace) =>
  `${name} (${teamNumber !== null ? sortTeamTitle(teamNumber) : `${queueOrder}º da fila`})`;
export const swapPairText = (a: TSwapPlace, b: TSwapPlace) =>
  // U+FE0E pede a forma de texto: sem ele o iOS desenha ↔ como emoji
  `${swapWithPlace(a)} \u2194\uFE0E ${swapWithPlace(b)}`;
export const swapStarsText = (
  sums: { teamNumber: number; before: number; after: number }[]
) =>
  sums
    .map(
      (sum) => `${sortTeamTitle(sum.teamNumber)}: ${sum.before} → ${sum.after}`
    )
    .join(" · ");
export const swapNotifiedText = (names: string[]) =>
  names.length === 0
    ? null
    : names.length === 1
      ? `${names[0]} vai ser avisado.`
      : "Os dois vão ser avisados.";
/** O banco devolve só o código: o nome sai da escolha comparada com os Times de agora. */
export const swapMovedText = ({ name, teamNumber, queueOrder }: TSwapPlace) =>
  teamNumber !== null
    ? leftTeamText(name, teamNumber)
    : `${name} não é mais o ${queueOrder}º da fila do gol. Escolha de novo.`;
export const leftTeamText = (name: string, team: number) =>
  `${name} não está mais no ${sortTeamTitle(team)}. Escolha de novo.`;
export const swapDoneToast = (a: TSwapPlace, b: TSwapPlace) =>
  `${a.name} e ${b.name} trocaram de ${a.teamNumber !== null && b.teamNumber !== null ? "Time" : "lugar"}.`;
export const swapNoteTitle = (
  a: { displayName: string; toTeamNumber: number },
  b: { displayName: string; toTeamNumber: number }
) =>
  `Troca · ${a.displayName} foi para o ${sortTeamTitle(a.toTeamNumber)} e ${b.displayName} para o ${sortTeamTitle(b.toTeamNumber)}.`;
export const conductionLostText = (conductorName: string | null) =>
  conductorName
    ? bolinhasNotConductorText(conductorName)
    : BOLINHAS_NOT_CONDUCTOR_NO_NAME;

// --- Ordem da fila à mão ---
export const QUEUE_ORDER = "Mudar ordem";
export const QUEUE_ORDER_SAVE = "Salvar ordem";
export const QUEUE_ORDER_NEXT_MATCH = "Próximo confronto";
export const QUEUE_ORDER_WAITING = "Na fila";
export const QUEUE_ORDER_MOVE_UP = "Mover para cima";
export const QUEUE_ORDER_MOVE_DOWN = "Mover para baixo";
export const QUEUE_ORDER_EDITED = "Ordem da fila mudada à mão.";
export const QUEUE_ORDER_CHANGED =
  "A ordem dos Times mudou. Confira a lista e mude de novo.";
export const QUEUE_ORDER_MATCH_STARTED =
  "Uma Partida começou. Termine a Partida para mudar a ordem.";
export const QUEUE_ORDER_TWO_TEAMS =
  "Com menos de 3 Times, o confronto é sempre o mesmo.";
export const QUEUE_ORDER_BACK = "Voltar à partida";
export const queueOrderPosition = (
  team: string,
  position: number,
  total: number
) => `${team}, posição ${position} de ${total}`;
export const queueStreakLossText = (loss: {
  teamNumber: number;
  wins: number;
}) =>
  `O Time ${loss.teamNumber} perde a sequência de ${loss.wins} ${loss.wins === 1 ? "vitória" : "vitórias"}.`;
export function queueOrderFailureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  switch (code) {
    case "queue_changed":
    case "invalid_queue":
      return QUEUE_ORDER_CHANGED;
    case "match_open":
      return QUEUE_ORDER_MATCH_STARTED;
    case "not_enough_teams":
      return QUEUE_ORDER_TWO_TEAMS;
    default:
      return matchFailureMessage(error);
  }
}

export const RESENHA = "Resenha";
export const RESENHA_SHARE = "Compartilhar";
export const RESENHA_SHARE_DIALOG = "Compartilhar Resenha";
export const RESENHA_GENERATING = "Gerando imagem…";
export const RESENHA_SHARE_FAILED =
  "Não deu para gerar a imagem. Tente de novo.";
export const RESENHA_NO_MATCH = "Nenhuma Partida jogada";
export const RESENHA_NO_MATCH_TEXT =
  "O Evento foi encerrado sem Partidas. Não há o que compartilhar.";
export const RESENHA_TOP_SCORER = "ARTILHEIRO";
export const RESENHA_TOP_ASSIST = "GARÇOM";
export const RESENHA_NO_GOALS = "Sem gols";
export const RESENHA_NO_ASSISTS = "Sem assistências";
export const RESENHA_TOP_TEAM = "TIME MAIS VITORIOSO";
export const RESENHA_NO_TEAM = "Sem vencedor";
export const RESENHA_ONLY_DRAWS = "Só empates";
export const resenhaOfMatches = (n: number) => `em ${n} Partidas`;
export const RESENHA_CARDS = "Cartões do dia";
export const RESENHA_POSTER_FOOTER = "Resenha gerada no app Meu Racha";
export const RESENHA_POSTER_TOP_SCORER = "ARTILHEIRO DO DIA";
export const RESENHA_POSTER_NO_GOALS = "DIA SEM GOLS";
export const RESENHA_POSTER_NOBODY = "Ninguém marcou";
export const resenhaSummary = (n: number, scorers: string[], count: number) => {
  if (n === 0) return RESENHA_NO_MATCH;
  if (scorers.length === 0) return `${n} Partidas · sem gols`;
  const word = scorers.length === 1 ? "artilheiro" : "artilheiros";
  return `${n} Partidas · ${word} ${namesLine(scorers)}, ${count} ${count === 1 ? "gol" : "gols"}`;
};

export const SEASON_TAB_RANKING = "Ranking";
export const SEASON_TAB_EVENTS = "Eventos";
export const SEASON_LIST_GOALS = "Artilheiro";
export const SEASON_LIST_ASSISTS = "Garçom";
export const SEASON_LIST_WINS = "Mais vitórias";
export const SEASON_CAPTION_GOALS = "Gols na Temporada · gol contra não conta";
export const SEASON_CAPTION_ASSISTS = "Assistências na Temporada";
export const SEASON_CAPTION_WINS = "Vitórias na Temporada · empate não conta";
export const SEASON_EMPTY_GOALS = "Ninguém marcou ainda nesta Temporada";
export const SEASON_EMPTY_ASSISTS =
  "Ninguém deu assistência ainda nesta Temporada";
export const SEASON_EMPTY_WINS = "Nenhuma Vitória ainda nesta Temporada";
export const SEASON_EMPTY_TEXT =
  "O Ranking atualiza quando o Condutor encerra um Evento.";
export const SEASON_LOADING = "Carregando o Ranking";
export const SEASON_LOAD_FAILED = "Não deu pra abrir o Ranking";
export const SEASON_ME = "VOCÊ";
export const SEASON_LEFT = "Saiu do Racha";
export const SEASON_HOME_FALLBACK = "Ranking e Eventos";
export const SEASON_EVENTS_EMPTY = "Nenhum Evento encerrado nesta Temporada.";
export const SEASON_EVENTS_EMPTY_TEXT =
  "Quando o Condutor encerrar um dia de jogo, a Resenha dele aparece aqui.";
export const SEASON_EVENTS_LOAD_FAILED = "Não deu pra abrir os Eventos";
export const seasonPosition = (n: number) => `${n}º`;
export const seasonHomeMine = (
  position: number,
  list: "gols" | "assistências" | "vitórias"
) => `você é ${position}º em ${list}`;
export const seasonEventTitle = (shortDate: string, place: string) =>
  `${shortDate} · ${place}`;
export const seasonRowA11y = (
  position: number,
  name: string,
  isMe: boolean,
  hasLeft: boolean,
  value: string
) =>
  `${position}º, ${name}${isMe ? ", você" : ""}${hasLeft ? ", saiu do Racha" : ""}, ${value}`;
export const resenhaMatchCount = (n: number) =>
  n === 0 ? RESENHA_NO_MATCH : `${n} Partidas`;
export const RESENHA_LOAD_FAILED_TITLE = "Não deu pra abrir a Resenha";
export const RESENHA_YELLOW = "Amarelo";
export const RESENHA_RED = "Vermelho";
export const resenhaGoalUnit = (n: number) => (n === 1 ? "gol" : "gols");
export const resenhaAssistUnit = (n: number) =>
  n === 1 ? "assistência" : "assistências";
export const resenhaWinUnit = (n: number) => (n === 1 ? "Vitória" : "Vitórias");
export const resenhaTeamName = (n: number) => `Time ${n}`;

// o NoticeBanner só mostra a ação com título: a frase aprovada foi dividida
export const PUSH_DENIED_TITLE = "Sem avisos no celular";
export const PUSH_DENIED_TEXT = "Você só vê novos pedidos quando abrir o app.";
export const PUSH_DENIED_ACTION = "Abrir Ajustes";

export const membersHiddenBlocked = (n: number) =>
  n === 1
    ? "1 pessoa que você bloqueou não aparece aqui."
    : `${n} pessoas que você bloqueou não aparecem aqui.`;
export const BLOCKED_PERSON = "Pessoa bloqueada";
export const REPORT_RACHA = "Denunciar racha";
export const REPORT_OR_BLOCK = "Denunciar ou bloquear";
export const NAME_NOT_ALLOWED = "Esse nome não pode ser usado.";

export type TSummarySegment = { text: string; isMuted?: boolean };
// O resumo vira pedaços porque "Pessoa bloqueada" vai em muted no meio da linha.
export const resenhaSummarySegments = (
  n: number,
  scorers: string[],
  scorersBlocked: boolean[],
  count: number
): TSummarySegment[] => {
  const { names, isBlockedOnly } = visibleScorers(scorers, scorersBlocked);
  if (n === 0 || !isBlockedOnly) {
    return [{ text: resenhaSummary(n, names, count) }];
  }
  return [
    { text: `${n} Partidas · artilheiro ` },
    { text: BLOCKED_PERSON, isMuted: true },
    { text: `, ${count} ${count === 1 ? "gol" : "gols"}` },
  ];
};

export const TERMS = {
  overall: {
    title: "Overall",
    text: "O seu nível neste Racha, de 40 a 99. Sobe com gols, assistências e vitórias. No Gol, sobe quando o seu time sofre poucos gols. Começa em 40 e atualiza quando o Evento é encerrado.",
  },
  conductor: {
    title: "Condutor",
    text: "O Dono ou Admin que comanda o jogo do dia. Só ele sorteia os times, grava placar e cartões, chama Reforço e encerra o Evento. Outro Admin pode assumir no lugar dele.",
  },
  reinforcement: {
    title: "Reforço",
    text: "Alguém parou de jogar no meio da Partida? Um time da fila cede um jogador para completar quem ficou com um a menos. Quem entra passa a ser desse time. Cartão não chama Reforço.",
  },
  inclusion: {
    title: "Inclusão",
    text: "Coloca no jogo quem chegou depois do Sorteio, Membro ou Avulso. A pessoa vai para o time incompleto mais atrás na fila, sem passar na frente de quem já espera.",
  },
  return: {
    title: "Volta",
    text: "Devolve ao jogo quem tinha saído. Entra como na Inclusão: vai para o time incompleto mais atrás na fila, não para o time em que estava antes.",
  },
  guest: {
    title: "Avulso",
    text: "Quem joga hoje sem ter conta no app. Entra no Sorteio e nos times normalmente, mas não tem Card nem entra no Ranking. No próximo Evento, começa do zero.",
  },
  bolinhas: {
    title: "Bolinhas",
    text: "Ajusta os times no meio do dia: um time cede jogadores para completar outro, e o app sorteia quem vai. O Goleiro nunca entra no sorteio.",
  },
  season: {
    title: "Temporada",
    text: "Um ano de racha, contado a partir do dia em que o Racha foi criado. Quando vira, o Overall volta a 40 e o Ranking recomeça. O que aconteceu fica guardado no álbum da Temporada.",
  },
} as const;

export type TTerm = keyof typeof TERMS;

export const termHelpLabel = (term: TTerm) => `O que é ${TERMS[term].title}?`;

// --- Lembrete de Presença (Pro) ---
export const NUDGE_LIMIT_REACHED = "Você já usou as cobranças deste jogo.";
export const NUDGE_NOBODY = "Todos já responderam.";
export const NUDGE_EVENT_STARTED = "O jogo já começou.";
export const REMINDER_HOURS_INVALID = "Escolha um dos horários.";

/** Código de erro das RPCs do Lembrete → pt-BR; desconhecido cai em ACTION_FAILED. */
export function nudgeErrorMessage(code: string): string {
  switch (code) {
    case "nudge_limit_reached":
      return NUDGE_LIMIT_REACHED;
    case "nobody_to_nudge":
      return NUDGE_NOBODY;
    case "event_started":
    case "event_not_upcoming":
      return NUDGE_EVENT_STARTED;
    case "invalid_reminder_hours":
      return REMINDER_HOURS_INVALID;
    default:
      return ACTION_FAILED;
  }
}

export const REMINDER_HOURS_LABEL = "Lembrete de Presença";
export const REMINDER_HOURS_HELP = "Vai para quem ainda não respondeu.";
export const REMINDER_HOURS_LOCKED_OWNER = "Lembretes automáticos são do Pro";
export const REMINDER_HOURS_LOCKED_ADMIN = "O Dono deste racha precisa ser Pro";

export const NUDGE_TITLE = "Cobrar presença";
export const nudgePendingLine = (
  pending: number,
  left: number,
  limit: number
) =>
  `${pending === 1 ? "1 não respondeu" : `${pending} não responderam`} · ${left} de ${limit} restantes`;
export const nudgeConfirmTitle = (pending: number) =>
  pending === 1 ? "Avisar 1 pessoa?" : `Avisar ${pending} pessoas?`;
export const NUDGE_SENT = "Aviso enviado";
export const NUDGE_CONFIRM_MESSAGE =
  "Quem ainda não respondeu recebe um aviso pedindo a resposta.";
export const NUDGE_CONFIRM_BUSY = "Avisando";

// --- Comprovante ---
/** Mesmo teto do banco (`receipt_daily_limit`): 5 envios por dia. */
export const RECEIPT_DAILY_LIMIT = 5;
export const RECEIPT_SECTION_TITLE = "Já fez o PIX?";
export const RECEIPT_SECTION_TEXT =
  "Envie o print do comprovante. Quando ele bate com a diária, o pagamento é registrado na hora.";
export const RECEIPT_LIMIT_TEXT = `Você já enviou ${RECEIPT_DAILY_LIMIT} comprovantes hoje. Tente amanhã ou fale com o Dono.`;
export const RECEIPT_SEND = "Enviar comprovante";
export const RECEIPT_PREVIEW_HINT =
  "Confira se aparecem o valor, a data e o ID da transação.";
export const RECEIPT_SEND_CONFIRM = "Enviar";
export const RECEIPT_CHANGE_IMAGE = "Trocar imagem";
export const RECEIPT_READING_TITLE = "Lendo o comprovante";
export const RECEIPT_READING_TEXT = "Leva até 15 segundos.";
export const RECEIPT_READING_LEAVE =
  "Pode sair desta tela. O resultado aparece em Seu pagamento, na Presença.";
export const RECEIPT_BACK_TO_ATTENDANCE = "Voltar à Presença";
export const RECEIPT_APPROVED_TITLE = "Pagamento registrado";
export const RECEIPT_APPROVED_TEXT =
  "O Dono confere o recebimento na conta dele e pode desfazer.";
export const RECEIPT_QUEUED_TITLE = "Comprovante enviado. O Dono vai conferir.";
export const RECEIPT_QUEUED_TEXT =
  "Não precisa enviar de novo. Quando o Dono conferir, Seu pagamento, na Presença, muda.";
export const RECEIPT_SLOW_TITLE = "Recebemos seu comprovante.";
export const RECEIPT_SLOW_TEXT =
  "A leitura está levando mais que o normal. O resultado aparece em Seu pagamento, na Presença. Não precisa enviar de novo.";
export const RECEIPT_UNREADABLE_TITLE = "Não conseguimos ler este comprovante.";
export const RECEIPT_UNREADABLE_TEXT =
  "Envie um print em que apareçam o valor, a data e o ID da transação.";
export const RECEIPT_SEND_OTHER = "Enviar outra imagem";
export const RECEIPT_BACK = "Voltar";
export const RECEIPT_FAILED_TEXT =
  "Não foi possível enviar. Confira a internet e tente de novo.";
export const RECEIPT_RETRY = "Tentar de novo";

export const PAY_CARD_RECEIPT_SENT = "Comprovante enviado";
export const PAY_CARD_AWAITING_OWNER = "Aguardando o Dono conferir";
export const PAY_CARD_PAID_VIA_RECEIPT = "pago pelo comprovante";

export const receiptQueueText = (count: number) =>
  count === 1
    ? "1 comprovante para conferir"
    : `${count} comprovantes para conferir`;
export const RECEIPT_QUEUE_OWNER_HINT = "O que bateu já está marcado.";
export const RECEIPT_QUEUE_ADMIN_HINT =
  "Só o Dono confere. O Pagou manual continua com você.";
export const RECEIPT_PRO_ENTRY = "Receba os comprovantes pelo app.";
export const RECEIPT_REVIEW = "Conferir";
export const RECEIPT_VIEW = "Ver comprovante";
export const RECEIPT_AWAITING_OWNER = "Aguardando o Dono";
export const RECEIPT_PAID_LOCKED_A11Y =
  "Pagou, pelo comprovante. Só o Dono desfaz.";
export const receiptReviewA11y = (name: string) =>
  `Conferir o comprovante de ${name}`;

export const RECEIPT_PAYER_BY = "PIX feito por";
export const RECEIPT_READ_TITLE = "O que o app leu";
export const RECEIPT_MARK_PAID = "Marcar pago";
export const RECEIPT_NOT_RECEIVED = "Não recebi";
export const RECEIPT_UNDO = "Desfazer pago";
export const RECEIPT_ZOOM_HINT = "Afaste ou aproxime dois dedos para dar zoom.";
export const RECEIPT_IMAGE_DELETED_TITLE = "A imagem foi apagada";
export const RECEIPT_IMAGE_DELETED_TEXT =
  "Os comprovantes ficam guardados por 30 dias. Ficou o que o app leu.";
export const RECEIPT_ALL_MATCHED = (date: string, time: string) =>
  `Tudo bateu. Pago marcado sozinho em ${date}, às ${time}.`;
export const receiptReasonText = (
  reason: TReceiptReason,
  name: string
): string => {
  switch (reason) {
    case "amount":
      return "O valor é diferente da diária. Pode ser um PIX para mais de uma pessoa.";
    case "date":
      return "A data do PIX está fora da janela deste Evento.";
    case "recipient":
      return "O recebedor não bate com a chave do Evento.";
    case "scheduled":
      return `${name} enviou um comprovante de agendamento. Marque pago quando o dinheiro cair.`;
    case "payer_is_member":
      return "O PIX foi feito por outro membro do Racha.";
    case "id_format":
      return "O ID de transação não tem o formato de um PIX.";
    case "id_used":
      return "Este ID de transação já foi usado em outro pagamento.";
    case "changed":
      return "A situação de quem enviou mudou durante a leitura. Confira antes de marcar pago.";
    case "unreadable_twice":
      return "Não deu para ler o comprovante nas duas tentativas. Confira a imagem.";
    case "read_failed":
      return "A leitura falhou. Confira a imagem antes de marcar pago.";
    case "manual_review":
      return "Este comprovante pede a sua conferência. Confira antes de marcar pago.";
  }
};
export const receiptUndoTitle = (name: string) => `Desfazer o pago de ${name}?`;
export const receiptUndoText = (name: string) =>
  `${name} volta a ver o Pagar nesta diária.`;
export const receiptNotReceivedToast = (name: string) =>
  `Pronto. ${name} volta a ver o Pagar.`;
export const receiptMarkedPaidToast = (name: string) =>
  `Pago marcado para ${name}.`;
export const receiptKeptUntilText = (date: string) =>
  `O comprovante fica guardado até ${date}.`;
export const RECEIPT_UNDO_BUSY = "Desfazendo";
export const RECEIPT_REVIEW_TITLE = "Conferir comprovante";
export const RECEIPT_ZOOM = "Ampliar";
export const RECEIPT_ZOOM_A11Y = "Ver o comprovante em tela cheia";
export const RECEIPT_IMAGE_A11Y = "Print do comprovante";
export const RECEIPT_LOADING_A11Y = "Carregando comprovante";
export const RECEIPT_LOAD_FAILED_TITLE = "Não deu pra abrir o comprovante";
export const RECEIPT_LOAD_FAILED_TEXT = "Confira a internet e tente de novo.";
export const RECEIPT_FIELD_AMOUNT = "Valor";
export const RECEIPT_FIELD_DATE = "Data e hora";
export const RECEIPT_FIELD_RECIPIENT = "Recebedor";
export const RECEIPT_FIELD_ID = "ID";
export const RECEIPT_FIELD_NOT_READ = "Não lido";
export const RECEIPT_FIELD_OK_A11Y = "Bateu";
export const RECEIPT_FIELD_DIVERGED_A11Y = "Não bateu";
export const receiptExpectedAmount = (amount: number) =>
  `esperado R$ ${amount}`;
export const RECEIPT_EXPECTED_DATE = "esperado: na janela do Evento";
export const RECEIPT_EXPECTED_NOT_SCHEDULED = "esperado: feito até hoje";
export const receiptScheduledFor = (date: string) => `Agendado para ${date}`;
export const receiptExpectedRecipient = (holder: string) =>
  `esperado ${holder}`;
export const RECEIPT_EXPECTED_ID_FORMAT = "esperado: ID de um PIX";
export const receiptIdUsedBy = (
  name: string,
  rachaName: string,
  date: string
) => `já usado por ${name} · ${rachaName}, ${date}`;
export const RECEIPT_ID_USED_OTHER_RACHA = "já usado em outro Racha";

export const receiptErrorMessage = (error: unknown): string => {
  switch (error instanceof Error ? error.message : "") {
    case "receipt_daily_limit":
      return RECEIPT_LIMIT_TEXT;
    case "receipt_open":
      return "Você já enviou um comprovante. Aguarde o resultado.";
    case "receipt_already_paid":
      return "Seu pagamento já está registrado.";
    case "receipt_not_in_event":
      return "Só quem está confirmado ou na espera pode enviar comprovante.";
    case "payment_exempt":
      return PAY_EXEMPT_TITLE;
    case "receipt_nothing_due":
      return "Não há nada a pagar nesta diária.";
    case "receipt_no_pix_key":
      return PAY_NO_KEY_TITLE;
    case "receipt_event_closed":
      return "Este Evento já não recebe comprovantes.";
    case "receipt_event_free":
      return "Este Evento é grátis.";
    case "receipt_owner_not_pro":
    case "receipt_unavailable":
      return "O envio de comprovante não está disponível agora.";
    case "receipt_bad_path":
      return RECEIPT_FAILED_TEXT;
    case "receipt_not_queued":
      return "Este comprovante já foi decidido.";
    case "receipt_paid_locked":
      return "Esse pago veio de um comprovante. Só o Dono desfaz.";
    case "receipt_pending":
      return "Há comprovantes para conferir. Decida antes de passar o Racha.";
    // o desfazer passa pelo set_attendance_paid da Presença
    case "credit_already_used":
      return ATTENDANCE_CREDIT_ALREADY_USED;
    case "mensalista_paid":
      return ATTENDANCE_MENSALISTA_PAID;
    case "not_confirmed":
      return ATTENDANCE_NOT_CONFIRMED;
    default:
      return ACTION_FAILED;
  }
};
