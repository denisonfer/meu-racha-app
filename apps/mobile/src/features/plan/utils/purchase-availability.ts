// A chave da RevenueCat é a trava: só os builds que a recebem vendem o Pro.
export function isPurchaseAvailable(args: {
  os: string;
  revenuecatKey?: string;
}): boolean {
  return args.os === "android" && Boolean(args.revenuecatKey);
}

export function playSubscriptionsUrl(productId: string | null): string {
  const url =
    "https://play.google.com/store/account/subscriptions?package=app.meuracha";
  // o sku do link é só o id da assinatura, sem o plano-base ("pro:mensal" → "pro")
  return productId ? `${url}&sku=${productId.split(":")[0]}` : url;
}

const DAYS_PER_UNIT: Record<string, number> = {
  DAY: 1,
  WEEK: 7,
  MONTH: 30,
  YEAR: 365,
};

// período da fase grátis da Play (PERIOD_UNIT do SDK) em dias
export function trialDays(period: {
  unit: string;
  value: number;
}): number | null {
  const days = DAYS_PER_UNIT[period.unit];
  return days ? days * period.value : null;
}
