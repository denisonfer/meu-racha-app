import { useMutation, useQueryClient } from "@tanstack/react-query";
import { rachaApi } from "../racha-api";
import { TMemberUpdate } from "../racha-types";
import { myRachaEventsKey } from "./use-my-racha-events";
import { myProfileCardKey, rachaCardsKey } from "./use-racha-cards";
import { rachaKey } from "./use-racha";
import { rachaMembersKey } from "./use-racha-members";

export function useUpdateMember(rachaId: string) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (args: { profileId: string; update: TMemberUpdate }) =>
      rachaApi.updateMember(rachaId, args.profileId, args.update),
    // no admin_limit também: a lista traz o teto de Admins atualizado
    onSettled: () => {
      // rachaKey é prefixo de Presença, pagamento e Sorteio de todo Evento do Racha
      for (const queryKey of [
        rachaKey(rachaId),
        rachaCardsKey(rachaId),
        myProfileCardKey,
        myRachaEventsKey,
      ])
        void queryClient.invalidateQueries({ queryKey });
      return queryClient.invalidateQueries({
        queryKey: rachaMembersKey(rachaId),
      });
    },
  });

  return {
    updateMember: (profileId: string, update: TMemberUpdate) =>
      mutation.mutateAsync({ profileId, update }),
  };
}
