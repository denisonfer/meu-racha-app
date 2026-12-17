import type { TAttendancePerson } from "../racha-types";

/**
 * O Mensalista pago é de todos e ninguém desmarca. O pago de origem comprovante
 * só o Dono desfaz, e pela folha de desfazer (CPC4b), não pelo check.
 */
export function isPaidLocked(
  person: Pick<
    TAttendancePerson,
    "isMonthlyPass" | "isPaidEffective" | "paidViaReceipt"
  >,
  isOwner: boolean
): boolean {
  if (!person.isPaidEffective) return false;
  return person.isMonthlyPass || (person.paidViaReceipt && !isOwner);
}
