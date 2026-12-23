import {
  asksPositionDetail,
  hasPositionDetail,
  isAdminCapped,
  memberPermissions,
} from "@meu-racha/domain";
import {
  router,
  useIsFocused,
  useLocalSearchParams,
  useNavigation,
} from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { Alert, Platform } from "react-native";
import { useSession } from "@/features/auth";
import { PRO_IOS_UNAVAILABLE, purchaseAvailable } from "@/features/plan";
import { useToast } from "@/ui/components";
import { useHasRachaAccess } from "../../hooks/use-has-racha-access";
import { useLeaveOnNoAccess } from "../../hooks/use-leave-on-no-access";
import { usePositionChangeEvent } from "../../hooks/use-position-change-event";
import { useRacha } from "../../hooks/use-racha";
import { useRachaCards } from "../../hooks/use-racha-cards";
import { useRachaMembers } from "../../hooks/use-racha-members";
import { useSetMemberPositionDetails } from "../../hooks/use-set-member-position-details";
import { useUpdateMember } from "../../hooks/use-update-member";
import {
  TMemberRole,
  TMemberUpdateResult,
  TRachaMember,
} from "../../racha-types";
import { memberCardProps } from "../../utils/member-card";
import { isNoAccessError } from "../../utils/no-access";
import {
  memberSavedMessage,
  positionChangeNotice,
} from "../../utils/position-change-notice";
import {
  positionEdit,
  positionToSend,
  type TPositionValues,
} from "../../utils/position-schema";
import {
  adminLimitHint,
  adminLimitReached,
  DISCARD_CHANGES_TITLE,
  MEMBER_GONE,
  MEMBER_NOT_ALLOWED,
  POSITION_DETAIL_MISMATCH,
  POSITION_DETAIL_REQUIRED,
  POSITION_INCOMPLETE,
  SAVE_MEMBER_FAILED,
} from "../../utils/racha-messages";

export function useEditMemberScreen() {
  const { id, profileId } = useLocalSearchParams<{
    id: string;
    profileId: string;
  }>();
  const { session } = useSession();
  const showToast = useToast();
  const membersQuery = useRachaMembers(id);
  const cardsQuery = useRachaCards(id);
  const rachaQuery = useRacha(id);

  const racha = rachaQuery.data;
  const found = membersQuery.data?.find((m) => m.profileId === profileId);
  // depois de aberta, a tela não trata o Membro sumir da lista como "saiu": quem
  // tira o Membro (salvar com not_member, expulsar) já cuida da própria saída
  const [opened, setOpened] = useState<TRachaMember | null>(null);
  const member = found ?? opened ?? undefined;

  const noAccessQuery = isNoAccessError(membersQuery.error)
    ? membersQuery
    : rachaQuery;
  const isNoAccess = useLeaveOnNoAccess(
    noAccessQuery.error,
    noAccessQuery.fetchStatus,
    id
  );
  const isLoading =
    membersQuery.isPending || rachaQuery.isPending || cardsQuery.isLoading;
  // Sem a carta, o piso 40 parece Overall de verdade.
  const isError =
    membersQuery.isLoadingError ||
    rachaQuery.isLoadingError ||
    cardsQuery.isError;

  const canOpen =
    racha && member
      ? memberPermissions(
          racha.role,
          member.role,
          member.profileId === session?.userId,
          member.playsAs === "GOALKEEPER"
        ).canOpen
      : false;

  const isReady = !isLoading && !isError && Boolean(racha);
  const isGone = isReady && !member;
  // quem não edita vê a carta do Membro, só leitura (Estrelas são públicas, 8.1);
  // perder a permissão com a tela aberta apenas troca para essa visão
  const isOpen = isReady && Boolean(member) && canOpen && !isNoAccess;
  const isViewOnly = isReady && Boolean(member) && !canOpen && !isNoAccess;

  useEffect(() => {
    if (isGone) {
      router.back();
      showToast(MEMBER_GONE);
    }
  }, [isGone, showToast]);

  if (isOpen && found && found !== opened) setOpened(found);

  return {
    racha: isOpen ? racha : undefined,
    member: isOpen ? member : undefined,
    viewMember: isViewOnly ? member : undefined,
    viewCard:
      isViewOnly && member
        ? (cardsQuery.data?.get(member.profileId) ?? null)
        : null,
    rachaName: rachaQuery.data?.name ?? "",
    // a própria tela não tem a bandeira
    canReport: (isOpen || isViewOnly) && profileId !== session?.userId,
    openReportOrBlock: () =>
      router.push(`/racha/${id}/member/${profileId}/actions`),
    adminCount: (membersQuery.data ?? []).filter((m) => m.role === "ADMIN")
      .length,
    isLoading: isLoading || isNoAccess || isGone,
    isError: isError && !isNoAccess,
    retry: () => {
      void membersQuery.refetch();
      void cardsQuery.refetch();
      void rachaQuery.refetch();
    },
    isRetrying:
      membersQuery.isRefetching ||
      cardsQuery.isRefetching ||
      rachaQuery.isRefetching,
  };
}

type TEditMemberFormArgs = {
  rachaId: string;
  viewerRole: TMemberRole;
  member: TRachaMember;
  adminCount: number;
  outfieldPerTeam: number;
};

export function useEditMemberForm({
  rachaId,
  viewerRole,
  member,
  adminCount,
  outfieldPerTeam,
}: TEditMemberFormArgs) {
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const showToast = useToast();
  const { session } = useSession();
  const { updateMember } = useUpdateMember(rachaId);
  const { setMemberPositionDetails } = useSetMemberPositionDetails(rachaId);
  const hasRachaAccess = useHasRachaAccess(rachaId);
  const cardsQuery = useRachaCards(rachaId);
  const rachaQuery = useRacha(rachaId);

  const isSelf = member.profileId === session?.userId;

  // uma recarga da lista no meio da edição não pode reescrever o que foi mexido
  const [initial] = useState(() => ({
    stars: member.stars,
    isSuperStar: member.isSuperStar,
    role: member.role,
    position: {
      playsAs: member.playsAs,
      primaryPosition: member.primaryPosition,
      secondaryPosition: member.secondaryPosition,
      primaryPositionDetail: member.primaryPositionDetail,
      secondaryPositionDetail: member.secondaryPositionDetail,
    } satisfies TPositionValues,
  }));
  const [stars, setStars] = useState(initial.stars);
  const [isSuperStar, setIsSuperStar] = useState(initial.isSuperStar);
  const [role, setRole] = useState(initial.role);
  const [position, setPosition] = useState<TPositionValues>(initial.position);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);

  const wasGoalkeeper = initial.position.playsAs === "GOALKEEPER";
  const isGoalkeeper = position.playsAs === "GOALKEEPER";
  const permissions = memberPermissions(
    viewerRole,
    member.role,
    isSelf,
    isGoalkeeper
  );

  const asksDetail = asksPositionDetail(outfieldPerTeam);
  const edit = positionEdit(initial.position, position, asksDetail);
  const hasPositionErrors = Object.keys(edit.errors).length > 0;
  // quem sai do gol recupera a última avaliação, que só o banco conhece
  const isBackToOutfield = wasGoalkeeper && !isGoalkeeper;
  const isRated = !wasGoalkeeper && !isGoalkeeper;
  const isStarsDirty = isRated && stars !== initial.stars;
  const isSuperStarDirty = isRated && isSuperStar !== initial.isSuperStar;
  const isRoleDirty = role !== initial.role;
  const isMemberDirty =
    isStarsDirty || isSuperStarDirty || isRoleDirty || edit.isPositionChanged;
  const isDirty = isMemberDirty || edit.isOnlyDetailChanged;

  const isDetailPending =
    asksDetail &&
    ((hasPositionDetail(initial.position.primaryPosition) &&
      initial.position.primaryPositionDetail === null) ||
      (hasPositionDetail(initial.position.secondaryPosition) &&
        initial.position.secondaryPositionDetail === null));

  const affectedEvent = usePositionChangeEvent(rachaId, member.profileId);
  const editedName = isSelf ? null : member.displayName;

  const hasCard =
    permissions.canEditStars || (isGoalkeeper && viewerRole !== "PLAYER");

  const adminLimit = rachaQuery.data?.adminLimit ?? null;
  const isCapped =
    initial.role === "PLAYER" && isAdminCapped(adminCount, adminLimit);
  const canBuyPro = purchaseAvailable();
  const capHint =
    isCapped && adminLimit !== null
      ? Platform.OS === "ios"
        ? `${adminLimitHint(adminLimit)} ${PRO_IOS_UNAVAILABLE}`
        : adminLimitHint(adminLimit)
      : undefined;

  // só com a tela em foco: com a folha de expulsar por cima, a expulsão precisa
  // conseguir remover esta tela mesmo com mudança pendente
  usePreventRemove(
    isFocused && !isLeaving && (isDirty || isSaving),
    ({ data }) => {
      // dismissTo (ex.: depois de expulsar) não é um voltar da pessoa: sem alerta
      if (data.action.type === "POP_TO") {
        navigation.dispatch(data.action);
        return;
      }
      if (isSaving) return;
      Alert.alert(DISCARD_CHANGES_TITLE, undefined, [
        { text: "Continuar editando", style: "cancel" },
        {
          text: "Descartar",
          style: "destructive",
          onPress: () => navigation.dispatch(data.action),
        },
      ]);
    }
  );

  // sair depois de salvar: o bloqueio só cai no render seguinte
  useEffect(() => {
    if (isLeaving) router.back();
  }, [isLeaving]);

  const change = <T>(setter: (value: T) => void) => {
    return (value: T) => {
      setFailure(null);
      setter(value);
    };
  };

  const save = async () => {
    if (isSaving) return;
    setTriedSubmit(true);
    if (hasPositionErrors) return;
    setFailure(null);
    setIsSaving(true);
    let result: TMemberUpdateResult | null = null;
    try {
      // só o que mudou: o formulário aberto não desfaz a edição de outra pessoa
      if (isMemberDirty) {
        result = await updateMember(member.profileId, {
          ...(isStarsDirty && stars !== null ? { stars } : {}),
          ...(isSuperStarDirty ? { isSuperStar } : {}),
          ...(isRoleDirty ? { role } : {}),
          ...(edit.isPositionChanged
            ? { position: positionToSend(position, asksDetail) }
            : {}),
        });
      }
      if (edit.isOnlyDetailChanged) {
        await setMemberPositionDetails(member.profileId, {
          primary: position.primaryPositionDetail,
          secondary: position.secondaryPositionDetail,
        });
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (code === "position_detail_mismatch") {
        setFailure(POSITION_DETAIL_MISMATCH);
      } else if (code === "position_detail_required") {
        // o Racha passou a 8 a 10 com a tela aberta: recarregar mostra o campo
        setFailure(POSITION_DETAIL_REQUIRED);
        void rachaQuery.refetch();
      } else if (code === "admin_limit") {
        setRole(initial.role);
        // o servidor só recusa no plano grátis: sem teto no cache, ele está velho
        setFailure(
          adminLimit !== null
            ? adminLimitReached(adminLimit)
            : SAVE_MEMBER_FAILED
        );
        void rachaQuery.refetch();
      } else if (code === "not_member") {
        showToast(MEMBER_GONE);
        setIsLeaving(true);
      } else if (code === "not_allowed") {
        router.dismissTo(`/racha/${rachaId}`);
        if (await hasRachaAccess()) showToast(MEMBER_NOT_ALLOWED);
      } else {
        setFailure(SAVE_MEMBER_FAILED);
      }
      setIsSaving(false);
      return;
    }
    setIsSaving(false);
    showToast(
      memberSavedMessage(result, {
        isPositionChanged: edit.isPositionChanged,
        isPlaysAsChanged: position.playsAs !== initial.position.playsAs,
        name: editedName,
      }),
      "success"
    );
    setIsLeaving(true);
  };

  return {
    permissions,
    hasCard,
    isGoalkeeper,
    isBackToOutfield,
    // a Super Estrela da carta acompanha o toggle, antes mesmo de salvar
    card: memberCardProps(
      member,
      isSuperStar && isRated,
      cardsQuery.data?.get(member.profileId) ?? null,
      rachaQuery.data?.name
    ),
    stars,
    onStarsChange: change(setStars),
    isSuperStar,
    onSuperStarChange: change(setIsSuperStar),
    role,
    onRoleChange: change(setRole),
    positionSection: {
      values: position,
      errors: triedSubmit ? edit.errors : {},
      asksPositionDetail: asksDetail,
      onChange: (patch: Partial<TPositionValues>) => {
        setFailure(null);
        setPosition((current) => ({ ...current, ...patch }));
      },
    },
    isDetailPending,
    changeNotices: positionChangeNotice({
      from: initial.position.playsAs,
      to: position.playsAs,
      name: editedName,
      event: affectedEvent,
    }),
    isAdminCapped: isCapped,
    capHint,
    // o teto é do plano do Dono, e só o Dono muda cargo
    canLearnPro: isCapped && canBuyPro,
    openPro: () => router.push("/settings/pro"),
    isSaving,
    isDirty,
    // o campo que falta pode estar fora da tela: o rodapé também avisa
    failureMessage:
      triedSubmit && hasPositionErrors ? POSITION_INCOMPLETE : failure,
    save: () => void save(),
    openTransfer: () =>
      router.push(`/racha/${rachaId}/member/${member.profileId}/transfer`),
    openExpel: () =>
      router.push(`/racha/${rachaId}/member/${member.profileId}/expel`),
  };
}
