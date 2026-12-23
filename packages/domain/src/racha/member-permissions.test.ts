import { describe, expect, test } from "bun:test";
import {
  canLeaveRacha,
  isAdminCapped,
  memberPermissions,
  TMemberRole,
} from "./member-permissions";

const ROLES: TMemberRole[] = ["OWNER", "ADMIN", "PLAYER"];

describe("memberPermissions", () => {
  test("Jogador só abre a si mesmo, e só com a posição", () => {
    for (const target of ROLES)
      for (const isGoalkeeper of [true, false])
        expect(
          memberPermissions("PLAYER", target, false, isGoalkeeper).canOpen
        ).toBe(false);
    for (const isGoalkeeper of [true, false])
      expect(memberPermissions("PLAYER", "PLAYER", true, isGoalkeeper)).toEqual(
        {
          canOpen: true,
          canEditPosition: true,
          canEditStars: false,
          canChangeRole: false,
          canExpel: false,
          canTransferOwnership: false,
        }
      );
  });

  test("Dono e Admin mudam a posição de qualquer Membro, inclusive a do Dono", () => {
    for (const viewer of ["OWNER", "ADMIN"] as const)
      for (const target of ROLES)
        for (const isSelf of [true, false])
          for (const isGoalkeeper of [true, false])
            expect(
              memberPermissions(viewer, target, isSelf, isGoalkeeper)
                .canEditPosition
            ).toBe(true);
  });

  test("Dono edita tudo de um Jogador de linha", () => {
    expect(memberPermissions("OWNER", "PLAYER", false, false)).toEqual({
      canOpen: true,
      canEditPosition: true,
      canEditStars: true,
      canChangeRole: true,
      canExpel: true,
      canTransferOwnership: true,
    });
  });

  test("Dono na própria linha: posição e Estrelas", () => {
    expect(memberPermissions("OWNER", "OWNER", true, false)).toEqual({
      canOpen: true,
      canEditPosition: true,
      canEditStars: true,
      canChangeRole: false,
      canExpel: false,
      canTransferOwnership: false,
    });
  });

  test("Dono diante de um Goleiro: Cargo e Expulsar, sem Estrelas", () => {
    expect(memberPermissions("OWNER", "PLAYER", false, true)).toEqual({
      canOpen: true,
      canEditPosition: true,
      canEditStars: false,
      canChangeRole: true,
      canExpel: true,
      canTransferOwnership: true,
    });
  });

  test("Admin diante de um Jogador: Estrelas e Expulsar, sem Cargo", () => {
    expect(memberPermissions("ADMIN", "PLAYER", false, false)).toEqual({
      canOpen: true,
      canEditPosition: true,
      canEditStars: true,
      canChangeRole: false,
      canExpel: true,
      canTransferOwnership: false,
    });
  });

  test("Admin diante de outro Admin: posição e Estrelas", () => {
    expect(memberPermissions("ADMIN", "ADMIN", false, false)).toEqual({
      canOpen: true,
      canEditPosition: true,
      canEditStars: true,
      canChangeRole: false,
      canExpel: false,
      canTransferOwnership: false,
    });
  });

  test("Admin diante do Dono: posição e Estrelas", () => {
    expect(memberPermissions("ADMIN", "OWNER", false, false)).toEqual({
      canOpen: true,
      canEditPosition: true,
      canEditStars: true,
      canChangeRole: false,
      canExpel: false,
      canTransferOwnership: false,
    });
  });

  test("Admin na própria linha muda a posição, não as Estrelas", () => {
    const own = memberPermissions("ADMIN", "ADMIN", true, false);
    expect(own.canOpen).toBe(true);
    expect(own.canEditStars).toBe(false);
  });

  test("ninguém expulsa o Dono nem a si", () => {
    for (const viewer of ROLES) {
      expect(memberPermissions(viewer, "OWNER", false, false).canExpel).toBe(
        false
      );
      expect(memberPermissions(viewer, viewer, true, false).canExpel).toBe(
        false
      );
    }
  });

  test("só o Dono passa o racha, e nunca para si", () => {
    expect(
      memberPermissions("OWNER", "PLAYER", false, false).canTransferOwnership
    ).toBe(true);
    expect(
      memberPermissions("OWNER", "ADMIN", false, true).canTransferOwnership
    ).toBe(true);
    expect(
      memberPermissions("OWNER", "OWNER", true, false).canTransferOwnership
    ).toBe(false);
    expect(
      memberPermissions("ADMIN", "PLAYER", false, false).canTransferOwnership
    ).toBe(false);
    expect(
      memberPermissions("PLAYER", "PLAYER", false, false).canTransferOwnership
    ).toBe(false);
  });
});

describe("canLeaveRacha", () => {
  test("só o Dono não sai", () => {
    expect(canLeaveRacha("OWNER")).toBe(false);
    expect(canLeaveRacha("ADMIN")).toBe(true);
    expect(canLeaveRacha("PLAYER")).toBe(true);
  });
});

describe("isAdminCapped", () => {
  test("sem teto nunca trava; com teto trava ao atingir", () => {
    expect(isAdminCapped(5, null)).toBe(false);
    expect(isAdminCapped(1, 2)).toBe(false);
    expect(isAdminCapped(2, 2)).toBe(true);
  });
});
