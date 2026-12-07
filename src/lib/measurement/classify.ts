// Server-side traffic classification and QA tokens. Node only.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { TrafficClass } from './schema.ts';

// Crawlers, link-preview fetchers, monitors and headless browsers that run
// page scripts. Most of them never run JavaScript and so never reach the
// collector; this catches the ones that do.
const AUTOMATED_AGENT = new RegExp([
  // In-app browsers (LinkedIn, Snapchat, Telegram, DuckDuckGo, Yandex and
  // others) are people, so only the crawler and fetcher tokens are matched.
  '(?<!cu)bot\\b', 'bot/', 'crawl', 'spider', 'slurp', 'preview', 'headless', 'lighthouse', 'pagespeed',
  'facebookexternalhit', 'embedly', 'quora link', 'vkshare', 'whatsapp/', 'phantomjs', 'puppeteer', 'playwright',
  'selenium', 'python', 'curl/', 'wget', 'httpclient', 'okhttp', 'go-http', 'java/', 'node-fetch', 'undici',
  'axios', 'uptime', 'pingdom', 'statuscake',
].join('|'), 'i');

export function isAutomatedAgent(userAgent: string | null): boolean {
  return !userAgent || AUTOMATED_AGENT.test(userAgent);
}

/**
 * QA tokens label authorized test sessions. A token is `<label>.<expiry>.<mac>`:
 * a lower-case label, the expiry in Unix seconds and an HMAC-SHA256 over both,
 * keyed from the admin token. A QA session enters the site with
 * `?daski_qa=<token>`; its events are counted under QA, never as customers.
 */
const LABEL = /^[a-z0-9-]{1,40}$/;
export const isQaLabel = (value: unknown): value is string => typeof value === 'string' && LABEL.test(value);

function qaKey(adminToken: string): Buffer {
  return createHmac('sha256', adminToken).update('daski-measurement-qa-token-v1').digest();
}

function mac(key: Buffer, label: string, expiry: number): string {
  return createHmac('sha256', key).update(`${label}.${expiry}`).digest('base64url');
}

export function issueQaToken(adminToken: string, label: string, expiresAt: Date): string {
  if (!isQaLabel(label)) throw new Error('label must be 1-40 lower-case letters, digits or hyphens');
  const expiry = Math.floor(expiresAt.getTime() / 1000);
  return `${label}.${expiry}.${mac(qaKey(adminToken), label, expiry)}`;
}

/** The QA label of a valid, unexpired token; "unverified" for anything else a QA URL carried. */
export function qaLabel(token: string, adminToken: string | null, now: Date): string {
  const [label, expiryText, presented] = token.split('.');
  const expiry = Number(expiryText);
  if (!adminToken || !isQaLabel(label) || !Number.isSafeInteger(expiry) || !presented) return 'unverified';
  const expected = Buffer.from(mac(qaKey(adminToken), label, expiry));
  const given = Buffer.from(presented);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'unverified';
  return expiry * 1000 > now.getTime() ? label : 'unverified';
}

export interface TrafficInput {
  qa: string | null;
  automated: boolean;
  userAgent: string | null;
}

/** QA first (a QA probe may be an automated browser), then automation, else a customer-eligible browser. */
export function trafficClass(input: TrafficInput, adminToken: string | null, now: Date): { traffic: TrafficClass; qaLabel: string | null } {
  if (input.qa !== null) return { traffic: 'qa', qaLabel: qaLabel(input.qa, adminToken, now) };
  if (input.automated || isAutomatedAgent(input.userAgent)) return { traffic: 'automated', qaLabel: null };
  return { traffic: 'customer', qaLabel: null };
}

/** Constant-time bearer check against any of the configured tokens. */
export function bearerMatches(header: string | null, tokens: readonly (string | null)[]): boolean {
  const match = /^Bearer ([^\s]+)$/.exec(header ?? '');
  if (!match) return false;
  const presented = createHash('sha256').update(match[1]).digest();
  let ok = false;
  for (const token of tokens) {
    if (!token) continue;
    const expected = createHash('sha256').update(token).digest();
    if (timingSafeEqual(presented, expected)) ok = true;
  }
  return ok;
}
