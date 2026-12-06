// A per-process cache for the server's reads from a private service. A page
// renders the last good copy at once; once that copy is `freshMs` old, one
// background refresh per key replaces it. A reader that cannot use a copy past
// some age passes `maxAgeMs` and waits for the new copy instead, so the first
// request after a quiet spell sees current data rather than nothing. A reader
// that also passes `waitMs` waits only that long: when the new copy is late or
// the refresh fails, it gets the old copy, which a failure keeps.
//
// Only successful reads are stored, so unknown keys never grow the cache.
import type { Snapshot } from './api.ts';

export interface SnapshotCacheOptions {
  /** A copy this old starts a background refresh and is still served meanwhile. */
  freshMs: number;
  /** A failed refresh for which this returns true drops the copy instead of keeping it. */
  dropOn?: (error: unknown) => boolean;
  /** Reports a failed background refresh that keeps the copy. */
  onBackgroundError?: (key: string, error: unknown) => void;
  /** The clock; tests pass their own. */
  now?: () => number;
}

export type SnapshotReader = <T>(
  key: string,
  load: () => Promise<T>,
  maxAgeMs?: number,
  waitMs?: number,
) => Promise<Snapshot<T>>;

export function createSnapshotCache({
  freshMs,
  dropOn = () => false,
  onBackgroundError = () => {},
  now = Date.now,
}: SnapshotCacheOptions): SnapshotReader {
  const cache = new Map<string, Snapshot<unknown>>();
  const refreshing = new Map<string, Promise<Snapshot<unknown>>>();

  function refresh<T>(key: string, load: () => Promise<T>): Promise<Snapshot<T>> {
    const pending = refreshing.get(key) as Promise<Snapshot<T>> | undefined;
    if (pending) return pending;
    const next = load()
      .then(
        (value) => {
          const snapshot = { value, fetchedAt: now() };
          cache.set(key, snapshot);
          return snapshot;
        },
        (error: unknown) => {
          if (dropOn(error)) cache.delete(key);
          throw error;
        },
      )
      .finally(() => refreshing.delete(key));
    refreshing.set(key, next);
    return next;
  }

  // A refresh nobody waits for: its failure is reported unless it drops the copy.
  function reportFailure(key: string, next: Promise<unknown>): void {
    next.catch((error: unknown) => {
      if (!dropOn(error)) onBackgroundError(key, error);
    });
  }

  // The new copy if it arrives within `waitMs`; otherwise the old one. A failure
  // that drops the copy is thrown, as the copy is no longer there to serve.
  async function refreshWithin<T>(
    key: string,
    load: () => Promise<T>,
    entry: Snapshot<T>,
    waitMs: number,
  ): Promise<Snapshot<T>> {
    const next = refresh(key, load);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), waitMs); });
    try {
      const result = await Promise.race([next, late]);
      if (result !== 'late') return result;
      reportFailure(key, next);
      return entry;
    } catch (error) {
      if (dropOn(error)) throw error;
      onBackgroundError(key, error);
      return entry;
    } finally {
      clearTimeout(timer);
    }
  }

  return async function read<T>(
    key: string,
    load: () => Promise<T>,
    maxAgeMs = Infinity,
    waitMs = Infinity,
  ): Promise<Snapshot<T>> {
    const entry = cache.get(key) as Snapshot<T> | undefined;
    const age = entry ? now() - entry.fetchedAt : Infinity;
    // No copy yet: wait for one.
    if (!entry) return refresh(key, load);
    // A copy too old for this reader: wait for a new one, for at most `waitMs`.
    if (age >= maxAgeMs) return waitMs === Infinity ? refresh(key, load) : refreshWithin(key, load, entry, waitMs);
    if (age >= freshMs) reportFailure(key, refresh(key, load));
    return entry;
  };
}
