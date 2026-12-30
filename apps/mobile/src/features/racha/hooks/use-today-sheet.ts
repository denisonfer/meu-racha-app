import type { TSortProposal } from "@meu-racha/domain";
import { useLocalSearchParams } from "expo-router";
import { useEventSortProposal } from "./use-event-sort-proposal";
import { useOpenEvents } from "./use-open-events";

type TReadyProposal = Extract<TSortProposal, { state: "ready" }>;

/** O rascunho na versão em que a folha foi aberta; com outra, ela já não vale. */
export function useTodaySheet() {
  const { id, eventId, version } = useLocalSearchParams<{
    id: string;
    eventId: string;
    version?: string;
  }>();
  const proposalQuery = useEventSortProposal(id, eventId, true);
  const eventsQuery = useOpenEvents(id);
  const outfieldPerTeam =
    eventsQuery.data?.find((item) => item.id === eventId)?.outfieldPerTeam ??
    null;
  const proposal = proposalQuery.data;
  const draft: TReadyProposal | null =
    proposal?.state === "ready" &&
    proposal.considerPosition &&
    proposal.version === Number(version)
      ? proposal
      : null;
  return {
    id,
    eventId,
    draft,
    outfieldPerTeam,
    isLoading: proposalQuery.isPending || eventsQuery.isPending,
  };
}
