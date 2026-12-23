import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/features/auth";
import {
  pickReceipt,
  type TPickedImage,
  type TReceiptSource,
} from "@/lib/image-picker";
import { useOpenEvents } from "../../hooks/use-open-events";
import { usePayment } from "../../hooks/use-payment";
import { useRacha } from "../../hooks/use-racha";
import { useStartReceipt } from "../../hooks/use-start-receipt";
import {
  RECEIPT_FAILED_TEXT,
  receiptErrorMessage,
} from "../../utils/racha-messages";
import {
  RECEIPT_POLL_INTERVAL_MS,
  receiptPollState,
} from "../../utils/receipt-poll";

export type TReceiptSendPhase =
  | "picking"
  | "preview"
  | "failed"
  | "reading"
  | "approved"
  | "queued"
  | "slow"
  | "unreadable";

const failedText = (error: unknown) =>
  // código do banco tem texto próprio; o resto é a rede (CPA9)
  error instanceof Error &&
  (error.message.startsWith("receipt_") || error.message === "payment_exempt")
    ? receiptErrorMessage(error)
    : RECEIPT_FAILED_TEXT;

export function useReceiptSendScreen() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  const { session } = useSession();
  const { data: racha } = useRacha(id);
  const { data: events } = useOpenEvents(id);
  const { uploadReceipt, startReceipt, isStarting } = useStartReceipt(
    id,
    eventId
  );

  const [phase, setPhase] = useState<TReceiptSendPhase>("picking");
  const [isChoosing, setIsChoosing] = useState(true);
  const [isPicking, setIsPicking] = useState(false);
  const [pickError, setPickError] = useState("");
  const picking = useRef(false);
  const [image, setImage] = useState<TPickedImage | null>(null);
  // print já no bucket: o "Tentar de novo" repete só o start_receipt
  const [objectPath, setObjectPath] = useState<string | null>(null);
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorText, setErrorText] = useState("");
  const [amountDue, setAmountDue] = useState(0);

  const paymentQuery = usePayment(
    id,
    eventId,
    true,
    phase === "reading" ? RECEIPT_POLL_INTERVAL_MS : false
  );

  // o resultado fica congelado na tela; a consulta para junto
  const poll =
    phase === "reading" && receiptId
      ? receiptPollState({
          receiptId,
          payment: paymentQuery.data ?? null,
          error: paymentQuery.error,
          elapsedMs,
        })
      : null;
  if (poll && poll !== "waiting") setPhase(poll);

  useEffect(() => {
    if (phase !== "reading") return;
    const timer = setInterval(() => setElapsedMs(Date.now() - startedAt), 1000);
    return () => clearInterval(timer);
  }, [phase, startedAt]);

  const choose = async (source: TReceiptSource) => {
    if (picking.current) return;
    picking.current = true;
    setIsPicking(true);
    setPickError("");
    try {
      const picked = await pickReceipt(source);
      if (!picked) {
        if (!image) router.back();
        else setIsChoosing(false);
        return;
      }
      setImage(picked);
      setObjectPath(null);
      setReceiptId(null);
      setPhase("preview");
      setIsChoosing(false);
    } catch {
      setPickError("Não deu pra abrir a imagem. Escolha outra.");
    } finally {
      picking.current = false;
      setIsPicking(false);
    }
  };

  const send = async () => {
    const profileId = session?.userId;
    if (!image || !profileId) return;
    try {
      const path = objectPath ?? (await uploadReceipt(profileId, image));
      setObjectPath(path);
      const newId = await startReceipt(path);
      setAmountDue(paymentQuery.data?.amountDue ?? 0);
      setReceiptId(newId);
      setStartedAt(Date.now());
      setElapsedMs(0);
      setPhase("reading");
    } catch (error) {
      // caminho recusado (outra pasta, sumiu ou já usado): sobe o print de novo
      if (error instanceof Error && error.message === "receipt_bad_path")
        setObjectPath(null);
      setErrorText(failedText(error));
      setPhase("failed");
    }
  };

  const event = events?.find((item) => item.id === eventId);

  return {
    phase,
    imageUri: image?.uri ?? null,
    errorText,
    isSending: isStarting,
    amountText: `R$ ${amountDue}`,
    context:
      racha && event
        ? `${racha.name} · ${event.startsOn.slice(8, 10)}/${event.startsOn.slice(5, 7)}`
        : (racha?.name ?? ""),
    send: () => void send(),
    isChoosing,
    isPicking,
    pickError,
    choose: (source: TReceiptSource) => void choose(source),
    changeImage: () => {
      setPickError("");
      setIsChoosing(true);
    },
    cancelChangeImage: () => setIsChoosing(false),
    goBack: () => router.back(),
    backToAttendance: () =>
      router.dismissTo(`/racha/${id}/event/${eventId}/attendance`),
  };
}
