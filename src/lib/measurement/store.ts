// The website's measurement database: placement registry, events, collector
// coverage minutes, unavailable intervals and the runtime switch. Node only.
//
// The analytics dataset stores approved fields only: no URL, free-text UTM
// value, prompt text, clipboard content, wallet, email, IP address, user
// agent or device fingerprint.
import pg from 'pg';
import type { EventKind, SourceClass, Surface, TrafficClass, UtmKey } from './schema.ts';

export type Queryable = Pick<pg.Pool, 'query'> | pg.PoolClient;

export interface PlacementInput {
  ref: string;
  experiment: string;
  arm: string;
  placement: string;
  channel: string;
  medium: string;
  creative: string;
  destination: string;
  /** The UTM values the placement's link carries; a supplied value that differs is flagged. */
  utm: Partial<Record<UtmKey, string>>;
}

export interface Placement extends PlacementInput {
  registeredAt: string;
  retiredAt: string | null;
  retireReason: string | null;
}

export interface StoredEvent {
  eventId: string;
  kind: EventKind;
  visitId: string;
  observedAt: Date;
  receivedAt: Date;
  surface: Surface;
  serviceId: string | null;
  sourceClass: SourceClass;
  placementRef: string | null;
  utmLabel: string | null;
  utmMismatch: boolean;
  traffic: TrafficClass;
  qaLabel: string | null;
}

const SCHEMA_VERSION = 1;
const SCHEMA_LOCK = 'daski-website-measurement-schema';

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS measurement_placements (
  ref text PRIMARY KEY CHECK (ref ~ '^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$'),
  experiment text NOT NULL,
  arm text NOT NULL,
  placement text NOT NULL,
  channel text NOT NULL,
  medium text NOT NULL,
  creative text NOT NULL,
  destination text NOT NULL,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  registered_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz,
  retire_reason text
);
CREATE UNIQUE INDEX IF NOT EXISTS measurement_placements_active_arm
  ON measurement_placements (experiment, arm, placement) WHERE retired_at IS NULL;

CREATE OR REPLACE FUNCTION measurement_placements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'placement registrations are kept for historical reports';
  END IF;
  IF (NEW.ref, NEW.experiment, NEW.arm, NEW.placement, NEW.channel, NEW.medium, NEW.creative, NEW.destination,
      NEW.utm_source, NEW.utm_medium, NEW.utm_campaign, NEW.utm_content, NEW.registered_at)
     IS DISTINCT FROM
     (OLD.ref, OLD.experiment, OLD.arm, OLD.placement, OLD.channel, OLD.medium, OLD.creative, OLD.destination,
      OLD.utm_source, OLD.utm_medium, OLD.utm_campaign, OLD.utm_content, OLD.registered_at) THEN
    RAISE EXCEPTION 'a placement binding never changes';
  END IF;
  IF OLD.retired_at IS NOT NULL THEN
    RAISE EXCEPTION 'a retired placement stays retired';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS measurement_placements_guard ON measurement_placements;
CREATE TRIGGER measurement_placements_guard BEFORE UPDATE OR DELETE ON measurement_placements
  FOR EACH ROW EXECUTE FUNCTION measurement_placements_guard();

CREATE TABLE IF NOT EXISTS measurement_events (
  event_id uuid PRIMARY KEY,
  schema_version smallint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('landing_view', 'prompt_copy_succeeded')),
  visit_id uuid NOT NULL,
  observed_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL,
  surface text NOT NULL CHECK (surface IN ('home', 'agents', 'service')),
  service_id text CHECK (service_id IS NULL OR service_id ~ '^0x[0-9a-f]{64}$'),
  source_class text NOT NULL CHECK (source_class IN ('placement', 'utm', 'direct', 'unknown')),
  placement_ref text REFERENCES measurement_placements (ref),
  utm_label text CHECK (utm_label IS NULL OR utm_label ~ '^[a-z0-9-]{1,20}$'),
  utm_mismatch boolean NOT NULL DEFAULT false,
  traffic_class text NOT NULL CHECK (traffic_class IN ('customer', 'qa', 'automated')),
  qa_label text CHECK (qa_label IS NULL OR qa_label ~ '^[a-z0-9-]{1,40}$'),
  CHECK ((source_class = 'placement') = (placement_ref IS NOT NULL)),
  CHECK ((source_class = 'utm') = (utm_label IS NOT NULL)),
  CHECK ((traffic_class = 'qa') = (qa_label IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS measurement_events_kind_observed ON measurement_events (kind, observed_at);
CREATE INDEX IF NOT EXISTS measurement_events_visit ON measurement_events (visit_id, kind);

CREATE TABLE IF NOT EXISTS measurement_minutes (
  minute timestamptz PRIMARY KEY CHECK (minute = date_trunc('minute', minute))
);

CREATE TABLE IF NOT EXISTS measurement_collector_errors (
  minute timestamptz PRIMARY KEY CHECK (minute = date_trunc('minute', minute))
);

CREATE TABLE IF NOT EXISTS measurement_unavailable (
  id bigserial PRIMARY KEY,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS measurement_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

/** Creates or upgrades the schema once, under a transaction-scoped advisory lock. */
export async function migrate(pool: pg.Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [SCHEMA_LOCK]);
    await client.query('CREATE TABLE IF NOT EXISTS measurement_schema (version integer NOT NULL)');
    const { rows } = await client.query<{ version: number }>('SELECT max(version) AS version FROM measurement_schema');
    if ((rows[0]?.version ?? 0) < SCHEMA_VERSION) {
      await client.query(SCHEMA_V1);
      await client.query('INSERT INTO measurement_schema (version) VALUES ($1)', [SCHEMA_VERSION]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// --- Placement registry ---------------------------------------------------

interface PlacementRow {
  ref: string; experiment: string; arm: string; placement: string; channel: string; medium: string;
  creative: string; destination: string; utm_source: string | null; utm_medium: string | null;
  utm_campaign: string | null; utm_content: string | null; registered_at: Date; retired_at: Date | null;
  retire_reason: string | null;
}

function placementFromRow(row: PlacementRow): Placement {
  const utm: Placement['utm'] = {};
  if (row.utm_source !== null) utm.source = row.utm_source;
  if (row.utm_medium !== null) utm.medium = row.utm_medium;
  if (row.utm_campaign !== null) utm.campaign = row.utm_campaign;
  if (row.utm_content !== null) utm.content = row.utm_content;
  return {
    ref: row.ref, experiment: row.experiment, arm: row.arm, placement: row.placement, channel: row.channel,
    medium: row.medium, creative: row.creative, destination: row.destination, utm,
    registeredAt: row.registered_at.toISOString(),
    retiredAt: row.retired_at ? row.retired_at.toISOString() : null,
    retireReason: row.retire_reason,
  };
}

const BINDING_FIELDS = ['experiment', 'arm', 'placement', 'channel', 'medium', 'creative', 'destination'] as const;

export function sameBinding(a: PlacementInput, b: PlacementInput): boolean {
  return a.ref === b.ref && BINDING_FIELDS.every(field => a[field] === b[field])
    && (['source', 'medium', 'campaign', 'content'] as const).every(key => (a.utm[key] ?? null) === (b.utm[key] ?? null));
}

export type RegisterResult =
  | { status: 'created' | 'existing'; placement: Placement }
  | { status: 'conflict'; message: string; placement?: Placement };

export async function registerPlacement(pool: pg.Pool, input: PlacementInput): Promise<RegisterResult> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['daski-website-measurement-registry']);
    const existing = await client.query<PlacementRow>('SELECT * FROM measurement_placements WHERE ref = $1', [input.ref]);
    if (existing.rows[0]) {
      await client.query('ROLLBACK');
      const placement = placementFromRow(existing.rows[0]);
      if (!sameBinding(placement, input)) {
        return { status: 'conflict', message: `ref ${input.ref} is already bound to another placement; a reference is never rebound`, placement };
      }
      if (placement.retiredAt) {
        return { status: 'conflict', message: `ref ${input.ref} is retired; register a new reference`, placement };
      }
      return { status: 'existing', placement };
    }
    const active = await client.query<PlacementRow>(
      'SELECT * FROM measurement_placements WHERE experiment = $1 AND arm = $2 AND placement = $3 AND retired_at IS NULL',
      [input.experiment, input.arm, input.placement]);
    if (active.rows[0]) {
      await client.query('ROLLBACK');
      return {
        status: 'conflict',
        message: `experiment ${input.experiment} arm ${input.arm} already has ref ${active.rows[0].ref} for placement ${input.placement}; retire it first`,
        placement: placementFromRow(active.rows[0]),
      };
    }
    const inserted = await client.query<PlacementRow>(`
      INSERT INTO measurement_placements
        (ref, experiment, arm, placement, channel, medium, creative, destination, utm_source, utm_medium, utm_campaign, utm_content)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *`,
    [input.ref, input.experiment, input.arm, input.placement, input.channel, input.medium, input.creative,
      input.destination, input.utm.source ?? null, input.utm.medium ?? null, input.utm.campaign ?? null,
      input.utm.content ?? null]);
    await client.query('COMMIT');
    return { status: 'created', placement: placementFromRow(inserted.rows[0]) };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function listPlacements(db: Queryable, ref?: string): Promise<Placement[]> {
  const { rows } = ref
    ? await db.query<PlacementRow>('SELECT * FROM measurement_placements WHERE ref = $1', [ref])
    : await db.query<PlacementRow>('SELECT * FROM measurement_placements ORDER BY registered_at, ref');
  return rows.map(placementFromRow);
}

export async function placementsByRef(db: Queryable, refs: string[]): Promise<Map<string, Placement>> {
  if (refs.length === 0) return new Map();
  const { rows } = await db.query<PlacementRow>('SELECT * FROM measurement_placements WHERE ref = ANY($1::text[])', [refs]);
  return new Map(rows.map(row => [row.ref, placementFromRow(row)]));
}

export async function retirePlacement(db: Queryable, ref: string, reason: string | null): Promise<Placement | null> {
  const { rows } = await db.query<PlacementRow>(`
    UPDATE measurement_placements SET retired_at = now(), retire_reason = $2
    WHERE ref = $1 AND retired_at IS NULL RETURNING *`, [ref, reason]);
  if (rows[0]) return placementFromRow(rows[0]);
  const [existing] = await listPlacements(db, ref);
  return existing ?? null;
}

// --- Events -----------------------------------------------------------------

/**
 * Inserts events; a repeated event ID keeps its first observation. Returns
 * how many were new. The receipt time is the database's clock, the same
 * clock as a report's data cutoff, and an observation is never later than it.
 */
export async function insertEvents(db: Queryable, events: StoredEvent[], schemaVersion: number): Promise<number> {
  if (events.length === 0) return 0;
  const columns = 13;
  const values: unknown[] = [];
  const tuples = events.map((event, index) => {
    values.push(event.eventId, schemaVersion, event.kind, event.visitId, event.observedAt,
      event.surface, event.serviceId, event.sourceClass, event.placementRef, event.utmLabel, event.utmMismatch,
      event.traffic, event.qaLabel);
    const p = (column: number) => `$${index * columns + column}`;
    return `(${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, least(${p(5)}::timestamptz, now()), now(), `
      + `${[6, 7, 8, 9, 10, 11, 12, 13].map(p).join(', ')})`;
  });
  const result = await db.query(`
    INSERT INTO measurement_events
      (event_id, schema_version, kind, visit_id, observed_at, received_at, surface, service_id, source_class,
       placement_ref, utm_label, utm_mismatch, traffic_class, qa_label)
    VALUES ${tuples.join(', ')}
    ON CONFLICT (event_id) DO NOTHING`, values);
  return result.rowCount ?? 0;
}

// --- Coverage, unavailable intervals and the switch ------------------------

/** Records that the collector could write during the current minute. */
export async function recordCoveredMinute(db: Queryable): Promise<void> {
  await db.query(`INSERT INTO measurement_minutes (minute) VALUES (date_trunc('minute', now())) ON CONFLICT DO NOTHING`);
}

/** Records minutes in which the collector failed to store a batch; they make coverage incomplete. */
export async function recordCollectorErrorMinutes(db: Queryable, minutes: Date[]): Promise<void> {
  if (minutes.length === 0) return;
  await db.query(`
    INSERT INTO measurement_collector_errors (minute)
    SELECT date_trunc('minute', m) FROM unnest($1::timestamptz[]) AS m ON CONFLICT DO NOTHING`, [minutes]);
}

export interface UnavailableInterval { id: string; from: string; to: string; reason: string; recordedAt: string }

export async function markUnavailable(db: Queryable, from: Date, to: Date, reason: string): Promise<UnavailableInterval> {
  const { rows } = await db.query<{ id: string; starts_at: Date; ends_at: Date; reason: string; recorded_at: Date }>(`
    INSERT INTO measurement_unavailable (starts_at, ends_at, reason) VALUES ($1, $2, $3)
    RETURNING id::text, starts_at, ends_at, reason, recorded_at`, [from, to, reason]);
  const row = rows[0];
  return { id: row.id, from: row.starts_at.toISOString(), to: row.ends_at.toISOString(), reason: row.reason, recordedAt: row.recorded_at.toISOString() };
}

export async function readEnabled(db: Queryable): Promise<boolean> {
  const { rows } = await db.query<{ value: unknown }>(`SELECT value FROM measurement_settings WHERE key = 'enabled'`);
  return rows[0] ? rows[0].value !== false : true;
}

export async function writeEnabled(db: Queryable, enabled: boolean): Promise<void> {
  await db.query(`
    INSERT INTO measurement_settings (key, value, updated_at) VALUES ('enabled', $1::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify(enabled)]);
}
