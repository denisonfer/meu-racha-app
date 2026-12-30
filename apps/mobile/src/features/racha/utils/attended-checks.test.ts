import { expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { waitForAttendedChecks } from "./attended-checks";

const KEY = ["checks"];

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function start(client: QueryClient, kind: "attended" | "paid") {
  const save = deferred();
  const mutation = client.getMutationCache().build(client, {
    mutationKey: KEY,
    meta: { check: kind },
    mutationFn: () => save.promise,
  });
  void mutation.execute(undefined).catch(() => {});
  return save;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Guarda o fim da espera sem travar o teste nela. */
function watch(promise: Promise<void>) {
  const state = { result: "waiting" as string };
  promise.then(
    () => (state.result = "done"),
    (error: Error) => (state.result = error.message)
  );
  return state;
}

test("4: espera os veios em andamento, inclusive o que começa durante a espera", async () => {
  const client = new QueryClient();
  const first = start(client, "attended");
  const state = watch(waitForAttendedChecks(client, KEY));
  await tick();
  expect(state.result).toBe("waiting");
  const second = start(client, "attended");
  first.resolve();
  await tick();
  expect(state.result).toBe("waiting");
  second.resolve();
  await tick();
  expect(state.result).toBe("done");
});

test("4: se um veio falhar, a espera falha com o erro dele", async () => {
  const client = new QueryClient();
  const save = start(client, "attended");
  start(client, "attended");
  const state = watch(waitForAttendedChecks(client, KEY));
  save.reject(new Error("network_error"));
  await tick();
  expect(state.result).toBe("network_error");
});

test("pagou em andamento e veio que já falhou não seguram o Sorteio", async () => {
  const client = new QueryClient();
  start(client, "paid");
  start(client, "attended").reject(new Error("network_error"));
  await tick();
  const state = watch(waitForAttendedChecks(client, KEY));
  await tick();
  expect(state.result).toBe("done");
});
