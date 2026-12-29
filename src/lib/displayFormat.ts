/** A whole number with thousands separators: "12,345". */
export function groupThousands(value: string | number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function atomicUsdc(value: string): string {
  if (!/^\d+$/.test(value)) return value;
  const padded = value.padStart(7, '0');
  const whole = padded.slice(0, -6);
  const fraction = padded.slice(-6).replace(/0+$/, '');
  const groupedWhole = groupThousands(whole);
  return fraction ? `${groupedWhole}.${fraction}` : groupedWhole;
}

// Rounds atomic USDC (6 decimals) half-up to cents and always shows two
// decimals, for payments and totals where sub-cent precision is noise.
export function atomicUsdcCents(value: string): string {
  if (!/^\d+$/.test(value)) return value;
  const cents = ((BigInt(value) + 5_000n) / 10_000n).toString().padStart(3, '0');
  const whole = groupThousands(cents.slice(0, -2));
  return `${whole}.${cents.slice(-2)}`;
}

// A price as people read it: whole amounts without decimals, anything with
// cents with two ("4.80", not "4.8"). Sub-cent precision is kept, never rounded.
export function atomicUsdcPrice(value: string): string {
  const shown = atomicUsdc(value);
  return /\.\d$/.test(shown) ? `${shown}0` : shown;
}

/**
 * A provider's turnaround estimate as people read it: "< 60 seconds" becomes
 * "Under 60 seconds" and "5 to 11 business days" becomes "5–11 business days".
 * Anything else is shown as it is.
 */
export function turnaroundLabel(value: string): string {
  return value
    .trim()
    .replace(/^<\s*(?=\d)/, 'Under ')
    .replace(/(\d)\s*(?:-|–|to)\s*(?=\d)/g, '$1–');
}

/**
 * A card's version of a longer description: its first sentence. One that is
 * too long ends at its first colon or semicolon when what stands before it
 * says enough, otherwise at a word boundary.
 */
export function shortDescription(value: string, maximum = 110): string {
  const paragraph = value.split(/\n/).find((line) => line.trim() !== '') ?? '';
  const clean = paragraph.replace(/\s+/g, ' ').trim();
  const sentence = /^.*?(?<!\b(?:e\.g|i\.e|[A-Z]\.[A-Z]|vs|No))[.!?](?=\s+[A-Z]|$)/.exec(clean)?.[0] ?? clean;
  if (sentence.length <= maximum) return sentence;
  const clause = /^[^:;]+(?=[:;]\s)/.exec(sentence)?.[0];
  if (clause && clause.length >= 20 && clause.length < maximum) return `${clause}.`;
  const cut = sentence.slice(0, maximum - 1);
  const boundary = cut.lastIndexOf(' ');
  return `${(boundary > maximum / 2 ? cut.slice(0, boundary) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

const COMPANY_SUFFIX = /,?\s+(?:L\.?L\.?C|Inc|Ltd|Limited|Corp|Corporation|GmbH|PBC)\.?$/i;

/** A company's everyday name: its legal name without the entity suffix. */
export function companyName(legalName: string): string {
  return legalName.trim().replace(COMPANY_SUFFIX, '') || legalName;
}

/** Up to two letters standing in for a company's logo. */
export function companyInitials(name: string): string {
  const words = companyName(name).split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  return words.slice(0, 2).map((word) => /[\p{L}\p{N}]/u.exec(word)![0]).join('').toUpperCase();
}

export function reputationRate(value: number | null): string {
  if (value === null) return '–';
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2)}%`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.ceil(seconds / 3600)}h`;
  return `${Math.ceil(seconds / 86400)}d`;
}
