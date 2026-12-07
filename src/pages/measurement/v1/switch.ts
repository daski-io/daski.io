import type { APIRoute } from 'astro';
import { authorize, json, readJson } from '../../../lib/measurement/http.ts';
import { measurementRuntime } from '../../../lib/measurement/runtime.ts';
import { readEnabled, writeEnabled } from '../../../lib/measurement/store.ts';

export const prerender = false;

/**
 * GET (report or admin token): whether measurement is on. PUT (admin token)
 * {"enabled": false}: turns first-party collection and the GA4 tag off on
 * every instance within about 20 seconds, without a deploy and without
 * touching browsing, prompt copying or checkout. {"enabled": true} turns them
 * back on. Minutes while it is off count as uncovered.
 */
export const ALL: APIRoute = async ({ request }) => {
  if (request.method !== 'GET' && request.method !== 'PUT') return json(405, { error: 'use GET or PUT' }, { allow: 'GET, PUT' });
  const runtime = measurementRuntime();
  const denied = authorize(request, runtime, request.method === 'GET' ? 'report' : 'admin');
  if (denied) return denied;
  try {
    const pool = await runtime.database();
    if (request.method === 'GET') return json(200, { enabled: await readEnabled(pool) });
    const body = await readJson(request, 256);
    if ('error' in body) return body.error;
    const value = body.value as { enabled?: unknown } | null;
    if (typeof value !== 'object' || value === null || Object.keys(value).length !== 1 || typeof value.enabled !== 'boolean') {
      return json(400, { error: 'the body must be {"enabled": true} or {"enabled": false}' });
    }
    await writeEnabled(pool, value.enabled);
    runtime.setEnabled(value.enabled);
    return json(200, { enabled: value.enabled });
  } catch (error) {
    console.error(`measurement switch: ${error instanceof Error ? error.message : String(error)}`);
    return json(503, { error: 'the measurement database is unavailable' });
  }
};
