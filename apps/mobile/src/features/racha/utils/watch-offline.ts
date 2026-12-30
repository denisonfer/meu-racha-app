import type { QueryClient, QueryKey } from "@tanstack/react-query";

export const isNetworkError = (error: unknown): boolean =>
  error instanceof Error && error.message === "network_error";

/**
 * Avisa quando o app fica sem conexão e quando volta. Bloqueia a leitura de
 * `queryKey` ou qualquer ação que falhe por rede; só uma leitura nova libera:
 * gravar no cache, como a reversão de um toque, não prova que a rede voltou.
 */
export function watchOffline(
  client: QueryClient,
  queryKey: QueryKey,
  onChange: (isOffline: boolean) => void
): () => void {
  const query = client.getQueryCache().find({ queryKey, exact: true });
  let isOffline = false;
  const update = (value: boolean) => {
    if (value === isOffline) return;
    isOffline = value;
    onChange(value);
  };
  update(isNetworkError(query?.state.error));

  const stopQueries = client.getQueryCache().subscribe((event) => {
    if (
      event.type !== "updated" ||
      event.query !== client.getQueryCache().find({ queryKey, exact: true })
    )
      return;
    if (event.action.type === "success" && !event.action.manual) update(false);
    if (event.action.type === "error" && isNetworkError(event.action.error))
      update(true);
  });
  const stopMutations = client.getMutationCache().subscribe((event) => {
    if (
      event.type === "updated" &&
      event.action.type === "error" &&
      isNetworkError(event.action.error)
    )
      update(true);
  });
  return () => {
    stopQueries();
    stopMutations();
  };
}
