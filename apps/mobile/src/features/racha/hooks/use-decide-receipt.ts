import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type { TReceiptDecision } from "../racha-types";

/** A decisão mexe no pago de qualquer Evento do Racha: invalida pelo prefixo do Racha. */
export function useDecideReceipt(rachaId: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (input: { receiptId: string; decision: TReceiptDecision }) =>
      rachaApi.decideReceipt(input.receiptId, input.decision),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["racha", rachaId] }),
  });

  return { decideReceipt: mutation.mutateAsync };
}
