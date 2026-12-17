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

function patchPerson(
  list: TAttendanceList,
  target: TAttendanceTarget,
  patch: Partial<Pick<TAttendancePerson, "didAttend" | "isPaidEffective">>
): TAttendanceList {
  return {
    ...list,
    people: list.people.map((person) =>
      isTarget(person, target) ? { ...person, ...patch } : person
    ),
  };
}

// Só o campo tocado: contadores (presentPayerCount) e o resto vêm da recarga.
export const withAttended = (
  list: TAttendanceList,
  target: TAttendanceTarget,
  didAttend: boolean
) => patchPerson(list, target, { didAttend });

export const withPaid = (
  list: TAttendanceList,
  target: TAttendanceTarget,
  paid: boolean
) => patchPerson(list, target, { isPaidEffective: paid });
