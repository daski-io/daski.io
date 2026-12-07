// HTTP helpers for the measurement routes. Node only.
import { normalizeAddress, EDGE_CLIENT_HEADER, EDGE_SECRET_HEADER } from '../../mcp/clientAddress.ts';
import { timingSafeEqual } from 'node:crypto';
import { bearerMatches } from './classify.ts';
import type { MeasurementRuntime } from './runtime.ts';

const NO_STORE = { 'cache-control': 'no-store' };

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...headers },
  });
}

export function empty(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers: { ...NO_STORE, ...headers } });
}

export type Access = 'admin' | 'report';

/**
 * Bearer authentication. Without a configured token the route does not exist
 * (404); a missing or wrong token is 401; a configured token without a
 * database is 503. The admin token also reads.
 */
export function authorize(request: Request, runtime: MeasurementRuntime, access: Access): Response | null {
  const { adminToken, reportToken } = runtime.config;
  const tokens = access === 'admin' ? [adminToken] : [adminToken, reportToken];
  if (tokens.every(token => token === null)) return json(404, { error: 'not found' });
  if (!bearerMatches(request.headers.get('authorization'), tokens)) {
    return json(401, { error: 'a valid bearer token is required' }, { 'www-authenticate': 'Bearer' });
  }
  if (!runtime.pool) return json(503, { error: 'the measurement database is not configured' });
  return null;
}

/** Reads a JSON body of at most maxBytes; null when it is larger, absent or not JSON. */
export async function readJson(request: Request, maxBytes: number): Promise<{ value: unknown } | { error: Response }> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return { error: json(413, { error: `the body may be at most ${maxBytes} bytes` }) };
  const reader = request.body?.getReader();
  if (!reader) return { error: json(400, { error: 'a JSON body is required' }) };
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { error: json(413, { error: `the body may be at most ${maxBytes} bytes` }) };
    }
    chunks.push(value);
  }
  try {
    return { value: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { error: json(400, { error: 'the body must be JSON' }) };
  }
}

/**
 * The rate-limit key of a collector request, decided like MCP admission.
 * Behind the edge (EDGE_SECRET configured) it is the address Cloudflare names;
 * a request without the edge's secret (one that bypassed Cloudflare) shares a
 * single bucket, because any address it carries is the sender's own claim.
 * Without a configured edge (a local run) it is Astro's client address.
 */
export function collectorClient(request: Request, clientAddress: string | undefined, edgeSecret: string | null): string {
  if (edgeSecret) {
    const presented = Buffer.from(request.headers.get(EDGE_SECRET_HEADER) ?? '');
    const expected = Buffer.from(edgeSecret);
    if (presented.length === expected.length && timingSafeEqual(presented, expected)) {
      return normalizeAddress(request.headers.get(EDGE_CLIENT_HEADER)) || 'edge';
    }
    return 'without-edge';
  }
  return normalizeAddress(clientAddress) || 'unknown';
}

/** A fixed-window limit per client, in memory. */
export class WindowLimiter {
  private readonly windows = new Map<string, { start: number; used: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxClients: number;

  constructor(limit: number, windowMs: number, maxClients = 50_000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxClients = maxClients;
  }

  take(client: string, amount: number, now = Date.now()): boolean {
    let window = this.windows.get(client);
    if (!window || now - window.start >= this.windowMs) {
      if (this.windows.size >= this.maxClients) this.prune(now);
      window = { start: now, used: 0 };
      this.windows.set(client, window);
    }
    if (window.used + amount > this.limit) return false;
    window.used += amount;
    return true;
  }

  private prune(now: number) {
    for (const [client, window] of this.windows) if (now - window.start >= this.windowMs) this.windows.delete(client);
    // Under a flood of distinct clients the oldest entries go first.
    while (this.windows.size >= this.maxClients) this.windows.delete(this.windows.keys().next().value!);
  }
}
