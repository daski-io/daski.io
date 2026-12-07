// Browser runtime for GA4, loaded by the shared layout.
//
// It reads the page's configuration (#daski-measurement), loads gtag.js once
// the page is visible and sends prompt_copy_succeeded after a successful
// setup-prompt copy. Nothing here can throw into the page: a blocked or
// failed tag leaves browsing and copying as they are.
import type { PageMeasurement } from './config.ts';
import { analyticsOptOut, gtagCommands, PROMPT_COPY_EVENT, sanitizeLocation, sanitizeReferrer } from './ga.ts';

/** The DOM event the prompt's Copy button dispatches after the clipboard write succeeds. */
export const PROMPT_COPY_DOM_EVENT = 'daski:prompt-copy';

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer?: unknown[]; gtag?: Gtag; }
}

function readConfig(): PageMeasurement | null {
  try {
    const element = document.getElementById('daski-measurement');
    return element?.textContent ? JSON.parse(element.textContent) as PageMeasurement : null;
  } catch {
    return null;
  }
}

/** Runs `then` once the page is visible and not a prerender. */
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

function loadGa(measurementId: string): Gtag | null {
  try {
    if (analyticsOptOut(navigator as Navigator & { globalPrivacyControl?: unknown },
      (window as Window & { doNotTrack?: unknown }).doNotTrack)) return null;
    window.dataLayer = window.dataLayer || [];
    // gtag.js reads the arguments object itself, so this must not be an array.
    const gtag: Gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag = gtag;
    for (const command of gtagCommands(measurementId, sanitizeLocation(location.href), sanitizeReferrer(document.referrer))) {
      gtag(...command);
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
    document.head.appendChild(script);
    return gtag;
  } catch {
    return null;
  }
}

function start(): void {
  const config = readConfig();
  if (!config?.ga) return;
  let gtag: Gtag | null = null;
  whenVisible(() => { gtag = loadGa(config.ga); });
  window.addEventListener(PROMPT_COPY_DOM_EVENT, () => {
    try {
      gtag?.('event', PROMPT_COPY_EVENT);
    } catch {
      // GA4 only.
    }
  });
}

start();
