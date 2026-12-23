import type { TPositionChangeNoticeInput } from "../utils/position-change-notice";
import { useEventAttendance } from "./use-event-attendance";
import { useOpenEvents } from "./use-open-events";

/** O Evento que a edição da posição alcança: `upcoming`, sem Sorteio confirmado. */
export function usePositionChangeEvent(
  rachaId: string,
  profileId: string
): TPositionChangeNoticeInput["event"] {
  const { data: events } = useOpenEvents(rachaId);
  const event = events?.find(
    (item) => item.status === "upcoming" && !item.sortConfirmed
  );
  const { data: attendance } = useEventAttendance(
    rachaId,
    event?.id ?? "",
    event !== undefined
  );
  const person = attendance?.people.find(
    (item) => item.profileId === profileId
  );
  if (
    !event ||
    !person ||
    (person.status !== "confirmed" && person.status !== "waitlisted")
  )
    return null;

  return {
    status: person.status,
    didAttend: person.didAttend,
    spotLimit: event.spotLimit,
    occupancy: event.confirmedCount,
    isPaid: event.isPaid,
    isGoalkeeperExempt: !event.goalkeeperPays,
  };
}
