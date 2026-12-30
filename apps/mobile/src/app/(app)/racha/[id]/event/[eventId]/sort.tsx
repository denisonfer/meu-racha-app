import { Redirect, useLocalSearchParams } from "expo-router";

/** Links e Avisos antigos do Sorteio: os Times agora são uma aba do Evento. */
export default function Sort() {
  const { id, eventId } = useLocalSearchParams<{
    id: string;
    eventId: string;
  }>();
  return (
    <Redirect href={`/racha/${id}/event/${eventId}/attendance?tab=times`} />
  );
}
