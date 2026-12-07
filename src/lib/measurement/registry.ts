// Validation of placement registrations. Pure.
import { isPlacementRef, isServiceId, UTM_KEYS, UTM_VALUE_MAX, type UtmKey } from './schema.ts';
import type { PlacementInput } from './store.ts';

const TEXT_FIELDS = ['experiment', 'arm', 'placement', 'channel', 'medium', 'creative'] as const;
const TEXT_MAX = 100;
// No control characters; letters, digits, punctuation and inner spaces.
const TEXT = /^[^\p{Cc}\p{Cf}]+$/u;

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= TEXT_MAX && value === value.trim() && TEXT.test(value);

/** A destination is a supported page: the home page, the agents page or a service page. */
export function isDestination(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value === '/' || value === '/agents') return true;
  const match = /^\/service\/(0x[0-9a-f]{64})$/.exec(value);
  return match !== null && isServiceId(match[1]);
}

export function parsePlacementInput(value: unknown): PlacementInput | string {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'the body must be a JSON object';
  const body = value as Record<string, unknown>;
  const allowed = new Set(['ref', 'destination', 'utm', ...TEXT_FIELDS]);
  for (const key of Object.keys(body)) if (!allowed.has(key)) return `unknown field ${key}`;
  if (!isPlacementRef(body.ref)) return 'ref must be 1-64 lower-case letters, digits or inner hyphens';
  for (const field of TEXT_FIELDS) {
    if (!isText(body[field])) return `${field} must be 1-${TEXT_MAX} characters without control characters or outer spaces`;
  }
  if (!isDestination(body.destination)) return 'destination must be /, /agents or /service/<service id in lower case>';
  const utm: Partial<Record<UtmKey, string>> = {};
  if (body.utm !== undefined) {
    if (typeof body.utm !== 'object' || body.utm === null || Array.isArray(body.utm)) return 'utm must be an object';
    for (const [key, raw] of Object.entries(body.utm as Record<string, unknown>)) {
      if (!(UTM_KEYS as readonly string[]).includes(key)) return `utm.${key} is not compared; use source, medium, campaign or content`;
      if (typeof raw !== 'string' || raw.length === 0 || raw.length > UTM_VALUE_MAX || raw !== raw.trim()) {
        return `utm.${key} must be 1-${UTM_VALUE_MAX} characters without outer spaces`;
      }
      utm[key as UtmKey] = raw;
    }
  }
  const [experiment, arm, placement, channel, medium, creative] = TEXT_FIELDS.map(field => body[field] as string);
  return { ref: body.ref, experiment, arm, placement, channel, medium, creative, destination: body.destination, utm };
}
