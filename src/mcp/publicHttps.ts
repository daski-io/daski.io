import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

/**
 * Requests this server makes to an address a third party chose, such as a
 * provider's agent card and A2A endpoint: public HTTPS only.
 *
 * The URL must be credential-free HTTPS on port 443. Its host is resolved
 * once, within five seconds, and every address it resolves to must be public:
 * outside the gateway's own list of non-public ranges, and for IPv6 inside
 * global unicast (2000::/3). The connection then goes to the first of those
 * addresses and no other, so a second lookup cannot point it somewhere else.
 * Redirects are not followed, the body is read up to a limit, and the
 * caller's signal bounds the time. Gateway calls do not use this: the gateway
 * is this site's own.
 */
export class PublicHttpsError extends Error {
  /** url and address: refused, never sent. unresolved: the name did not resolve now. too-large: the answer was cut off. */
  readonly reason: 'url' | 'address' | 'unresolved' | 'too-large';
  constructor(reason: PublicHttpsError['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}

const nonPublicV4 = new BlockList();
const nonPublicV6 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) nonPublicV4.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48],
  ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16],
  ['3fff::', 20], ['5f00::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) nonPublicV6.addSubnet(network, prefix, 'ipv6');
const globalUnicastV6 = new BlockList();
globalUnicastV6.addSubnet('2000::', 3, 'ipv6');

/** True for anything that is not a public unicast address, including what is not an address at all. */
export function isNonPublicAddress(input: string): boolean {
  const address = input.replace(/^\[|\]$/g, '');
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 4) return nonPublicV4.check(address, 'ipv4');
  return !globalUnicastV6.check(address, 'ipv6') || nonPublicV6.check(address, 'ipv6');
}

/** A credential-free HTTPS URL on port 443 whose host, when it is an address, is public; otherwise PublicHttpsError. */
export function publicHttpsUrl(raw: unknown, maxLength = 2_048): URL {
  let url: URL;
  try {
    if (typeof raw !== 'string' || raw.length > maxLength) throw new Error('invalid');
    url = new URL(raw);
  } catch {
    throw new PublicHttpsError('url', 'not an absolute URL of acceptable length');
  }
  if (url.protocol !== 'https:') throw new PublicHttpsError('url', 'not HTTPS');
  if (url.username || url.password) throw new PublicHttpsError('url', 'carries credentials');
  // The URL parser leaves the port empty for https on 443, written or not.
  if (url.port !== '') throw new PublicHttpsError('url', 'not on port 443');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isNonPublicAddress(host)) throw new PublicHttpsError('address', 'not a public address');
  return url;
}

export interface ResolvedAddress { address: string; family: number }
export type Resolve = (hostname: string) => Promise<ResolvedAddress[]>;
export interface PublicRequest {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
  /** The largest body read; a longer one fails with PublicHttpsError('too-large'). */
  maxBytes: number;
}
export interface PublicReply { status: number; headers: Headers; body: Buffer }
/** Sends a checked request to the one address given, never to another the host may resolve to. */
export type Send = (url: URL, request: PublicRequest, address: ResolvedAddress) => Promise<PublicReply>;
export type PublicHttps = (url: string, request: PublicRequest) => Promise<PublicReply>;

const resolveAll: Resolve = hostname => dnsLookup(hostname, { all: true, verbatim: true });
/** How long a name may take to resolve. */
export const RESOLVE_TIMEOUT_MS = 5_000;

/** A lookup that answers with the checked address whatever it is asked, so the connection cannot reach another. */
export function pinnedLookup(selected: ResolvedAddress): LookupFunction {
  return (_hostname, options, callback) => {
    if ((options as { all?: boolean }).all) {
      (callback as unknown as (error: null, addresses: ResolvedAddress[]) => void)(null, [selected]);
    } else {
      callback(null, selected.address, selected.family);
    }
  };
}

function tooLarge(): PublicHttpsError {
  return new PublicHttpsError('too-large', 'the response is larger than this server reads');
}

/**
 * A sender over node:https to the pinned address, with SNI and certificate
 * checks for the URL's host. `ca` replaces the trusted certificate
 * authorities; only tests pass one.
 */
export function createPinnedSend({ ca }: { ca?: string | Buffer } = {}): Send {
  return (url, request, address) => new Promise<PublicReply>((resolve, reject) => {
    const outgoing = httpsRequest(url, {
      ...(ca === undefined ? {} : { ca }),
      method: request.method,
      headers: { ...request.headers, ...(request.body === undefined ? {} : { 'content-length': String(Buffer.byteLength(request.body)) }) },
      signal: request.signal,
      lookup: pinnedLookup(address),
      // A connection of its own: a pooled socket would skip the check above.
      agent: false,
    }, incoming => {
      const declared = Number(incoming.headers['content-length']);
      if (Number.isFinite(declared) && declared > request.maxBytes) {
        incoming.destroy();
        reject(tooLarge());
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      incoming.on('data', (chunk: Buffer) => {
        size += chunk.byteLength;
        if (size > request.maxBytes) {
          incoming.destroy();
          reject(tooLarge());
          return;
        }
        chunks.push(chunk);
      });
      incoming.once('error', reject);
      incoming.once('end', () => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, String(item));
        }
        resolve({ status: incoming.statusCode ?? 502, headers, body: Buffer.concat(chunks) });
      });
    });
    outgoing.once('error', reject);
    if (request.body !== undefined) outgoing.write(request.body);
    outgoing.end();
  });
}

/** The default sender, trusting the system's certificate authorities. */
export const pinnedSend: Send = createPinnedSend();

/**
 * The public-HTTPS client. Tests replace how names resolve and how the
 * checked request is sent; the URL and address checks always run.
 */
export function createPublicHttps({ resolve = resolveAll, send = pinnedSend, resolveTimeoutMs = RESOLVE_TIMEOUT_MS }:
  { resolve?: Resolve; send?: Send; resolveTimeoutMs?: number } = {}): PublicHttps {
  return async (raw, request) => {
    const url = publicHttpsUrl(raw);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const family = isIP(host);
    let addresses: ResolvedAddress[];
    try {
      addresses = family ? [{ address: host, family }] : await withDeadline(resolve(host), resolveTimeoutMs, request.signal);
    } catch {
      throw new PublicHttpsError('unresolved', 'the host does not resolve');
    }
    if (addresses.length === 0 || addresses.some(({ address }) => isNonPublicAddress(address))) {
      throw new PublicHttpsError('address', 'the host resolves to an address that is not public');
    }
    const reply = await send(url, request, addresses[0]!);
    if (reply.body.byteLength > request.maxBytes) throw tooLarge();
    return reply;
  };
}

/**
 * The promise's value, or a rejection once `ms` pass or the signal aborts.
 * The timer keeps the process alive until then, unlike AbortSignal.timeout's.
 */
function withDeadline<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', stop); reject(new Error('the lookup did not finish in time')); };
    const timer = setTimeout(stop, ms);
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => { clearTimeout(timer); signal.removeEventListener('abort', stop); });
  });
}
