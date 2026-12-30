import type {
  Mutation,
  MutationCache,
  QueryClient,
  QueryKey,
} from "@tanstack/react-query";

const isAttended = (mutation: Mutation) =>
  (mutation.options.meta as { check?: string } | undefined)?.check ===
  "attended";

const settled = (cache: MutationCache, mutation: Mutation) =>
  new Promise<void>((resolve, reject) => {
    const unsubscribe = cache.subscribe((event) => {
      if (event.mutation !== mutation) return;
      const { status, error } = mutation.state;
      if (status === "pending") return;
      unsubscribe();
      if (status === "error") reject(error);
      else resolve();
    });
  });

/**
 * Espera os "veio" que ainda estão gravando, senão o último a chegar ficaria
 * fora do Sorteio. Falha com o erro do primeiro que não gravar.
 */
export async function waitForAttendedChecks(
  client: QueryClient,
  checkKey: QueryKey
): Promise<void> {
  const cache = client.getMutationCache();
  const pending = () =>
    cache.findAll({
      mutationKey: checkKey,
      status: "pending",
      predicate: isAttended,
    });
  for (let checks = pending(); checks.length > 0; checks = pending()) {
    await Promise.all(checks.map((check) => settled(cache, check)));
  }
}
