import { afterAll, beforeEach, expect, mock, test } from "bun:test";
import { parseSortProposal } from "@meu-racha/domain";
import { PROPOSAL_READY } from "../../../../../../../packages/domain/src/sorteio/parse.fixtures";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";

const LAYERS = ["RIGHT_BACK", "CENTER_BACK", "ATTACKING_MID"] as const;
const ZONE = {
  RIGHT_BACK: "DEFENDER",
  CENTER_BACK: "DEFENDER",
  ATTACKING_MID: "MIDFIELDER",
};
// dois Times de 8: sobram laterais direitos e zagueiros; as linhas 2 e 3 pedem volante
const teams = [0, 1].map((team) => ({
  ...PROPOSAL_READY.teams[team],
  is_complete: true,
  player_count: 8,
  players: Array.from({ length: 8 }, (_, i) => {
    const layer = LAYERS[i % 3]!;
    return {
      kind: "member",
      profile_id: `t${team}p${i}`,
      guest_id: null,
      display_name: `Jogador ${team}${i}`,
      avatar_path: null,
      stars: 3,
      is_super_star: false,
      primary_position: ZONE[layer],
      primary_layer: layer,
      secondary_position: i === 0 ? "MIDFIELDER" : null,
      secondary_layer: i === 0 ? "DEFENSIVE_MID" : null,
      today_position: null,
      today_layer: null,
      entered_at: "2026-12-29T20:00:00+00:00",
    };
  }),
}));
let raw: Record<string, unknown>;
let params: Record<string, string>;
const dismissTo = mock();
const replace = mock();
const back = mock();
const close = mock();
const showToast = mock();
const applyEventTodayPositions = mock();
const clearEventTodayPosition = mock();
const prepareEventSort = mock();
const parsed = () => parseSortProposal(raw, () => null);

mock.module("../../racha-api", () => ({
  rachaApi: {
    getRacha: async () => ({ id: "r", rules: { outfieldPerTeam: 8 } }),
    listRachaCards: async () => new Map(),
    listOpenEvents: async () => [
      { id: "e", outfieldPerTeam: 8, conductorId: "me", conductorName: "Eu" },
    ],
    listEventAttendance: async () => ({ people: [] }),
    getEventSortProposal: async () => parsed(),
    applyEventTodayPositions,
    clearEventTodayPosition,
    prepareEventSort,
  },
}));
mock.module("@/ui/components", () => ({ useToast: () => showToast }));
mock.module("expo-router", () => ({
  useLocalSearchParams: () => params,
  router: { dismissTo, replace, back },
}));
// a folha é nativa: aqui só importa quando ela se fecha sozinha
let isMissing = false;
mock.module("../../hooks/use-sheet-navigation", () => ({
  useSheetNavigation: (value: boolean) => {
    isMissing = value;
    return { close, isFocused: () => true };
  },
}));

const globals = globalThis as Record<string, unknown>;
const hadWindow = "window" in globals;
globals.window ??= { HTMLIFrameElement: class {} };
globals.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import("react-dom/client");
const { useTodayWhoSheet } = await import("./use-today-who-sheet");
const { useTodayChooseSheet } = await import("./use-today-choose-sheet");
const { useRerunSortScreen } = await import("../sort/use-rerun-sort-screen");
const { sortFailureKey } = await import("../../hooks/event-sort-proposal-key");

afterAll(() => {
  if (!hadWindow) delete globals.window;
  delete globals.IS_REACT_ACT_ENVIRONMENT;
});
beforeEach(() => {
  raw = {
    ...PROPOSAL_READY,
    version: 7,
    consider_position: true,
    teams,
  };
  params = { id: "r", eventId: "e", version: "7" };
  isMissing = false;
  for (const fn of [
    dismissTo,
    replace,
    back,
    close,
    showToast,
    applyEventTodayPositions,
    clearEventTodayPosition,
    prepareEventSort,
  ])
    fn.mockReset();
  for (const fn of [
    applyEventTodayPositions,
    clearEventTodayPosition,
    prepareEventSort,
  ])
    fn.mockImplementation(async () => {
      raw = { ...raw, version: 8, swap_count: 0, has_complete_swap: false };
      return parsed();
    });
});

const flush = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
  });
async function open<T>(useHook: () => T) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seen: { current: T | null } = { current: null };
  function Probe() {
    const value = useHook();
    seen.current = value;
    return null;
  }
  const root = createRoot({
    nodeType: 1,
    nodeName: "DIV",
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    addEventListener: () => {},
    removeEventListener: () => {},
    ownerDocument: { nodeType: 9, addEventListener: () => {} },
  } as unknown as Element);
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client }, createElement(Probe))
    )
  );
  await flush();
  return {
    client,
    get sheet() {
      return seen.current!;
    },
    run: async (action: () => void) => {
      await act(async () => action());
      await flush();
    },
    close: async () => {
      await act(async () => root.unmount());
      client.clear();
    },
  };
}
const TIMES = "/racha/r/event/e/attendance?tab=times";
const FAILED =
  "Não deu para mudar a posição. Confira os Times e tente de novo.";
const failureOf = (view: { client: QueryClient }) =>
  view.client.getQueryData(sortFailureKey("r", "e"));

test("T4: escolher volta para Times com o nome trocado, sem sortear", async () => {
  params = { ...params, row: "2", picks: "{}" };
  const view = await open(useTodayWhoSheet);
  expect(isMissing).toBe(false);
  expect(view.sheet.title).toBe("Quem joga de volante hoje?");
  expect(view.sheet.people[0]?.detail).toBe(
    "Lateral Direito, secundária Volante"
  );
  const target = view.sheet.people.at(-1)!;
  await view.run(target.onPress);
  expect(dismissTo).toHaveBeenCalledWith(
    `${TIMES}&version=7&picks=${encodeURIComponent(JSON.stringify({ 2: target.key }))}`
  );
  expect(applyEventTodayPositions).not.toHaveBeenCalled();
  await view.close();
});

test("T12: abre na posição de agora, aplica uma vez e volta aos Times", async () => {
  params = { ...params, person: "t0p0" };
  const view = await open(useTodayChooseSheet);
  expect(view.sheet).toMatchObject({
    title: "Posição de Jogador 00 hoje",
    value: "RIGHT_BACK",
    isApplyDisabled: false,
  });
  await view.run(() => view.sheet.onChange("DEFENSIVE_MID"));
  const { apply } = view.sheet;
  await view.run(() => {
    apply();
    apply();
  });
  expect(applyEventTodayPositions).toHaveBeenCalledTimes(1);
  expect(applyEventTodayPositions).toHaveBeenCalledWith("e", 7, [
    { personId: "t0p0", position: "MIDFIELDER", detail: "DEFENSIVE_MID" },
  ]);
  expect(dismissTo).toHaveBeenCalledWith(TIMES);
  expect(isMissing).toBe(false);
  await view.close();
});

test("T12: a escolha já gravada não se aplica de novo", async () => {
  raw = {
    ...raw,
    today_choices: [
      {
        person_id: "t0p0",
        position: "DEFENDER",
        layer: "RIGHT_BACK",
        is_primary: true,
      },
    ],
  };
  params = { ...params, person: "t0p0" };
  const view = await open(useTodayChooseSheet);
  expect(view.sheet.isApplyDisabled).toBe(true);
  await view.run(() => view.sheet.onChange("ATTACKING_MID"));
  expect(view.sheet.isApplyDisabled).toBe(false);
  await view.close();
});

test("T13: havendo troca entre completos, aplicar passa pelo aviso", async () => {
  raw = { ...raw, has_complete_swap: true, swap_count: 1 };
  params = { ...params, person: "t0p0" };
  const view = await open(useTodayChooseSheet);
  await view.run(view.sheet.apply);
  expect(applyEventTodayPositions).not.toHaveBeenCalled();
  const choices = [
    { personId: "t0p0", position: "DEFENDER", detail: "RIGHT_BACK" },
  ];
  expect(replace).toHaveBeenCalledWith(
    `/racha/r/event/e/sort-rerun?action=apply&version=7&choices=${encodeURIComponent(JSON.stringify(choices))}`
  );
  await view.close();
});

test("outra versão ou outra pessoa fecha a folha", async () => {
  for (const over of [
    { version: "6", person: "t0p0" },
    { version: "7", person: "sumiu" },
  ]) {
    params = { id: "r", eventId: "e", ...over };
    const view = await open(useTodayChooseSheet);
    expect(isMissing).toBe(true);
    await view.close();
  }
});

test("T12b: na falha a folha fecha e a mensagem fica para o rodapé", async () => {
  applyEventTodayPositions.mockImplementation(async () => {
    throw new Error("network_error");
  });
  params = { ...params, person: "t0p0" };
  const view = await open(useTodayChooseSheet);
  await view.run(view.sheet.apply);
  expect(dismissTo).toHaveBeenCalledWith(TIMES);
  expect(failureOf(view)).toBe(FAILED);
  await view.close();
});

test("se a lista mudou, a folha fecha sem mensagem", async () => {
  applyEventTodayPositions.mockImplementation(async () => {
    throw new Error("roster_changed");
  });
  params = { ...params, person: "t0p0" };
  const view = await open(useTodayChooseSheet);
  await view.run(view.sheet.apply);
  expect(dismissTo).toHaveBeenCalledWith(TIMES);
  expect(failureOf(view) ?? null).toBeNull();
  await view.close();
});

test("aviso: aplica as escolhas ou desfaz, conforme a ação", async () => {
  raw = { ...raw, has_complete_swap: true, leftover_edited: true };
  const choices = [{ personId: "t0p0", position: "FORWARD", detail: null }];
  params = { ...params, action: "apply", choices: JSON.stringify(choices) };
  const apply = await open(useRerunSortScreen);
  expect(apply.sheet.message).toBe(
    "As trocas entre os Times completos serão desfeitas. Quem você passou para o Time incompleto continua nele."
  );
  await apply.run(apply.sheet.rerun);
  expect(applyEventTodayPositions).toHaveBeenCalledWith("e", 7, choices);
  expect(prepareEventSort).not.toHaveBeenCalled();
  expect(dismissTo).toHaveBeenCalledWith(TIMES);
  await apply.close();

  raw = { ...raw, version: 7, has_complete_swap: true };
  params = {
    id: "r",
    eventId: "e",
    version: "7",
    action: "clear",
    person: "t1p1",
  };
  const clear = await open(useRerunSortScreen);
  await clear.run(clear.sheet.rerun);
  expect(clearEventTodayPosition).toHaveBeenCalledWith("e", "t1p1");
  await clear.close();
});

test("34: sortear de novo com o incompleto alterado abre com 0 trocas", async () => {
  raw = { ...raw, swap_count: 0, leftover_edited: true };
  params = { ...params, action: "sort" };
  const view = await open(useRerunSortScreen);
  expect(view.sheet.message).toContain("inclusive com o Time incompleto");
  await view.run(view.sheet.rerun);
  expect(prepareEventSort).toHaveBeenCalledTimes(1);
  await view.close();
});

test("aviso de outra versão se fecha sem gravar", async () => {
  raw = { ...raw, has_complete_swap: true, swap_count: 1 };
  params = { ...params, action: "sort", version: "5" };
  const view = await open(useRerunSortScreen);
  expect(isMissing).toBe(true);
  expect(view.sheet.message).toBeNull();
  await view.close();
});
