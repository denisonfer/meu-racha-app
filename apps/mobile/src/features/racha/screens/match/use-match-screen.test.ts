import { afterAll, expect, mock, test } from "bun:test";
import { parseEventMatch } from "@meu-racha/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, createRef, useImperativeHandle } from "react";

const push = mock();
const startEventMatch = mock(async () => {});
let goalkeepers = 1;

const muralha = {
  kind: "member",
  person_id: "k",
  profile_id: "p",
  display_name: "Muralha",
};
const side = (number: number) => ({
  team_id: `t${number}`,
  team_number: number,
  win_streak: 0,
  goalkeeper: number === 1 && goalkeepers ? muralha : null,
  is_complete: true,
});
const portrait = () =>
  parseEventMatch(
    {
      event_id: "e",
      state: "ready",
      event_status: "active",
      server_now: "2026-12-28T20:00:00+00:00",
      duration_min: 10,
      yellow_card_mode: "timed",
      yellow_out_min: 2,
      started_at: null,
      paused_at: null,
      paused_seconds: 0,
      seq: 1,
      conductor_name: "Ana",
      match: null,
      next_match: {
        home: side(1),
        away: side(2),
        challenger_team_id: null,
        is_rematch: false,
      },
      teams: [],
      goalkeeper_queue: goalkeepers
        ? [{ person: muralha, queue_order: 1 }]
        : [],
      finished_matches: [],
      viewer: { can_conduct: true, can_assume: false },
      reinforcement_donors: [],
      pending_reinforcements: [],
      events: [],
      next_arrival: { kind: "new_team", team_id: null, team_number: 3 },
      queue_edited: false,
      game_mode: "WINNER_STAYS",
    },
    () => null
  );

mock.module("../../racha-api", () => ({
  rachaApi: {
    getEventMatch: async () => portrait(),
    getEventSort: async () => ({ state: "none" }),
    startEventMatch,
    subscribeEventMatch: async () => ({
      unsubscribe: () => {},
      isConductorPresent: () => true,
      track: async () => {},
      untrack: async () => {},
    }),
  },
}));
mock.module("react-native", () => ({
  Vibration: { vibrate: () => {} },
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: () => {} }),
  },
}));
mock.module("@/features/auth", () => ({ useSession: () => ({}) }));
mock.module("@/ui/components", () => ({ useToast: () => () => {} }));
mock.module("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "r", eventId: "e" }),
  router: { push },
}));

// O react-dom só pede isto para montar um componente que não desenha nada.
const globals = globalThis as Record<string, unknown>;
const hadWindow = "window" in globals;
globals.window ??= { HTMLIFrameElement: class {} };
globals.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { useMatchScreen } = await import("./use-match-screen");
const { pendingKeepersKey } = await import("./pending-keepers");

afterAll(() => {
  if (!hadWindow) delete globals.window;
  delete globals.IS_REACT_ACT_ENVIRONMENT;
});

const flush = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  });

async function open() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seen = createRef<ReturnType<typeof useMatchScreen>>();
  function Probe() {
    const screen = useMatchScreen();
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
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(Probe))
    )
  );
  await flush();
  return {
    client,
    get ready() {
      return seen.current!.ready!;
    },
    close: () => act(async () => root.unmount()),
  };
}

test("goleiro único: o lado vazio escolhe, e o Iniciar manda a escolha", async () => {
  goalkeepers = 1;
  const view = await open();
  expect(view.ready.home.keeperLabel).toBe(
    "Goleiro do Time 1: Muralha. Trocar goleiro"
  );
  expect(view.ready.away.keeperText).toBe("Escolher goleiro");
  expect(view.ready.away.keeperLabel).toBe("Escolher goleiro do Time 2");
  view.ready.away.onSwapKeeper!();
  expect(push).toHaveBeenLastCalledWith(
    "/racha/r/event/e/match-goalkeeper?teamId=t2"
  );

  await act(async () => {
    view.client.setQueryData(pendingKeepersKey("r", "e"), { t2: "k" });
  });
  await flush();
  expect(view.ready.away.keeperText).toBe("Goleiro · Muralha");
  expect(view.ready.home.keeperText).toBe("Escolher goleiro");

  await act(async () => view.ready.onStart());
  await flush();
  expect(startEventMatch).toHaveBeenLastCalledWith("e", null, "k");
  await view.close();
});

test("sem goleiro no Evento, nenhum lado oferece escolha", async () => {
  goalkeepers = 0;
  const view = await open();
  for (const team of [view.ready.home, view.ready.away]) {
    expect(team.keeperText).toBeNull();
    expect(team.onSwapKeeper).toBeNull();
  }
  await view.close();
});
