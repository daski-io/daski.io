import assert from 'node:assert/strict';
import test from 'node:test';
import { analyticsOptOut, gtagCommands, sanitizeLocation, sanitizeReferrer } from '../src/lib/measurement/ga.ts';
import { resolveGa4MeasurementId } from '../src/lib/measurement/config.ts';

test('GA4 receives a sanitized location and referrer origin, with advertising off', () => {
  assert.equal(
    sanitizeLocation('https://daski.io/service/0xab?utm_source=reddit&ref=paid-offer-a&daski_qa=secret&email=a%40b.c#x'),
    'https://daski.io/service/0xab?utm_source=reddit&ref=paid-offer-a');
  assert.equal(sanitizeLocation('https://daski.io/?ref=a&ref=b'), 'https://daski.io/');
  assert.equal(sanitizeLocation('https://daski.io/?ref=Bad!'), 'https://daski.io/');
  assert.equal(sanitizeLocation(`https://daski.io/?utm_content=${'x'.repeat(300)}`).length, 'https://daski.io/?utm_content='.length + 100);
  assert.equal(sanitizeLocation('not a url'), '');
  assert.equal(sanitizeReferrer('https://www.reddit.com/r/x/comments/abc?share=1'), 'https://www.reddit.com/');
  assert.equal(sanitizeReferrer('android-app://com.reddit'), '');
  assert.equal(sanitizeReferrer(''), '');
  assert.ok(analyticsOptOut({ globalPrivacyControl: true }));
  assert.ok(analyticsOptOut({ doNotTrack: '1' }));
  assert.ok(analyticsOptOut({}, '1'));
  assert.ok(!analyticsOptOut({ globalPrivacyControl: false, doNotTrack: 'unspecified' }));
  const [general, regional, set, , config] = gtagCommands('G-PSCGLVFHHW', 'https://daski.io/', '');
  assert.equal(general[2].ad_storage, 'denied');
  assert.equal(general[2].ad_user_data, 'denied');
  assert.equal(general[2].ad_personalization, 'denied');
  assert.equal(general[2].analytics_storage, 'granted');
  assert.equal(regional[2].analytics_storage, 'denied');
  assert.ok(regional[2].region.includes('DE') && regional[2].region.includes('GB') && regional[2].region.includes('CH'));
  // The sanitized location applies to every later event, not only the page view.
  assert.deepEqual(set, ['set', { page_location: 'https://daski.io/', page_referrer: '' }]);
  assert.equal(config[1], 'G-PSCGLVFHHW');
  assert.equal(config[2].allow_google_signals, false);
  assert.equal(config[2].allow_ad_personalization_signals, false);
});

test('GA4 runs on the mainnet site by default and on testnet only when named', () => {
  assert.equal(resolveGa4MeasurementId({}, 'mainnet'), 'G-PSCGLVFHHW');
  assert.equal(resolveGa4MeasurementId({}, 'testnet'), null);
  assert.equal(resolveGa4MeasurementId({ GA4_MEASUREMENT_ID: 'off' }, 'mainnet'), null);
  assert.equal(resolveGa4MeasurementId({ GA4_MEASUREMENT_ID: 'OFF' }, 'mainnet'), null);
  assert.equal(resolveGa4MeasurementId({ GA4_MEASUREMENT_ID: 'G-TEST1234' }, 'testnet'), 'G-TEST1234');
  assert.equal(resolveGa4MeasurementId({ GA4_MEASUREMENT_ID: 'UA-123' }, 'mainnet'), 'G-PSCGLVFHHW');
  assert.equal(resolveGa4MeasurementId({ GA4_MEASUREMENT_ID: 'UA-123' }, 'testnet'), null);
});
