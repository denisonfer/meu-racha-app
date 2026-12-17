import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { TPickedImage } from "@/lib/image-picker";
import { rachaApi } from "../racha-api";
import { paymentKey } from "./use-payment";
import { eventAttendanceKey } from "./use-event-attendance";

/**
 * Upload e start_receipt são duas mutations: a tela guarda o `objectPath` do
 * upload e, no "Tentar de novo", repete só o start sem subir o print outra vez.
 */
export function useStartReceipt(rachaId: string, eventId: string) {
  const queryClient = useQueryClient();

  const upload = useMutation({
    mutationFn: (input: { profileId: string; image: TPickedImage }) =>
      rachaApi.uploadReceipt(input.profileId, input.image),
  });

  const start = useMutation({
    mutationFn: (objectPath: string) =>
      rachaApi.startReceipt(eventId, objectPath),
    // erro do banco (teto, envio em aberto) muda o get_payment: refaz mesmo na falha
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: paymentKey(rachaId, eventId),
      });
      return queryClient.invalidateQueries({
        queryKey: eventAttendanceKey(rachaId, eventId),
      });
    },
  });

  return {
    /** Devolve o `object_path` do print subido. */
    uploadReceipt: (profileId: string, image: TPickedImage) =>
      upload.mutateAsync({ profileId, image }),
    /** Devolve o id do comprovante. */
    startReceipt: start.mutateAsync,
    isStarting: upload.isPending || start.isPending,
  };
}
