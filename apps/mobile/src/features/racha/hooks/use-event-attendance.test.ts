import { beforeEach, describe, expect, mock, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { TAttendanceList, TAttendancePerson } from "../racha-types";

// o cliente real lê o .env e o react-native; aqui nada vai à rede
mock.module("@/lib/supabase", () => ({ supabase: {} }));
// só traz o react-native, que o bun não carrega
mock.module("@/features/auth", () => ({ useSession: () => ({}) }));

type TDeferred = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (e: Error) => void;
};
const deferred = (): TDeferred => {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const api = {
  setAttendanceAttended: mock((..._a: unknown[]) => Promise.resolve()),
  setAttendancePaid: mock((..._a: unknown[]) => Promise.resolve()),
  setAttendanceForMember: mock((..._a: unknown[]) => Promise.resolve()),
  addGuest: mock((..._a: unknown[]) => Promise.resolve()),
  addEventMatchCard: mock((..._a: unknown[]) => Promise.resolve()),
  swapEventMatchGoalkeeper: mock((..._a: unknown[]) => Promise.resolve()),
  previewFinishEventMatch: mock((..._a: unknown[]) => Promise.resolve({})),
};
mock.module("../racha-api", () => ({ rachaApi: api }));

const { useAttendanceAdmin, eventAttendanceKey } =
  await import("./use-event-attendance");
const { useEventMatchActions } = await import("./use-event-match-actions");

const R = "r1";
const E = "e1";
const listKey = eventAttendanceKey(R, E);

const person = (id: string, over: Partial<TAttendancePerson> = {}) =>
  ({
    kind: "member",
    profileId: id,
    guestId: null,
    didAttend: false,
    isPaidEffective: false,
    ...over,
  }) as TAttendancePerson;

const makeList = (): TAttendanceList =>
  ({
    eventStatus: "open",
    payerTarget: 10,
    presentPayerCount: 0,
    myCreditBalance: 0,
    sortConfirmed: false,
    people: [person("A"), person("B")],
  }) as TAttendanceList;

const A = { kind: "member", profileId: "A" } as const;
const B = { kind: "member", profileId: "B" } as const;

// O projeto não tem renderer de hook; o mutateAsync funciona com o hook
// renderizado no servidor (sem efeitos), então capturamos o retorno assim.
function renderHook<T>(qc: QueryClient, hook: () => T): T {
  let out!: T;
  const Probe = () => {
    out = hook();
    return null;
  };
  renderToString(
    createElement(QueryClientProvider, { client: qc }, createElement(Probe))
  );
  return out;
}

const person_ = (qc: QueryClient, id: string) =>
  qc
    .getQueryData<TAttendanceList>(listKey)!
    .people.find((p) => p.profileId === id)!;

function setup() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  qc.setQueryData(listKey, makeList());
  return qc;
}

// troca o invalidate por um spy cuja recarga nunca termina: se o mutateAsync a esperasse, o teste travaria
function spyInvalidate(qc: QueryClient) {
  const calls: unknown[][] = [];
  qc.invalidateQueries = ((f: { queryKey: unknown[] }) => {
    calls.push(f.queryKey);
    return new Promise<void>(() => {}); // recarga pendente para sempre
  }) as typeof qc.invalidateQueries;
  return () => calls.filter((k) => k.join() === listKey.join()).length;
}

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.setAttendanceAttended.mockImplementation(() => Promise.resolve());
  api.setAttendancePaid.mockImplementation(() => Promise.resolve());
  api.setAttendanceForMember.mockImplementation(() => Promise.resolve());
  api.addGuest.mockImplementation(() => Promise.resolve());
  api.addEventMatchCard.mockImplementation(() => Promise.resolve());
  api.swapEventMatchGoalkeeper.mockImplementation(() => Promise.resolve());
  api.previewFinishEventMatch.mockImplementation(() => Promise.resolve({}));
});

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("veio e pagou otimistas", () => {
  for (const [name, call, field, apiFn] of [
    ["veio", "setAttendanceAttended", "didAttend", "setAttendanceAttended"],
    ["pagou", "setAttendancePaid", "isPaidEffective", "setAttendancePaid"],
  ] as const) {
    const vars = (target: typeof A | typeof B) =>
      call === "setAttendanceAttended"
        ? { target, didAttend: true }
        : { target, paid: true };

    test(`${name}: muda o cache antes do mutationFn resolver e o mutateAsync não espera a recarga`, async () => {
      const qc = setup();
      const listInvalidations = spyInvalidate(qc);
      const d = deferred();
      api[apiFn].mockImplementation(() => d.promise);
      const hook = renderHook(qc, () => useAttendanceAdmin(R, E));

      const p = hook[call](vars(A) as never);
      await tick();
      expect(person_(qc, "A")[field]).toBe(true); // otimista, servidor ainda não respondeu
      expect(listInvalidations()).toBe(0);

      d.resolve();
      await p; // resolve mesmo com a recarga pendente para sempre
      expect(listInvalidations()).toBe(1);
      expect(person_(qc, "A")[field]).toBe(true);
    });

    test(`${name}: erro em A com B marcado no meio: A volta, B fica`, async () => {
      const qc = setup();
      spyInvalidate(qc);
      const dA = deferred();
      api[apiFn].mockImplementation((_e: unknown, t: unknown) =>
        (t as typeof A).profileId === "A" ? dA.promise : Promise.resolve()
      );
      const hook = renderHook(qc, () => useAttendanceAdmin(R, E));

      const pA = hook[call](vars(A) as never);
      await tick();
      await hook[call](vars(B) as never);
      expect(person_(qc, "A")[field]).toBe(true);
      expect(person_(qc, "B")[field]).toBe(true);

      dA.reject(new Error("boom"));
      await expect(pA).rejects.toThrow("boom");
      expect(person_(qc, "A")[field]).toBe(false);
      expect(person_(qc, "B")[field]).toBe(true);
    });
  }

  test("dois checks em andamento: o primeiro a terminar não recarrega a lista; o último recarrega", async () => {
    const qc = setup();
    const listInvalidations = spyInvalidate(qc);
    const dA = deferred();
    const dB = deferred();
    api.setAttendanceAttended.mockImplementation((_e: unknown, t: unknown) =>
      (t as typeof A).profileId === "A" ? dA.promise : dB.promise
    );
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));

    const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
    const pB = hook.setAttendanceAttended({ target: B, didAttend: true });
    await tick();

    dA.resolve();
    await pA;
    expect(listInvalidations()).toBe(0);

    dB.resolve();
    await pB;
    expect(listInvalidations()).toBe(1);
  });
});

describe("setForMember e addGuest no meio de um check em andamento", () => {
  for (const [name, run] of [
    [
      "setForMember",
      (h: ReturnType<typeof useAttendanceAdmin>) =>
        h.setAttendanceForMember({ profileId: "B", status: "confirmed" }),
    ],
    [
      "addGuest",
      (h: ReturnType<typeof useAttendanceAdmin>) =>
        h.addGuest({ name: "G" } as never),
    ],
  ] as const) {
    test(`${name}: não recarrega a lista, o check de A não pisca; o último check recarrega`, async () => {
      const qc = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      });
      // o servidor ainda não gravou o check de A (mutationFn pendente)
      let serverList = makeList();
      qc.setQueryData(listKey, makeList());
      const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
      // observador ativo: sem ele a invalidação não recarrega
      const { QueryObserver } = await import("@tanstack/react-query");
      const obs = new QueryObserver(qc, {
        queryKey: listKey,
        queryFn: async () => serverList,
        staleTime: Infinity,
      });
      const unsub = obs.subscribe(() => {});

      const dA = deferred();
      api.setAttendanceAttended.mockImplementation(() => dA.promise);

      const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
      await tick();
      expect(person_(qc, "A").didAttend).toBe(true);

      await run(hook);
      await tick();
      await tick();
      expect(person_(qc, "A").didAttend).toBe(true);

      serverList = {
        ...makeList(),
        people: [person("A", { didAttend: true }), person("B")],
      };
      dA.resolve();
      await pA;
      await tick();
      await tick();
      // depois do último check, a recarga final traz o servidor
      expect(person_(qc, "A").didAttend).toBe(true);
      unsub();
    });
  }

  test("sem check em andamento, setForMember recarrega a lista", async () => {
    const qc = setup();
    const listInvalidations = spyInvalidate(qc);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    await hook.setAttendanceForMember({ profileId: "B", status: "confirmed" });
    expect(listInvalidations()).toBe(1);
  });
});

describe("refreshList com check em andamento", () => {
  const observe = async (
    qc: QueryClient,
    queryFn: () => Promise<TAttendanceList>
  ) => {
    const { QueryObserver } = await import("@tanstack/react-query");
    return new QueryObserver(qc, {
      queryKey: listKey,
      queryFn,
      staleTime: Infinity,
    }).subscribe(() => {});
  };

  test("traz B de seção e mantém o veio pendente de A", async () => {
    const qc = setup();
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const unsub = await observe(qc, async () => ({
      ...makeList(),
      people: [person("A"), person("B", { status: "confirmed" })],
    }));
    const dA = deferred();
    api.setAttendanceAttended.mockImplementation(() => dA.promise);

    const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
    await tick();
    await hook.refreshList();

    expect(person_(qc, "A").didAttend).toBe(true);
    expect(person_(qc, "B").status).toBe("confirmed");
    dA.resolve();
    await pA;
    unsub();
  });

  test("a ação de status só solta depois da lista nova", async () => {
    const qc = setup();
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const dList = deferred();
    const unsub = await observe(qc, async () => {
      await dList.promise;
      return {
        ...makeList(),
        people: [person("A"), person("B", { status: "confirmed" })],
      };
    });
    const dA = deferred();
    api.setAttendanceAttended.mockImplementation(() => dA.promise);
    const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
    await tick();

    let released = false;
    const status = (async () => {
      await hook.setAttendanceForMember({
        profileId: "B",
        status: "confirmed",
      });
      await hook.refreshList();
      released = true;
    })();
    await tick();
    await tick();
    expect(released).toBe(false);

    dList.resolve();
    await status;
    expect(person_(qc, "B").status).toBe("confirmed");
    expect(person_(qc, "A").didAttend).toBe(true);
    dA.resolve();
    await pA;
    unsub();
  });

  test("um check durante a recarga cancela o fetch; o refreshList repete até a lista nova", async () => {
    const qc = setup();
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const dList = deferred();
    const fresh = {
      ...makeList(),
      people: [person("A"), person("B", { status: "confirmed" })],
    };
    // na vida real a tela já tem a lista; sem ela o onMutate não grava o otimista
    qc.setQueryData(listKey, makeList());
    // o refetch devolve com atraso real: o setQueryData do onMutate do check
    // carimba dataUpdatedAt antes de o laço do refreshList ler o estado
    const refetch = qc.refetchQueries.bind(qc);
    qc.refetchQueries = async (...args) => {
      await refetch(...args);
      await new Promise((r) => setTimeout(r, 5));
    };
    let calls = 0;
    const unsub = await observe(qc, async () => {
      calls += 1;
      if (calls === 1) {
        await dList.promise;
        return makeList();
      }
      return fresh;
    });
    const dA = deferred();
    api.setAttendanceAttended.mockImplementation(() => dA.promise);

    const refresh = hook.refreshList();
    await tick();
    // tempo real: o setQueryData do onMutate precisa carimbar dataUpdatedAt depois do início
    await new Promise((r) => setTimeout(r, 5));
    const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
    await tick();
    dList.resolve();
    await refresh;

    expect(calls).toBe(2);
    expect(person_(qc, "B").status).toBe("confirmed");
    expect(person_(qc, "A").didAttend).toBe(true);
    dA.resolve();
    await pA;
    unsub();
  });

  test("com a recarga falhando o refreshList resolve sem laço", async () => {
    const qc = setup();
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    let calls = 0;
    const unsub = await observe(qc, async () => {
      calls += 1;
      throw new Error("sem rede");
    });

    await hook.refreshList();

    expect(calls).toBe(1);
    unsub();
  });
});

describe("confirmar a própria Presença no meio de um check", () => {
  test("não recarrega a lista enquanto o check salva; sem check, recarrega", async () => {
    const { useConfirmAttendance } = await import("./use-confirm-attendance");
    api.confirmAttendance = mock(() => Promise.resolve());
    const qc = setup();
    const listInvalidations = spyInvalidate(qc);
    const admin = renderHook(qc, () => useAttendanceAdmin(R, E));
    const mine = renderHook(qc, () => useConfirmAttendance());
    const dA = deferred();
    api.setAttendanceAttended.mockImplementation(() => dA.promise);

    const pA = admin.setAttendanceAttended({ target: A, didAttend: true });
    await tick();
    await mine.confirmAttendance(R, E);
    expect(listInvalidations()).toBe(0);
    expect(person_(qc, "A").didAttend).toBe(true);

    dA.resolve();
    await pA;
    await mine.confirmAttendance(R, E);
    expect(listInvalidations()).toBe(2); // o último check e a confirmação sem check
  });
});

describe("ações da Partida", () => {
  test("addCard e swapGoalkeeper resolvem o mutateAsync com a recarga pendente", async () => {
    const qc = setup();
    spyInvalidate(qc);
    const hook = renderHook(qc, () => useEventMatchActions(R, E));
    await hook.addEventMatchCard({
      matchId: "m",
      profileId: "A",
      guestId: null,
      color: "yellow",
    } as never);
    await hook.swapEventMatchGoalkeeper({
      matchId: "m",
      teamId: "t",
      goalkeeperId: "g",
    } as never);
    expect(api.addEventMatchCard).toHaveBeenCalledTimes(1);
    expect(api.swapEventMatchGoalkeeper).toHaveBeenCalledTimes(1);
  });

  test("previewFinish não invalida nada", async () => {
    const qc = setup();
    const calls: unknown[] = [];
    qc.invalidateQueries = ((f: unknown) => {
      calls.push(f);
      return Promise.resolve();
    }) as typeof qc.invalidateQueries;
    const hook = renderHook(qc, () => useEventMatchActions(R, E));
    await hook.previewFinishEventMatch({ matchId: "m" } as never);
    expect(api.previewFinishEventMatch).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });
});
