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

function renderAttendance(outfieldPerTeam: number) {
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
  const defender = {
    kind: "member",
    role: "PLAYER",
    status: "confirmed",
    playsAs: "OUTFIELD",
    primaryPosition: "DEFENDER",
    secondaryPosition: null,
    didAttend: true,
  };
  client.setQueryData(eventAttendanceKey("r", "e"), {
    eventStatus: "upcoming",
    people: [
      {
        ...defender,
        profileId: "a",
        name: "Ana",
        primaryLayer: null,
        arrivedAt: "2026-12-18T22:05:00+00:00",
      },
      {
        ...defender,
        profileId: "b",
        name: "Bia",
        primaryLayer: "CENTER_BACK",
        arrivedAt: "2026-12-18T22:04:00+00:00",
      },
    ],
  });
  let screen!: ReturnType<typeof useAttendanceScreen>;
  function Probe() {
    screen = useAttendanceScreen();
    return null;
  }
  renderToString(
    createElement(QueryClientProvider, { client }, createElement(Probe))
  );
  const rows = screen.listItems.flatMap((item) =>
    item.type === "row" ? [item.row.view] : []
  );
  return { screen, rows };
}

test("8 na linha: uma lista por chegada identifica só a defensora sem subdivisão", () => {
  const { screen, rows } = renderAttendance(8);
  expect(screen.listItems.map((item) => item.type)).toEqual([
    "colHead",
    "row",
    "row",
  ]);
  expect(screen.pendingNotice?.title).toBe("1 jogador sem subdivisão.");
  expect(
    rows.map((row) => [
      row.name,
      row.positionText,
      row.arrivalTime,
      row.pendingPositionLabel,
    ])
  ).toEqual([
    ["Bia", "DEF", "19:04", null],
    ["Ana", "DEF", "19:05", "Posição pendente"],
  ]);
  expect(rows.map((row) => row.accessibilityLabel)).toEqual([
    "Bia, chegou às 19:04",
    "Ana, chegou às 19:05, Posição pendente",
  ]);
});

test("7 na linha: a mesma lista dispensa a subdivisão e o aviso", () => {
  const { screen, rows } = renderAttendance(7);
  expect(screen.pendingNotice).toBeNull();
  expect(
    rows.map((row) => [row.accessibilityLabel, row.pendingPositionLabel])
  ).toEqual([
    ["Bia, chegou às 19:04", null],
    ["Ana, chegou às 19:05", null],
  ]);
});
