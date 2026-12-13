/**
 * One-shot "the network answered again" signal for reads the network lost.
 *
 * Prod 42EF_zBN (2026-12-11, Firefox): the reconnect refetch TanStack fires on
 * `online` failed in 69 ms with "NetworkError when attempting to fetch
 * resource", and so did callApi's immediate retry. The failed read stayed on
 * screen: `refetchOnReconnect` had already run and nothing else read it again.
 * A read lost before any HTTP response now waits for proof that the network is
 * back (the first HTTP response any request receives) and reads once more.
 */

type ReachableListener = () => void;

declare global {
  var __vibeNetworkReachableListeners: Set<ReachableListener> | undefined;
  var __vibeLastNetworkResponseAt: number | undefined;
}

function listeners(): Set<ReachableListener> {
  globalThis.__vibeNetworkReachableListeners ??= new Set();
  return globalThis.__vibeNetworkReachableListeners;
}

/** Run once when a request has received an HTTP response after the loss. */
export function onNextNetworkReachable(
  listener: ReachableListener,
  lostAt?: number,
): () => void {
  if (
    lostAt !== undefined &&
    (globalThis.__vibeLastNetworkResponseAt ?? 0) > lostAt
  ) {
    // A response can arrive between TanStack publishing the lost read and
    // React installing its recovery effect. Use that response once as proof.
    listener();
    return () => undefined;
  }
  const set = listeners();
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

/** Called when a request received an HTTP response (any status). */
export function markNetworkReachable(): void {
  globalThis.__vibeLastNetworkResponseAt = Date.now();
  const set = listeners();
  if (set.size === 0) {
    return;
  }
  const waiting = [...set];
  set.clear();
  for (const listener of waiting) {
    listener();
  }
}
