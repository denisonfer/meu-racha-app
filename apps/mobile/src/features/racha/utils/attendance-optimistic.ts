import type {
  TAttendanceList,
  TAttendancePerson,
  TAttendanceTarget,
} from "../racha-types";

export function isTarget(
  person: TAttendancePerson,
  target: TAttendanceTarget
): boolean {
  return target.kind === "member"
    ? person.kind === "member" && person.profileId === target.profileId
    : person.kind === "guest" && person.guestId === target.guestId;
}

export function patchPerson(
  list: TAttendanceList,
  target: TAttendanceTarget,
  patch: Partial<
    Pick<TAttendancePerson, "didAttend" | "arrivedAt" | "isPaidEffective">
  >
): TAttendanceList {
  return {
    ...list,
    people: list.people.map((person) =>
      isTarget(person, target) ? { ...person, ...patch } : person
    ),
  };
}

// Desmarcar apaga a chegada. Ao reaplicar um Veio pendente, a recarga
// já pode ter trazido a nova hora do banco.
export const withAttended = (
  list: TAttendanceList,
  target: TAttendanceTarget,
  didAttend: boolean
) =>
  patchPerson(
    list,
    target,
    didAttend ? { didAttend } : { didAttend, arrivedAt: null }
  );

export const withPaid = (
  list: TAttendanceList,
  target: TAttendanceTarget,
  paid: boolean
) => patchPerson(list, target, { isPaidEffective: paid });
