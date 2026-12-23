import {
  asksPositionDetail,
  INVITE_CODE_LENGTH,
  normalizeInviteCode,
} from "@meu-racha/domain";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { useToast } from "@/ui/components";
import { useCancelJoinRequest } from "../../hooks/use-cancel-join-request";
import { useInvite } from "../../hooks/use-invite";
import { useRequestJoin } from "../../hooks/use-request-join";
import {
  emptyPosition,
  positionErrors,
  positionToSend,
  type TPositionValues,
} from "../../utils/position-schema";
import {
  CANCEL_JOIN_REQUEST_FAILED,
  JOIN_REQUEST_ALREADY_ANSWERED,
  JOIN_REQUEST_CANCELLED,
  POSITION_DETAIL_MISMATCH,
  POSITION_DETAIL_REQUIRED,
  POSITION_INCOMPLETE,
  REQUEST_JOIN_FAILED,
} from "../../utils/racha-messages";

export function useJoinRachaScreen() {
  const { code: rawCode } = useLocalSearchParams<{ code: string }>();
  const code = normalizeInviteCode(rawCode ?? "");
  // sem consultar: com a query desabilitada o carregando giraria pra sempre
  const isCodeValid = code.length === INVITE_CODE_LENGTH;

  const {
    data: invite,
    isPending,
    refetch,
    isRefetching,
    isFetchedAfterMount,
  } = useInvite(code);
  const { requestJoin } = useRequestJoin();
  const { cancelJoinRequest, isCancelling } = useCancelJoinRequest();
  const showToast = useToast();
  const [isRequesting, setIsRequesting] = useState(false);

  const isMember = invite?.myStatus === "MEMBER";

  const asksDetail =
    invite != null && asksPositionDetail(invite.outfieldPerTeam);
  const [position, setPosition] = useState(emptyPosition);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const errors = positionErrors(position, asksDetail);
  const hasErrors = Object.keys(errors).length > 0;

  // MEMBER em cache pode ser de antes de a pessoa sair: só redireciona com dado fresco
  useEffect(() => {
    if (!invite || !isMember) return;
    if (isFetchedAfterMount) router.replace(`/racha/${invite.rachaId}`);
    else void refetch();
  }, [invite, isMember, isFetchedAfterMount, refetch]);

  const request = async () => {
    if (!invite || isRequesting) return;
    setTriedSubmit(true);
    if (hasErrors) return;
    setIsRequesting(true);
    try {
      await requestJoin(invite.rachaId, positionToSend(position, asksDetail));
      router.dismissTo("/rachas");
    } catch (error) {
      const code = (error as Error).message;
      if (
        code === "position_detail_required" ||
        code === "position_detail_mismatch"
      ) {
        // o tamanho de Time mudou com a tela aberta: relê para pedir a subdivisão
        void refetch();
        showToast(
          code === "position_detail_required"
            ? POSITION_DETAIL_REQUIRED
            : POSITION_DETAIL_MISMATCH,
          "danger"
        );
      } else if (code !== "already_requested") {
        showToast(REQUEST_JOIN_FAILED, "danger");
      } else {
        // o Convite velho não mostrava o pedido: sem pedido nem vínculo, o beco seguiria calado
        const { data: fresh } = await refetch();
        if (fresh && fresh.myStatus == null) {
          showToast(REQUEST_JOIN_FAILED, "danger");
        }
      }
    } finally {
      setIsRequesting(false);
    }
  };

  const cancel = async () => {
    if (!invite) return;
    try {
      await cancelJoinRequest(invite.rachaId);
      showToast(JOIN_REQUEST_CANCELLED, "success");
    } catch (error) {
      if ((error as Error).message === "join_request_not_pending") {
        showToast(JOIN_REQUEST_ALREADY_ANSWERED);
      } else {
        showToast(CANCEL_JOIN_REQUEST_FAILED, "danger");
      }
    }
  };

  return {
    isLoading: isCodeValid && (isPending || isMember),
    isGone: !isCodeValid || invite === null,
    invite: invite && {
      name: invite.name,
      ownerName: invite.ownerName,
      memberCount: invite.memberCount,
      memberWord: invite.memberCount === 1 ? "membro" : "membros",
      minAge: invite.minAge,
      status: invite.myStatus,
    },
    positionSection:
      invite && invite.myStatus === null
        ? {
            outfieldPerTeam: invite.outfieldPerTeam,
            values: position,
            errors: triedSubmit ? errors : {},
            isDisabled: isRequesting,
            onChange: (patch: Partial<TPositionValues>) =>
              setPosition((current) => ({ ...current, ...patch })),
          }
        : null,
    // o campo que falta pode estar fora da tela: o rodapé também avisa
    failureMessage: triedSubmit && hasErrors ? POSITION_INCOMPLETE : null,
    retry: () => void refetch(),
    isRetrying: isRefetching,
    backToRachas: () => router.dismissTo("/rachas"),
    // aberto pelo link depois do login, o Convite é a única tela da pilha
    goBack: () =>
      router.canGoBack() ? router.back() : router.replace("/rachas"),
    request: () => void request(),
    isRequesting,
    cancel: () => void cancel(),
    isCancelling: invite ? isCancelling(invite.rachaId) : false,
    openReport: () =>
      invite &&
      router.push({
        pathname: "/racha/[id]/report",
        params: { id: invite.rachaId, name: invite.name },
      }),
  };
}
