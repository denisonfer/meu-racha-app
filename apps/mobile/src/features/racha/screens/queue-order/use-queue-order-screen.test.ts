import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { parseEventMatch, type TEventMatch } from "@meu-racha/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, createRef, useImperativeHandle } from "react";

type TGuard = { isDirty: boolean; isSaving: boolean; isLeaving: boolean };

const showToast = mock();
const getEventMatch = mock();
const setEventQueueOrder = mock();
let guard: TGuard;

mock.module("../../racha-api", () => ({
  rachaApi: { getEventMatch, setEventQueueOrder },
}));
mock.module("@/features/auth", () => ({ useSession: () => ({}) }));
mock.module("@/ui/components", () => ({ useToast: () => showToast }));
mock.module("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "r", eventId: "e" }),
  router: {},
}));
// foco, alerta e volta são nativos: aqui só importa o que a tela pede à guarda
mock.module("./use-discard-guard", () => ({
  useDiscardGuard: (args: TGuard) => {
    guard = args;
  },
}));

// O react-dom só pede isto para montar um componente que não desenha nada.
const globals = globalThis as Record<string, unknown>;
const hadWindow = "window" in globals;
globals.window ??= { HTMLIFrameElement: class {} };
globals.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { useQueueOrderScreen } = await import("./use-queue-order-screen");
const { eventMatchKey } = await import("../../hooks/use-event-match");
const { eventSortKey } = await import("../../hooks/use-event-sort");
const { pendingKeepersKey } = await import("../match/pending-keepers");

afterAll(() => {
  if (!hadWindow) delete globals.window;
  delete globals.IS_REACT_ACT_ENVIRONMENT;
});

type TPortrait = {
  order?: number[];
  seq?: number;
  mode?: string;
  streak?: Record<number, number>;
  isOpen?: boolean;
  canConduct?: boolean;
  conductor?: string;
  eventStatus?: string;
};

function portrait({
  order = [1, 2, 3, 4],
  seq = 1,
  mode = "WINNER_STAYS",
  streak = {},
  isOpen = false,
  canConduct = true,
  conductor = "Ana",
  eventStatus = "active",
}: TPortrait = {}) {
  const side = (number: number) => ({
    team_id: `t${number}`,
    team_number: number,
    win_streak: 0,
    goalkeeper: null,
    is_complete: true,
    score: 0,
    outfield_count: 5,
    capacity: 5,
    lineup: [],
  });
  const [home, away] = [side(order[0]!), side(order[1]!)];
  const pair = { home, away, challenger_team_id: null, is_rematch: false };
  const json = {
    event_id: "e",
    event_status: eventStatus,
    state: isOpen ? "open" : "ready",
    server_now: "2026-12-28T20:00:00+00:00",
    duration_min: null,
    yellow_card_mode: "timed",
    yellow_out_min: 2,
    started_at: null,
    paused_at: null,
    paused_seconds: null,
    seq,
    conductor_name: conductor,
    match: isOpen
      ? {
          ...pair,
          id: "m",
          number: 1,
          status: "open",
          started_at: "2026-12-28T20:00:00+00:00",
          paused_at: null,
          paused_seconds: 0,
          ended_at: null,
          winner_team_id: null,
          decided_by_penalties: false,
          seq,
          goals: [],
          cards: [],
          lineup: [],
        }
      : null,
    next_match: isOpen ? null : pair,
    teams: order.map((number, index) => ({
      team_id: `t${number}`,
      team_number: number,
      queue_order: index + 1,
      win_streak: streak[number] ?? 0,
      is_complete: number !== 4,
    })),
    goalkeeper_queue: [],
    finished_matches: [],
    viewer: { can_conduct: canConduct, can_assume: false },
    reinforcement_donors: [],
    pending_reinforcements: [],
    events: [],
    next_arrival: { kind: "new_team", team_id: null, team_number: 5 },
    queue_edited: false,
    game_mode: mode,
  };
  return parseEventMatch(json, () => null);
}

const fail = (code: string) => Promise.reject(new Error(code));

let server: TPortrait;
let onSave: () => Promise<TEventMatch>;

beforeEach(() => {
  showToast.mockClear();
  server = {};
  getEventMatch.mockReset().mockImplementation(async () => portrait(server));
  setEventQueueOrder.mockReset().mockImplementation(() => onSave());
});

const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function open(initial: TPortrait = {}) {
  server = initial;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seen = createRef<ReturnType<typeof useQueueOrderScreen>>();
  function Probe() {
    const screen = useQueueOrderScreen();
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
    act(async () =>
      root.render(
        createElement(QueryClientProvider, { client }, createElement(Probe))
      )
    );
  await render();
  await flush();
  return {
    client,
    render,
    get screen() {
      return seen.current!;
    },
    get order() {
      return seen.current!.teams.map((team) => team.title);
    },
    move: (teamId: string, to: number) =>
      act(async () => seen.current!.onMove(teamId, to)),
    save: async () => {
      await act(async () => seen.current!.save());
      await flush();
    },
    /** Outro aparelho mudou o Evento e o aviso chegou. */
    reload: async (next: TPortrait) => {
      server = next;
      await act(async () => {
        await client.invalidateQueries({ queryKey: eventMatchKey("r", "e") });
      });
      await flush();
    },
  };
}

const T = (...numbers: number[]) => numbers.map((n) => `Time ${n}`);

test("Salvar fica desligado sem mudança e ao desfazê-la", async () => {
  const view = await open();
  expect(view.order).toEqual(T(1, 2, 3, 4));
  expect(view.screen.isSaveDisabled).toBe(true);
  await view.save();
  expect(setEventQueueOrder).toHaveBeenCalledTimes(0);

  await view.move("t4", 0);
  expect(view.order).toEqual(T(4, 1, 2, 3));
  expect(view.screen.isSaveDisabled).toBe(false);
  await view.move("t4", 3);
  expect(view.screen.isSaveDisabled).toBe(true);
});

test("(1) envia a ordem mostrada e a nova, guarda a resposta e volta", async () => {
  const view = await open();
  view.client.setQueryData(eventSortKey("r", "e"), { state: "none" });
  await view.move("t4", 0);
  onSave = async () => {
    server = { order: [4, 1, 2, 3], seq: 2 };
    return portrait(server);
  };
  await view.save();

  expect(setEventQueueOrder.mock.calls).toEqual([
    [
      {
        eventId: "e",
        expected: ["t1", "t2", "t3", "t4"],
        order: ["t4", "t1", "t2", "t3"],
      },
    ],
  ]);
  expect(
    view.client.getQueryData<{ seq: number }>(eventMatchKey("r", "e"))?.seq
  ).toBe(2);
  expect(view.client.getQueryState(eventSortKey("r", "e"))?.isInvalidated).toBe(
    true
  );
  expect(guard.isLeaving).toBe(true);
  expect(view.screen.notice).toBeNull();
});

test("(22) salvar apaga o goleiro escolhido; falhar não apaga", async () => {
  const key = pendingKeepersKey("r", "e");
  const view = await open();
  view.client.setQueryData(key, { t1: "g2" });
  await view.move("t4", 0);
  onSave = async () => fail("network_error");
  await view.save();
  expect(view.client.getQueryData<object>(key)).toEqual({ t1: "g2" });

  onSave = async () => portrait({ order: [4, 1, 2, 3], seq: 2 });
  await view.save();
  expect(view.client.getQueryData<object>(key)).toEqual({});
});

test("(22) resposta perdida depois de gravar: a nova tentativa também apaga", async () => {
  const key = pendingKeepersKey("r", "e");
  const view = await open();
  view.client.setQueryData(key, { t1: "g2" });
  await view.move("t4", 0);
  onSave = async () => {
    server = { order: [4, 1, 2, 3], seq: 2 };
    return fail("queue_changed");
  };
  await view.save();
  expect(view.client.getQueryData<object>(key)).toEqual({});
  expect(view.order).toEqual(T(4, 1, 2, 3));
});

test("toque duplo envia uma vez só, e a lista trava enquanto envia", async () => {
  const view = await open();
  await view.move("t4", 0);
  let answer!: (result: TEventMatch) => void;
  onSave = () => new Promise((resolve) => (answer = resolve));
  await act(async () => {
    view.screen.save();
    view.screen.save();
  });
  expect(setEventQueueOrder).toHaveBeenCalledTimes(1);
  expect(view.screen.isSaving).toBe(true);
  expect(view.screen.isListDisabled).toBe(true);
  await view.move("t1", 3);
  expect(view.order).toEqual(T(4, 1, 2, 3));
  await act(async () => answer(portrait({ order: [4, 1, 2, 3] })));
  await flush();
  expect(setEventQueueOrder).toHaveBeenCalledTimes(1);
  expect(guard.isLeaving).toBe(true);
});

test("(16) queue_changed avisa e recomeça da ordem do banco", async () => {
  const view = await open();
  await view.move("t4", 0);
  onSave = async () => {
    server = { order: [3, 1, 2, 4], seq: 2 };
    return fail("queue_changed");
  };
  await view.save();
  expect(view.order).toEqual(T(3, 1, 2, 4));
  expect(view.screen.notice).toContain("A ordem dos Times mudou");
  expect(view.screen.isSaveDisabled).toBe(true);
  expect(guard.isLeaving).toBe(false);

  await view.move("t4", 0);
  onSave = async () => portrait({ order: [4, 3, 1, 2], seq: 3 });
  await view.save();
  expect(setEventQueueOrder.mock.calls.at(-1)?.[0]).toMatchObject({
    expected: ["t3", "t1", "t2", "t4"],
  });
});

test("(16) leitura nova com outra ordem recomeça a lista com aviso", async () => {
  const view = await open();
  await view.move("t4", 0);
  await view.reload({ order: [1, 2, 3, 4, 5], seq: 2 });
  expect(view.order).toEqual(T(1, 2, 3, 4, 5));
  expect(view.screen.notice).toContain("A ordem dos Times mudou");
  expect(guard.isDirty).toBe(false);
});

test("(16) leitura nova com a mesma ordem preserva o que foi mexido", async () => {
  const view = await open();
  await view.move("t4", 0);
  await view.reload({ seq: 2 });
  expect(view.order).toEqual(T(4, 1, 2, 3));
  expect(view.screen.notice).toBeNull();
});

test("(14) match_open avisa que a Partida começou e trava a tela", async () => {
  const view = await open();
  await view.move("t4", 0);
  onSave = async () => {
    server = { isOpen: true, seq: 2 };
    return fail("match_open");
  };
  await view.save();
  expect(view.screen.notice).toContain("Uma Partida começou.");
  expect(view.screen.isListDisabled).toBe(true);
  expect(view.screen.isSaveDisabled).toBe(true);
});

test("(15) not_conductor avisa quem conduz e volta", async () => {
  const view = await open();
  await view.move("t4", 0);
  onSave = async () => {
    server = { canConduct: false, conductor: "Bia", seq: 2 };
    return fail("not_conductor");
  };
  await view.save();
  expect(showToast.mock.calls[0]?.[0]).toContain("Bia assumiu a condução.");
  expect(guard.isLeaving).toBe(true);
});

test("(15, 18) quem não conduz, Evento encerrado e 2 Times não abrem a lista", async () => {
  for (const blocked of [
    { canConduct: false },
    { eventStatus: "finished" },
    { order: [1, 2] },
  ]) {
    const view = await open(blocked);
    expect(view.screen.unavailable?.text).toBeTruthy();
    expect(guard.isDirty).toBe(false);
  }
});

test("sem rede a mudança fica na tela para tentar de novo", async () => {
  const view = await open();
  await view.move("t4", 0);
  onSave = async () => fail("network_error");
  await view.save();
  expect(view.order).toEqual(T(4, 1, 2, 3));
  expect(view.screen.notice).toBeTruthy();
  expect(view.screen.isSaveDisabled).toBe(false);
});

test("(8) avisa a sequência perdida e tira o aviso ao devolver o Time", async () => {
  const view = await open({ mode: "MAX_WINS", streak: { 1: 1 } });
  await view.move("t1", 2);
  expect(view.screen.streakLoss).toBe(
    "O Time 1 perde a sequência de 1 vitória."
  );
  await view.move("t1", 0);
  expect(view.screen.streakLoss).toBeNull();
});

test("a própria ordem chegando antes da resposta não vira aviso", async () => {
  const view = await open();
  await view.move("t4", 0);
  let answer!: (result: TEventMatch) => void;
  onSave = () => new Promise((resolve) => (answer = resolve));
  await act(async () => view.screen.save());
  await view.reload({ order: [4, 1, 2, 3], seq: 2 });
  expect(view.screen.notice).toBeNull();
  expect(view.screen.isSaving).toBe(true);
  await act(async () => answer(portrait(server)));
  await flush();
  expect(view.screen.notice).toBeNull();
  expect(guard.isLeaving).toBe(true);
});

test("a guarda de saída acompanha o que foi mexido", async () => {
  const view = await open();
  expect(guard.isDirty).toBe(false);
  await view.move("t4", 0);
  expect(guard).toEqual({ isDirty: true, isSaving: false, isLeaving: false });
});
