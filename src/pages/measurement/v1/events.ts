import type { APIRoute } from 'astro';
import { networkConfig } from '../../../lib/network.ts';
import { collectorClient, empty, readJson, WindowLimiter } from '../../../lib/measurement/http.ts';
import { referencedRefs, storedEvents } from '../../../lib/measurement/ingest.ts';
import { measurementRuntime, noteCollectorError } from '../../../lib/measurement/runtime.ts';
import { MAX_BATCH_BYTES, parseWireBatch, SCHEMA_VERSION } from '../../../lib/measurement/schema.ts';
import { insertEvents, placementsByRef } from '../../../lib/measurement/store.ts';
import { isSameOriginRequest } from '../../../lib/sameOrigin.ts';

export const prerender = false;

// A browser sends a landing and a few copies per visit; this bounds a
// misbehaving or hostile client without touching ordinary use.
const limiter = new WindowLimiter(120, 60_000);

/**
 * The first-party collector. 204 means the batch is done: stored, already
 * stored, or deliberately dropped (measurement off or not configured, invalid
 * events). 429 and 503 ask the browser to retry the same event IDs later,
 * including while the switch has not been read since the process started.
 */
export const ALL: APIRoute = async ({ request, clientAddress }) => {
  if (request.method !== 'POST') return empty(405, { allow: 'POST' });
  if (!isSameOriginRequest(request)) return empty(403);
  const runtime = measurementRuntime();
  runtime.start();
  if (runtime.switchUnknown) {
    await request.body?.cancel().catch(() => undefined);
    return empty(503, { 'retry-after': '5' });
  }
  if (!runtime.collecting) {
    await request.body?.cancel().catch(() => undefined);
    return empty(204);
  }
  const body = await readJson(request, MAX_BATCH_BYTES);
  if ('error' in body) return empty(body.error.status);
  const parsed = parseWireBatch(body.value);
  if (!parsed) return empty(400);
  const { batch } = parsed;
  if (batch.events.length === 0) return empty(204);
  let address: string | undefined;
  try {
    address = clientAddress;
  } catch {
    address = undefined;
  }
  if (!limiter.take(collectorClient(request, address, networkConfig().edgeSecret), batch.events.length)) {
    return empty(429, { 'retry-after': '60' });
  }
  try {
    const pool = await runtime.database();
    const placements = await placementsByRef(pool, referencedRefs(batch.events));
    const events = storedEvents(batch, {
      receivedAt: new Date(),
      userAgent: request.headers.get('user-agent'),
      adminToken: runtime.config.adminToken,
      placements,
    });
    await insertEvents(pool, events, SCHEMA_VERSION);
    return empty(204);
  } catch (error) {
    console.error(`measurement collector: ${error instanceof Error ? error.message : String(error)}`);
    noteCollectorError();
    return empty(503, { 'retry-after': '30' });
  }
};
