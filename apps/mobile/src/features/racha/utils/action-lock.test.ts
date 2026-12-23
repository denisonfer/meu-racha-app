import { expect, test } from "bun:test";
import { createActionLock } from "./action-lock";

test("o segundo toque não passa enquanto o primeiro não solta", () => {
  const lock = createActionLock();
  expect([lock.acquire(), lock.acquire()]).toEqual([true, false]);
  lock.release();
  expect(lock.acquire()).toBe(true);
});
