// The measurement runtime of one server process: its database pool, schema
// migration, the runtime switch and the coverage heartbeat. Node only.
//
// Nothing here waits on the database while rendering a page: the switch is
// read in the background every 20 seconds, and a page uses the last value
// read. Until it is first read (a start, or a database unreachable since the
// start) measurement counts as off, so a switch set to off stays off.
import pg from 'pg';
import { networkConfig } from '../network.ts';
import { resolveMeasurementConfig, type MeasurementConfig } from './config.ts';
import { migrate, readEnabled, recordCollectorErrorMinutes, recordCoveredMinute } from './store.ts';
import type { PageMeasurement, Surface } from './schema.ts';

const TICK_MS = 20_000;

// Minutes in which this process's collector failed to store a batch. They
// are written once the database answers again, so a short outage shows as
// incomplete coverage even when the browsers' retries recover every event.
const errorMinutes = new Set<number>();

export function noteCollectorError(now = Date.now()): void {
  errorMinutes.add(Math.floor(now / 60_000) * 60_000);
}

export class MeasurementRuntime {
  readonly config: MeasurementConfig;
  readonly pool: pg.Pool | null;
  private ready: Promise<void> | null = null;
  /** The switch as last read; null until the first read. */
  private enabled: boolean | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(config: MeasurementConfig, pool?: pg.Pool | null) {
    this.config = config;
    this.pool = pool !== undefined ? pool : config.databaseUrl ? new pg.Pool({
      connectionString: config.databaseUrl,
      max: 5,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 3_000,
      statement_timeout: 5_000,
      application_name: 'daski-website-measurement',
    }) : null;
    // An idle client's error (a database restart) must not crash the site.
    this.pool?.on('error', error => console.error(`measurement database: ${error.message}`));
  }

  /** The schema, migrated once per process; a failure is retried by the next caller. */
  async database(): Promise<pg.Pool> {
    if (!this.pool) throw new Error('measurement database is not configured');
    this.ready ??= migrate(this.pool).catch(error => {
      this.ready = null;
      throw error;
    });
    await this.ready;
    return this.pool;
  }

  /** First-party collection: configured and read as on. */
  get collecting(): boolean {
    return this.pool !== null && this.enabled === true;
  }

  /** Configured, but the switch has not been read yet. */
  get switchUnknown(): boolean {
    return this.pool !== null && this.enabled === null;
  }

  /** Reads the switch and records a covered minute while collecting. Exported for tests. */
  async tick(): Promise<void> {
    if (!this.pool) return;
    try {
      const pool = await this.database();
      this.enabled = await readEnabled(pool);
      if (errorMinutes.size > 0) {
        const minutes = [...errorMinutes];
        await recordCollectorErrorMinutes(pool, minutes.map(minute => new Date(minute)));
        for (const minute of minutes) errorMinutes.delete(minute);
      }
      if (this.enabled) await recordCoveredMinute(pool);
    } catch (error) {
      // The minute stays uncovered, which the report shows.
      console.error(`measurement heartbeat: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  start(): void {
    if (!this.pool || this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.pool?.end();
  }

  /** What a page tells the browser runtime. While a database is configured, GA4 follows the switch too. */
  page(surface: Surface | null, service: string | null): PageMeasurement {
    this.start();
    return {
      collect: this.collecting,
      surface,
      service: surface === 'service' ? service : null,
      ga: this.pool === null || this.enabled === true ? this.config.ga4MeasurementId : null,
    };
  }
}

let runtime: MeasurementRuntime | null = null;

export function measurementRuntime(): MeasurementRuntime {
  if (!runtime) {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
    runtime = new MeasurementRuntime(resolveMeasurementConfig(env, networkConfig().id));
  }
  return runtime;
}

/** Tests replace the process runtime (for example with one whose database is unreachable). */
export function useMeasurementRuntime(replacement: MeasurementRuntime | null): void {
  runtime = replacement;
}
