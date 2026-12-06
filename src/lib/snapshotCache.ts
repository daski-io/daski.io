// A per-process cache for the server's reads from a private service. A page
// renders the last good copy at once; once that copy is `freshMs` old, one
// background refresh per key replaces it. A reader that cannot use a copy past
// some age passes `maxAgeMs` and waits for the new copy instead, so the first
// request after a quiet spell sees current data rather than nothing. A reader
// that also passes `waitMs` waits at most that long from when the refresh
// started: when the new copy is late, or the refresh fails in a way that keeps
// the copy, it gets the old copy. A failure that drops the copy is thrown, and
// with no copy at all the reader waits for the load.
//
// Only successful reads are stored, so unknown keys never grow the cache.
import type { Snapshot } from './api.ts';

export interface SnapshotCacheOptions {
  /** A copy this old starts a background refresh and is still served meanwhile. */
  freshMs: number;
  /** A failed refresh for which this returns true drops the copy instead of keeping it. */
  dropOn?: (error: unknown) => boolean;
  /** Reports, once per refresh, a failure that keeps the copy and that no reader is shown. */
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
  // When each pending refresh started, so a reader can tell one is already late.
  const startedAt = new Map<string, number>();
  // Refreshes whose failure is already reported, so concurrent readers report it once.
  const reported = new WeakSet<Promise<unknown>>();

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
      .finally(() => {
        refreshing.delete(key);
        startedAt.delete(key);
      });
    refreshing.set(key, next);
    startedAt.set(key, now());
    return next;
  }

  // A refresh whose failure no reader is shown: reported once, unless it drops the copy.
  function reportFailure(key: string, next: Promise<unknown>): void {
    if (reported.has(next)) return;
    reported.add(next);
    next.catch((error: unknown) => {
      if (!dropOn(error)) onBackgroundError(key, error);
    });
  }

  // The new copy if it arrives within `waitMs` of the refresh's start; otherwise
  // the old one, at once when the refresh is already that late. A failure that
  // drops the copy is thrown, as the copy is no longer there to serve.
  async function refreshWithin<T>(
    key: string,
    load: () => Promise<T>,
    entry: Snapshot<T>,
    waitMs: number,
  ): Promise<Snapshot<T>> {
    const next = refresh(key, load);
    // Capped, so a clock stepping backwards never lengthens the wait.
    const remaining = Math.min(waitMs, waitMs - (now() - (startedAt.get(key) ?? now())));
    if (remaining <= 0) {
      reportFailure(key, next);
      return entry;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), remaining); });
    try {
      const result = await Promise.race([next, late]);
      if (result === 'late') reportFailure(key, next);
      return result === 'late' ? entry : result;
    } catch (error) {
      if (dropOn(error)) throw error;
      reportFailure(key, next);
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
