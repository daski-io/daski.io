// Server-only reads from the private promotions service.
//
// The service has no public address: it answers on Railway private
// networking at PROMOTIONS_INTERNAL_URL. Pages render its data on the server,
// and the promotion page's island refreshes from the site's own
// /promo/<id>.json route, so the browser never calls the service. Without the
// variable nothing here is called and promotions stay hidden.
//
// Payloads are parsed strictly (src/lib/promotionView.ts) and cached per server
// process (src/lib/snapshotCache.ts). A promotion page or its JSON never serves
// a copy 30 seconds old or older while the service answers in time: it waits up
// to 1.5 seconds for a new one, and serves the old copy only when the service
// is late or fails. Whenever the service answers in time, the page's freshness
// label and data delayed banner describe the service's own sync, not this cache.
import type { Snapshot } from './api.ts';
import { promotionsTarget, type NetworkConfig } from './network.ts';
import { isAdvertisable } from './promotionPresentation.ts';
import { createSnapshotCache } from './snapshotCache.ts';
import {
  parsePromotionSummaries,
  parsePromotionView,
  type PromotionSummary,
  type PromotionView,
} from './promotionView.ts';

export interface PromotionsTarget {
  /** The service's origin over private networking. */
  url: string;
  /** The chain this instance serves: a view for another chain is refused. */
  chainId: number;
}

export class PromotionsHttpError extends Error {
  status: number;

  constructor(status: number, path: string) {
    super(`promotions ${path} → ${status}`);
    this.status = status;
  }
}

const FETCH_TIMEOUT_MS = 5_000;
const CACHE_FRESH_MS = 30_000;

async function fetchJson(target: PromotionsTarget, path: string): Promise<unknown> {
  const response = await fetch(`${target.url}${path}`, {
    headers: { accept: 'application/json' },
    // The private service answers directly; a redirect is refused, not followed.
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new PromotionsHttpError(response.status, path);
  }
  return response.json();
}

const isNotFound = (error: unknown) => error instanceof PromotionsHttpError && error.status === 404;

// A promotion the service stops knowing (404) is dropped instead of served stale.
const snapshots = createSnapshotCache({
  freshMs: CACHE_FRESH_MS,
  dropOn: isNotFound,
  onBackgroundError: (key, error) => console.error(`promotions refresh failed for ${key}`, error),
});

// `maxAgeMs`: a cached copy at least this old is not served; the read waits for a new one.
// With `waitMs`, it waits at most that long from the refresh's start and then serves the
// old copy, unless the refresh failed with a 404, which is thrown.
async function cachedSnapshot<T>(
  key: string,
  load: () => Promise<T>,
  maxAgeMs?: number,
  waitMs?: number,
): Promise<Snapshot<T>> {
  if (!import.meta.env?.SSR) return { value: await load(), fetchedAt: Date.now() };
  return snapshots(key, load, maxAgeMs, waitMs);
}

// Snapshots are keyed by origin so two configurations never share an entry.
const cacheKey = (target: PromotionsTarget, path: string) => `${target.url} ${path}`;

/** Every activated promotion, for the sitemap. */
export async function getPromotionSummaries(target: PromotionsTarget): Promise<PromotionSummary[]> {
  const path = '/v1/promotions';
  const { value } = await cachedSnapshot(cacheKey(target, path), async () =>
    parsePromotionSummaries(await fetchJson(target, path)));
  return value;
}

/** How long a promotion page or its JSON waits for a new copy before serving an older one. */
const PROMOTION_PAGE_WAIT_MS = 1_500;

/**
 * One promotion's view; rejects with a 404 PromotionsHttpError for an unknown or
 * draft ID. A copy 30 seconds old or older is replaced first when the service
 * answers within PROMOTION_PAGE_WAIT_MS; when it is late or fails, the old copy
 * is served, unless the failure is that 404.
 */
export function getPromotionSnapshot(target: PromotionsTarget, id: string): Promise<Snapshot<PromotionView>> {
  const path = `/v1/promotions/${encodeURIComponent(id)}`;
  return cachedSnapshot(cacheKey(target, path), async () => {
    const view = parsePromotionView(await fetchJson(target, path), target.chainId);
    if (view.id !== id) throw new Error(`promotions ${path} answered for promotion ${view.id}`);
    return view;
  }, CACHE_FRESH_MS, PROMOTION_PAGE_WAIT_MS);
}

/**
 * The promotion open to new orders, or null when there is none. A cached copy
 * at least `maxAgeMs` old is not returned: the read waits for a new one.
 */
export function getCurrentPromotionSnapshot(
  target: PromotionsTarget,
  maxAgeMs?: number,
): Promise<Snapshot<PromotionView | null>> {
  const path = '/v1/promotions/current';
  return cachedSnapshot(cacheKey(target, path), async () => {
    try {
      return parsePromotionView(await fetchJson(target, path), target.chainId);
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }, maxAgeMs);
}

/** How long the home page waits for the service before rendering without the teaser. */
const ADVERTISE_WAIT_MS = 1_500;
/**
 * A copy this old is never advertised. The read waits (up to ADVERTISE_WAIT_MS)
 * for a new one instead, so the first visit after a quiet spell still shows the
 * teaser, and a service that has stopped answering advertises nothing.
 */
const ADVERTISE_MAX_AGE_MS = 5 * 60_000;

/** The promise's value, or null once `ms` pass first. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  // A read that finishes after the deadline still fills the cache; its failure
  // is ignored here rather than left unhandled (callers report it).
  promise.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The promotion the home page teaser and llms.txt advertise, or null. Only a
 * mainnet instance advertises, and only an open promotion that is not paused,
 * from a copy read in the last five minutes. It waits briefly and never
 * throws, so a slow or failing service hides the teaser without delaying or
 * breaking the page.
 */
export async function advertisedPromotion(
  config: Pick<NetworkConfig, 'id' | 'promotionsInternalUrl' | 'chainId'>,
): Promise<PromotionView | null> {
  const target = promotionsTarget(config);
  if (config.id !== 'mainnet' || !target) return null;
  try {
    const read = getCurrentPromotionSnapshot(target, ADVERTISE_MAX_AGE_MS);
    // Reported here, so a read that fails after the deadline is logged too.
    read.catch((error) => console.error('Failed to load the current promotion', error));
    const snapshot = await within(read, ADVERTISE_WAIT_MS);
    // The cache already refuses older copies; this keeps the limit if a caller forgets to pass it.
    if (!snapshot?.value || Date.now() - snapshot.fetchedAt >= ADVERTISE_MAX_AGE_MS) return null;
    return isAdvertisable(snapshot.value) ? snapshot.value : null;
  } catch {
    // The failed read was reported above.
    return null;
  }
}
