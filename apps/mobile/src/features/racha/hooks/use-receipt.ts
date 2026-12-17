import { useQuery } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";

// sob o prefixo do Racha: o useDecideReceipt já invalida por ele
export const receiptKey = (rachaId: string, receiptId: string) =>
  ["racha", rachaId, "receipt", receiptId] as const;

export function useReceipt(rachaId: string, receiptId: string) {
  return useQuery({
    queryKey: receiptKey(rachaId, receiptId),
    queryFn: () => rachaApi.getReceipt(receiptId),
    enabled: Boolean(rachaId && receiptId),
  });
}

/** URL assinada de 1h; nula enquanto não há `objectPath` (imagem apagada, CPC5). */
export function useReceiptImageUrl(
  rachaId: string,
  receiptId: string,
  objectPath: string | null
) {
  return useQuery({
    queryKey: [...receiptKey(rachaId, receiptId), "image", objectPath],
    queryFn: () => rachaApi.getReceiptImageUrl(objectPath!),
    enabled: objectPath != null,
  });
}
