import type { APIRoute } from 'astro';
import { issueQaToken, isQaLabel } from '../../../lib/measurement/classify.ts';
import { authorize, json, readJson } from '../../../lib/measurement/http.ts';
import { measurementRuntime } from '../../../lib/measurement/runtime.ts';

export const prerender = false;

const MAX_HOURS = 7 * 24;

/**
 * POST (admin token) {"label": "release-qa-1", "hours": 24}: a signed QA
 * token. A QA session opens a page with ?daski_qa=<token> (with or without a
 * placement's tags); every event of that tab's visits counts under QA with
 * the label, never as a customer. Tokens expire after at most seven days.
 */
export const ALL: APIRoute = async ({ request }) => {
  if (request.method !== 'POST') return json(405, { error: 'use POST' }, { allow: 'POST' });
  const runtime = measurementRuntime();
  const denied = authorize(request, runtime, 'admin');
  if (denied) return denied;
  const body = await readJson(request, 1024);
  if ('error' in body) return body.error;
  const { label, hours = 24, ...rest } = (body.value ?? {}) as { label?: unknown; hours?: unknown };
  if (Object.keys(rest).length > 0) return json(400, { error: 'the body may only have label and hours' });
  if (!isQaLabel(label)) return json(400, { error: 'label must be 1-40 lower-case letters, digits or hyphens' });
  if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > MAX_HOURS) {
    return json(400, { error: `hours must be a whole number from 1 to ${MAX_HOURS}` });
  }
  const expiresAt = new Date(Date.now() + hours * 60 * 60_000);
  return json(201, { label, expiresAt: expiresAt.toISOString(), token: issueQaToken(runtime.config.adminToken!, label, expiresAt), param: 'daski_qa' });
};
