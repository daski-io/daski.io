import type { APIRoute } from 'astro';
import { authorize, json, readJson } from '../../../lib/measurement/http.ts';
import { parseReportQuery } from '../../../lib/measurement/report.ts';
import { measurementRuntime } from '../../../lib/measurement/runtime.ts';
import { markUnavailable } from '../../../lib/measurement/store.ts';

export const prerender = false;

/**
 * POST (admin token) {"from": "...Z", "to": "...Z", "reason": "..."}: marks
 * an interval whose measurement failed. Every report overlapping it shows
 * incomplete coverage and no rates. Marks are kept; a mark is never removed.
 */
export const ALL: APIRoute = async ({ request }) => {
  if (request.method !== 'POST') return json(405, { error: 'use POST' }, { allow: 'POST' });
  const runtime = measurementRuntime();
  const denied = authorize(request, runtime, 'admin');
  if (denied) return denied;
  const body = await readJson(request, 2 * 1024);
  if ('error' in body) return body.error;
  const { from, to, reason, ...rest } = (body.value ?? {}) as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return json(400, { error: 'the body may only have from, to and reason' });
  const interval = parseReportQuery(new URLSearchParams({ from: String(from ?? ''), to: String(to ?? '') }));
  if (typeof interval === 'string') return json(400, { error: interval });
  if (typeof reason !== 'string' || reason.trim().length === 0 || reason.length > 500) {
    return json(400, { error: 'reason must be 1-500 characters' });
  }
  try {
    return json(201, { unavailable: await markUnavailable(await runtime.database(), interval.from, interval.to, reason.trim()) });
  } catch (error) {
    console.error(`measurement unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return json(503, { error: 'the measurement database is unavailable' });
  }
};
