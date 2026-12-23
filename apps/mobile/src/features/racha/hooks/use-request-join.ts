import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import type { TPositionValues } from "../utils/position-schema";
import { myJoinRequestsKey } from "./use-my-join-requests";

export function useRequestJoin() {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (args: { rachaId: string; position: TPositionValues }) =>
      rachaApi.requestJoin(args.rachaId, args.position),
    // o convite não é aguardado: senão a tela 5 piscaria "Aguardando aprovação" antes de sair
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["invite"] });
      return queryClient.invalidateQueries({ queryKey: myJoinRequestsKey });
    },
  });

  return {
    requestJoin: (rachaId: string, position: TPositionValues) =>
      mutation.mutateAsync({ rachaId, position }),
    errorCode: mutation.error?.message ?? null,
  };
}
