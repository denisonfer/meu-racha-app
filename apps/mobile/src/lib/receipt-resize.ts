// Lado maior e qualidade do print do comprovante: valores únicos até a validação do tamanho.
export const RECEIPT_MAX_SIDE = 1600;
export const RECEIPT_QUALITY = 0.8;

/** Tamanho final do print, ou null quando já cabe (nunca amplia). */
export function receiptResizeTarget(
  width: number,
  height: number
): { width: number; height: number } | null {
  const longest = Math.max(width, height);
  if (longest <= RECEIPT_MAX_SIDE) return null;
  const scale = RECEIPT_MAX_SIDE / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
