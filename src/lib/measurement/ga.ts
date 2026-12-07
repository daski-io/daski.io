// Google Analytics 4 (gtag.js) helpers. Pure: the browser runtime applies them.
//
// GA4 receives only sanitized page locations (origin, path, UTM tags and a
// well-formed placement reference) and referrer origins. Advertising storage
// and signals stay off everywhere; analytics storage is denied by default in
// the regions whose rules require a choice before analytics cookies, where
// GA4 receives cookieless measurement instead. A browser that sends Global
// Privacy Control or Do Not Track does not load the tag at all.
/** A placement reference: 1-64 lower-case letters, digits and inner hyphens. */
const PLACEMENT_REF = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** The production property's measurement ID, on the mainnet site only. */
export const DEFAULT_GA4_MEASUREMENT_ID = 'G-PSCGLVFHHW';
const MEASUREMENT_ID = /^G-[A-Z0-9]{4,20}$/;
export const isGa4MeasurementId = (value: string) => MEASUREMENT_ID.test(value);

/** Query parameters kept in the location GA4 receives. */
const KEPT_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const KEPT_VALUE_MAX = 100;

export function sanitizeLocation(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return '';
  }
  const kept = new URLSearchParams();
  for (const name of KEPT_PARAMS) {
    const value = url.searchParams.get(name);
    if (value) kept.set(name, value.slice(0, KEPT_VALUE_MAX));
  }
  const refs = url.searchParams.getAll('ref');
  if (refs.length === 1 && PLACEMENT_REF.test(refs[0])) kept.set('ref', refs[0]);
  const query = kept.toString();
  return `${url.origin}${url.pathname}${query ? `?${query}` : ''}`;
}

/** The referrer's origin only, or "" when there is none or it is not a web URL. */
export function sanitizeReferrer(referrer: string): string {
  if (!referrer) return '';
  try {
    const url = new URL(referrer);
    return url.protocol === 'https:' || url.protocol === 'http:' ? `${url.origin}/` : '';
  } catch {
    return '';
  }
}

/** Global Privacy Control or Do Not Track: the tag is not loaded. */
export function analyticsOptOut(navigatorLike: { globalPrivacyControl?: unknown; doNotTrack?: unknown }, windowDoNotTrack?: unknown): boolean {
  return navigatorLike.globalPrivacyControl === true
    || navigatorLike.doNotTrack === '1' || navigatorLike.doNotTrack === 'yes'
    || windowDoNotTrack === '1';
}

/** EEA, United Kingdom and Switzerland (ISO 3166-1 alpha-2): analytics storage is denied by default. */
export const CONSENT_REQUIRED_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT',
  'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
];

/** The gtag commands that set consent defaults and configure the property, in order. */
export function gtagCommands(measurementId: string, location: string, referrer: string): unknown[][] {
  return [
    ['consent', 'default', {
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted',
    }],
    ['consent', 'default', { analytics_storage: 'denied', region: CONSENT_REQUIRED_REGIONS }],
    // Set for every later event (prompt_copy_succeeded, enhanced measurement), not only the page view.
    ['set', { page_location: location, page_referrer: referrer }],
    ['js', new Date()],
    ['config', measurementId, {
      page_location: location,
      page_referrer: referrer,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    }],
  ];
}

export const PROMPT_COPY_EVENT = 'prompt_copy_succeeded';
