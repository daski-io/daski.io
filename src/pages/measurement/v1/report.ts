import type { APIRoute } from 'astro';
import { authorize, json } from '../../../lib/measurement/http.ts';
import { buildReport, parseReportQuery } from '../../../lib/measurement/report.ts';
import { measurementRuntime } from '../../../lib/measurement/runtime.ts';

export const prerender = false;

/**
 * GET (report or admin token): the read-only campaign readout for an exact
 * half-open UTC interval, ?from=...Z&to=...Z, optionally filtered by
 * experiment, arm, placement, ref and traffic (customer, qa or automated).
 */
export const ALL: APIRoute = async ({ request, url }) => {
  if (request.method !== 'GET') return json(405, { error: 'use GET' }, { allow: 'GET' });
  const runtime = measurementRuntime();
  const denied = authorize(request, runtime, 'report');
  if (denied) return denied;
  const query = parseReportQuery(url.searchParams);
  if (typeof query === 'string') return json(400, { error: query });
  try {
    return json(200, await buildReport(await runtime.database(), query));
  } catch (error) {
    console.error(`measurement report: ${error instanceof Error ? error.message : String(error)}`);
    return json(503, { error: 'the measurement database is unavailable' });
  }
};
