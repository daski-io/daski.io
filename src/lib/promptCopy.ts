export const PROMPT_PLACEMENTS = ['home', 'agents', 'service'] as const;
export type PromptPlacement = typeof PROMPT_PLACEMENTS[number];

export const PROMPT_SOURCES = [
  'reddit', 'x', 'farcaster', 'circle', 'near', 'ethglobal', 'partner', 'email', 'direct', 'other',
];
export const PROMPT_CREATIVES = [
  'offer', 'demo', 'workflow', 'merch', 'inference', 'control', 'untagged', 'other',
];

function dimension(value: string | null, allowed: readonly string[], fallback: string): string {
  if (!value) return fallback;
  return allowed.includes(value) ? value : 'other';
}

export function promptCopyPath(placement: PromptPlacement, search: string): string {
  const query = new URLSearchParams(search);
  const source = dimension(query.get('utm_source'), PROMPT_SOURCES, 'direct');
  const creative = dimension(query.get('utm_content'), PROMPT_CREATIVES, 'untagged');
  return `/events/prompt-copy/${placement}/${source}/${creative}`;
}

/**
 * Tells the page's campaign measurement (src/lib/measurement/browser.ts) that
 * the setup prompt was written to the clipboard: it records the copy in the
 * tab's visit and sends GA4's prompt_copy_succeeded.
 */
export function announcePromptCopy(): void {
  try {
    window.dispatchEvent(new CustomEvent('daski:prompt-copy'));
  } catch {
    // Measurement only.
  }
}

export async function recordPromptCopy(placement: PromptPlacement): Promise<void> {
  try {
    await fetch(promptCopyPath(placement, window.location.search), {
      method: 'POST',
      mode: 'same-origin',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
    });
  } catch {
    // The clipboard operation has already succeeded if measurement is unavailable.
  }
}
