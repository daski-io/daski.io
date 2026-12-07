// Campaign landing and prompt-copy measurement: the values shared by the
// browser, the collector, the store and the report. Pure; no environment.
//
// docs/campaign-measurement.md describes the whole design.
import { PROMPT_SOURCES } from '../promptCopy.ts';

export const SCHEMA_VERSION = 1;

export const SURFACES = ['home', 'agents', 'service'] as const;
export type Surface = typeof SURFACES[number];

export const EVENT_KINDS = ['landing_view', 'prompt_copy_succeeded'] as const;
export type EventKind = typeof EVENT_KINDS[number];

export const TRAFFIC_CLASSES = ['customer', 'qa', 'automated'] as const;
export type TrafficClass = typeof TRAFFIC_CLASSES[number];

/** How a visit's source was resolved: a registered placement, UTM tags only, no tags, or a reference that resolves to nothing. */
export const SOURCE_CLASSES = ['placement', 'utm', 'direct', 'unknown'] as const;
export type SourceClass = typeof SOURCE_CLASSES[number];

/** What the shared layout tells the browser runtime about a page. */
export interface PageMeasurement {
  /** First-party collection is on for this page. */
  collect: boolean;
  /** The supported surface this page is, or null for any other page (it keeps the visit alive). */
  surface: Surface | null;
  service: string | null;
  /** GA4 measurement ID to load, or null. */
  ga: string | null;
}

/** A visit ends after this long without a rendered page or a copy. */
export const VISIT_TIMEOUT_MS = 30 * 60_000;

/** The UTM keys compared with a placement's registration. utm_term is ignored. */
export const UTM_KEYS = ['source', 'medium', 'campaign', 'content'] as const;
export type UtmKey = typeof UTM_KEYS[number];
export type Utm = Partial<Record<UtmKey, string>>;

/** Placement references are opaque, lower-case and URL-safe: 1–64 letters, digits and inner hyphens. */
const REF = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
export const isPlacementRef = (value: unknown): value is string => typeof value === 'string' && REF.test(value);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

const SERVICE_ID = /^0x[0-9a-f]{64}$/;
export const isServiceId = (value: unknown): value is string => typeof value === 'string' && SERVICE_ID.test(value);

/** Longest UTM value read. A longer one is not a value any placement registers, so it is compared as a mismatch. */
export const UTM_VALUE_MAX = 100;

/** The bounded label a UTM-only visit keeps: its source tag when recognized, otherwise "other". */
export function utmSourceLabel(utm: Utm): string {
  const source = utm.source?.toLowerCase();
  return source && PROMPT_SOURCES.includes(source) && source !== 'direct' ? source : 'other';
}

/** What a page entry carried: one reference, an invalid one (repeated or malformed), and UTM tags. */
export interface Entry {
  ref: string | null;
  refInvalid: boolean;
  utm: Utm | null;
}

export const UNTAGGED: Entry = { ref: null, refInvalid: false, utm: null };

export const isTagged = (entry: Entry) => entry.ref !== null || entry.refInvalid || entry.utm !== null;

/** Reads an entry from a page's query string. Arbitrary text never leaves this function except bounded UTM values. */
export function entryFromSearch(search: string): Entry {
  const query = new URLSearchParams(search);
  const refs = query.getAll('ref');
  let ref: string | null = null;
  let refInvalid = false;
  if (refs.length === 1 && isPlacementRef(refs[0])) ref = refs[0];
  else if (refs.length > 0) refInvalid = true;
  let utm: Utm | null = null;
  for (const key of UTM_KEYS) {
    const value = query.get(`utm_${key}`)?.trim();
    if (!value) continue;
    utm ??= {};
    // An overlong value is cut to one character past the limit: it is then
    // still a mismatch for any registration, and nothing long travels.
    utm[key] = value.slice(0, UTM_VALUE_MAX + 1);
  }
  if (utm === null && query.has('utm_term')) utm = {};
  return { ref, refInvalid, utm };
}

/** Event as the browser sends it. */
export interface WireEvent {
  id: string;
  kind: EventKind;
  visit: string;
  /** Observation time in the browser's clock, milliseconds since the epoch. */
  at: number;
  surface: Surface;
  service: string | null;
  entry: Entry;
  /** A signed QA token from the entry URL, when the visit is a labeled QA session. */
  qa: string | null;
  /** navigator.webdriver: the browser reports automation. */
  automated: boolean;
}

export interface WireBatch {
  v: number;
  /** The browser's clock when it sent the batch, to correct its skew. */
  sentAt: number;
  events: WireEvent[];
}

export const MAX_BATCH_EVENTS = 20;
/** The collector's body limit. */
export const MAX_BATCH_BYTES = 16 * 1024;
/** What the browser puts in one batch, leaving room under the limit. One event is at most about 3 KiB. */
export const TARGET_BATCH_BYTES = 12 * 1024;

/** The first batch to send: as many queued events as fit in TARGET_BATCH_BYTES (at least one) and MAX_BATCH_EVENTS. */
export function firstBatch(events: WireEvent[], sentAt: number): WireEvent[] {
  const encoder = new TextEncoder();
  const envelope = encoder.encode(JSON.stringify({ v: SCHEMA_VERSION, sentAt, events: [] })).byteLength;
  let size = envelope;
  const batch: WireEvent[] = [];
  for (const event of events) {
    const bytes = encoder.encode(JSON.stringify(event)).byteLength + 1;
    if (batch.length > 0 && (size + bytes > TARGET_BATCH_BYTES || batch.length >= MAX_BATCH_EVENTS)) break;
    batch.push(event);
    size += bytes;
  }
  return batch;
}

const QA_TOKEN = /^[a-z0-9-]{1,40}\.[0-9]{10}\.[A-Za-z0-9_-]{43}$/;
/** Sent for a QA marker that is not a well-formed token: still QA, never a customer. */
export const QA_UNVERIFIED = 'unverified';
export const QA_PARAM = 'daski_qa';

/** The QA marker of a page URL: a well-formed token, "unverified" for any other daski_qa value, or null. */
export function qaFromSearch(search: string): string | null {
  const values = new URLSearchParams(search).getAll(QA_PARAM);
  if (values.length === 0) return null;
  return values.length === 1 && QA_TOKEN.test(values[0]) ? values[0] : QA_UNVERIFIED;
}

function parseUtm(value: unknown): Utm | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return undefined;
  const utm: Utm = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(UTM_KEYS as readonly string[]).includes(key)) return undefined;
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > UTM_VALUE_MAX + 1) return undefined;
    utm[key as UtmKey] = raw;
  }
  return utm;
}

function parseEntry(value: unknown): Entry | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const { ref, refInvalid, utm } = value as Record<string, unknown>;
  if (ref !== null && !isPlacementRef(ref)) return undefined;
  if (typeof refInvalid !== 'boolean' || (refInvalid && ref !== null)) return undefined;
  const parsedUtm = parseUtm(utm);
  if (parsedUtm === undefined) return undefined;
  return { ref: ref as string | null, refInvalid, utm: parsedUtm };
}

/** A strictly validated event, or null when any field is outside its bounds. */
export function parseWireEvent(value: unknown): WireEvent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const event = value as Record<string, unknown>;
  const entry = parseEntry(event.entry);
  if (!entry || !isUuid(event.id) || !isUuid(event.visit) || event.id === event.visit) return null;
  if (!(EVENT_KINDS as readonly unknown[]).includes(event.kind)) return null;
  if (!(SURFACES as readonly unknown[]).includes(event.surface)) return null;
  if (typeof event.at !== 'number' || !Number.isSafeInteger(event.at) || event.at <= 0) return null;
  const service = event.service ?? null;
  if (service !== null && (event.surface !== 'service' || !isServiceId(service))) return null;
  if (event.surface === 'service' && service === null) return null;
  const qa = event.qa ?? null;
  if (qa !== null && qa !== QA_UNVERIFIED && (typeof qa !== 'string' || !QA_TOKEN.test(qa))) return null;
  if (typeof event.automated !== 'boolean') return null;
  return {
    id: event.id, kind: event.kind as EventKind, visit: event.visit, at: event.at,
    surface: event.surface as Surface, service: service as string | null, entry, qa: qa as string | null,
    automated: event.automated,
  };
}

/** A batch with its valid events and how many it carried that were not. Null when the envelope itself is unreadable. */
export function parseWireBatch(value: unknown): { batch: WireBatch; rejected: number } | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { v, sentAt, events } = value as Record<string, unknown>;
  if (v !== SCHEMA_VERSION || typeof sentAt !== 'number' || !Number.isSafeInteger(sentAt) || sentAt <= 0) return null;
  if (!Array.isArray(events) || events.length === 0 || events.length > MAX_BATCH_EVENTS) return null;
  const parsed = events.map(parseWireEvent);
  const valid = parsed.filter((event): event is WireEvent => event !== null);
  return { batch: { v, sentAt, events: valid }, rejected: parsed.length - valid.length };
}

/** The observation time in server time: the browser's time moved by its clock's skew, never later than receipt. */
export function correctedObservation(at: number, sentAt: number, receivedAt: number): number {
  const corrected = at + (receivedAt - sentAt);
  return Math.min(corrected, receivedAt);
}
