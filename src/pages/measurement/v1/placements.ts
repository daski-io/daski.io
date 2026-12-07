import type { APIRoute } from 'astro';
import { authorize, json, readJson } from '../../../lib/measurement/http.ts';
import { parsePlacementInput } from '../../../lib/measurement/registry.ts';
import { measurementRuntime } from '../../../lib/measurement/runtime.ts';
import { isPlacementRef } from '../../../lib/measurement/schema.ts';
import { listPlacements, registerPlacement } from '../../../lib/measurement/store.ts';

export const prerender = false;

/**
 * GET (report or admin token): every registration, or one with ?ref=, to
 * verify a reference before publishing it. POST (admin token): register a
 * placement; repeating an identical registration returns it, any other
 * binding of a registered reference or a second active reference for the same
 * experiment, arm and placement is refused with 409.
 */
export const ALL: APIRoute = async ({ request, url }) => {
  if (request.method !== 'GET' && request.method !== 'POST') return json(405, { error: 'use GET or POST' }, { allow: 'GET, POST' });
  const runtime = measurementRuntime();
  const denied = authorize(request, runtime, request.method === 'GET' ? 'report' : 'admin');
  if (denied) return denied;
  try {
    const pool = await runtime.database();
    if (request.method === 'GET') {
      const ref = url.searchParams.get('ref');
      if (ref !== null) {
        if (!isPlacementRef(ref)) return json(400, { error: 'ref is not a well-formed reference' });
        const [placement] = await listPlacements(pool, ref);
        return placement ? json(200, { placement }) : json(404, { error: `ref ${ref} is not registered` });
      }
      return json(200, { placements: await listPlacements(pool) });
    }
    const body = await readJson(request, 8 * 1024);
    if ('error' in body) return body.error;
    const input = parsePlacementInput(body.value);
    if (typeof input === 'string') return json(400, { error: input });
    const result = await registerPlacement(pool, input);
    if (result.status === 'conflict') return json(409, { error: result.message, placement: result.placement });
    return json(result.status === 'created' ? 201 : 200, { placement: result.placement, created: result.status === 'created' });
  } catch (error) {
    console.error(`measurement registry: ${error instanceof Error ? error.message : String(error)}`);
    return json(503, { error: 'the measurement database is unavailable' });
  }
};
