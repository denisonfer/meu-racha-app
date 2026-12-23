// espelha update_member e expel_member: o banco decide, isto só diz o que a UI mostra
export type TMemberRole = "OWNER" | "ADMIN" | "PLAYER";

// o teto vem do servidor (null = sem teto); espelha a conta de update_member
export const isAdminCapped = (adminCount: number, adminLimit: number | null) =>
  adminLimit !== null && adminCount >= adminLimit;

export type TMemberPermissions = {
  canOpen: boolean;
  canEditPosition: boolean;
  canEditStars: boolean;
  canChangeRole: boolean;
  canExpel: boolean;
  canTransferOwnership: boolean;
};

export function memberPermissions(
  viewerRole: TMemberRole,
  targetRole: TMemberRole,
  isSelf: boolean,
  isGoalkeeper: boolean
): TMemberPermissions {
  const isOwner = viewerRole === "OWNER";
  const isAdmin = viewerRole === "ADMIN";

  const canEditStars = !isGoalkeeper && (isOwner || (isAdmin && !isSelf));
  const canChangeRole = isOwner && !isSelf && targetRole !== "OWNER";
  const canExpel =
    !isSelf &&
    ((isOwner && targetRole !== "OWNER") ||
      (isAdmin && targetRole === "PLAYER"));
  const canTransferOwnership = isOwner && !isSelf;
  // Dono e Admin mudam a de qualquer Membro, até a do Dono; o Jogador, só a própria
  const canEditPosition = isOwner || isAdmin || isSelf;

  return {
    // quem pode qualquer outra coisa também pode mudar a posição
    canOpen: canEditPosition,
    canEditPosition,
    canEditStars,
    canChangeRole,
    canExpel,
    canTransferOwnership,
  };
}

export const canLeaveRacha = (role: TMemberRole) => role !== "OWNER";
