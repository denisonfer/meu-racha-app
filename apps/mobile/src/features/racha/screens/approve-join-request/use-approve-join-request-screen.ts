import {
  formatAge,
  isBelowMinAge,
  type TPositionDetail,
} from "@meu-racha/domain";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useState } from "react";
import { useBottomSheetClose, useToast } from "@/ui/components";
import { useApproveJoinRequest } from "../../hooks/use-approve-join-request";
import { useHasRachaAccess } from "../../hooks/use-has-racha-access";
import { useRacha } from "../../hooks/use-racha";
import { useRachaJoinRequests } from "../../hooks/use-racha-join-requests";
import {
  joinPositionText,
  missingDetailSlots,
} from "../../utils/position-detail-view";
import type { TPositionSlot } from "../../utils/racha-labels";
import {
  APPROVE_NOW_OUTFIELD,
  JOIN_REQUEST_ACTION_FAILED,
  JOIN_REQUEST_ALREADY_RESOLVED,
  JOIN_REQUEST_APPROVED,
  POSITION_DETAIL_MISMATCH,
  POSITION_DETAIL_REQUIRED,
  REQUESTS_NOT_ALLOWED,
} from "../../utils/racha-messages";

export function useApproveJoinRequestScreen() {
  const { id, requestId } = useLocalSearchParams<{
    id: string;
    requestId: string;
  }>();
  const navigation = useNavigation();
  const { data: requests, isError: isListError } = useRachaJoinRequests(id);
  const { data: racha } = useRacha(id);
  const { approve } = useApproveJoinRequest(id);
  const hasRachaAccess = useHasRachaAccess(id);
  const showToast = useToast();

  const [stars, setStars] = useState<number | null>(null);
  const [isSuperStar, setIsSuperStar] = useState(false);
  const [details, setDetails] = useState<
    Record<TPositionSlot, TPositionDetail | null>
  >({ primary: null, secondary: null });
  const [isApproving, setIsApproving] = useState(false);
  // a folha fica por cima do toast da raiz: o erro aparece dentro dela
  const [failureMessage, setFailureMessage] = useState<string | null>(null);

  // a lista recarrega antes da mutation terminar e o pedido some com a folha aberta
  const found = requests?.find((item) => item.id === requestId);
  const [request, setRequest] = useState(found);
  if (found && found !== request) setRequest(found);

  const close = useBottomSheetClose();

  const isGone = requests !== undefined && !found && !isApproving;
  useEffect(() => {
    if (!isGone) return;
    router.back();
    showToast(JOIN_REQUEST_ALREADY_RESOLVED);
  }, [isGone, showToast]);

  const isUnreachable = !request && isListError;
  useEffect(() => {
    if (!isUnreachable) return;
    if (navigation.isFocused()) router.back();
    showToast(JOIN_REQUEST_ACTION_FAILED, "danger");
  }, [isUnreachable, navigation, showToast]);

  const isGoalkeeper = request?.playsAs === "GOALKEEPER";
  // sem o Racha carregado o app não sabe se falta subdivisão
  const missingSlots =
    request && racha
      ? missingDetailSlots(request, racha.rules.outfieldPerTeam)
      : [];
  const isDetailMissing = missingSlots.some(
    (slot) => details[slot.slot] === null
  );
  const canApprove = !isDetailMissing && (isGoalkeeper || stars !== null);
  const minAge = racha?.minAge ?? null;

  const confirm = async () => {
    if (!request || !canApprove) return;
    setFailureMessage(null);
    setIsApproving(true);
    try {
      await approve({
        requestId: request.id,
        stars: isGoalkeeper ? null : stars,
        isSuperStar: isGoalkeeper ? false : isSuperStar,
        details,
      });
      // isApproving fica true: o pedido já sumiu e dispararia o "já resolvido"
      close();
      showToast(JOIN_REQUEST_APPROVED(request.displayName), "success");
    } catch (error) {
      const code = (error as Error).message;
      if (code === "already_resolved") {
        close();
        showToast(JOIN_REQUEST_ALREADY_RESOLVED);
        return;
      }
      if (code === "not_allowed") {
        close();
        if (await hasRachaAccess()) showToast(REQUESTS_NOT_ALLOWED);
        return;
      }
      setIsApproving(false);
      // a lista já recarrega no onSettled do hook: a folha troca pro campo de Estrelas
      setFailureMessage(
        code === "stars_required"
          ? APPROVE_NOW_OUTFIELD
          : code === "position_detail_required"
            ? POSITION_DETAIL_REQUIRED
            : code === "position_detail_mismatch"
              ? POSITION_DETAIL_MISMATCH
              : JOIN_REQUEST_ACTION_FAILED
      );
    }
  };

  return {
    person: request && {
      name: request.displayName,
      photoUrl: request.photoUrl,
      title: `Aprovar ${request.displayName.split(" ")[0]}`,
      summary: `${formatAge(request.age, null)} · ${joinPositionText(request)}`,
      belowMinAgeText: isBelowMinAge(request.age, minAge)
        ? `Abaixo da idade mínima (${minAge})`
        : null,
    },
    isGoalkeeper,
    stars,
    setStars: (value: number) => {
      setFailureMessage(null);
      setStars(value);
    },
    isSuperStar,
    setIsSuperStar: (value: boolean) => {
      setFailureMessage(null);
      setIsSuperStar(value);
    },
    missingDetails:
      missingSlots.length > 0
        ? {
            slots: missingSlots,
            values: details,
            onChange: (slot: TPositionSlot, value: TPositionDetail) => {
              setFailureMessage(null);
              setDetails((current) => ({ ...current, [slot]: value }));
            },
          }
        : null,
    canApprove,
    disabledHint: isDetailMissing
      ? "Escolha a subdivisão primeiro"
      : "Escolha as Estrelas primeiro",
    failureMessage,
    isApproving,
    confirm: () => void confirm(),
  };
}
