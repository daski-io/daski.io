// GA4 settings from the process environment. Pure: tests pass an env.
import { DEFAULT_GA4_MEASUREMENT_ID, isGa4MeasurementId } from './ga.ts';
import type { NetworkId } from '../chains.ts';

/** What the shared layout tells the browser runtime (browser.ts). */
export interface PageMeasurement {
  /** GA4 measurement ID to load. */
  ga: string;
}

type Env = Record<string, string | undefined>;

/**
 * GA4 runs on the mainnet site with the production property unless
 * GA4_MEASUREMENT_ID names another property or is "off". The testnet site
 * loads GA4 only when GA4_MEASUREMENT_ID names a property explicitly, so
 * sandbox traffic never reaches the production property by default.
 */
export function resolveGa4MeasurementId(env: Env, network: NetworkId): string | null {
  const value = env.GA4_MEASUREMENT_ID?.trim();
  const fallback = network === 'mainnet' ? DEFAULT_GA4_MEASUREMENT_ID : null;
  if (!value) return fallback;
  if (value.toLowerCase() === 'off') return null;
  if (isGa4MeasurementId(value)) return value;
  console.error('GA4_MEASUREMENT_ID must be a G- measurement ID or "off"; ignoring it');
  return fallback;
}

let resolved: { network: NetworkId; id: string | null } | null = null;

/** The page configuration for this instance, or null when GA4 is off. */
export function pageMeasurement(network: NetworkId): PageMeasurement | null {
  if (resolved?.network !== network) {
    const env = (globalThis as { process?: { env?: Env } }).process?.env ?? {};
    resolved = { network, id: resolveGa4MeasurementId(env, network) };
  }
  return resolved.id ? { ga: resolved.id } : null;
}
