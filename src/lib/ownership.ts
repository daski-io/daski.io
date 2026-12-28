// Sellers owned by someone at Daski are disclosed as such on their profile.
// The seller is recognized by the domain it serves its cards from, which no
// other seller controls; a name proves nothing.
const FOUNDER_OWNED_DOMAIN = 'bluetgroup.com';

export function ownershipDisclosure(agentCardUrl: string, sellerName: string): string | null {
  let host: string;
  try {
    host = new URL(agentCardUrl).hostname;
  } catch {
    return null;
  }
  return host === FOUNDER_OWNED_DOMAIN || host.endsWith(`.${FOUNDER_OWNED_DOMAIN}`)
    ? `${sellerName} is owned by Daski's founder.`
    : null;
}
