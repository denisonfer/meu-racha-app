import type { TAttendancePerson } from "../racha-types";

export type TBusyKind = "attended" | "paid" | "status";

// kind da pessoa na chave: Membro e Avulso com o mesmo id não se confundem
export function busyKeyOf(kind: TBusyKind, person: TAttendancePerson): string {
  const id =
    person.kind === "guest" ? (person.guestId ?? "") : (person.profileId ?? "");
  return `${kind}:${person.kind}:${id}`;
}

export function isRowBusy(
  busyKeys: ReadonlySet<string>,
  person: TAttendancePerson
): boolean {
  return (["attended", "paid", "status"] as const).some((kind) =>
    busyKeys.has(busyKeyOf(kind, person))
  );
}
