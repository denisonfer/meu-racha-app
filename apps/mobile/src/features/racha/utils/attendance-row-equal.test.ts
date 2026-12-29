import { describe, expect, test } from "bun:test";
import { sameRowProps } from "./attendance-row-equal";

const base = {
  name: "Ana",
  didAttend: false,
  paymentNote: null as string | null,
  isChecksBusy: false,
  onOpen: () => {},
};

describe("sameRowProps", () => {
  test("mesmos valores e ações remontadas são iguais", () => {
    const a = { ...base, actions: [{ label: "Cancelar" }] };
    const b = { ...base, actions: [{ label: "Cancelar" }] };
    expect(sameRowProps(a, b)).toBe(true);
  });

  test("um campo primitivo diferente muda a linha", () => {
    expect(sameRowProps(base, { ...base, didAttend: true })).toBe(false);
    expect(sameRowProps(base, { ...base, isChecksBusy: true })).toBe(false);
  });

  test("texto que surge ou some já muda a linha", () => {
    const noted = { ...base, paymentNote: "Crédito" };
    expect(sameRowProps(base, noted)).toBe(false);
    expect(sameRowProps(noted, base)).toBe(false);
  });

  test("callback novo muda a linha (precisa ser estável)", () => {
    expect(sameRowProps(base, { ...base, onOpen: () => {} })).toBe(false);
  });

  test("ações com rótulo ou tamanho diferente mudam a linha", () => {
    const a = { ...base, actions: [{ label: "Cancelar" }] };
    expect(
      sameRowProps(a, { ...base, actions: [{ label: "Confirmar" }] })
    ).toBe(false);
    expect(sameRowProps(a, { ...base, actions: undefined })).toBe(false);
    expect(
      sameRowProps(a, {
        ...base,
        actions: [{ label: "Cancelar" }, { label: "Confirmar" }],
      })
    ).toBe(false);
  });
});
