import { expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

// O hook lê os dados do cache. Só as dependências nativas ficam fora do teste.
mock.module("@/lib/supabase", () => ({ supabase: {} }));
mock.module("@/features/auth", () => ({ useSession: () => ({}) }));
mock.module("@/features/plan", () => ({
  purchaseAvailable: () => true,
  PRO_IOS_UNAVAILABLE: "",
}));
mock.module("@/ui/components", () => ({ useToast: () => () => {} }));
mock.module("expo-router", () => ({
  useLocalSearchParams: () => ({ id: "r", eventId: "e" }),
  router: {},
}));

const { useAttendanceScreen } = await import("./use-attendance-screen");
const { rachaKey } = await import("../../hooks/use-racha");
const { openEventsKey } = await import("../../hooks/use-open-events");
const { eventAttendanceKey } = await import("../../hooks/use-event-attendance");

type TFixture = {
  id: string;
  name: string;
  layer?: "CENTER_BACK" | null;
  /** null é o veio ainda sem a hora do banco. */
  arrivedAt?: string | null;
  isGoalkeeper?: boolean;
};

const at = (time: string) => `2026-12-18T${time}:00+00:00`;

function renderAttendance(outfieldPerTeam: number, fixtures: TFixture[]) {
  const client = new QueryClient();
  client.setQueryData(rachaKey("r"), { role: "OWNER" });
  client.setQueryData(openEventsKey("r"), [
    {
      id: "e",
      status: "upcoming",
      startsOn: "2026-12-18",
      startsAt: "19:00:00",
      outfieldPerTeam,
    },
  ]);
  client.setQueryData(eventAttendanceKey("r", "e"), {
    eventStatus: "upcoming",
    people: fixtures.map((fixture) => ({
      kind: "member",
      role: "PLAYER",
      status: "confirmed",
      profileId: fixture.id,
      name: fixture.name,
      playsAs: fixture.isGoalkeeper ? "GOALKEEPER" : "OUTFIELD",
      primaryPosition: fixture.isGoalkeeper ? null : "DEFENDER",
      secondaryPosition: null,
      primaryLayer: fixture.layer === undefined ? "CENTER_BACK" : fixture.layer,
      didAttend: fixture.arrivedAt !== undefined,
      arrivedAt: fixture.arrivedAt ?? null,
    })),
  });
  let screen!: ReturnType<typeof useAttendanceScreen>;
  function Probe() {
    screen = useAttendanceScreen({ isOffline: false });
    return null;
  }
  renderToString(
    createElement(QueryClientProvider, { client }, createElement(Probe))
  );
  const lines = screen.listItems.flatMap((item) =>
    item.type === "groupTitle"
      ? [item.text]
      : item.type === "row"
        ? [item.row.view.accessibilityLabel]
        : []
  );
  return { screen, lines };
}

const squad: TFixture[] = [
  { id: "a", name: "Ana" },
  { id: "b", name: "Bia", arrivedAt: at("22:05") },
  { id: "c", name: "Caio", arrivedAt: at("22:04") },
  { id: "g", name: "Gil", isGoalkeeper: true },
  { id: "z", name: "Zeca", isGoalkeeper: true, arrivedAt: at("22:00") },
];

test("cada grupo lista quem chegou na ordem e depois os demais por nome", () => {
  const { lines } = renderAttendance(7, squad);
  expect(lines).toEqual([
    "Goleiros · 2",
    "Zeca",
    "Gil",
    "Defensores · 3",
    "Caio",
    "Bia",
    "Ana",
  ]);
});

test("marcar e desmarcar veio reposiciona só dentro do grupo", () => {
  const marked = renderAttendance(
    7,
    squad.map((p) => (p.id === "a" ? { ...p, arrivedAt: at("21:00") } : p))
  ).lines;
  expect(marked).toEqual([
    "Goleiros · 2",
    "Zeca",
    "Gil",
    "Defensores · 3",
    "Ana",
    "Caio",
    "Bia",
  ]);
  const unmarked = renderAttendance(
    7,
    squad.map((p) => (p.id === "c" ? { ...p, arrivedAt: undefined } : p))
  ).lines;
  expect(unmarked).toEqual([
    "Goleiros · 2",
    "Zeca",
    "Gil",
    "Defensores · 3",
    "Bia",
    "Ana",
    "Caio",
  ]);
});

test("veio sem hora fica depois de quem chegou, e a hora do banco não a move", () => {
  const withAnaAt = (arrivedAt: string | null) =>
    renderAttendance(
      7,
      squad.map((p) => (p.id === "a" ? { ...p, arrivedAt } : p))
    ).lines;
  const expected = [
    "Goleiros · 2",
    "Zeca",
    "Gil",
    "Defensores · 3",
    "Caio",
    "Bia",
    "Ana",
  ];
  const withAbsent = (arrivedAt: string | null) =>
    renderAttendance(7, [
      { id: "a", name: "Ana" },
      { id: "c", name: "Caio", arrivedAt: at("22:04") },
      { id: "d", name: "Duda", arrivedAt },
    ]).lines;

  expect(withAnaAt(null)).toEqual(expected);
  expect(withAnaAt(at("22:10"))).toEqual(expected);
  expect(withAbsent(null)).toEqual(["Defensores · 3", "Caio", "Duda", "Ana"]);
  expect(withAbsent(at("22:10"))).toEqual(withAbsent(null));
});

test("8 na linha: Posição pendente é grupo, inclusive sozinho", () => {
  const ana = { id: "a", name: "Ana", layer: null, arrivedAt: at("22:05") };
  const { screen, lines } = renderAttendance(8, [ana]);
  expect(lines).toEqual(["Posição pendente · 1", "Ana"]);
  // sem precisar abrir outra tela
  const row = screen.listItems.find((item) => item.type === "row");
  expect(row?.type === "row" && row.row.view.actions?.[0]).toEqual({
    label: "Completar",
    accessibilityLabel: "Completar a posição de Ana",
  });
  expect(screen.pendingNotice?.title).toBe("1 jogador sem subdivisão.");
});

test("7 na linha: uma pessoa só dispensa título e aviso", () => {
  const { screen, lines } = renderAttendance(7, [
    { id: "a", name: "Ana", layer: null },
  ]);
  expect(lines).toEqual(["Ana"]);
  expect(screen.pendingNotice).toBeNull();
});

test("3: quem trava o Sorteio vai para o topo dos Confirmados", () => {
  const { lines } = renderAttendance(8, [
    ...squad,
    { id: "p", name: "Pedro", layer: null },
  ]);
  expect(lines.slice(0, 3)).toEqual([
    "Posição pendente · 1",
    "Pedro",
    "Goleiros · 2",
  ]);
});
