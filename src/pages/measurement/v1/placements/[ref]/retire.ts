import type { APIRoute } from 'astro';
import { authorize, json, readJson } from '../../../../../lib/measurement/http.ts';
import { measurementRuntime } from '../../../../../lib/measurement/runtime.ts';
import { isPlacementRef } from '../../../../../lib/measurement/schema.ts';
import { retirePlacement } from '../../../../../lib/measurement/store.ts';

export const prerender = false;

/**
 * POST (admin token): retire a reference. Later entries with it count as
 * unknown; its registration and the visits it already attributed stay. An
 * optional JSON body {"reason": "..."} is kept with it. Retiring again returns
 * the retired registration unchanged.
 */
export const ALL: APIRoute = async ({ request, params }) => {
  if (request.method !== 'POST') return json(405, { error: 'use POST' }, { allow: 'POST' });
  const runtime = measurementRuntime();
  const denied = authorize(request, runtime, 'admin');
  if (denied) return denied;
  const ref = params.ref ?? '';
  if (!isPlacementRef(ref)) return json(400, { error: 'ref is not a well-formed reference' });
  let reason: string | null = null;
  if (request.headers.get('content-length') !== '0' && request.body) {
    const body = await readJson(request, 2 * 1024);
    if ('error' in body) return body.error;
    const value = body.value as { reason?: unknown } | null;
    if (typeof value !== 'object' || value === null || Array.isArray(value)
        || Object.keys(value).some(key => key !== 'reason')
        || (value.reason !== undefined && (typeof value.reason !== 'string' || value.reason.length > 500))) {
      return json(400, { error: 'the body may only be {"reason": "<up to 500 characters>"}' });
    }
    reason = (value.reason as string | undefined)?.trim() || null;
  }
  try {
    const placement = await retirePlacement(await runtime.database(), ref, reason);
    return placement ? json(200, { placement }) : json(404, { error: `ref ${ref} is not registered` });
  } catch (error) {
    console.error(`measurement registry: ${error instanceof Error ? error.message : String(error)}`);
    return json(503, { error: 'the measurement database is unavailable' });
  }
};
