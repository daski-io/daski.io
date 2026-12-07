import type { APIRoute } from 'astro';
import { PROMPT_CREATIVES, PROMPT_PLACEMENTS, PROMPT_SOURCES } from '../../../lib/promptCopy.ts';

export const prerender = false;

export const ALL: APIRoute = ({ request, params }) => {
  const headers = { 'cache-control': 'no-store', allow: 'POST' };
  if (request.method !== 'POST') return new Response(null, { status: 405, headers });

  const url = new URL(request.url);
  // Browser fetch metadata survives TLS termination and a no-referrer policy.
  // Older browsers can establish same-origin through their Origin header.
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const explicitOrigin = origin !== null && origin !== 'null';
  if ((site !== null && site !== 'same-origin') || (explicitOrigin && origin !== url.origin)
      || (site !== 'same-origin' && !explicitOrigin)) {
    return new Response(null, { status: 403, headers });
  }

  const parts = params.dimensions?.split('/') ?? [];
  const [placement, source, creative] = parts;
  if (url.search || parts.length !== 3 || !PROMPT_PLACEMENTS.some(item => item === placement)
      || !PROMPT_SOURCES.includes(source) || !PROMPT_CREATIVES.includes(creative)) {
    return new Response(null, { status: 400, headers });
  }
  // The hosting service's log of this 204 is the event. No application store.
  return new Response(null, { status: 204, headers });
};
