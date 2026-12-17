import { expect, test } from "bun:test";
import { sameSecret } from "./same-secret";

test("segredo igual confere", async () => {
  expect(await sameSecret("s3gredo-de-teste", "s3gredo-de-teste")).toBe(true);
});

test("segredo diferente não confere", async () => {
  expect(await sameSecret("s3gredo-de-teste", "s3gredo-de-tester")).toBe(false);
  expect(await sameSecret("s3gredo-de-teste", "S3gredo-de-teste")).toBe(false);
});

test("tamanhos diferentes não conferem", async () => {
  expect(await sameSecret("", "s3gredo-de-teste")).toBe(false);
  expect(await sameSecret("s3gredo-de-teste-bem-mais-longo", "s3gredo")).toBe(
    false
  );
});
