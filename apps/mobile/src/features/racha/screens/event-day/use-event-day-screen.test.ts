import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { parsePublishedSort, parseSortProposal } from "@meu-racha/domain";
import {
  PROPOSAL_NONE,
  PROPOSAL_READY,
  PROPOSAL_STALE,
  PUBLISHED,
} from "../../../../../../../packages/domain/src/sorteio/parse.fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, createRef, useImperativeHandle } from "react";

const noPhoto = () => null;
const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
};

type TDb = {
  role: "OWNER" | "ADMIN" | "PLAYER";
  conductorId: string | null;
  attended: number;
  proposal: Record<string, unknown>;
  published: boolean;
  eventStatus: "upcoming" | "active" | "finished";
  // a principal de cada um; a pessoa é p0, p1…
  roster: string[];
  // posição de hoje na Presença, que só vem depois de confirmar
  today: Record<string, string>;
};
let db: TDb;
let params: { id: string; eventId: string; tab?: string };
let rerender: () => void = () => {};

const setParams = mock((next: { tab: string }) => {
  params = { ...params, ...next };
  rerender();
});
const push = mock();
const showToast = mock();

const people = () =>
  db.roster.map((position, index) => ({
    kind: "member",
    role: "PLAYER",
    status: "confirmed",
    profileId: `p${index}`,
    guestId: null,
    name: `Jogador ${index}`,
    playsAs: "OUTFIELD",
    primaryPosition: position,
    secondaryPosition: null,
    primaryLayer: position,
    todayPosition: db.today[`p${index}`] ?? null,
    todayLayer: db.today[`p${index}`] ?? null,
    didAttend: index < db.attended,
    arrivedAt: null,
  }));

const prepareEventSort = mock();
const startEventSort = mock();
const applyEventTodayPositions = mock();
const clearEventTodayPosition = mock();
const setAttendanceAttended = mock();
const listEventAttendance = mock();
const getEventSortProposal = mock();

mock.module("../../racha-api", () => ({
  rachaApi: {
    getRacha: async () => ({
      id: "r",
      name: "Racha",
      role: db.role,
      rules: { outfieldPerTeam: 5 },
    }),
    listRachaCards: async () => new Map(),
    listOpenEvents: async () =>
      db.eventStatus === "finished"
        ? []
        : [
            {
              id: "e",
              status: db.eventStatus,
              startsOn: "2026-12-30",
              startsAt: "19:00:00",
              place: "Arena",
              outfieldPerTeam: 5,
              conductorId: db.conductorId,
              conductorName: db.conductorId === "me" ? "Eu" : "Marcos",
              myStatus: null,
            },
          ],
    listEventAttendance,
    getEventSort: async () =>
      parsePublishedSort(
        db.published
          ? {
              ...PUBLISHED,
              viewer: {
                ...PUBLISHED.viewer,
                can_include: db.conductorId === "me",
              },
            }
          : { state: "none" },
        noPhoto
      ),
    getEventSortProposal,
    getEventMatch: async () => ({ match: null }),
    subscribeEventMatch: async () => ({
      unsubscribe: () => {},
      isConductorPresent: () => true,
      track: async () => {},
      untrack: async () => {},
    }),
    prepareEventSort,
    startEventSort,
    applyEventTodayPositions,
    clearEventTodayPosition,
    setAttendanceAttended,
  },
}));
mock.module("react-native", () => ({
  Vibration: { vibrate: () => {} },
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: () => {} }),
  },
}));
mock.module("@/features/auth", () => ({
  useSession: () => ({ session: { userId: "me" } }),
}));
mock.module("@/features/plan", () => ({
  purchaseAvailable: () => true,
  PRO_IOS_UNAVAILABLE: "",
}));
mock.module("@/ui/components", () => ({ useToast: () => showToast }));
// a navegação é nativa: aqui só importa a aba pedida
const setTab = (tab: string) => setParams({ tab });
mock.module("./use-set-event-day-tab", () => ({
  useSetEventDayTab: () => setTab,
}));
mock.module("expo-router", () => ({
  useLocalSearchParams: () => params,
  router: { push },
}));

// O react-dom só pede isto para montar um componente que não desenha nada.
const globals = globalThis as Record<string, unknown>;
const hadWindow = "window" in globals;
globals.window ??= { HTMLIFrameElement: class {} };
globals.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { useEventDayScreen } = await import("./use-event-day-screen");

afterAll(() => {
  if (!hadWindow) delete globals.window;
  delete globals.IS_REACT_ACT_ENVIRONMENT;
});

beforeEach(() => {
  db = {
    role: "OWNER",
    conductorId: "me",
    attended: 7,
    proposal: PROPOSAL_NONE,
    published: false,
    eventStatus: "upcoming",
    roster: Array(8).fill("DEFENDER"),
    today: {},
  };
  params = { id: "r", eventId: "e" };
  for (const fn of [setParams, push, showToast]) fn.mockClear();
  for (const fn of [
    prepareEventSort,
    startEventSort,
    applyEventTodayPositions,
    clearEventTodayPosition,
    setAttendanceAttended,
    listEventAttendance,
    getEventSortProposal,
  ])
    fn.mockReset();
  getEventSortProposal.mockImplementation(async () =>
    parseSortProposal(db.proposal, noPhoto)
  );
  listEventAttendance.mockImplementation(async () => ({
    eventStatus: db.eventStatus,
    payerTarget: null,
    presentPayerCount: 0,
    myCreditBalance: 0,
    sortConfirmed: db.published,
    people: people(),
  }));
  const sorts = async () => {
    db.proposal = PROPOSAL_READY;
    db.conductorId = "me";
    return parseSortProposal(PROPOSAL_READY, noPhoto);
  };
  prepareEventSort.mockImplementation(sorts);
  startEventSort.mockImplementation(sorts);
  setAttendanceAttended.mockImplementation(async () => {});
});

const flush = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function open(tab?: string) {
  if (tab) params = { ...params, tab };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seen = createRef<ReturnType<typeof useEventDayScreen>>();
  function Probe() {
    const screen = useEventDayScreen();
    useImperativeHandle(seen, () => screen);
    return null;
  }
  const container = {
    nodeType: 1,
    nodeName: "DIV",
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    addEventListener: () => {},
    removeEventListener: () => {},
    ownerDocument: { nodeType: 9, addEventListener: () => {} },
  } as unknown as Element;
  const root = createRoot(container);
  const render = () =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(Probe))
    );
  rerender = render;
  await act(async () => render());
  await flush();
  return {
    client,
    get screen() {
      return seen.current!;
    },
    get titles() {
      return seen.current!.footer?.buttons.map((b) => b.title) ?? null;
    },
    button: (title: string) =>
      seen.current!.footer!.buttons.find((b) => b.title === title)!,
    press: async (title: string) => {
      await act(async () =>
        seen.current!.footer!.buttons.find((b) => b.title === title)!.onPress()
      );
      await flush();
    },
    /** Marca "veio" na linha da pessoa, como o toque na lista. */
    check: async (key: string) => {
      await act(async () =>
        seen.current!.attendance.rowHandlers.onDidAttendChange(key, true)
      );
      await flush();
    },
    reload: async () => {
      await act(async () => void client.invalidateQueries());
      await flush();
    },
    close: async () => {
      rerender = () => {};
      await act(async () => root.unmount());
      client.clear();
    },
  };
}

test("1: o Condutor sorteia e cai em Times na mesma tela", async () => {
  const view = await open();
  expect(view.screen).toMatchObject({ tab: "lista", hasTabs: false });
  expect(view.screen.footer?.lines).toEqual([
    "7 na linha vieram. 1 confirmado sem “veio”.",
  ]);
  await view.press("Sortear times");
  expect(prepareEventSort).toHaveBeenCalledTimes(1);
  expect(startEventSort).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
  expect(view.screen).toMatchObject({ tab: "times", hasTabs: true });
  expect(view.titles).toEqual(["Sortear de novo", "Confirmar times"]);
  await view.close();
});

test("2 e 36: sem Condutor, sortear assume e abre Times", async () => {
  db.conductorId = null;
  const view = await open();
  expect(view.screen.footer?.lines).toContain(
    "Ao sortear, você passa a conduzir este Evento."
  );
  await view.press("Sortear times");
  expect(startEventSort).toHaveBeenCalledTimes(1);
  expect(prepareEventSort).not.toHaveBeenCalled();
  expect(view.screen.tab).toBe("times");
  await view.close();
});

test("dois toques seguidos sorteiam uma vez", async () => {
  const view = await open();
  const { onPress } = view.button("Sortear times");
  await act(async () => {
    onPress();
    onPress();
  });
  await flush();
  expect(prepareEventSort).toHaveBeenCalledTimes(1);
  await view.close();
});

test("4: o Sorteio espera o veio que ainda está gravando", async () => {
  const save = deferred();
  setAttendanceAttended.mockImplementation(() => save.promise);
  const view = await open();
  await view.check("member:p7");
  await view.press("Sortear times");
  expect(view.button("Sortear times").isLoading).toBe(true);
  expect(prepareEventSort).not.toHaveBeenCalled();
  db.attended = 8;
  save.resolve();
  await flush();
  expect(prepareEventSort).toHaveBeenCalledTimes(1);
  expect(view.screen.tab).toBe("times");
  await view.close();
});

test("R1: a leitura que começou antes do Sorteio não apaga o rascunho novo", async () => {
  const save = deferred();
  const read = deferred();
  setAttendanceAttended.mockImplementation(() => save.promise);
  const view = await open();
  await view.check("member:p7");
  await view.press("Sortear times");
  // o fim do "veio" relê o rascunho: a foto é de antes do Sorteio
  getEventSortProposal.mockImplementationOnce(async () => {
    const before = parseSortProposal(db.proposal, noPhoto);
    await read.promise;
    return before;
  });
  const reads = getEventSortProposal.mock.calls.length;
  save.resolve();
  await flush();
  expect(getEventSortProposal).toHaveBeenCalledTimes(reads + 1);
  expect(view.screen.tab).toBe("times");
  read.resolve();
  await flush();
  expect(view.screen).toMatchObject({ tab: "times", hasTabs: true });
  expect(view.titles).toEqual(["Sortear de novo", "Confirmar times"]);
  // as próximas leituras continuam valendo
  db.proposal = PROPOSAL_STALE;
  await view.reload();
  expect(view.titles).toEqual(["Sortear de novo"]);
  await view.close();
});

test("4: se o veio não gravar, não sorteia e mostra o erro", async () => {
  const save = deferred();
  setAttendanceAttended.mockImplementation(() => save.promise);
  const view = await open();
  await view.check("member:p7");
  await view.press("Sortear times");
  save.reject(new Error("23514"));
  await flush();
  expect(prepareEventSort).not.toHaveBeenCalled();
  expect(view.screen.tab).toBe("lista");
  expect(view.screen.footer?.failureMessage).toBeTruthy();
  expect(view.button("Sortear times").isLoading).toBe(false);
  await view.close();
});

test("5: outro conduz: oferece assumir e nunca pede o rascunho", async () => {
  db.conductorId = "outro";
  db.proposal = PROPOSAL_READY;
  const view = await open("times");
  expect(view.screen).toMatchObject({ tab: "lista", hasTabs: false });
  expect(view.screen.teams.proposal).toBeNull();
  await view.press("Assumir condução");
  expect(push).toHaveBeenLastCalledWith("/racha/r/event/e/assume");
  await view.close();
});

test("6: Jogador só vê a Lista, sem rodapé", async () => {
  db.role = "PLAYER";
  db.conductorId = "outro";
  const view = await open();
  expect(view.screen).toMatchObject({ tab: "lista", hasTabs: false });
  expect(view.screen.footer).toBeNull();
  await view.close();
});

test("7 e 48: a lista muda, os Times antigos ficam; se volta, valem de novo", async () => {
  db.proposal = PROPOSAL_READY;
  const view = await open("times");
  expect(view.screen.teams.proposal).toMatchObject({ isStale: false });
  db.proposal = PROPOSAL_STALE;
  await view.reload();
  const { proposal } = view.screen.teams;
  expect(proposal).toMatchObject({ isStale: true, balance: null });
  expect(proposal?.teams).toHaveLength(3);
  const players = proposal!.teams.flatMap((team) => team.players);
  expect(players.every((player) => !player.swap)).toBe(true);
  expect(proposal?.goalkeeperRows.every((row) => !row.onPress)).toBe(true);
  expect(view.titles).toEqual(["Sortear de novo"]);
  db.proposal = PROPOSAL_READY;
  await view.reload();
  expect(view.screen.teams.proposal).toMatchObject({ isStale: false });
  expect(view.titles).toEqual(["Sortear de novo", "Confirmar times"]);
  await view.close();
});

test("8: reabrir com o rascunho desatualizado não mostra os antigos", async () => {
  db.proposal = PROPOSAL_STALE;
  const view = await open("times");
  expect(view.screen).toMatchObject({ tab: "times", hasTabs: true });
  expect(view.screen.teams).toMatchObject({
    proposal: null,
    isDraftGone: true,
  });
  await view.close();
});

test("47: desatualizado e sem gente: a aba Times continua, com o motivo", async () => {
  db.proposal = { ...PROPOSAL_STALE, can_sort: false, line_count: 5 };
  db.attended = 5;
  const view = await open("times");
  expect(view.screen.hasTabs).toBe(true);
  expect(view.button("Sortear de novo").isDisabled).toBe(true);
  expect(view.screen.footer?.lines).toEqual([
    "Falta 1 jogador de linha que veio para sortear.",
  ]);
  await view.close();
});

test("sortear por cima de trocas passa pela folha de aviso", async () => {
  db.proposal = { ...PROPOSAL_READY, swap_count: 2 };
  const view = await open("times");
  await view.press("Sortear de novo");
  expect(prepareEventSort).not.toHaveBeenCalled();
  expect(push).toHaveBeenLastCalledWith(
    "/racha/r/event/e/sort-rerun?action=sort&version=1"
  );
  // voltar da folha não deixa a trava presa
  await view.press("Sortear de novo");
  expect(push).toHaveBeenCalledTimes(2);
  await view.close();
});

test("10: os Times saem com a pessoa na Lista e a aba não muda sozinha", async () => {
  db.role = "PLAYER";
  db.conductorId = "outro";
  // pediu Times antes de existirem: a tela regrava lista
  const view = await open("times");
  expect(setParams).toHaveBeenLastCalledWith({ tab: "lista" });
  db.published = true;
  db.eventStatus = "active";
  await view.reload();
  expect(view.screen).toMatchObject({ tab: "lista", hasTabs: true });
  expect(view.screen.attendance.sortNotice).toContain("use a aba Times");
  await act(async () => view.screen.onChangeTab("times"));
  await flush();
  expect(view.screen.tab).toBe("times");
  expect(view.titles).toEqual(["Ver partida"]);
  await view.close();
});

test("12: quem vem do Aviso espera a resposta nova antes de cair na Lista", async () => {
  db.role = "PLAYER";
  db.conductorId = "outro";
  db.published = true;
  db.eventStatus = "active";
  const view = await open("times");
  expect(setParams).not.toHaveBeenCalled();
  expect(view.screen.tab).toBe("times");
  await view.close();
});

test("14: encerrado abre na Lista, e em Times só por link", async () => {
  db.published = true;
  db.eventStatus = "finished";
  const list = await open();
  expect(list.screen).toMatchObject({ tab: "lista", hasTabs: true });
  expect(list.screen.isMissingEvent).toBe(false);
  await list.close();
  const times = await open("times");
  expect(times.screen.tab).toBe("times");
  await times.close();
});

test("15: sem conexão bloqueia sem apagar a lista, e a leitura nova libera", async () => {
  db.proposal = PROPOSAL_READY;
  const view = await open("times");
  const rowsBusy = () =>
    view.screen.attendance.listItems.flatMap((item) =>
      item.type === "row" ? [item.row.view.isChecksBusy] : []
    );
  listEventAttendance.mockImplementationOnce(async () => {
    throw new Error("network_error");
  });
  await view.reload();
  expect(view.screen.offlineText).toBe(
    "Sem conexão. Os botões ficam bloqueados até a rede voltar."
  );
  expect(view.screen.attendance.isError).toBe(false);
  expect(view.screen.isMissingEvent).toBe(false);
  expect(rowsBusy()).toEqual(Array(8).fill(true));
  expect(view.screen.footer?.buttons.map((b) => b.isDisabled)).toEqual([
    true,
    true,
  ]);
  await view.reload();
  expect(view.screen.offlineText).toBeNull();
  expect(rowsBusy()).toEqual(Array(8).fill(false));
  expect(view.button("Confirmar times").isDisabled).toBe(false);
  await view.close();
});

test("15: uma ação que falha por rede bloqueia até a próxima leitura", async () => {
  const view = await open();
  prepareEventSort.mockImplementationOnce(async () => {
    throw new Error("network_error");
  });
  await view.press("Sortear times");
  expect(view.screen.offlineText).toBeTruthy();
  expect(view.button("Sortear times").isDisabled).toBe(true);
  await view.reload();
  expect(view.screen.offlineText).toBeNull();
  expect(view.button("Sortear times").isDisabled).toBe(false);
  await view.close();
});

// critério 16: 6 da defesa (p0 e p5 também no ataque), 4 do meio, ninguém no ataque
const ROSTER = ["D", "D", "D", "M", "M", "D", "D", "D", "M", "M"].map((zone) =>
  zone === "D" ? "DEFENDER" : "MIDFIELDER"
);
const linePlayer = (index: number, today: Record<string, string>) => ({
  kind: "member",
  profile_id: `p${index}`,
  guest_id: null,
  display_name: `Jogador ${index}`,
  avatar_path: null,
  stars: 3,
  is_super_star: false,
  primary_position: ROSTER[index],
  primary_layer: ROSTER[index],
  secondary_position: index % 5 === 0 ? "FORWARD" : null,
  secondary_layer: index % 5 === 0 ? "FORWARD" : null,
  today_position: today[`p${index}`] ?? null,
  today_layer: today[`p${index}`] ?? null,
  entered_at: "2026-12-29T20:00:00+00:00",
});
const draft = (
  over: Record<string, unknown> = {},
  today: Record<string, string> = {}
) => ({
  ...PROPOSAL_READY,
  consider_position: true,
  line_count: 10,
  teams: [0, 1].map((team) => ({
    ...PROPOSAL_READY.teams[team],
    is_complete: true,
    player_count: 5,
    players: [0, 1, 2, 3, 4].map((i) => linePlayer(team * 5 + i, today)),
  })),
  ...over,
});
const todayChoice = (person: string, layer = "FORWARD", isPrimary = false) => ({
  person_id: person,
  position: layer,
  layer,
  is_primary: isPrimary,
});
const applied = (over: Record<string, unknown> = {}) =>
  draft(
    {
      version: 2,
      today_choices: [todayChoice("p0"), todayChoice("p5")],
      ...over,
    },
    { p0: "FORWARD", p5: "FORWARD" }
  );
const FAILED =
  "Não deu para mudar a posição. Confira os Times e tente de novo.";
type TView = Awaited<ReturnType<typeof open>>;

const openDraft = async (proposal: Record<string, unknown>, tab = "times") => {
  db.roster = ROSTER;
  db.attended = 10;
  db.proposal = proposal;
  return open(tab);
};
const groupTitles = (view: TView) =>
  view.screen.attendance.listItems.flatMap((item) =>
    item.type === "groupTitle" ? [[item.text, item.note]] : []
  );
const row = (view: TView, key: string) =>
  view.screen.attendance.listItems.flatMap((item) =>
    item.type === "row" && item.row.key === key ? [item.row.view] : []
  )[0]!;
const teamPlayer = (view: TView, key: string) =>
  view.screen.teams
    .proposal!.teams.flatMap((team) => team.players)
    .find((player) => player.key === key)!;
const run = async (action: () => void) => {
  await act(async () => action());
  await flush();
};

test("16 e 24: usar a sugestão sorteia uma vez, com todas as linhas", async () => {
  const view = await openDraft(draft());
  expect(groupTitles(view)).toEqual([
    ["Defensores · 6", "sobra 2"],
    ["Meias · 4", null],
    ["Atacantes · 0", "falta 2"],
  ]);
  const card = view.screen.teams.proposal!.positionCard!;
  expect(card.title).toBe("Faltam 2 no ataque para 2 Times");
  expect(card.rows.map((item) => [item.title, item.detail])).toEqual([
    ["Jogador 0", "Defesa → Ataque"],
    ["Jogador 5", "Defesa → Ataque"],
  ]);
  applyEventTodayPositions.mockImplementation(async () => {
    db.proposal = applied();
    return parseSortProposal(db.proposal, noPhoto);
  });
  await act(async () => {
    card.onApply();
    card.onApply();
  });
  await flush();
  expect(applyEventTodayPositions).toHaveBeenCalledTimes(1);
  expect(applyEventTodayPositions).toHaveBeenCalledWith("e", 1, [
    { personId: "p0", position: "FORWARD", detail: null },
    { personId: "p5", position: "FORWARD", detail: null },
  ]);
  const after = view.screen.teams.proposal!;
  expect(after.positionCard).toBeNull();
  expect(after.choicesCard?.rows.map((item) => item.detail)).toEqual([
    "Defesa → Ataque",
    "Defesa → Ataque",
  ]);
  expect(teamPlayer(view, "p0")).toMatchObject({
    detail: "Ataque só hoje",
    isToday: true,
  });
  expect(row(view, "member:p0")).toMatchObject({
    positionText: "Ataque só hoje",
    isToday: true,
  });
  expect(groupTitles(view)).toEqual([
    ["Defensores · 4", null],
    ["Meias · 4", null],
    ["Atacantes · 2", null],
  ]);
  await view.close();
});

test("44: a pessoa escolhida na folha vale só para a versão dela", async () => {
  params = { ...params, version: "1", picks: '{"0":"p1"}' } as typeof params;
  const view = await openDraft(draft());
  const names = () =>
    view.screen.teams.proposal!.positionCard!.rows.map((item) => item.title);
  expect(names()).toEqual(["Jogador 1", "Jogador 5"]);
  await run(view.screen.teams.proposal!.positionCard!.rows[0]!.onPress);
  expect(push).toHaveBeenLastCalledWith(
    `/racha/r/event/e/today-position?version=1&row=0&picks=${encodeURIComponent('{"0":"p1"}')}`
  );
  db.proposal = draft({ version: 2 });
  await view.reload();
  expect(names()).toEqual(["Jogador 0", "Jogador 5"]);
  await view.close();
});

test("23: Deixar assim esconde até a falta mudar", async () => {
  const view = await openDraft(draft());
  await run(view.screen.teams.proposal!.positionCard!.onDismiss);
  expect(view.screen.teams.proposal!.positionCard).toBeNull();
  // na Lista a marcação continua
  expect(groupTitles(view)[0]).toEqual(["Defensores · 6", "sobra 2"]);
  db.proposal = draft({ version: 2 });
  await view.reload();
  expect(view.screen.teams.proposal!.positionCard).toBeNull();
  db.proposal = draft({ version: 3 }, { p0: "FORWARD" });
  await view.reload();
  expect(view.screen.teams.proposal!.positionCard?.title).toBe(
    "Falta 1 no ataque para 2 Times"
  );
  await view.close();
});

test("23: Deixar assim cai quando a falta muda, mesmo que volte à de antes", async () => {
  const view = await openDraft(draft());
  await run(view.screen.teams.proposal!.positionCard!.onDismiss);
  // ajuste livre e depois Desfazer: a falta muda e volta
  db.proposal = draft({ version: 2 }, { p0: "FORWARD" });
  await view.reload();
  expect(view.screen.teams.proposal!.positionCard).not.toBeNull();
  db.proposal = draft({ version: 3 });
  await view.reload();
  expect(view.screen.teams.proposal!.positionCard?.title).toBe(
    "Faltam 2 no ataque para 2 Times"
  );
  await view.close();
});

test("23: Deixar assim cai quando alguém entra na lista e sai", async () => {
  const view = await openDraft(draft());
  await run(view.screen.teams.proposal!.positionCard!.onDismiss);
  db.proposal = draft({ version: 2, state: "stale" });
  await view.reload();
  db.proposal = draft({ version: 3 });
  await view.reload();
  expect(view.screen.teams.proposal!.positionCard).not.toBeNull();
  await view.close();
});

test("aplicar espera o veio que ainda está gravando", async () => {
  const save = deferred();
  setAttendanceAttended.mockImplementation(() => save.promise);
  applyEventTodayPositions.mockImplementation(async () =>
    parseSortProposal(applied(), noPhoto)
  );
  const view = await openDraft(draft());
  await view.check("member:p7");
  await run(view.screen.teams.proposal!.positionCard!.onApply);
  expect(applyEventTodayPositions).not.toHaveBeenCalled();
  save.resolve();
  await flush();
  expect(applyEventTodayPositions).toHaveBeenCalledTimes(1);
  await view.close();
});

test("45: aplicar por cima de troca entre completos passa pela folha", async () => {
  const view = await openDraft(
    draft({ swap_count: 1, has_complete_swap: true })
  );
  await run(view.screen.teams.proposal!.positionCard!.onApply);
  expect(applyEventTodayPositions).not.toHaveBeenCalled();
  const choices = encodeURIComponent(
    JSON.stringify([
      { personId: "p0", position: "FORWARD", detail: null },
      { personId: "p5", position: "FORWARD", detail: null },
    ])
  );
  expect(push).toHaveBeenLastCalledWith(
    `/racha/r/event/e/sort-rerun?action=apply&version=1&choices=${choices}`
  );
  await view.close();
});

test("38: marcar alguém de linha troca o rodapé e abre a folha dele", async () => {
  const view = await openDraft(draft());
  expect(view.screen.teams.proposal!.swapHint).toContain(
    "ou mudar a posição de hoje"
  );
  await run(teamPlayer(view, "p2").swap!.onPress);
  expect(view.screen.footer?.marked).toBe("Jogador 2");
  expect(view.titles).toEqual(["Desmarcar", "Mudar posição"]);
  await view.press("Mudar posição");
  expect(push).toHaveBeenLastCalledWith(
    "/racha/r/event/e/today-position?version=1&person=p2"
  );
  await view.press("Desmarcar");
  expect(view.titles).toEqual(["Sortear de novo", "Confirmar times"]);
  expect(teamPlayer(view, "p2").swap?.isSelected).toBe(false);
  await view.close();
});

test("40: sem Considerar Posição não há cartão, posição de hoje nem Desfazer", async () => {
  const view = await openDraft(applied({ consider_position: false }));
  expect(view.screen.teams.proposal).toMatchObject({
    positionCard: null,
    choicesCard: null,
  });
  expect(row(view, "member:p0").isToday).toBe(false);
  await run(teamPlayer(view, "p2").swap!.onPress);
  expect(view.screen.footer?.marked).toBeUndefined();
  expect(view.titles).toEqual(["Sortear de novo", "Confirmar times"]);
  await view.close();
});

test("26: Desfazer nos Times, com e sem troca entre completos", async () => {
  clearEventTodayPosition.mockImplementation(async () => {
    db.proposal = draft({ version: 3 });
    return parseSortProposal(db.proposal, noPhoto);
  });
  const view = await openDraft(applied({ has_complete_swap: true }));
  const undo = () => view.screen.teams.proposal!.choicesCard!.rows[0]!.onUndo;
  await run(undo());
  expect(clearEventTodayPosition).not.toHaveBeenCalled();
  expect(push).toHaveBeenLastCalledWith(
    "/racha/r/event/e/sort-rerun?action=clear&version=2&person=p0"
  );
  db.proposal = applied({ version: 4 });
  await view.reload();
  await run(undo());
  expect(clearEventTodayPosition).toHaveBeenCalledWith("e", "p0");
  expect(view.screen.teams.proposal!.choicesCard).toBeNull();
  await view.close();
});

test("27: Desfazer na Lista de quem está fora dos Times só apaga", async () => {
  clearEventTodayPosition.mockImplementation(async () => {
    db.proposal = applied({ has_complete_swap: true });
    return parseSortProposal(db.proposal, noPhoto);
  });
  const view = await openDraft(
    applied({
      has_complete_swap: true,
      today_choices: [todayChoice("p0"), todayChoice("p10")],
    }),
    "lista"
  );
  db.roster = [...ROSTER, "DEFENDER"];
  await view.reload();
  // sem o "veio", o rótulo e o Desfazer continuam
  expect(row(view, "member:p10")).toMatchObject({
    didAttend: false,
    positionText: "Ataque só hoje",
  });
  await run(() =>
    view.screen.attendance.rowHandlers.onAction("member:p10", "Desfazer")
  );
  expect(push).not.toHaveBeenCalled();
  expect(clearEventTodayPosition).toHaveBeenCalledWith("e", "p10");
  expect(row(view, "member:p10").isToday).toBe(false);
  await view.close();
});

const SORTED_AGAIN = [["Times sorteados de novo.", "success"]];
const undoOnList = (view: TView, key: string) =>
  run(() => view.screen.attendance.rowHandlers.onAction(key, "Desfazer"));

test("O3: Desfazer na Lista que sorteia de novo avisa uma vez", async () => {
  clearEventTodayPosition.mockImplementation(async () => {
    db.proposal = draft({ version: 3 });
    return parseSortProposal(db.proposal, noPhoto);
  });
  const view = await openDraft(applied(), "lista");
  await undoOnList(view, "member:p0");
  expect(view.screen.tab).toBe("lista");
  expect(showToast.mock.calls).toEqual(SORTED_AGAIN);
  await view.close();
});

test("O3: em Times, ou só apagando, Desfazer não avisa", async () => {
  // fora dos Times o rascunho fica na mesma versão
  clearEventTodayPosition.mockImplementation(async () => {
    db.proposal = applied();
    return parseSortProposal(db.proposal, noPhoto);
  });
  db.roster = [...ROSTER, "DEFENDER"];
  let view = await openDraft(
    applied({ today_choices: [todayChoice("p0"), todayChoice("p10")] }),
    "lista"
  );
  db.roster = [...ROSTER, "DEFENDER"];
  await view.reload();
  await undoOnList(view, "member:p10");
  expect(clearEventTodayPosition).toHaveBeenCalledTimes(1);
  await view.close();

  clearEventTodayPosition.mockImplementation(async () => {
    db.proposal = draft({ version: 3 });
    return parseSortProposal(db.proposal, noPhoto);
  });
  params = { id: "r", eventId: "e" };
  view = await openDraft(applied());
  await run(view.screen.teams.proposal!.choicesCard!.rows[0]!.onUndo);
  expect(clearEventTodayPosition).toHaveBeenCalledTimes(2);
  expect(showToast).not.toHaveBeenCalled();
  await view.close();
});

test("O3: com o rascunho desatualizado, Desfazer só apaga e não avisa", async () => {
  const stale = { ...PROPOSAL_STALE, consider_position: true };
  clearEventTodayPosition.mockImplementation(async () =>
    parseSortProposal(stale, noPhoto)
  );
  const view = await openDraft(
    { ...stale, today_choices: [todayChoice("p0")] },
    "lista"
  );
  await undoOnList(view, "member:p0");
  expect(clearEventTodayPosition).toHaveBeenCalledTimes(1);
  expect(showToast).not.toHaveBeenCalled();
  await view.close();
});

test("T6c: com a lista mudada, vale só a escolha, e Desfazer só apaga", async () => {
  clearEventTodayPosition.mockImplementation(async () => {
    db.proposal = PROPOSAL_STALE;
    return parseSortProposal(PROPOSAL_STALE, noPhoto);
  });
  const view = await openDraft(
    draft(
      { today_choices: [todayChoice("p0")] },
      { p0: "FORWARD", p5: "FORWARD" }
    )
  );
  db.proposal = {
    ...PROPOSAL_STALE,
    consider_position: true,
    has_complete_swap: true,
    today_choices: [todayChoice("p0")],
  };
  await view.reload();
  const { positionCard, choicesCard } = view.screen.teams.proposal!;
  expect(positionCard).toBeNull();
  expect(choicesCard?.text).toBe("Valem só neste Evento.");
  // a cópia guardada dos Times não conta na Lista
  expect(row(view, "member:p5").isToday).toBe(false);
  expect(row(view, "member:p0").positionText).toBe("Ataque só hoje");
  expect(groupTitles(view).every(([, note]) => note === null)).toBe(true);
  await run(choicesCard!.rows[0]!.onUndo);
  expect(push).not.toHaveBeenCalled();
  expect(clearEventTodayPosition).toHaveBeenCalledTimes(1);
  await view.close();
});

test("33: Mantido na posição sai da escolha do Condutor", async () => {
  const view = await openDraft(
    draft({ today_choices: [todayChoice("p0", "DEFENDER", true)] })
  );
  expect(teamPlayer(view, "p0").detail).toBe("Mantido na posição");
  expect(row(view, "member:p0").positionText).toBe("Mantido na posição");
  expect(view.screen.teams.proposal!.choicesCard?.rows[0]?.detail).toBe(
    "Mantido em Defesa"
  );
  await view.close();
});

test("30: a secundária usada pelo Sorteio não tem Desfazer", async () => {
  const view = await openDraft(draft({}, { p0: "FORWARD" }));
  expect(teamPlayer(view, "p0").detail).toBe("Ataque só hoje");
  expect(view.screen.teams.proposal!.choicesCard).toBeNull();
  expect(
    row(view, "member:p0").actions?.some((item) => item.label === "Desfazer")
  ).toBe(false);
  await view.close();
});

test("T12b: a falha aparece no rodapé e some na próxima ação", async () => {
  applyEventTodayPositions.mockImplementation(async () => {
    throw new Error("invalid_today_position");
  });
  const view = await openDraft(draft());
  await run(view.screen.teams.proposal!.positionCard!.onApply);
  expect(view.screen.footer?.failureMessage).toBe(FAILED);
  await view.press("Sortear de novo");
  expect(view.screen.footer?.failureMessage).toBeNull();
  await view.close();
});

test("C2: na Lista sem rodapé, a falha do Desfazer sai num aviso só", async () => {
  clearEventTodayPosition.mockImplementation(async () => {
    throw new Error("network");
  });
  const view = await openDraft(applied(), "lista");
  expect(view.screen.footer).toBeNull();
  await run(() =>
    view.screen.attendance.rowHandlers.onAction("member:p0", "Desfazer")
  );
  expect(clearEventTodayPosition).toHaveBeenCalledTimes(1);
  expect(showToast.mock.calls).toEqual([[FAILED, "danger"]]);
  // o toast já é lido em voz alta: nada para o rodapé nem para o outro anúncio
  expect(view.screen.failureMessage).toBeNull();
  await act(async () => view.screen.onChangeTab("times"));
  await flush();
  expect(view.screen.footer?.failureMessage).toBeNull();
  await view.close();
});

test("C2: em Times, a falha do Desfazer fica só no rodapé", async () => {
  clearEventTodayPosition.mockImplementation(async () => {
    throw new Error("network");
  });
  const view = await openDraft(applied());
  await run(view.screen.teams.proposal!.choicesCard!.rows[0]!.onUndo);
  expect(view.screen.footer?.failureMessage).toBe(FAILED);
  await act(async () => view.screen.onChangeTab("lista"));
  await flush();
  expect(showToast).not.toHaveBeenCalled();
  await view.close();
});

test("marcar ou desmarcar um jogador também limpa a falha", async () => {
  applyEventTodayPositions.mockImplementation(async () => {
    throw new Error("invalid_today_position");
  });
  const view = await openDraft(draft());
  await run(view.screen.teams.proposal!.positionCard!.onApply);
  await run(teamPlayer(view, "p2").swap!.onPress);
  expect(view.screen.footer?.failureMessage).toBeNull();
  await run(view.screen.teams.proposal!.positionCard!.onApply);
  expect(view.screen.footer?.failureMessage).toBe(FAILED);
  await view.press("Desmarcar");
  expect(view.screen.footer?.failureMessage).toBeNull();
  await view.close();
});

test("se a lista mudou ao aplicar, não há mensagem: o aviso já diz", async () => {
  applyEventTodayPositions.mockImplementation(async () => {
    db.proposal = { ...PROPOSAL_STALE, consider_position: true };
    throw new Error("roster_changed");
  });
  const view = await openDraft(draft());
  await run(view.screen.teams.proposal!.positionCard!.onApply);
  expect(view.screen.footer?.failureMessage).toBeNull();
  expect(view.screen.teams.proposal?.isStale).toBe(true);
  await view.close();
});

test("confirmado: todos veem só hoje na Lista, sem Desfazer", async () => {
  db.role = "PLAYER";
  db.conductorId = "outro";
  db.published = true;
  db.eventStatus = "active";
  db.today = { p0: "FORWARD" };
  const view = await open("lista");
  expect(row(view, "member:p0")).toMatchObject({
    positionText: "Ataque só hoje",
    isToday: true,
    actions: undefined,
  });
  expect(groupTitles(view)).toEqual([
    ["Defensores · 7", null],
    ["Atacantes · 1", null],
  ]);
  await view.close();
});

test("46: quem não conduz não vê nada da posição de hoje", async () => {
  db.conductorId = "outro";
  const view = await openDraft(applied(), "lista");
  expect(row(view, "member:p0").isToday).toBe(false);
  expect(groupTitles(view).every(([, note]) => note === null)).toBe(true);
  expect(view.screen.teams.proposal).toBeNull();
  await view.close();
});
