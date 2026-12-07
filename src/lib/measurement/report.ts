// The marketing readout: visit cohorts by landing time over an exact
// half-open UTC interval, with the copies that followed, per placement and
// traffic class, plus direct, unknown and UTM-only rows and the interval's
// coverage. Node only for buildReport; the assembly is pure.
//
//   visit_to_copy_rate = distinct converted eligible visits / distinct eligible landing visits
import type pg from 'pg';
import { isQaLabel } from './classify.ts';
import { VISIT_TIMEOUT_MS, TRAFFIC_CLASSES, type SourceClass, type TrafficClass } from './schema.ts';
import { listPlacements, type Placement } from './store.ts';

export interface ReportQuery {
  from: Date;
  to: Date;
  experiment?: string;
  arm?: string;
  placement?: string;
  ref?: string;
  traffic?: TrafficClass;
  /** One QA session label (or "unverified"): only that QA traffic is counted. */
  qaLabel?: string;
}

export const MAX_REPORT_SPAN_MS = 366 * 24 * 60 * 60_000;

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/;

/** Parses report parameters; returns an error message for anything not exact. */
export function parseReportQuery(params: URLSearchParams): ReportQuery | string {
  const allowed = new Set(['from', 'to', 'experiment', 'arm', 'placement', 'ref', 'traffic', 'qaLabel']);
  for (const key of params.keys()) {
    if (!allowed.has(key)) return `unknown parameter ${key}`;
    if (params.getAll(key).length > 1) return `parameter ${key} is repeated`;
  }
  const fromText = params.get('from') ?? '';
  const toText = params.get('to') ?? '';
  if (!ISO_UTC.test(fromText) || !ISO_UTC.test(toText)) return 'from and to must be UTC timestamps such as 2026-12-01T00:00:00Z';
  const from = new Date(fromText);
  const to = new Date(toText);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 'from and to must be valid UTC timestamps';
  if (to <= from) return 'to must be later than from';
  if (to.getTime() - from.getTime() > MAX_REPORT_SPAN_MS) return 'the interval may span at most 366 days';
  const query: ReportQuery = { from, to };
  for (const key of ['experiment', 'arm', 'placement', 'ref'] as const) {
    const value = params.get(key);
    if (value !== null) {
      if (value.length === 0 || value.length > 100) return `${key} must be 1-100 characters`;
      query[key] = value;
    }
  }
  const traffic = params.get('traffic');
  if (traffic !== null) {
    if (!(TRAFFIC_CLASSES as readonly string[]).includes(traffic)) return `traffic must be one of ${TRAFFIC_CLASSES.join(', ')}`;
    query.traffic = traffic as TrafficClass;
  }
  const qaLabel = params.get('qaLabel');
  if (qaLabel !== null) {
    if (!isQaLabel(qaLabel)) return 'qaLabel must be a QA session label';
    if (query.traffic !== undefined && query.traffic !== 'qa') return 'qaLabel selects QA traffic only';
    query.traffic = 'qa';
    query.qaLabel = qaLabel;
  }
  return query;
}

export interface CohortCounts {
  /** Distinct landing visits in the cohort. */
  visits: number;
  /** Distinct cohort visits with at least one successful copy. */
  convertedVisits: number;
  /** Successful copy actions of the cohort's visits. */
  copyActions: number;
  /** Copies observed in the interval whose visit has no landing_view: missing landing coverage. */
  unmatchedCopies: number;
  /** Cohort visits whose supplied UTM tags differ from their placement's registration. */
  utmMismatchVisits: number;
  /** convertedVisits / visits, or null when coverage is incomplete or there are no visits. */
  visitToCopyRate: number | null;
}

export type CoverageStatus = 'complete' | 'provisional' | 'incomplete';

export interface Coverage {
  /**
   * The coverage window: the interval plus the 30 minutes after it, in which
   * its visits' copies most often arrive, up to the data cutoff.
   *
   * complete: the collector recorded every minute of the window, with no
   * collector error and no unavailable interval, and the window has passed.
   * provisional: covered so far, but visits that landed in it can still copy.
   * incomplete: a minute without collector coverage or with a collector
   * error, or an unavailable interval; rates are null.
   */
  status: CoverageStatus;
  /** The first minute the collector ever covered, or null. */
  firstCoveredAt: string | null;
  /** End of the coverage window checked: the interval's end plus 30 minutes, or the data cutoff if earlier. */
  checkedThrough: string;
  /** Elapsed minutes of the coverage window with no collector coverage. */
  uncoveredMinutes: number;
  /** Minutes of the coverage window in which the collector failed to store a batch. */
  collectorErrorMinutes: number;
  unavailable: { from: string; to: string; reason: string }[];
}

export interface ReportRow {
  source: SourceClass;
  /** placement rows: the reference and its registration. */
  ref?: string;
  registration?: Omit<Placement, 'ref'>;
  /** utm rows: the recognized utm_source label or "other". */
  label?: string;
  traffic: Partial<Record<TrafficClass, CohortCounts>>;
}

export interface Report {
  schemaVersion: 1;
  interval: { from: string; to: string };
  /** Events received up to this time are included; a later read can add late events and still-open visits. */
  dataCutoff: string;
  filters: Omit<ReportQuery, 'from' | 'to'>;
  coverage: Coverage;
  rows: ReportRow[];
  totals: Partial<Record<TrafficClass, CohortCounts>>;
}

/** One aggregated line from the cohort and unmatched queries. */
export interface CountLine {
  source: SourceClass;
  ref: string | null;
  label: string | null;
  traffic: TrafficClass;
  visits: number;
  convertedVisits: number;
  copyActions: number;
  unmatchedCopies: number;
  utmMismatchVisits: number;
}

export function coverageStatus(input: {
  uncoveredMinutes: number; collectorErrorMinutes: number; unavailableCount: number; to: Date; cutoff: Date;
}): CoverageStatus {
  if (input.uncoveredMinutes > 0 || input.collectorErrorMinutes > 0 || input.unavailableCount > 0) return 'incomplete';
  return input.to.getTime() + VISIT_TIMEOUT_MS > input.cutoff.getTime() ? 'provisional' : 'complete';
}

const zero = (): Omit<CohortCounts, 'visitToCopyRate'> =>
  ({ visits: 0, convertedVisits: 0, copyActions: 0, unmatchedCopies: 0, utmMismatchVisits: 0 });

function finish(counts: Omit<CohortCounts, 'visitToCopyRate'>, status: CoverageStatus): CohortCounts {
  const rate = status !== 'incomplete' && counts.visits > 0 ? counts.convertedVisits / counts.visits : null;
  return { ...counts, visitToCopyRate: rate };
}

function add(target: Omit<CohortCounts, 'visitToCopyRate'>, line: CountLine) {
  target.visits += line.visits;
  target.convertedVisits += line.convertedVisits;
  target.copyActions += line.copyActions;
  target.unmatchedCopies += line.unmatchedCopies;
  target.utmMismatchVisits += line.utmMismatchVisits;
}

const matchesFilters = (placement: Placement, query: ReportQuery) =>
  (query.experiment === undefined || placement.experiment === query.experiment)
  && (query.arm === undefined || placement.arm === query.arm)
  && (query.placement === undefined || placement.placement === query.placement)
  && (query.ref === undefined || placement.ref === query.ref);

/** Pure: rows for every matching registered placement (zero when unobserved), then direct, unknown and UTM-only rows when no registry filter is set. */
export function assembleReport(input: {
  query: ReportQuery;
  cutoff: Date;
  placements: Placement[];
  lines: CountLine[];
  coverage: Coverage;
}): Report {
  const { query, cutoff, placements, lines, coverage } = input;
  const classes = query.traffic ? [query.traffic] : [...TRAFFIC_CLASSES];
  const registryFilter = query.experiment !== undefined || query.arm !== undefined
    || query.placement !== undefined || query.ref !== undefined;
  type Key = string;
  const keyOf = (source: SourceClass, ref: string | null, label: string | null): Key => `${source}|${ref ?? ''}|${label ?? ''}`;
  const rows = new Map<Key, { row: ReportRow; counts: Map<TrafficClass, Omit<CohortCounts, 'visitToCopyRate'>> }>();
  const ensure = (source: SourceClass, ref: string | null, label: string | null, row: ReportRow) => {
    const key = keyOf(source, ref, label);
    let entry = rows.get(key);
    if (!entry) {
      entry = { row, counts: new Map(classes.map(traffic => [traffic, zero()])) };
      rows.set(key, entry);
    }
    return entry;
  };

  const visible = placements
    .filter(placement => matchesFilters(placement, query) && new Date(placement.registeredAt) < query.to)
    .sort((a, b) => a.experiment.localeCompare(b.experiment) || a.arm.localeCompare(b.arm)
      || a.placement.localeCompare(b.placement) || a.ref.localeCompare(b.ref));
  for (const placement of visible) {
    const { ref, ...registration } = placement;
    ensure('placement', ref, null, { source: 'placement', ref, registration, traffic: {} });
  }
  if (!registryFilter) {
    ensure('direct', null, null, { source: 'direct', traffic: {} });
    ensure('unknown', null, null, { source: 'unknown', traffic: {} });
  }

  const totals = new Map(classes.map(traffic => [traffic, zero()]));
  for (const line of lines) {
    if (!classes.includes(line.traffic)) continue;
    let entry;
    if (line.source === 'placement') {
      entry = rows.get(keyOf('placement', line.ref, null));
      if (!entry) continue;
    } else {
      if (registryFilter) continue;
      entry = line.source === 'utm'
        ? ensure('utm', null, line.label, { source: 'utm', label: line.label ?? 'other', traffic: {} })
        : rows.get(keyOf(line.source, null, null))!;
    }
    add(entry.counts.get(line.traffic)!, line);
    add(totals.get(line.traffic)!, line);
  }

  const ordered = [...rows.values()].sort((a, b) => {
    const order: SourceClass[] = ['placement', 'direct', 'unknown', 'utm'];
    return order.indexOf(a.row.source) - order.indexOf(b.row.source)
      || (a.row.label ?? '').localeCompare(b.row.label ?? '');
  });
  const { from, to, ...filters } = query;
  return {
    schemaVersion: 1,
    interval: { from: from.toISOString(), to: to.toISOString() },
    dataCutoff: cutoff.toISOString(),
    filters,
    coverage,
    rows: ordered.map(({ row, counts }) => ({
      ...row,
      traffic: Object.fromEntries([...counts].map(([traffic, value]) => [traffic, finish(value, coverage.status)])),
    })),
    totals: Object.fromEntries([...totals].map(([traffic, value]) => [traffic, finish(value, coverage.status)])),
  };
}

interface LineRow {
  source_class: SourceClass; placement_ref: string | null; utm_label: string | null; traffic_class: TrafficClass;
  visits: string; converted: string; copies: string; mismatches: string; unmatched: string;
}

/** Reads one consistent snapshot and assembles the report. */
export async function buildReport(pool: pg.Pool, query: ReportQuery): Promise<Report> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query(`SET LOCAL statement_timeout = '30s'`);
    const cutoff = (await client.query<{ now: Date }>('SELECT now() AS now')).rows[0].now;
    // The snapshot is the data cutoff: rows committed after it are invisible.
    // (Comparing receipt times with the cutoff would also drop rows across a
    // small step of the database's wall clock.)
    const params = [query.from, query.to, query.qaLabel ?? null];
    const windowEnd = new Date(Math.min(query.to.getTime() + VISIT_TIMEOUT_MS, cutoff.getTime()));
    const counted = await client.query<LineRow>(`
      WITH cohort AS (
        SELECT DISTINCT ON (visit_id) visit_id, source_class, placement_ref, utm_label, traffic_class, utm_mismatch
        FROM measurement_events
        WHERE kind = 'landing_view' AND observed_at >= $1 AND observed_at < $2
          AND ($3::text IS NULL OR qa_label = $3)
        ORDER BY visit_id, observed_at, event_id
      ),
      copies AS (
        SELECT visit_id, count(*) AS n FROM measurement_events
        WHERE kind = 'prompt_copy_succeeded' AND visit_id IN (SELECT visit_id FROM cohort)
        GROUP BY visit_id
      ),
      cohort_lines AS (
        SELECT c.source_class, c.placement_ref, c.utm_label, c.traffic_class,
               count(*) AS visits, count(p.visit_id) AS converted, coalesce(sum(p.n), 0) AS copies,
               count(*) FILTER (WHERE c.utm_mismatch) AS mismatches, 0 AS unmatched
        FROM cohort c LEFT JOIN copies p USING (visit_id)
        GROUP BY 1, 2, 3, 4
      ),
      unmatched_lines AS (
        SELECT e.source_class, e.placement_ref, e.utm_label, e.traffic_class,
               0 AS visits, 0 AS converted, 0 AS copies, 0 AS mismatches, count(*) AS unmatched
        FROM measurement_events e
        WHERE e.kind = 'prompt_copy_succeeded' AND e.observed_at >= $1 AND e.observed_at < $2
          AND ($3::text IS NULL OR e.qa_label = $3)
          AND NOT EXISTS (
            SELECT 1 FROM measurement_events l
            WHERE l.visit_id = e.visit_id AND l.kind = 'landing_view')
        GROUP BY 1, 2, 3, 4
      )
      SELECT * FROM cohort_lines UNION ALL SELECT * FROM unmatched_lines`, params);
    // Elapsed minutes of the window ([from, window end), the current minute
    // excluded) must each have a heartbeat; error minutes and unavailable
    // intervals anywhere in it count.
    const coverageParams = [query.from, windowEnd];
    const coverageRow = (await client.query<{ uncovered: string; errors: string; first: Date | null }>(`
      SELECT
        (SELECT count(*) FROM generate_series(date_trunc('minute', $1::timestamptz),
                                              date_trunc('minute', $2::timestamptz) - interval '1 minute',
                                              interval '1 minute') AS m(minute)
         WHERE NOT EXISTS (SELECT 1 FROM measurement_minutes c WHERE c.minute = m.minute)) AS uncovered,
        (SELECT count(*) FROM measurement_collector_errors e
         WHERE e.minute >= date_trunc('minute', $1::timestamptz) AND e.minute < $2) AS errors,
        (SELECT min(minute) FROM measurement_minutes) AS first`, coverageParams)).rows[0];
    const unavailable = (await client.query<{ starts_at: Date; ends_at: Date; reason: string }>(`
      SELECT starts_at, ends_at, reason FROM measurement_unavailable
      WHERE starts_at < $2 AND ends_at > $1 ORDER BY starts_at, id`, [query.from, new Date(query.to.getTime() + VISIT_TIMEOUT_MS)])).rows;
    const placements = await listPlacements(client);
    await client.query('COMMIT');

    const uncoveredMinutes = Number(coverageRow.uncovered);
    const collectorErrorMinutes = Number(coverageRow.errors);
    const coverage: Coverage = {
      status: coverageStatus({ uncoveredMinutes, collectorErrorMinutes, unavailableCount: unavailable.length, to: query.to, cutoff }),
      firstCoveredAt: coverageRow.first ? coverageRow.first.toISOString() : null,
      checkedThrough: windowEnd.toISOString(),
      uncoveredMinutes,
      collectorErrorMinutes,
      unavailable: unavailable.map(row => ({ from: row.starts_at.toISOString(), to: row.ends_at.toISOString(), reason: row.reason })),
    };
    const lines: CountLine[] = counted.rows.map(row => ({
      source: row.source_class, ref: row.placement_ref, label: row.utm_label, traffic: row.traffic_class,
      visits: Number(row.visits), convertedVisits: Number(row.converted), copyActions: Number(row.copies),
      unmatchedCopies: Number(row.unmatched), utmMismatchVisits: Number(row.mismatches),
    }));
    return assembleReport({ query, cutoff, placements, lines, coverage });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
