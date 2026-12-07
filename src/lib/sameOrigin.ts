// Browser fetch metadata survives TLS termination and a no-referrer policy.
// Older browsers can establish same-origin through their Origin header.
export function isSameOriginRequest(request: Request): boolean {
  const url = new URL(request.url);
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  const explicitOrigin = origin !== null && origin !== 'null';
  if (site !== null && site !== 'same-origin') return false;
  if (explicitOrigin && origin !== url.origin) return false;
  return site === 'same-origin' || explicitOrigin;
}
