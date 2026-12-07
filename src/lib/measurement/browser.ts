// Browser runtime for campaign measurement, loaded by the shared layout.
//
// It reads the page's configuration (#daski-measurement), loads GA4 when the
// page asks for it, keeps the tab's visit in sessionStorage, records one
// landing_view per visit on a supported page that renders visibly and one
// prompt_copy_succeeded per successful setup-prompt copy, and delivers events
// to the first-party collector with retries. Nothing here can throw into the
// page: a blocked storage, a failed request or a missing collector leaves
// browsing and copying as they are.
import {
  analyticsOptOut, gtagCommands, PROMPT_COPY_EVENT, sanitizeLocation, sanitizeReferrer,
} from './ga.ts';
import {
  entryFromSearch, firstBatch, qaFromSearch, SCHEMA_VERSION, UNTAGGED,
  type PageMeasurement, type WireBatch, type WireEvent,
} from './schema.ts';
import { VisitTracker, type NavigationKind } from './visit.ts';

export const PROMPT_COPY_DOM_EVENT = 'daski:prompt-copy';
export const COLLECTOR_PATH = '/measurement/v1/events';
const QUEUE_KEY = 'daski.measurement.queue';
/** Set when a same-origin link is followed, so the next page knows it was reached from the site. */
const INTERNAL_KEY = 'daski.measurement.internal';
const INTERNAL_WINDOW_MS = 30_000;
const QUEUE_MAX = 50;
const QUEUE_MAX_AGE_MS = 24 * 60 * 60_000;
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];
const RETRY_LIMIT = 8;

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag; }
}

function readConfig(): PageMeasurement | null {
  try {
    const element = document.getElementById('daski-measurement');
    return element?.textContent ? JSON.parse(element.textContent) as PageMeasurement : null;
  } catch {
    return null;
  }
}

function sessionStore(): Storage | null {
  try {
    const store = window.sessionStorage;
    const probe = '__daski_measurement__';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

/**
 * How the page was reached. An ordinary navigation is internal when it came
 * from one of the site's pages: a same-origin referrer, or a same-origin link
 * followed in this tab moments ago (which also covers a referrer policy that
 * sends none). Anything else is an entry from outside.
 */
function navigationKind(store: Storage): NavigationKind {
  let followed = false;
  try {
    const at = Number(store.getItem(INTERNAL_KEY));
    store.removeItem(INTERNAL_KEY);
    followed = Number.isFinite(at) && Math.abs(Date.now() - at) < INTERNAL_WINDOW_MS;
  } catch {
    // Without the marker the referrer decides.
  }
  try {
    const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const type = entry?.type as string | undefined;
    if (type === 'reload' || type === 'back_forward') return type;
  } catch {
    // An older browser without navigation timing: an ordinary navigation.
  }
  let sameOrigin = false;
  try {
    sameOrigin = document.referrer !== '' && new URL(document.referrer).origin === location.origin;
  } catch {
    // An unreadable referrer is not the site.
  }
  return followed || sameOrigin ? 'internal' : 'navigate';
}

/** Marks a followed same-origin link (in this tab) so the next page counts as internal. */
function markInternalLinks(store: Storage): void {
  document.addEventListener('click', event => {
    try {
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor || (anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (new URL(anchor.href, location.href).origin !== location.origin) return;
      store.setItem(INTERNAL_KEY, String(Date.now()));
    } catch {
      // Measurement only.
    }
  }, { capture: true });
}

function randomId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Runs `then` once the page is visible and not a prerender. */
function whenVisible(then: () => void): void {
  const ready = () => document.visibilityState === 'visible'
    && !(document as Document & { prerendering?: boolean }).prerendering;
  if (ready()) {
    then();
    return;
  }
  let done = false;
  const check = () => {
    if (done || !ready()) return;
    done = true;
    document.removeEventListener('visibilitychange', check);
    document.removeEventListener('prerenderingchange', check);
    then();
  };
  document.addEventListener('visibilitychange', check);
  document.addEventListener('prerenderingchange', check);
}

function loadGa(measurementId: string): Gtag | null {
  try {
    if (analyticsOptOut(navigator as Navigator & { globalPrivacyControl?: unknown },
      (window as Window & { doNotTrack?: unknown }).doNotTrack)) return null;
    window.dataLayer = window.dataLayer || [];
    // gtag.js reads the arguments object itself, so this must not be an array.
    const gtag: Gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag = gtag;
    for (const command of gtagCommands(measurementId, sanitizeLocation(location.href), sanitizeReferrer(document.referrer))) {
      gtag(...command);
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    document.head.appendChild(script);
    return gtag;
  } catch {
    return null;
  }
}

interface Queued { event: WireEvent; queuedAt: number }

class Collector {
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;
  /** A flush was asked for while a batch was in flight. */
  private again = false;
  private readonly store: Storage;

  constructor(store: Storage) {
    this.store = store;
  }

  private read(): Queued[] {
    try {
      const value = JSON.parse(this.store.getItem(QUEUE_KEY) ?? '[]') as Queued[];
      const now = Date.now();
      return Array.isArray(value) ? value.filter(item => item?.event && now - item.queuedAt < QUEUE_MAX_AGE_MS) : [];
    } catch {
      return [];
    }
  }

  private write(queue: Queued[]): void {
    try {
      if (queue.length === 0) this.store.removeItem(QUEUE_KEY);
      else this.store.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-QUEUE_MAX)));
    } catch {
      // Storage full or revoked: the events stay unsent.
    }
  }

  add(event: WireEvent): void {
    this.write([...this.read(), { event, queuedAt: Date.now() }]);
  }

  /** The next batch, sized to stay under the collector's body limit. */
  private next(): string | null {
    const queue = this.read();
    if (queue.length === 0) return null;
    const sentAt = Date.now();
    const batch: WireBatch = { v: SCHEMA_VERSION, sentAt, events: firstBatch(queue.map(item => item.event), sentAt) };
    return JSON.stringify(batch);
  }

  flush(): void {
    if (this.sending) {
      this.again = true;
      return;
    }
    const body = this.next();
    if (body === null) return;
    const events = (JSON.parse(body) as WireBatch).events;
    this.sending = true;
    let progressed = false;
    fetch(COLLECTOR_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      mode: 'same-origin',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
    }).then(response => {
      // 2xx stores or drops the batch on purpose; 4xx would fail again. Either
      // way the batch is done. 429 and 5xx are retried with the same IDs.
      if (response.status === 429 || response.status >= 500) throw new Error(String(response.status));
      const sent = new Set(events.map(event => event.id));
      this.write(this.read().filter(item => !sent.has(item.event.id)));
      // Progress means the sent events left the queue; a store that refuses
      // writes keeps them, and then nothing is sent again from here.
      progressed = !this.read().some(item => sent.has(item.event.id));
      this.retry = 0;
    }).catch(() => {
      // Up to RETRY_LIMIT attempts on this page; the next page starts again.
      if (this.retry >= RETRY_LIMIT || this.timer !== null) return;
      const delay = RETRY_DELAYS_MS[Math.min(this.retry, RETRY_DELAYS_MS.length - 1)];
      this.retry += 1;
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, delay);
    }).finally(() => {
      this.sending = false;
      const asked = this.again;
      this.again = false;
      // After a success, send whatever is left, including events added while
      // this batch was in flight. After a failure the retry timer does.
      if ((progressed || asked) && this.retry === 0 && this.timer === null && this.read().length > 0) this.flush();
    });
  }

  /**
   * On hiding or leaving the page (switching to the agent app after a copy):
   * hand the next batch to the browser. It stays queued; the next page
   * resends it, and the event IDs make that harmless.
   */
  beacon(): void {
    try {
      const body = this.next();
      if (body === null || typeof navigator.sendBeacon !== 'function') return;
      navigator.sendBeacon(COLLECTOR_PATH, new Blob([body], { type: 'application/json' }));
    } catch {
      // Nothing to do: the queue is resent from the next page.
    }
  }
}

function start(): void {
  const config = readConfig();
  if (!config) return;
  let gtag: Gtag | null = null;
  if (config.ga) whenVisible(() => { gtag = loadGa(config.ga!); });

  const store = config.collect ? sessionStore() : null;
  // Without sessionStorage a visit cannot be followed across pages, so the tab
  // is not measured at all rather than counted once per page.
  const collector = store ? new Collector(store) : null;
  const tracker = store
    ? new VisitTracker(store, { surface: config.surface, service: config.service }, navigator.webdriver === true, randomId)
    : null;
  const deliver = (events: WireEvent[]) => {
    for (const event of events) collector!.add(event);
    collector!.flush();
  };

  if (tracker) {
    const entry = entryFromSearch(location.search);
    const qa = qaFromSearch(location.search);
    const kind = navigationKind(store!);
    markInternalLinks(store!);
    whenVisible(() => {
      try {
        deliver(tracker.rendered(entry, qa, kind));
      } catch {
        // Measurement only.
      }
    });
    // A page restored from the back/forward cache runs no script again: count the return as activity.
    window.addEventListener('pageshow', event => {
      if (!event.persisted) return;
      try {
        deliver(tracker.rendered(UNTAGGED, null, 'back_forward'));
      } catch {
        // Measurement only.
      }
    });
    window.addEventListener('pagehide', () => collector!.beacon());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') collector!.beacon();
    });
  }

  window.addEventListener(PROMPT_COPY_DOM_EVENT, () => {
    try {
      gtag?.('event', PROMPT_COPY_EVENT);
    } catch {
      // GA4 only.
    }
    try {
      if (tracker) deliver(tracker.promptCopied());
    } catch {
      // Measurement only.
    }
  });
}

start();
