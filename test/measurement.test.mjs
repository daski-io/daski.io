import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  correctedObservation, entryFromSearch, firstBatch, isPlacementRef, MAX_BATCH_BYTES, parseWireBatch, parseWireEvent, qaFromSearch,
  UNTAGGED, VISIT_TIMEOUT_MS,
} from '../src/lib/measurement/schema.ts';
import { resolveVisit, VisitTracker } from '../src/lib/measurement/visit.ts';
import { analyticsOptOut, gtagCommands, sanitizeLocation, sanitizeReferrer } from '../src/lib/measurement/ga.ts';
import { bearerMatches, isAutomatedAgent, issueQaToken, qaLabel, trafficClass } from '../src/lib/measurement/classify.ts';
import { resolveEntry, storedEvents } from '../src/lib/measurement/ingest.ts';
import { assembleReport, coverageStatus, parseReportQuery } from '../src/lib/measurement/report.ts';
import { parsePlacementInput } from '../src/lib/measurement/registry.ts';
import { resolveMeasurementConfig } from '../src/lib/measurement/config.ts';
import { collectorClient, WindowLimiter } from '../src/lib/measurement/http.ts';
import { isSameOriginRequest } from '../src/lib/sameOrigin.ts';

const SERVICE = '0x' + 'ab'.repeat(32);
const ADMIN = 'a'.repeat(40);
let counter = 0;
const ids = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
const tagged = entryFromSearch('?ref=owned-offer-a&utm_source=reddit');

test('entries keep one well-formed reference and bounded UTM values only', () => {
  assert.deepEqual(entryFromSearch(''), UNTAGGED);
  assert.deepEqual(entryFromSearch('?ref=paid-offer-a'), { ref: 'paid-offer-a', refInvalid: false, utm: null });
  assert.deepEqual(entryFromSearch('?ref=a&ref=b'), { ref: null, refInvalid: true, utm: null });
  assert.deepEqual(entryFromSearch('?ref=Bad!'), { ref: null, refInvalid: true, utm: null });
  assert.deepEqual(entryFromSearch('?ref='), { ref: null, refInvalid: true, utm: null });
  const long = entryFromSearch(`?utm_source=${'x'.repeat(500)}&utm_medium=organic_social&email=hidden`);
  assert.equal(long.utm.source.length, 101);
  assert.equal(long.utm.medium, 'organic_social');
  assert.equal(Object.keys(long.utm).length, 2);
  assert.deepEqual(entryFromSearch('?utm_term=x').utm, {});
  for (const ok of ['a', 'owned-offer-a', 'paid-question-b', '0'.repeat(64)]) assert.ok(isPlacementRef(ok), ok);
  for (const bad of ['', '-a', 'a-', 'A', 'a_b', 'a'.repeat(65), 'a b']) assert.ok(!isPlacementRef(bad), bad);
});

test('visit rules: entries from outside, reloads, internal links and the 30-minute boundary', () => {
  const t0 = 1_800_000_000_000;
  const first = resolveVisit(null, tagged, null, 'navigate', t0, ids);
  assert.ok(first.started);
  assert.equal(first.state.entry.ref, 'owned-offer-a');
  // Reload, back/forward and untagged navigation keep the visit and its arm.
  for (const kind of ['reload', 'back_forward']) {
    const next = resolveVisit(first.state, tagged, null, kind, t0 + 1000, ids);
    assert.equal(next.started, false, kind);
    assert.equal(next.state.id, first.state.id);
  }
  const internal = resolveVisit(first.state, UNTAGGED, null, 'internal', t0 + 2000, ids);
  assert.equal(internal.state.id, first.state.id);
  assert.equal(internal.state.entry.ref, 'owned-offer-a');
  // An untagged arrival from outside the site (typed URL, bookmark, untagged link) is a direct visit, not the arm.
  const outside = resolveVisit(internal.state, UNTAGGED, null, 'navigate', t0 + 2500, ids);
  assert.ok(outside.started);
  assert.deepEqual(outside.state.entry, UNTAGGED);
  // A fresh campaign entry starts a new visit even during the live one.
  const other = resolveVisit(internal.state, entryFromSearch('?ref=paid-question-b'), null, 'navigate', t0 + 3000, ids);
  assert.ok(other.started);
  assert.equal(other.state.entry.ref, 'paid-question-b');
  // Both sides of the boundary: activity at exactly 30 minutes continues; after it, a new direct visit.
  const at = other.state.lastActivity;
  assert.equal(resolveVisit(other.state, UNTAGGED, null, 'activity', at + VISIT_TIMEOUT_MS, ids).state.id, other.state.id);
  const expired = resolveVisit(other.state, UNTAGGED, null, 'internal', at + VISIT_TIMEOUT_MS + 1, ids);
  assert.ok(expired.started);
  assert.deepEqual(expired.state.entry, UNTAGGED);
  // A QA marker stays with the tab, through internal links, expiry and outside entries without one.
  const qa = resolveVisit(null, tagged, 'unverified', 'navigate', t0, ids).state;
  assert.equal(resolveVisit(qa, UNTAGGED, null, 'navigate', t0 + 1, ids).state.qa, 'unverified');
  assert.equal(resolveVisit(qa, UNTAGGED, null, 'internal', t0 + VISIT_TIMEOUT_MS + 2, ids).state.qa, 'unverified');
  // A reload of the tagged URL after expiry is not a fresh entry: direct.
  assert.deepEqual(resolveVisit(other.state, tagged, null, 'reload', at + VISIT_TIMEOUT_MS + 1, ids).state.entry, UNTAGGED);
  // A fresh tagged entry after expiry carries its reference.
  assert.equal(resolveVisit(other.state, tagged, null, 'navigate', at + VISIT_TIMEOUT_MS + 1, ids).state.entry.ref, 'owned-offer-a');
  // A fresh untagged tab is direct; an invalid reference is a fresh entry that clears the arm.
  assert.deepEqual(resolveVisit(null, UNTAGGED, null, 'navigate', t0, ids).state.entry, UNTAGGED);
  const invalid = resolveVisit(first.state, entryFromSearch('?ref=a&ref=b'), null, 'navigate', t0 + 10, ids);
  assert.ok(invalid.started);
  assert.equal(invalid.state.entry.ref, null);
  assert.equal(invalid.state.entry.refInvalid, true);
});

test('a tracker lands once per visit, on supported pages only, and attributes copies to the live visit', () => {
  const store = new Map();
  const storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  let now = 1_800_000_000_000;
  const page = surface => new VisitTracker(storage, { surface, service: surface === 'service' ? SERVICE : null }, false, ids, () => now);
  const [landing] = page('service').rendered(tagged, null, 'navigate');
  assert.equal(landing.kind, 'landing_view');
  assert.equal(landing.entry.ref, 'owned-offer-a');
  assert.equal(landing.service, SERVICE);
  assert.deepEqual(page('service').rendered(tagged, null, 'reload'), []);
  assert.deepEqual(page(null).rendered(UNTAGGED, null, 'internal'), []);
  const agents = page('agents');
  assert.deepEqual(agents.rendered(UNTAGGED, null, 'internal'), []);
  const [copy] = agents.promptCopied();
  assert.equal(copy.kind, 'prompt_copy_succeeded');
  assert.equal(copy.visit, landing.visit);
  assert.equal(copy.entry.ref, 'owned-offer-a');
  assert.equal(agents.promptCopied()[0].visit, landing.visit);
  // A copy after 30 idle minutes starts a new direct visit, which lands first.
  now += VISIT_TIMEOUT_MS + 1;
  const [newLanding, lateCopy] = agents.promptCopied();
  assert.equal(newLanding.kind, 'landing_view');
  assert.equal(lateCopy.visit, newLanding.visit);
  assert.notEqual(newLanding.visit, landing.visit);
  assert.deepEqual(newLanding.entry, UNTAGGED);
  // A page that is not a supported surface never records.
  assert.deepEqual(page(null).promptCopied(), []);
});

test('wire events are validated strictly', () => {
  const event = {
    id: randomUUID(), kind: 'landing_view', visit: randomUUID(), at: Date.now(), surface: 'service', service: SERVICE,
    entry: { ref: 'paid-offer-a', refInvalid: false, utm: { source: 'reddit' } }, qa: null, automated: false,
  };
  assert.deepEqual(parseWireEvent(event), event);
  assert.equal(parseWireEvent({ ...event, qa: 'unverified' }).qa, 'unverified');
  for (const change of [
    { id: 'not-a-uuid' }, { kind: 'page_view' }, { surface: 'promo' }, { service: null }, { surface: 'home' },
    { at: -1 }, { entry: { ref: 'Bad', refInvalid: false, utm: null } }, { entry: { ref: 'a', refInvalid: true, utm: null } },
    { entry: { ref: null, refInvalid: false, utm: { term: 'x' } } }, { qa: 'free text' }, { automated: 'no' },
    { visit: event.id },
  ]) assert.equal(parseWireEvent({ ...event, ...change }), null, JSON.stringify(change));
  assert.equal(parseWireBatch({ v: 1, sentAt: Date.now(), events: [] }), null);
  assert.equal(parseWireBatch({ v: 2, sentAt: Date.now(), events: [event] }), null);
  assert.deepEqual(parseWireBatch({ v: 1, sentAt: 1, events: [event, { ...event, kind: 'x' }] }).rejected, 1);
  // The browser's clock skew is removed; an observation is never later than its receipt.
  assert.equal(correctedObservation(1_000, 2_000, 62_000), 61_000);
  assert.equal(correctedObservation(5_000, 2_000, 3_000), 3_000);
  // Batches stay under the collector's limit whatever the UTM text, and always make progress.
  const heavy = { ...event, entry: { ref: null, refInvalid: false, utm: {
    source: '\u0001'.repeat(101), medium: '漢'.repeat(101), campaign: '\u0001'.repeat(101), content: '漢'.repeat(101) } } };
  const queue = Array.from({ length: 20 }, () => ({ ...heavy, id: randomUUID() }));
  let sent = 0;
  while (sent < queue.length) {
    const batch = firstBatch(queue.slice(sent), Date.now());
    const bytes = new TextEncoder().encode(JSON.stringify({ v: 1, sentAt: Date.now(), events: batch })).byteLength;
    assert.ok(batch.length >= 1 && bytes <= MAX_BATCH_BYTES, `${batch.length} events, ${bytes} bytes`);
    assert.equal(parseWireBatch({ v: 1, sentAt: Date.now(), events: batch }).rejected, 0);
    sent += batch.length;
  }
  assert.equal(firstBatch(Array.from({ length: 30 }, () => event), 1).length, 20);
});

test('GA4 receives a sanitized location and referrer origin, with advertising off', () => {
  assert.equal(
    sanitizeLocation('https://daski.io/service/0xab?utm_source=reddit&ref=paid-offer-a&daski_qa=secret&email=a%40b.c#x'),
    'https://daski.io/service/0xab?utm_source=reddit&ref=paid-offer-a');
  assert.equal(sanitizeLocation('https://daski.io/?ref=a&ref=b'), 'https://daski.io/');
  assert.equal(sanitizeReferrer('https://www.reddit.com/r/x/comments/abc?share=1'), 'https://www.reddit.com/');
  assert.equal(sanitizeReferrer('android-app://com.reddit'), '');
  assert.equal(sanitizeReferrer(''), '');
  assert.ok(analyticsOptOut({ globalPrivacyControl: true }));
  assert.ok(analyticsOptOut({ doNotTrack: '1' }));
  assert.ok(!analyticsOptOut({ globalPrivacyControl: false, doNotTrack: 'unspecified' }));
  const [general, regional, set, , config] = gtagCommands('G-PSCGLVFHHW', 'https://daski.io/', '');
  assert.deepEqual(set, ['set', { page_location: 'https://daski.io/', page_referrer: '' }]);
  assert.equal(general[2].ad_storage, 'denied');
  assert.equal(general[2].ad_user_data, 'denied');
  assert.equal(general[2].ad_personalization, 'denied');
  assert.equal(regional[2].analytics_storage, 'denied');
  assert.ok(regional[2].region.includes('DE') && regional[2].region.includes('GB'));
  assert.equal(config[1], 'G-PSCGLVFHHW');
  assert.equal(config[2].allow_google_signals, false);
});

test('GA4 runs on the mainnet site by default and on testnet only when named', () => {
  assert.equal(resolveMeasurementConfig({}, 'mainnet').ga4MeasurementId, 'G-PSCGLVFHHW');
  assert.equal(resolveMeasurementConfig({}, 'testnet').ga4MeasurementId, null);
  assert.equal(resolveMeasurementConfig({ GA4_MEASUREMENT_ID: 'off' }, 'mainnet').ga4MeasurementId, null);
  assert.equal(resolveMeasurementConfig({ GA4_MEASUREMENT_ID: 'G-TEST1234' }, 'testnet').ga4MeasurementId, 'G-TEST1234');
  const config = resolveMeasurementConfig({ MEASUREMENT_ADMIN_TOKEN: 'short', MEASUREMENT_REPORT_TOKEN: 'r'.repeat(32) }, 'testnet');
  assert.equal(config.adminToken, null);
  assert.equal(config.reportToken, 'r'.repeat(32));
  assert.equal(config.databaseUrl, null);
});

test('traffic classes: signed QA first, then automation, else customer-eligible', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  const token = issueQaToken(ADMIN, 'release-qa', new Date(now.getTime() + 3600_000));
  assert.equal(qaLabel(token, ADMIN, now), 'release-qa');
  assert.equal(qaLabel(token, 'b'.repeat(40), now), 'unverified');
  assert.equal(qaLabel(token, ADMIN, new Date(now.getTime() + 7200_000)), 'unverified');
  assert.equal(qaLabel(token.replace('release-qa', 'other-qa'), ADMIN, now), 'unverified');
  const browser = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  assert.deepEqual(trafficClass({ qa: token, automated: true, userAgent: 'HeadlessChrome' }, ADMIN, now), { traffic: 'qa', qaLabel: 'release-qa' });
  // Any QA marker is QA: a malformed or repeated one is sent as "unverified" and accepted.
  assert.equal(qaFromSearch(`?daski_qa=${token}`), token);
  assert.equal(qaFromSearch('?daski_qa=typo'), 'unverified');
  assert.equal(qaFromSearch(`?daski_qa=${token}&daski_qa=${token}`), 'unverified');
  assert.equal(qaFromSearch('?ref=a'), null);
  assert.deepEqual(trafficClass({ qa: 'unverified', automated: false, userAgent: 'Mozilla/5.0 Chrome/131' }, ADMIN, now), { traffic: 'qa', qaLabel: 'unverified' });
  assert.deepEqual(trafficClass({ qa: null, automated: false, userAgent: browser }, ADMIN, now), { traffic: 'customer', qaLabel: null });
  assert.equal(trafficClass({ qa: null, automated: true, userAgent: browser }, ADMIN, now).traffic, 'automated');
  for (const agent of ['Googlebot/2.1', 'facebookexternalhit/1.1', 'Mozilla/5.0 (compatible; redditbot/1.0)', 'Slackbot-LinkExpanding 1.0',
    'Mozilla/5.0 HeadlessChrome/120', 'curl/8.4', 'python-requests/2.31', null]) assert.ok(isAutomatedAgent(agent), String(agent));
  for (const agent of [browser, 'Mozilla/5.0 (iPhone) Mobile/15E148 [LinkedInApp]', 'Mozilla/5.0 (Linux; Android 14) DuckDuckGo/5',
    'Mozilla/5.0 (Linux; Android 10; CUBOT X30) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36']) {
    assert.ok(!isAutomatedAgent(agent), agent);
  }
});

test('entries resolve to a registered placement, UTM labels, direct or unknown', () => {
  const placement = {
    ref: 'owned-offer-a', experiment: 'EXP-OWNED', arm: 'A', placement: 'owned-post', channel: 'reddit',
    medium: 'organic_social', creative: 'Offer', destination: '/service/' + SERVICE,
    utm: { source: 'reddit', medium: 'organic_social', campaign: 'exp-owned', content: 'offer' },
    registeredAt: '2026-12-01T00:00:00.000Z', retiredAt: null, retireReason: null,
  };
  const now = new Date('2026-12-06T12:00:00Z');
  const resolve = (search, record = placement) => resolveEntry(entryFromSearch(search), record, now);
  assert.deepEqual(resolve('?ref=owned-offer-a'),
    { sourceClass: 'placement', placementRef: 'owned-offer-a', utmLabel: null, utmMismatch: false });
  assert.equal(resolve('?ref=owned-offer-a&utm_source=reddit&utm_medium=organic_social&utm_campaign=exp-owned&utm_content=offer').utmMismatch, false);
  assert.equal(resolve('?ref=owned-offer-a&utm_medium=paid_social').utmMismatch, true);
  assert.equal(resolve('?ref=owned-offer-a&utm_term=anything').utmMismatch, false);
  assert.equal(resolve('?ref=unregistered', null).sourceClass, 'unknown');
  assert.equal(resolve('?ref=owned-offer-a', { ...placement, retiredAt: '2026-12-05T00:00:00.000Z' }).sourceClass, 'unknown');
  assert.equal(resolve('?ref=owned-offer-a', { ...placement, retiredAt: '2026-12-07T00:00:00.000Z' }).sourceClass, 'placement');
  assert.equal(resolve('?ref=a&ref=b').sourceClass, 'unknown');
  assert.deepEqual(resolve('?utm_source=reddit&utm_content=offer', null),
    { sourceClass: 'utm', placementRef: null, utmLabel: 'reddit', utmMismatch: false });
  assert.equal(resolve('?utm_source=newsletter-x', null).utmLabel, 'other');
  assert.equal(resolve('', null).sourceClass, 'direct');
  // Stored events never carry the raw entry, UTM text or the QA token.
  const batch = { v: 1, sentAt: now.getTime(), events: [{
    id: randomUUID(), kind: 'landing_view', visit: randomUUID(), at: now.getTime(), surface: 'home', service: null,
    entry: entryFromSearch('?utm_source=private-text'), qa: null, automated: false,
  }] };
  const [stored] = storedEvents(batch, { receivedAt: now, userAgent: 'Mozilla/5.0 Chrome/131', adminToken: ADMIN, placements: new Map() });
  assert.equal(stored.utmLabel, 'other');
  assert.ok(!JSON.stringify(stored).includes('private-text'));
  // An event observed more than 48 hours before it arrived is dropped.
  const stale = { ...batch, events: [{ ...batch.events[0], at: now.getTime() - 49 * 3600_000 }] };
  assert.deepEqual(storedEvents(stale, { receivedAt: now, userAgent: null, adminToken: ADMIN, placements: new Map() }), []);
});

test('placement registrations are validated', () => {
  const valid = {
    ref: 'paid-offer-a', experiment: 'EXP-PAID', arm: 'A', placement: 'paid-reddit', channel: 'reddit', medium: 'paid_social',
    creative: 'Offer', destination: `/service/${SERVICE}`, utm: { source: 'reddit', medium: 'paid_social', campaign: 'exp-paid', content: 'offer' },
  };
  assert.equal(typeof parsePlacementInput(valid), 'object');
  assert.equal(typeof parsePlacementInput({ ...valid, utm: undefined }), 'object');
  for (const change of [
    { ref: 'L03' }, { arm: '' }, { arm: ' A' }, { creative: 'x'.repeat(101) }, { destination: '/promo/launch-3' },
    { destination: `/service/${SERVICE.toUpperCase()}` }, { utm: { term: 'x' } }, { utm: { source: '' } }, { extra: 1 },
    { medium: 'a\u0000b' },
  ]) assert.equal(typeof parsePlacementInput({ ...valid, ...change }), 'string', JSON.stringify(change));
  for (const destination of ['/', '/agents']) assert.equal(typeof parsePlacementInput({ ...valid, destination }), 'object');
});

test('report queries take exact half-open UTC intervals', () => {
  const query = parseReportQuery(new URLSearchParams('from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&traffic=qa&ref=paid-offer-a'));
  assert.equal(query.from.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(query.traffic, 'qa');
  const labeled = parseReportQuery(new URLSearchParams('from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&qaLabel=release-qa'));
  assert.equal(labeled.traffic, 'qa');
  assert.equal(labeled.qaLabel, 'release-qa');
  assert.equal(typeof parseReportQuery(new URLSearchParams('from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&qaLabel=release-qa&traffic=customer')), 'string');
  assert.equal(typeof parseReportQuery(new URLSearchParams('from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&qaLabel=Bad Label')), 'string');
  for (const search of ['from=2026-12-01&to=2026-12-02', 'from=2026-12-01T00:00:00+01:00&to=2026-12-02T00:00:00Z',
    'from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z', 'from=2026-12-01T00:00:00Z&to=2026-12-01T00:00:00Z',
    'from=2025-01-01T00:00:00Z&to=2026-12-01T00:00:00Z', 'from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&traffic=bots',
    'from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z&x=1', 'from=2026-12-01T00:00:00Z&from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z']) {
    assert.equal(typeof parseReportQuery(new URLSearchParams(search)), 'string', search);
  }
});

test('report assembly: zero rows for registered arms, unavailable rates, separate direct and unknown rows', () => {
  const placements = ['owned-a', 'paid-offer-a'].map(ref => ({
    ref, experiment: ref.startsWith('owned') ? 'EXP-OWNED' : 'EXP-PAID', arm: 'A', placement: ref.startsWith('owned') ? 'owned' : 'paid', channel: 'reddit',
    medium: ref.startsWith('owned') ? 'organic_social' : 'paid_social', creative: 'Offer', destination: '/', utm: {},
    registeredAt: '2026-12-01T00:00:00.000Z', retiredAt: null, retireReason: null,
  }));
  const query = { from: new Date('2026-12-02T00:00:00Z'), to: new Date('2026-12-03T00:00:00Z') };
  const cutoff = new Date('2026-12-04T00:00:00Z');
  const lines = [
    { source: 'placement', ref: 'paid-offer-a', label: null, traffic: 'customer', visits: 4, convertedVisits: 1, copyActions: 2, unmatchedCopies: 0, utmMismatchVisits: 1 },
    { source: 'placement', ref: 'paid-offer-a', label: null, traffic: 'qa', visits: 2, convertedVisits: 1, copyActions: 1, unmatchedCopies: 0, utmMismatchVisits: 0 },
    { source: 'direct', ref: null, label: null, traffic: 'customer', visits: 3, convertedVisits: 0, copyActions: 0, unmatchedCopies: 1, utmMismatchVisits: 0 },
    { source: 'utm', ref: null, label: 'reddit', traffic: 'customer', visits: 1, convertedVisits: 1, copyActions: 1, unmatchedCopies: 0, utmMismatchVisits: 0 },
  ];
  const complete = { status: 'complete', firstCoveredAt: '2026-12-01T00:00:00.000Z', uncoveredMinutes: 0, collectorErrorMinutes: 0, unavailable: [] };
  const report = assembleReport({ query, cutoff, placements, lines, coverage: complete });
  assert.deepEqual(report.rows.map(row => row.ref ?? row.label ?? row.source), ['owned-a', 'paid-offer-a', 'direct', 'unknown', 'reddit']);
  assert.equal(report.rows[0].traffic.customer.visits, 0);
  assert.equal(report.rows[0].traffic.customer.visitToCopyRate, null);
  assert.equal(report.rows[1].traffic.customer.visitToCopyRate, 0.25);
  assert.equal(report.rows[1].traffic.qa.visitToCopyRate, 0.5);
  assert.equal(report.rows[1].traffic.customer.utmMismatchVisits, 1);
  assert.equal(report.rows[2].traffic.customer.unmatchedCopies, 1);
  assert.equal(report.totals.customer.visits, 8);
  const incomplete = assembleReport({ query, cutoff, placements, lines, coverage: { ...complete, status: 'incomplete', uncoveredMinutes: 3 } });
  assert.equal(incomplete.rows[1].traffic.customer.visitToCopyRate, null);
  assert.equal(incomplete.rows[1].traffic.customer.visits, 4);
  const filtered = assembleReport({ query: { ...query, ref: 'paid-offer-a', traffic: 'qa' }, cutoff, placements, lines, coverage: complete });
  assert.deepEqual(filtered.rows.map(row => row.ref), ['paid-offer-a']);
  assert.deepEqual(Object.keys(filtered.rows[0].traffic), ['qa']);
  const status = change => coverageStatus({ uncoveredMinutes: 0, collectorErrorMinutes: 0, unavailableCount: 0, to: query.to, cutoff, ...change });
  assert.equal(status({}), 'complete');
  assert.equal(status({ cutoff: new Date('2026-12-03T00:10:00Z') }), 'provisional');
  assert.equal(status({ unavailableCount: 1 }), 'incomplete');
  assert.equal(status({ collectorErrorMinutes: 1 }), 'incomplete');
  assert.equal(status({ uncoveredMinutes: 1 }), 'incomplete');
});

test('bearer tokens, same-origin collection and the per-client limit', () => {
  assert.ok(bearerMatches(`Bearer ${ADMIN}`, [ADMIN]));
  assert.ok(bearerMatches(`Bearer ${ADMIN}`, [null, ADMIN]));
  assert.ok(!bearerMatches(`Bearer ${ADMIN}x`, [ADMIN]));
  assert.ok(!bearerMatches(ADMIN, [ADMIN]));
  assert.ok(!bearerMatches(null, [null]));
  const post = headers => new Request('https://daski.io/measurement/v1/events', { method: 'POST', headers });
  assert.ok(isSameOriginRequest(post({ 'sec-fetch-site': 'same-origin' })));
  assert.ok(isSameOriginRequest(post({ origin: 'https://daski.io' })));
  assert.ok(!isSameOriginRequest(post({ 'sec-fetch-site': 'cross-site' })));
  assert.ok(!isSameOriginRequest(post({ origin: 'https://example.com' })));
  assert.ok(!isSameOriginRequest(post({})));
  // Behind the edge the limit keys on Cloudflare's client address; a request without the edge secret shares one bucket.
  const secret = 's'.repeat(32);
  const viaEdge = new Request('https://daski.io/m', { headers: { 'x-daski-edge-secret': secret, 'cf-connecting-ip': '198.51.100.4', 'x-forwarded-for': '1.2.3.4' } });
  const bypass = new Request('https://daski.io/m', { headers: { 'cf-connecting-ip': '198.51.100.5', 'x-forwarded-for': '1.2.3.5' } });
  assert.equal(collectorClient(viaEdge, '1.2.3.4', secret), '198.51.100.4');
  assert.equal(collectorClient(bypass, '1.2.3.5', secret), 'without-edge');
  assert.equal(collectorClient(bypass, '127.0.0.1', null), '127.0.0.1');
  const limiter = new WindowLimiter(5, 60_000, 2);
  assert.ok(limiter.take('a', 5, 0));
  assert.ok(!limiter.take('a', 1, 1));
  assert.ok(limiter.take('a', 1, 60_000));
  assert.ok(limiter.take('b', 1, 60_000));
  assert.ok(limiter.take('c', 1, 60_001));
});
