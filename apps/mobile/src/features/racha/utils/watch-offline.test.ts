import { expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { watchOffline } from "./watch-offline";

const KEY = ["list"];
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(KEY, "antes");
  const changes: boolean[] = [];
  const stop = watchOffline(client, KEY, (value) => changes.push(value));
  const read = async (result: () => Promise<string>) => {
    await client
      .fetchQuery({ queryKey: KEY, queryFn: result, staleTime: 0 })
      .catch(() => {});
    await tick();
  };
  const act = async (code: string) => {
    await client
      .getMutationCache()
      .build(client, { mutationFn: () => Promise.reject(new Error(code)) })
      .execute(undefined)
      .catch(() => {});
    await tick();
  };
  return { client, changes, stop, read, act };
}

test("15: leitura que falha por rede bloqueia e a próxima com sucesso libera", async () => {
  const { changes, read } = setup();
  await read(() => Promise.reject(new Error("network_error")));
  expect(changes).toEqual([true]);
  await read(() => Promise.resolve("depois"));
  expect(changes).toEqual([true, false]);
});

test("15: ação que falha por rede bloqueia; reverter o toque não libera, ler libera", async () => {
  const { client, changes, read, act } = setup();
  await act("network_error");
  expect(changes).toEqual([true]);
  // a reversão otimista grava no cache sem ter falado com o banco
  client.setQueryData(KEY, "revertido");
  await tick();
  expect(changes).toEqual([true]);
  await read(() => Promise.resolve("depois"));
  expect(changes).toEqual([true, false]);
});

test("recusa do banco não é falta de rede", async () => {
  const { changes, read, act } = setup();
  await act("not_conductor");
  await read(() => Promise.reject(new Error("not_member")));
  expect(changes).toEqual([]);
});

test("depois de parar, não avisa mais", async () => {
  const { changes, stop, act } = setup();
  stop();
  await act("network_error");
  expect(changes).toEqual([]);
});
