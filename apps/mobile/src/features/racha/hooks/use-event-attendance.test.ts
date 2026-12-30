import { beforeEach, describe, expect, mock, test } from "bun:test";
import { sortConfirmedByArrival } from "@meu-racha/domain";
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { TAttendanceList, TAttendancePerson } from "../racha-types";
import { eventSortProposalKey } from "./event-sort-proposal-key";

// o cliente real lê o .env e o react-native; aqui nada vai à rede
mock.module("@/lib/supabase", () => ({ supabase: {} }));
// só traz o react-native, que o bun não carrega
mock.module("@/features/auth", () => ({ useSession: () => ({}) }));

// o mock vale para a suíte inteira: leva os mesmos exports do use-match-screen.test
mock.module("react-native", () => ({
  Vibration: { vibrate: () => {} },
  AppState: { addEventListener: () => ({ remove: () => {} }) },
}));
const { queryClient } = await import("@/lib/query-client");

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
  listEventAttendance: mock(async (): Promise<TAttendanceList> => makeList()),
  setAttendanceAttended: mock((..._a: unknown[]) => Promise.resolve()),
  setAttendancePaid: mock((..._a: unknown[]) => Promise.resolve()),
  setAttendanceForMember: mock((..._a: unknown[]) => Promise.resolve()),
  addGuest: mock((..._a: unknown[]) => Promise.resolve()),
  addEventMatchCard: mock((..._a: unknown[]) => Promise.resolve()),
  swapEventMatchGoalkeeper: mock((..._a: unknown[]) => Promise.resolve()),
  previewFinishEventMatch: mock((..._a: unknown[]) => Promise.resolve({})),
};
mock.module("../racha-api", () => ({ rachaApi: api }));

const { useAttendanceAdmin, useEventAttendance, eventAttendanceKey } =
  await import("./use-event-attendance");
const { useEventMatchActions } = await import("./use-event-match-actions");

const R = "r1";
const E = "e1";
const listKey = eventAttendanceKey(R, E);

const person = (id: string, over: Partial<TAttendancePerson> = {}) =>
  ({
    kind: "member",
    name: id,
    profileId: id,
    guestId: null,
    didAttend: false,
    arrivedAt: null,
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
  return (key: readonly unknown[] = listKey) =>
    calls.filter((k) => k.join() === key.join()).length;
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

  test("duas marcações de veio resolvidas juntas trazem uma vez as horas, a ordem e a contagem do banco", async () => {
    const qc = setup();
    const earlier = person("C", {
      didAttend: true,
      arrivedAt: "2026-12-18T21:00:00+00:00",
    });
    qc.setQueryData(listKey, {
      ...makeList(),
      people: [person("A"), person("B"), earlier],
    });
    const timeA = "2026-12-18T22:04:00.123456+00:00";
    const timeB = "2026-12-18T22:04:00.123455+00:00";
    const read = mock(async () => ({
      ...makeList(),
      presentPayerCount: 3,
      people: [
        person("A", { didAttend: true, arrivedAt: timeA }),
        person("B", { didAttend: true, arrivedAt: timeB }),
        earlier,
      ],
    }));
    const unsub = new QueryObserver(qc, {
      queryKey: listKey,
      queryFn: read,
      staleTime: Infinity,
    }).subscribe(() => {});
    const dA = deferred();
    const dB = deferred();
    api.setAttendanceAttended
      .mockImplementationOnce(() => dA.promise)
      .mockImplementationOnce(() => dB.promise);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
    await tick();
    const pB = hook.setAttendanceAttended({ target: B, didAttend: true });
    await tick();
    expect(api.setAttendanceAttended).toHaveBeenCalledTimes(2);
    expect(person_(qc, "A").arrivedAt).toBeNull();
    expect(person_(qc, "B").arrivedAt).toBeNull();
    expect(read).not.toHaveBeenCalled();

    dA.resolve();
    dB.resolve();
    await Promise.all([pA, pB]);
    await tick();
    unsub();

    expect(read).toHaveBeenCalledTimes(1);
    expect(qc.getMutationCache().hasListeners()).toBe(false);
    const list = qc.getQueryData<TAttendanceList>(listKey)!;
    expect(list.presentPayerCount).toBe(3);
    const ordered = sortConfirmedByArrival(
      list.people.map((p) => ({ ...p, id: p.profileId! }))
    );
    expect(ordered.map((p) => [p.id, p.arrivedAt])).toEqual([
      ["C", earlier.arrivedAt],
      ["B", timeB],
      ["A", timeA],
    ]);
  });

  test("falhas simultâneas de veio e pagou revertem as duas linhas e recarregam uma vez", async () => {
    const qc = setup();
    const listInvalidations = spyInvalidate(qc);
    const dA = deferred();
    const dB = deferred();
    api.setAttendanceAttended.mockImplementation(() => dA.promise);
    api.setAttendancePaid.mockImplementation(() => dB.promise);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const pA = hook.setAttendanceAttended({ target: A, didAttend: true });
    const pB = hook.setAttendancePaid({ target: B, paid: true });
    await tick();
    expect(person_(qc, "A").didAttend).toBe(true);
    expect(person_(qc, "B").isPaidEffective).toBe(true);

    dA.reject(new Error("veio"));
    dB.reject(new Error("pagou"));
    const results = await Promise.allSettled([pA, pB]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(person_(qc, "A").didAttend).toBe(false);
    expect(person_(qc, "B").isPaidEffective).toBe(false);
    expect(listInvalidations()).toBe(1);
    expect(qc.getMutationCache().hasListeners()).toBe(false);
  });

  test("ao voltar, lê o Evento que terminou fora da tela mesmo com outro Evento salvando", async () => {
    const qc = setup();
    const arrivedAt = "2026-12-18T22:04:00.123456+00:00";
    const read = mock(async () => ({
      ...makeList(),
      people: [person("A", { didAttend: true, arrivedAt }), person("B")],
    }));
    const observe = () =>
      new QueryObserver(qc, {
        queryKey: listKey,
        queryFn: read,
        staleTime: Infinity,
      }).subscribe(() => {});
    const leave = observe();
    const dA = deferred();
    const dB = deferred();
    const other = deferred();
    api.setAttendanceAttended
      .mockImplementationOnce(() => dA.promise)
      .mockImplementationOnce(() => other.promise);
    api.setAttendancePaid.mockImplementation(() => dB.promise);
    const first = renderHook(qc, () => useAttendanceAdmin(R, E));
    const pA = first.setAttendanceAttended({ target: A, didAttend: true });
    await tick();
    leave();
    const second = renderHook(qc, () => useAttendanceAdmin(R, E));
    const pB = second.setAttendancePaid({ target: B, paid: true });
    const neighbor = renderHook(qc, () => useAttendanceAdmin(R, "e2"));
    const pOther = neighbor.setAttendanceAttended({
      target: A,
      didAttend: true,
    });
    await tick();

    dA.resolve();
    await pA;
    expect(qc.getQueryState(listKey)?.isInvalidated).toBe(false);
    dB.reject(new Error("pagou"));
    await expect(pB).rejects.toThrow("pagou");
    expect(person_(qc, "B").isPaidEffective).toBe(false);
    expect(qc.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(read).not.toHaveBeenCalled();

    const unsubscribe = observe();
    await tick();
    expect(read).toHaveBeenCalledTimes(1);
    expect(person_(qc, "A").arrivedAt).toBe(arrivedAt);
    other.resolve();
    await pOther;
    expect(read).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(qc.getMutationCache().hasListeners()).toBe(false);
  });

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
      expect(person_(qc, "A").arrivedAt).toBe(null);

      await run(hook);
      await tick();
      await tick();
      expect(person_(qc, "A").didAttend).toBe(true);

      const arrivedAt = "2026-12-18T22:04:00.123456+00:00";
      serverList = {
        ...makeList(),
        people: [person("A", { didAttend: true, arrivedAt }), person("B")],
      };
      dA.resolve();
      await pA;
      await tick();
      await tick();
      // depois do último check, a recarga final traz o servidor
      expect(person_(qc, "A").didAttend).toBe(true);
      expect(person_(qc, "A").arrivedAt).toBe(arrivedAt);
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

describe("recarga da lista com check em andamento", () => {
  const observe = async (
    qc: QueryClient,
    queryFn: () => Promise<TAttendanceList>
  ) => {
    return new QueryObserver(qc, {
      queryKey: listKey,
      queryFn,
      staleTime: Infinity,
    }).subscribe(() => {});
  };

  // A renderização no servidor registra a queryFn, mas não monta o observador.
  const observeAttendance = (qc: QueryClient) => {
    renderHook(qc, () => useEventAttendance(R, E));
    const query = qc
      .getQueryCache()
      .find<TAttendanceList>({ queryKey: listKey })!;
    return new QueryObserver(qc, {
      queryKey: listKey,
      queryFn: query.options.queryFn,
    }).subscribe(() => {});
  };

  const ana = person("A", {
    name: "Ana",
    didAttend: true,
    arrivedAt: "2026-12-18T19:01:00-03:00",
  });
  const bia = person("B", {
    name: "Bia",
    didAttend: true,
    arrivedAt: "2026-12-18T19:04:00-03:00",
  });

  const absent = { ...ana, didAttend: false, arrivedAt: null };
  const returned = { ...ana, arrivedAt: "2026-12-18T19:06:00.123456-03:00" };
  const paid = { ...ana, isPaidEffective: true };
  for (const [action, response, expected] of [
    ["desmarcar", ana, absent],
    ["remarcar", absent, { ...absent, didAttend: true }],
    ["remarcar", returned, returned],
    ["pagar", ana, paid],
    ["falhar ao desmarcar", paid, paid],
    ["falhar ao desmarcar no mesmo ciclo da leitura", paid, paid],
  ] as const) {
    test(`refreshList e a ação de ${action} com chegada de Ana na resposta ${response.arrivedAt ?? "nula"}`, async () => {
      const qc = setup();
      const carol = person("C", { status: "confirmed" });
      qc.setQueryData(listKey, { ...makeList(), people: [ana, bia, carol] });
      const cancelled = person("C", { status: "cancelled" });
      const reading = deferred();
      const finalAna = action === "remarcar" ? returned : expected;
      const read = mock(async () => ({
        ...makeList(),
        people: [finalAna, { ...bia, isPaidEffective: true }, cancelled],
      })).mockImplementationOnce(async () => {
        await reading.promise;
        return { ...makeList(), people: [response, bia, cancelled] };
      });
      const unsub = await observe(qc, read);
      const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
      const payment = deferred();
      const check = deferred();
      api.setAttendancePaid.mockImplementationOnce(() => payment.promise);
      const paying = hook.setAttendancePaid({ target: B, paid: true });
      await tick();
      if (action === "remarcar") {
        await hook.setAttendanceAttended({ target: A, didAttend: false });
      }
      const save =
        action === "pagar" ? api.setAttendancePaid : api.setAttendanceAttended;
      save.mockImplementationOnce(() => check.promise);
      const saving =
        action === "pagar"
          ? hook.setAttendancePaid({ target: A, paid: true })
          : hook.setAttendanceAttended({
              target: A,
              didAttend: action === "remarcar",
            });
      // A leitura começa em outro milissegundo, sem cancelar o toque de Ana.
      await new Promise((resolve) => setTimeout(resolve, 5));
      await hook.setAttendanceForMember({
        profileId: "C",
        status: "cancelled",
      });
      const refresh = hook.refreshList();
      expect(read).toHaveBeenCalledTimes(1);
      if (action === "falhar ao desmarcar no mesmo ciclo da leitura") {
        const error = new Error("veio");
        const outcome = saving.catch((reason: unknown) => reason);
        reading.resolve();
        check.reject(error);
        expect(await outcome).toBe(error);
      } else {
        if (action === "falhar ao desmarcar") {
          check.reject(new Error("veio"));
          await expect(saving).rejects.toThrow("veio");
        } else {
          check.resolve();
          await saving;
        }
        reading.resolve();
      }
      await refresh;

      expect(person_(qc, "C")).toEqual(cancelled);
      expect(person_(qc, "B").isPaidEffective).toBe(true);
      expect(person_(qc, "A")).toEqual(expected);
      expect(read).toHaveBeenCalledTimes(1);
      payment.resolve();
      await paying;
      await tick();
      expect(read).toHaveBeenCalledTimes(2);
      expect(person_(qc, "A")).toEqual(finalAna);
      unsub();
    });
  }

  test("a segunda tentativa ainda pode trazer dados anteriores à gravação local", async () => {
    const qc = new QueryClient({
      defaultOptions: queryClient.getDefaultOptions(),
    });
    qc.setQueryData(listKey, { ...makeList(), people: [ana, bia] });
    const started = deferred();
    const reading = deferred();
    const read = api.listEventAttendance
      .mockRejectedValueOnce(new Error("network_error"))
      .mockImplementationOnce(async () => {
        started.resolve();
        await reading.promise;
        return { ...makeList(), people: [ana, bia] };
      })
      .mockResolvedValue({
        ...makeList(),
        people: [absent, { ...bia, isPaidEffective: true }],
      });
    const unsub = observeAttendance(qc);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const payment = deferred();
    const removal = deferred();
    api.setAttendancePaid.mockImplementationOnce(() => payment.promise);
    api.setAttendanceAttended.mockImplementationOnce(() => removal.promise);
    const paying = hook.setAttendancePaid({ target: B, paid: true });
    const removing = hook.setAttendanceAttended({
      target: A,
      didAttend: false,
    });
    await tick();
    const refresh = hook.refreshList();
    await started.promise;
    removal.resolve();
    await removing;
    reading.resolve();
    await refresh;
    expect(person_(qc, "A")).toEqual(absent);
    expect(person_(qc, "B").isPaidEffective).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    payment.resolve();
    await paying;
    await tick();
    unsub();
    expect(read).toHaveBeenCalledTimes(3);
    expect(person_(qc, "A")).toEqual(absent);
    expect(qc.getQueryCache().hasListeners()).toBe(false);
  });

  for (const target of [A, { kind: "guest", guestId: "A" }] as const) {
    for (const timing of [
      "antes da leitura",
      "no mesmo ciclo da leitura",
      "depois da leitura",
      "com hora já lida ao desmarcar",
    ]) {
      test(`desmarque de Veio recupera a chegada recém-salva após falha ${timing} (${target.kind})`, async () => {
        const qc = setup();
        const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
        const initial =
          target.kind === "guest"
            ? { ...absent, ...target, profileId: null, status: null }
            : { ...absent, status: "confirmed" as const };
        const carol = person("C", { status: "confirmed" });
        qc.setQueryData(listKey, {
          ...makeList(),
          presentPayerCount: 1,
          people: [initial, bia, carol],
        });
        const saved = {
          ...initial,
          didAttend: true,
          arrivedAt: returned.arrivedAt,
          isPaidEffective: true,
        };
        const cancelled = { ...carol, status: "cancelled" as const };
        const paidBia = { ...bia, isPaidEffective: true };
        const reading = deferred();
        const payment = deferred();
        const removal = deferred();
        const snapshot = (second: TAttendancePerson) => ({
          ...makeList(),
          presentPayerCount: 2,
          people: [saved, second, cancelled],
        });
        const read = mock(async () => snapshot(paidBia)).mockImplementationOnce(
          async () => {
            await reading.promise;
            return snapshot(bia);
          }
        );
        const unsub = await observe(qc, read);
        api.setAttendancePaid.mockImplementationOnce(() => payment.promise);
        const paying = hook.setAttendancePaid({ target: B, paid: true });
        await hook.setAttendanceAttended({ target, didAttend: true });
        const list = () => qc.getQueryData<TAttendanceList>(listKey)!;
        expect(list().people[0]).toEqual({ ...initial, didAttend: true });

        const reload = async () => {
          await hook.setAttendanceForMember({
            profileId: "C",
            status: "cancelled",
          });
          await hook.refreshList();
        };
        const alreadyRead = timing === "com hora já lida ao desmarcar";
        if (alreadyRead) {
          reading.resolve();
          await reload();
          expect(list().people[0]).toEqual(saved);
        }
        api.setAttendanceAttended.mockImplementationOnce(() => removal.promise);
        const removing = hook.setAttendanceAttended({
          target,
          didAttend: false,
        });
        await tick();
        const refresh = alreadyRead ? Promise.resolve() : reload();
        await tick();
        expect(read).toHaveBeenCalledTimes(1);
        if (timing === "depois da leitura") {
          reading.resolve();
          await refresh;
        }
        expect(list().people[0]).toMatchObject({
          didAttend: false,
          arrivedAt: null,
        });
        if (timing === "no mesmo ciclo da leitura") reading.resolve();
        removal.reject(new Error("veio"));
        await expect(removing).rejects.toThrow("veio");
        if (timing === "antes da leitura") reading.resolve();
        await refresh;

        expect(qc.isMutating()).toBe(1);
        expect(read).toHaveBeenCalledTimes(1);
        expect(list()).toEqual(snapshot(paidBia));
        const ordered = sortConfirmedByArrival(
          list()
            .people.filter((p) => p.status !== "cancelled")
            .map((p) => ({ ...p, id: p.profileId ?? p.guestId! }))
        );
        expect(ordered.map((p) => p.name)).toEqual(["Bia", "Ana"]);
        payment.resolve();
        await paying;
        await tick();
        unsub();
        expect(qc.getQueryCache().hasListeners()).toBe(false);
        expect(read).toHaveBeenCalledTimes(2);
        expect(list()).toEqual(snapshot(paidBia));
      });
    }

    for (const field of ["Veio", "Pagou"] as const) {
      for (const failure of ["leitura", "marcação"] as const) {
        test(`falha de rede na ${failure} preserva ${field} de outro Admin (${target.kind})`, async () => {
          const defaultOptions = queryClient.getDefaultOptions();
          const qc = new QueryClient({ defaultOptions });
          const other = new QueryClient({ defaultOptions });
          const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
          const admin = renderHook(other, () => useAttendanceAdmin(R, E));
          const retry = failure === "leitura";
          const initiallyPresent = field === "Pagou" || retry;
          const initial = initiallyPresent ? ana : absent;
          let serverAna =
            target.kind === "guest"
              ? { ...initial, ...target, profileId: null, status: null }
              : { ...initial, status: "confirmed" as const };
          let serverBia = bia;
          let carol = person("C", { status: "confirmed" });
          const snapshot = () => ({
            ...makeList(),
            people: [serverAna, serverBia, carol],
          });
          qc.setQueryData(listKey, snapshot());
          const first = deferred();
          const second = deferred();
          const read = api.listEventAttendance
            .mockImplementation(async () => snapshot())
            .mockImplementationOnce(async () => {
              await first.promise;
              return snapshot();
            })
            .mockImplementationOnce(async () => {
              await second.promise;
              return snapshot();
            });
          const unsub = observeAttendance(qc);
          const payment = deferred();
          api.setAttendancePaid.mockImplementationOnce(async () => {
            await payment.promise;
            serverBia = { ...bia, isPaidEffective: true };
          });
          const paying = hook.setAttendancePaid({ target: B, paid: true });
          await tick();
          const check = deferred();
          const save =
            field === "Veio"
              ? api.setAttendanceAttended
              : api.setAttendancePaid;
          save.mockImplementationOnce(async () => {
            await check.promise;
            serverAna =
              field === "Veio"
                ? { ...serverAna, didAttend: false, arrivedAt: null }
                : { ...serverAna, isPaidEffective: true };
          });
          const saving =
            field === "Veio"
              ? hook.setAttendanceAttended({ target, didAttend: !retry })
              : hook.setAttendancePaid({ target, paid: true });
          await tick();
          await hook.setAttendanceForMember({
            profileId: "C",
            status: "cancelled",
          });
          carol = { ...carol, status: "cancelled" };
          const refresh = hook.refreshList();
          expect(read).toHaveBeenCalledTimes(1);
          if (retry) {
            first.reject(new Error("network_error"));
            await tick();
            expect(qc.getQueryState(listKey)?.fetchFailureCount).toBe(1);
            check.resolve();
            await saving;
          }

          other.setQueryData(listKey, snapshot());
          save.mockImplementationOnce(async () => {
            serverAna =
              field === "Veio"
                ? {
                    ...serverAna,
                    didAttend: true,
                    arrivedAt: returned.arrivedAt,
                  }
                : { ...serverAna, isPaidEffective: !retry };
          });
          if (field === "Veio") {
            await admin.setAttendanceAttended({ target, didAttend: true });
          } else {
            await admin.setAttendancePaid({ target, paid: !retry });
          }
          expect(read).toHaveBeenCalledTimes(1);
          if (retry) second.resolve();
          else first.resolve();
          await refresh;
          const expected = {
            ...snapshot(),
            people: [serverAna, { ...bia, isPaidEffective: true }, carol],
          };
          expect(qc.getQueryData(listKey)).toEqual(expected);
          if (!retry) {
            check.reject(new Error("network_error"));
            await expect(saving).rejects.toThrow("network_error");
            expect(qc.getQueryData(listKey)).toEqual(expected);
            second.resolve();
          }
          const attempts = retry ? 2 : 1;
          expect(read).toHaveBeenCalledTimes(attempts);
          expect(qc.isFetching()).toBe(0);
          expect(qc.isMutating()).toBe(1);
          payment.resolve();
          await paying;
          await tick();
          unsub();
          expect(qc.getQueryData(listKey)).toEqual(snapshot());
          expect(read).toHaveBeenCalledTimes(attempts + 1);
          expect(qc.isFetching()).toBe(0);
          expect(qc.isMutating()).toBe(0);
          expect(qc.getQueryCache().hasListeners()).toBe(false);
        });
      }
    }

    for (const [field, replacement] of [
      ["Veio", "final"],
      ["Pagou", "final"],
      ["Veio", "de seção"],
      ["Pagou", "de seção"],
    ] as const) {
      test(`a recarga ${replacement} preserva a correção de ${field} por outro Admin (${target.kind})`, async () => {
        const qc = setup();
        const other = setup();
        const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
        const admin = renderHook(other, () => useAttendanceAdmin(R, E));
        const initial =
          target.kind === "guest"
            ? { ...ana, ...target, profileId: null, status: null }
            : ana;
        const corrected =
          field === "Veio"
            ? { ...initial, arrivedAt: returned.arrivedAt }
            : initial;
        let serverAna = initial;
        let serverBia = bia;
        let carol = person("C", { status: "confirmed" });
        const snapshot = () => ({
          ...makeList(),
          people: [serverAna, serverBia, carol],
        });
        qc.setQueryData(listKey, snapshot());
        const reading = deferred();
        const read = mock(async () => snapshot()).mockImplementationOnce(
          async () => {
            const old = snapshot();
            await reading.promise;
            return old;
          }
        );
        const unsub = await observe(qc, read);
        const payment = deferred();
        api.setAttendancePaid.mockImplementationOnce(async () => {
          await payment.promise;
          serverBia = { ...bia, isPaidEffective: true };
        });
        const paying = hook.setAttendancePaid({ target: B, paid: true });
        await tick();
        const check = deferred();
        const save =
          field === "Veio" ? api.setAttendanceAttended : api.setAttendancePaid;
        save.mockImplementationOnce(async () => {
          await check.promise;
          serverAna =
            field === "Veio"
              ? { ...initial, didAttend: false, arrivedAt: null }
              : { ...initial, isPaidEffective: true };
        });
        const saving =
          field === "Veio"
            ? hook.setAttendanceAttended({ target, didAttend: false })
            : hook.setAttendancePaid({ target, paid: true });
        await tick();
        await hook.setAttendanceForMember({
          profileId: "C",
          status: "cancelled",
        });
        carol = { ...carol, status: "cancelled" };
        const refresh = hook.refreshList();
        expect(read).toHaveBeenCalledTimes(1);
        check.resolve();
        await saving;

        other.setQueryData(listKey, snapshot());
        save.mockImplementationOnce(async () => {
          serverAna = corrected;
        });
        if (field === "Veio") {
          await admin.setAttendanceAttended({ target, didAttend: true });
        } else {
          await admin.setAttendancePaid({ target, paid: false });
        }
        if (replacement === "de seção") {
          await hook.refreshList();
          await refresh;
          expect(read).toHaveBeenCalledTimes(2);
          expect(qc.getQueryData(listKey)).toEqual({
            ...snapshot(),
            people: [corrected, { ...bia, isPaidEffective: true }, carol],
          });
        }
        payment.resolve();
        await paying;
        await refresh;
        const expectedReads = replacement === "final" ? 2 : 3;
        expect(read).toHaveBeenCalledTimes(expectedReads);
        expect(qc.getQueryData(listKey)).toEqual(snapshot());
        reading.resolve();
        await tick();
        unsub();
        expect(qc.isMutating()).toBe(0);
        expect(qc.getQueryCache().hasListeners()).toBe(false);
        expect(qc.isFetching()).toBe(0);
        expect(read).toHaveBeenCalledTimes(expectedReads);
        expect(qc.getQueryData(listKey)).toEqual(snapshot());
      });
    }
  }

  test("refreshList aceita a leitura após sucesso anterior e ignora toque em outro Evento", async () => {
    const qc = setup();
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    await hook.setAttendanceAttended({ target: A, didAttend: true });
    const reading = deferred();
    const read = mock(async () => {
      await reading.promise;
      return makeList();
    });
    // A lista já foi conciliada antes de iniciar a nova leitura.
    qc.setQueryData(listKey, { ...makeList(), people: [ana, bia] });
    const unsub = await observe(qc, read);
    const refresh = hook.refreshList();
    const neighbor = renderHook(qc, () => useAttendanceAdmin(R, "e2"));
    await neighbor.setAttendancePaid({ target: A, paid: true });
    reading.resolve();
    await refresh;
    expect(read).toHaveBeenCalledTimes(1);
    expect(person_(qc, "A")).toEqual(person("A"));
    unsub();
  });

  test("remarcar Veio enquanto Pagou de outra pessoa salva só mostra a nova hora após a leitura final", async () => {
    const qc = setup();
    qc.setQueryData(listKey, { ...makeList(), people: [ana, bia] });
    const newArrival = "2026-12-18T19:06:00.123456-03:00";
    const read = mock(async () => ({
      ...makeList(),
      people: [
        { ...ana, arrivedAt: newArrival },
        { ...bia, isPaidEffective: true },
      ],
    }));
    const unsub = await observe(qc, read);
    const payment = deferred();
    api.setAttendancePaid.mockImplementation(() => payment.promise);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const paying = hook.setAttendancePaid({ target: B, paid: true });
    await tick();
    await hook.setAttendanceAttended({ target: A, didAttend: false });
    await hook.setAttendanceAttended({ target: A, didAttend: true });

    expect(read).not.toHaveBeenCalled();
    expect(person_(qc, "A")).toMatchObject({
      didAttend: true,
      arrivedAt: null,
    });
    expect(person_(qc, "B")).toMatchObject({
      isPaidEffective: true,
      arrivedAt: bia.arrivedAt,
    });

    payment.resolve();
    await paying;
    await tick();
    unsub();
    expect(read).toHaveBeenCalledTimes(1);
    const list = qc.getQueryData<TAttendanceList>(listKey)!;
    const ordered = sortConfirmedByArrival(
      list.people.map((p) => ({ ...p, id: p.profileId! }))
    );
    expect(ordered.map((p) => [p.name, p.arrivedAt])).toEqual([
      ["Bia", bia.arrivedAt],
      ["Ana", newArrival],
    ]);
  });

  test("erro ao desmarcar restaura a última chegada lida no próprio Evento", async () => {
    const qc = setup();
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const snapshot = (first: TAttendancePerson) => ({
      ...makeList(),
      people: [first, bia],
    });
    qc.setQueryData(listKey, snapshot(ana));
    const unsub = await observe(
      qc,
      mock(async () => snapshot(returned)).mockImplementationOnce(async () =>
        snapshot(ana)
      )
    );
    const removal = deferred();
    api.setAttendanceAttended.mockImplementationOnce(() => removal.promise);
    const removing = hook.setAttendanceAttended({
      target: A,
      didAttend: false,
    });
    await tick();
    await hook.refreshList();
    await hook.refreshList();
    await qc.fetchQuery({
      queryKey: eventAttendanceKey(R, "e2"),
      queryFn: async () => snapshot(ana),
    });
    expect(person_(qc, "A").arrivedAt).toBeNull();
    unsub();
    removal.reject(new Error("veio"));
    await expect(removing).rejects.toThrow("veio");
    expect(person_(qc, "A")).toEqual(returned);
  });

  test("erro ao desmarcar após refreshList restaura só Veio e hora, preservando os pagamentos", async () => {
    const qc = setup();
    qc.setQueryData(listKey, { ...makeList(), people: [ana, bia] });
    const unsub = await observe(qc, async () => ({
      ...makeList(),
      presentPayerCount: 2,
      people: [{ ...ana, isPaidEffective: true }, bia],
    }));
    const payment = deferred();
    const removal = deferred();
    api.setAttendancePaid.mockImplementation(() => payment.promise);
    api.setAttendanceAttended.mockImplementation(() => removal.promise);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const paying = hook.setAttendancePaid({ target: B, paid: true });
    const removing = hook.setAttendanceAttended({
      target: A,
      didAttend: false,
    });
    await tick();
    await hook.refreshList();
    expect(person_(qc, "A")).toMatchObject({
      didAttend: false,
      arrivedAt: null,
    });

    removal.reject(new Error("veio"));
    await expect(removing).rejects.toThrow("veio");
    expect(person_(qc, "A")).toEqual({ ...ana, isPaidEffective: true });
    expect(person_(qc, "B")).toEqual({ ...bia, isPaidEffective: true });
    expect(qc.getQueryData<TAttendanceList>(listKey)?.presentPayerCount).toBe(
      2
    );
    unsub();
    payment.resolve();
    await paying;
  });

  test("refreshList preserva as horas lidas ao reaplicar Veio e ao reverter Pagou", async () => {
    const qc = setup();
    const unsub = await observe(qc, async () => ({
      ...makeList(),
      people: [ana, bia],
    }));
    const payment = deferred();
    const arrival = deferred();
    api.setAttendancePaid.mockImplementation(() => payment.promise);
    api.setAttendanceAttended.mockImplementation(() => arrival.promise);
    const hook = renderHook(qc, () => useAttendanceAdmin(R, E));
    const paying = hook.setAttendancePaid({ target: B, paid: true });
    const attending = hook.setAttendanceAttended({
      target: A,
      didAttend: true,
    });
    await tick();
    await hook.refreshList();
    expect(person_(qc, "A")).toEqual(ana);
    expect(person_(qc, "B").isPaidEffective).toBe(true);

    payment.reject(new Error("pagou"));
    await expect(paying).rejects.toThrow("pagou");
    expect(person_(qc, "B")).toEqual(bia);
    unsub();
    arrival.resolve();
    await attending;
  });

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
    // o rascunho do Sorteio é relido mesmo com o check salvando
    expect(listInvalidations(eventSortProposalKey(R, E))).toBe(1);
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
