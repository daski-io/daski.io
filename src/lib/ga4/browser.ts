// Loads GA4 in the browser; the shared layout includes it on every page.
//
// It reads the measurement ID from #daski-ga4 and loads gtag.js once the page
// is visible (a prerendered page waits for activation). Nothing here can throw
// into the page: a blocked or failed tag leaves browsing as it is.
import { analyticsOptOut, gtagCommands, sanitizeLocation, sanitizeReferrer } from './tag.ts';

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag; }
}

function measurementId(): string | null {
  try {
    const element = document.getElementById('daski-ga4');
    return element?.textContent ? (JSON.parse(element.textContent) as { id: string }).id : null;
  } catch {
    return null;
  }
}

function whenVisible(then: () => void): void {
  const ready = () => document.visibilityState === 'visible'
    && !(document as Document & { prerendering?: boolean }).prerendering;
  if (ready()) {
    then();
    return;
  }
  let done = false;
  const check = () => {
    if (done || !ready()) return;
    done = true;
    document.removeEventListener('visibilitychange', check);
    document.removeEventListener('prerenderingchange', check);
    then();
  };
  document.addEventListener('visibilitychange', check);
  document.addEventListener('prerenderingchange', check);
}

function load(id: string): void {
  try {
    if (analyticsOptOut(navigator as Navigator & { globalPrivacyControl?: unknown },
      (window as Window & { doNotTrack?: unknown }).doNotTrack)) return;
    window.dataLayer = window.dataLayer || [];
    // gtag.js reads the arguments object itself, so this must not be an array.
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    for (const command of gtagCommands(id, sanitizeLocation(location.href), sanitizeReferrer(document.referrer))) {
      window.gtag(...command);
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(script);
  } catch {
    // GA4 only.
  }
}

const id = measurementId();
if (id) whenVisible(() => load(id));
