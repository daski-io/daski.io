// Measurement settings from the process environment. Pure: tests pass an env.
import { DEFAULT_GA4_MEASUREMENT_ID, isGa4MeasurementId } from './ga.ts';
import type { NetworkId } from '../chains.ts';

export interface MeasurementConfig {
  /** Postgres URL of the website's measurement database; null turns first-party measurement off. */
  databaseUrl: string | null;
  /** Bearer token for registry changes, QA tokens, the switch and unavailable intervals; also reads. */
  adminToken: string | null;
  /** Bearer token for read-only reports and registry reads. */
  reportToken: string | null;
  /** GA4 measurement ID the pages load, or null. */
  ga4MeasurementId: string | null;
}

type Env = Record<string, string | undefined>;
const TOKEN_MIN = 32;

function read(env: Env, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

function token(env: Env, name: string): string | null {
  const value = read(env, name);
  if (value === null) return null;
  if (value.length < TOKEN_MIN || /\s/.test(value)) {
    console.error(`${name} must be at least ${TOKEN_MIN} characters without spaces; ignoring it`);
    return null;
  }
  return value;
}

/**
 * GA4 runs on the mainnet site with the production property unless
 * GA4_MEASUREMENT_ID names another property or is "off". The testnet site
 * loads GA4 only when GA4_MEASUREMENT_ID names a property explicitly, so
 * sandbox traffic never reaches the production property by default.
 */
function ga4(env: Env, network: NetworkId): string | null {
  const value = read(env, 'GA4_MEASUREMENT_ID');
  if (value === null) return network === 'mainnet' ? DEFAULT_GA4_MEASUREMENT_ID : null;
  if (value.toLowerCase() === 'off') return null;
  if (isGa4MeasurementId(value)) return value;
  console.error(`GA4_MEASUREMENT_ID must be a G- measurement ID or "off"; ignoring it`);
  return network === 'mainnet' ? DEFAULT_GA4_MEASUREMENT_ID : null;
}

export function resolveMeasurementConfig(env: Env, network: NetworkId): MeasurementConfig {
  return {
    databaseUrl: read(env, 'MEASUREMENT_DATABASE_URL'),
    adminToken: token(env, 'MEASUREMENT_ADMIN_TOKEN'),
    reportToken: token(env, 'MEASUREMENT_REPORT_TOKEN'),
    ga4MeasurementId: ga4(env, network),
  };
}
