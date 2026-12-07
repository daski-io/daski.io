// Turns a browser batch into stored events: resolves each entry against the
// placement registry, flags UTM mismatches, classifies traffic and corrects
// the browser's clock. Pure given the registry lookup.
import { trafficClass } from './classify.ts';
import {
  correctedObservation, UTM_KEYS, utmSourceLabel,
  type Entry, type SourceClass, type WireBatch, type WireEvent,
} from './schema.ts';
import type { Placement, StoredEvent } from './store.ts';

/** An event observed more than this long before it arrived is dropped rather than credited to a stale cohort. */
export const MAX_EVENT_AGE_MS = 48 * 60 * 60_000;

export interface Resolution {
  sourceClass: SourceClass;
  placementRef: string | null;
  utmLabel: string | null;
  utmMismatch: boolean;
}

/**
 * A registered reference that was not retired when the event was observed is the
 * attribution, whatever UTM tags came with it; differing tags are flagged.
 * An invalid, unregistered or retired reference is unknown. UTM tags alone
 * keep a bounded source label and no placement. No tags is direct.
 */
export function resolveEntry(entry: Entry, placement: Placement | undefined | null, observedAt: Date): Resolution {
  if (entry.refInvalid) return { sourceClass: 'unknown', placementRef: null, utmLabel: null, utmMismatch: false };
  if (entry.ref !== null) {
    if (!placement || (placement.retiredAt !== null && new Date(placement.retiredAt) <= observedAt)) {
      return { sourceClass: 'unknown', placementRef: null, utmLabel: null, utmMismatch: false };
    }
    const supplied = entry.utm ?? {};
    const mismatch = UTM_KEYS.some(key => {
      const value = supplied[key];
      const expected = placement.utm[key];
      return value !== undefined && expected !== undefined && value.toLowerCase() !== expected.toLowerCase();
    });
    return { sourceClass: 'placement', placementRef: placement.ref, utmLabel: null, utmMismatch: mismatch };
  }
  if (entry.utm !== null) return { sourceClass: 'utm', placementRef: null, utmLabel: utmSourceLabel(entry.utm), utmMismatch: false };
  return { sourceClass: 'direct', placementRef: null, utmLabel: null, utmMismatch: false };
}

export interface IngestContext {
  receivedAt: Date;
  userAgent: string | null;
  adminToken: string | null;
  placements: Map<string, Placement>;
}

export function referencedRefs(events: WireEvent[]): string[] {
  return [...new Set(events.map(event => event.entry.ref).filter((ref): ref is string => ref !== null))];
}

export function storedEvents(batch: WireBatch, context: IngestContext): StoredEvent[] {
  const received = context.receivedAt.getTime();
  const stored: StoredEvent[] = [];
  for (const event of batch.events) {
    const observed = correctedObservation(event.at, batch.sentAt, received);
    if (received - observed > MAX_EVENT_AGE_MS) continue;
    const resolution = resolveEntry(event.entry, event.entry.ref ? context.placements.get(event.entry.ref) : undefined, new Date(observed));
    const { traffic, qaLabel } = trafficClass(
      { qa: event.qa, automated: event.automated, userAgent: context.userAgent }, context.adminToken, context.receivedAt);
    stored.push({
      eventId: event.id,
      kind: event.kind,
      visitId: event.visit,
      observedAt: new Date(observed),
      receivedAt: context.receivedAt,
      surface: event.surface,
      serviceId: event.service,
      ...resolution,
      traffic,
      qaLabel,
    });
  }
  return stored;
}
