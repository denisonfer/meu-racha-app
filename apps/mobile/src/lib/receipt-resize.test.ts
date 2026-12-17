import { describe, expect, test } from "bun:test";
import { receiptResizeTarget } from "./receipt-resize";

describe("receiptResizeTarget", () => {
  test("print longo: o lado maior (altura) vai a 1600", () => {
    expect(receiptResizeTarget(1170, 4000)).toEqual({
      width: 468,
      height: 1600,
    });
  });

  test("print pequeno: não amplia", () => {
    expect(receiptResizeTarget(800, 1200)).toBeNull();
  });

  test("print largo: o lado maior (largura) vai a 1600", () => {
    expect(receiptResizeTarget(2000, 1000)).toEqual({
      width: 1600,
      height: 800,
    });
  });

  test("exatamente 1600 no lado maior não reduz", () => {
    expect(receiptResizeTarget(900, 1600)).toBeNull();
  });
});
