import { describe, expect, test } from "bun:test";
import {
  isPurchaseAvailable,
  playSubscriptionsUrl,
  trialDays,
} from "./purchase-availability";

describe("isPurchaseAvailable", () => {
  test("Android com chave: disponível", () => {
    expect(
      isPurchaseAvailable({ os: "android", revenuecatKey: "test_key" })
    ).toBe(true);
  });

  test("Android sem chave: indisponível", () => {
    expect(
      isPurchaseAvailable({ os: "android", revenuecatKey: undefined })
    ).toBe(false);
  });

  test("iOS com chave: indisponível", () => {
    expect(isPurchaseAvailable({ os: "ios", revenuecatKey: "test_key" })).toBe(
      false
    );
  });
});

describe("playSubscriptionsUrl", () => {
  test("sem produto, termina no pacote", () => {
    expect(playSubscriptionsUrl(null).endsWith("package=app.meuracha")).toBe(
      true
    );
  });

  test("com produto, acrescenta o sku sem o plano-base", () => {
    expect(playSubscriptionsUrl("pro:mensal").endsWith("&sku=pro")).toBe(true);
  });
});

describe("trialDays", () => {
  test("converte dias e semanas", () => {
    expect(trialDays({ unit: "DAY", value: 3 })).toBe(3);
    expect(trialDays({ unit: "WEEK", value: 1 })).toBe(7);
  });

  test("unidade desconhecida: sem número", () => {
    expect(trialDays({ unit: "UNKNOWN", value: 1 })).toBeNull();
  });
});
