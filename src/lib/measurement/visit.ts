// The visit rules, as a pure function of the stored visit, the page entry and
// how the browser reached the page. The browser runtime (browser.ts) stores the
// result in the tab's sessionStorage.
//
// - An entry from outside the site (a link from another site, a typed URL, a
//   bookmark) starts a new visit from its URL, even during a live visit:
//   with its reference when tagged, otherwise direct.
// - Reload, back/forward and a same-tab navigation from one of the site's
//   own pages keep a live visit and its arm.
// - After 30 minutes without activity the next activity starts a new visit:
//   from its URL when it is an entry from outside, otherwise direct.
// - A tab with no stored visit starts one from its URL.
// - A QA marker stays with the tab until another entry brings a new one.
import { isTagged, UNTAGGED, VISIT_TIMEOUT_MS, type Entry, type EventKind, type Surface, type WireEvent } from './schema.ts';

/**
 * navigate: an entry from outside the site. internal: a navigation from one of
 * the site's pages in the same tab. activity: a copy on the current page.
 */
export type NavigationKind = 'navigate' | 'internal' | 'reload' | 'back_forward' | 'activity';

export interface VisitState {
  id: string;
  /** Milliseconds since the epoch of the latest page render or copy. */
  lastActivity: number;
  entry: Entry;
  /** A signed QA token the visit's entry URL carried. */
  qa: string | null;
  /** Whether this visit's landing_view is recorded (a supported page rendered visibly). */
  landed: boolean;
}

export interface VisitDecision {
  state: VisitState;
  started: boolean;
}

export function isLive(state: VisitState | null, now: number): state is VisitState {
  return state !== null && now - state.lastActivity <= VISIT_TIMEOUT_MS && now >= state.lastActivity - VISIT_TIMEOUT_MS;
}

/**
 * The visit a page render (or a copy, kind "activity") belongs to.
 * `entry` and `qa` come from the current page URL; a copy passes the
 * untagged entry because a copy is never a fresh entry.
 */
export function resolveVisit(
  previous: VisitState | null,
  entry: Entry,
  qa: string | null,
  kind: NavigationKind,
  now: number,
  newId: () => string,
): VisitDecision {
  // An internal link never carries tags; one that does is treated as an entry.
  const entering = kind === 'navigate' || (kind === 'internal' && (isTagged(entry) || qa !== null));
  if (isLive(previous, now) && !entering) {
    return { state: { ...previous, lastActivity: now }, started: false };
  }
  // A tab without a stored visit starts from its URL whatever the navigation
  // kind (a restored session, an opened link), except an activity on a page
  // whose visit expired, which is never an entry.
  const fromEntry = entering || (previous === null && kind !== 'activity');
  return {
    state: {
      id: newId(),
      lastActivity: now,
      entry: fromEntry ? entry : UNTAGGED,
      qa: (fromEntry ? qa : null) ?? previous?.qa ?? null,
      landed: false,
    },
    started: true,
  };
}

/** Parses a stored visit; anything unexpected is no visit. */
export function parseVisitState(raw: string | null): VisitState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as VisitState;
    if (typeof value?.id !== 'string' || typeof value.lastActivity !== 'number' || typeof value.landed !== 'boolean') return null;
    if (typeof value.entry !== 'object' || value.entry === null) return null;
    return {
      id: value.id,
      lastActivity: value.lastActivity,
      entry: {
        ref: typeof value.entry.ref === 'string' ? value.entry.ref : null,
        refInvalid: value.entry.refInvalid === true,
        utm: typeof value.entry.utm === 'object' && value.entry.utm !== null ? value.entry.utm : null,
      },
      qa: typeof value.qa === 'string' ? value.qa : null,
      landed: value.landed,
    };
  } catch {
    return null;
  }
}

/** The part of Storage the tracker uses: the tab's sessionStorage in a browser, a Map in tests. */
export interface VisitStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const VISIT_KEY = 'daski.measurement.visit';

/**
 * One tab's visit bookkeeping, free of the DOM: the browser runtime and the
 * acceptance fixtures drive the same code. Each method returns the events to
 * deliver.
 */
export class VisitTracker {
  private readonly store: VisitStore;
  private readonly page: { surface: Surface | null; service: string | null };
  private readonly automated: boolean;
  private readonly newId: () => string;
  private readonly now: () => number;

  constructor(
    store: VisitStore,
    page: { surface: Surface | null; service: string | null },
    automated: boolean,
    newId: () => string,
    now: () => number = Date.now,
  ) {
    this.store = store;
    this.page = page;
    this.automated = automated;
    this.newId = newId;
    this.now = now;
  }

  current(): VisitState | null {
    return parseVisitState(this.store.getItem(VISIT_KEY));
  }

  private save(state: VisitState): void {
    try {
      this.store.setItem(VISIT_KEY, JSON.stringify(state));
    } catch {
      // A full or revoked store keeps the previous visit.
    }
  }

  private event(state: VisitState, kind: EventKind, at: number): WireEvent {
    return {
      id: this.newId(), kind, visit: state.id, at, surface: this.page.surface!, service: this.page.service,
      entry: state.entry, qa: state.qa, automated: this.automated,
    };
  }

  /** A visible supported page records its visit's landing once; any visible page keeps the visit alive. */
  private land(state: VisitState, at: number): WireEvent[] {
    if (this.page.surface && !state.landed) {
      state.landed = true;
      this.save(state);
      return [this.event(state, 'landing_view', at)];
    }
    this.save(state);
    return [];
  }

  /** The page rendered visibly, reached by `kind` with the URL's entry and QA token. */
  rendered(entry: Entry, qa: string | null, kind: NavigationKind): WireEvent[] {
    const at = this.now();
    const { state } = resolveVisit(this.current(), entry, qa, kind, at, this.newId);
    return this.land(state, at);
  }

  /**
   * The setup prompt was written to the clipboard. The copy is activity in
   * the visit live now; after 30 idle minutes it starts a new direct visit,
   * which lands on this page first.
   */
  promptCopied(): WireEvent[] {
    if (!this.page.surface) return [];
    const at = this.now();
    const { state } = resolveVisit(this.current(), UNTAGGED, null, 'activity', at, this.newId);
    return [...this.land(state, at), this.event(state, 'prompt_copy_succeeded', at)];
  }
}
