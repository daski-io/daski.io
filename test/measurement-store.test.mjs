// Campaign measurement against a real Postgres: the registry, the collector,
// the report and the acceptance fixtures of the measurement requirements.
//
// Needs MEASUREMENT_TEST_DATABASE_URL: a Postgres URL whose user may create
// databases. Each run creates and drops its own database. Without it the
// tests are skipped locally and fail in CI.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const ADMIN_URL = process.env.MEASUREMENT_TEST_DATABASE_URL;
if (!ADMIN_URL && process.env.CI) throw new Error('MEASUREMENT_TEST_DATABASE_URL is required in CI');
const skip = ADMIN_URL ? false : 'MEASUREMENT_TEST_DATABASE_URL is not set';

const ADMIN = 'admin-' + 'a'.repeat(40);
const REPORT = 'report-' + 'r'.repeat(40);
const SERVICE = '0x' + 'cd'.repeat(32);
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const database = `measurement_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
let mod;
let pool;
let startedAt;

function urlFor(name) {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

before(async () => {
  if (skip) return;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();
  Object.assign(process.env, {
    DASKI_NETWORK: 'testnet', MEASUREMENT_DATABASE_URL: urlFor(database),
    MEASUREMENT_ADMIN_TOKEN: ADMIN, MEASUREMENT_REPORT_TOKEN: REPORT,
  });
  mod = {
    events: (await import('../src/pages/measurement/v1/events.ts')).ALL,
    placements: (await import('../src/pages/measurement/v1/placements.ts')).ALL,
    retire: (await import('../src/pages/measurement/v1/placements/[ref]/retire.ts')).ALL,
    report: (await import('../src/pages/measurement/v1/report.ts')).ALL,
    qaTokens: (await import('../src/pages/measurement/v1/qa-tokens.ts')).ALL,
    unavailable: (await import('../src/pages/measurement/v1/unavailable.ts')).ALL,
    toggle: (await import('../src/pages/measurement/v1/switch.ts')).ALL,
    runtime: await import('../src/lib/measurement/runtime.ts'),
    schema: await import('../src/lib/measurement/schema.ts'),
    visit: await import('../src/lib/measurement/visit.ts'),
  };
  pool = await mod.runtime.measurementRuntime().database();
  startedAt = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  await mod.runtime.measurementRuntime().tick();
});

after(async () => {
  if (skip) return;
  await mod.runtime.measurementRuntime().stop();
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  await admin.end();
});

const SITE = 'https://sandbox.daski.io';
function call(route, { method = 'GET', path, body, token, headers = {}, params = {}, clientAddress = '203.0.113.7' }) {
  const url = new URL(path, SITE);
  const request = new Request(url, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return route({ request, url, params, clientAddress });
}

async function register(placement) {
  const response = await call(mod.placements, { method: 'POST', path: '/measurement/v1/placements', token: ADMIN, body: placement });
  return { status: response.status, body: await response.json() };
}

async function qaToken(label) {
  const response = await call(mod.qaTokens, { method: 'POST', path: '/measurement/v1/qa-tokens', token: ADMIN, body: { label, hours: 2 } });
  assert.equal(response.status, 201);
  return (await response.json()).token;
}

/**
 * A simulated browser driving the same VisitTracker the site runs, delivering
 * to the collector from its own client address (the collector limits each
 * address to 120 events a minute).
 */
let browsers = 0;
class Browser {
  constructor({ userAgent = BROWSER, automated = false, clock = () => Date.now() } = {}) {
    this.userAgent = userAgent;
    this.automated = automated;
    this.clock = clock;
    this.sent = [];
    browsers += 1;
    this.address = `198.51.100.${browsers}`;
  }

  tab() {
    const store = new Map();
    return { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  }

  tracker(tab, path) {
    const surface = path === '/' ? 'home' : path === '/agents' ? 'agents' : path.startsWith('/service/') ? 'service' : null;
    return new mod.visit.VisitTracker(tab, { surface, service: surface === 'service' ? path.slice(9) : null }, this.automated, randomUUID, this.clock);
  }

  async deliver(events) {
    if (events.length === 0) return 204;
    const batch = { v: 1, sentAt: this.clock(), events };
    this.sent.push(batch);
    return this.post(batch);
  }

  async post(batch) {
    const response = await call(mod.events, {
      method: 'POST', path: '/measurement/v1/events', body: batch, clientAddress: this.address,
      headers: { 'sec-fetch-site': 'same-origin', 'user-agent': this.userAgent },
    });
    return response.status;
  }

  /**
   * Opens path?search in the tab, reached by kind: a tagged or QA URL defaults
   * to an entry from outside ("navigate"), anything else to a link followed
   * from the site ("internal"). Returns the collector status.
   */
  async open(tab, path, search = '', kind = mod.schema.isTagged(mod.schema.entryFromSearch(search)) || search.includes('daski_qa') ? 'navigate' : 'internal') {
    const qa = mod.schema.qaFromSearch(search);
    return this.deliver(this.tracker(tab, path).rendered(mod.schema.entryFromSearch(search), qa, kind));
  }

  /** The Copy button: a denied clipboard write never reaches measurement. */
  async copy(tab, path, { denied = false } = {}) {
    if (denied) return 204;
    return this.deliver(this.tracker(tab, path).promptCopied());
  }
}

async function report(params, token = REPORT) {
  await mod.runtime.measurementRuntime().tick();
  const from = params.from ?? startedAt.toISOString();
  const to = params.to ?? new Date(Date.now() + 60_000).toISOString();
  const search = new URLSearchParams({ ...params, from, to });
  const response = await call(mod.report, { path: `/measurement/v1/report?${search}`, token });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

const row = (result, ref) => result.rows.find(item => item.ref === ref);
const counts = block => ({ visits: block.visits, convertedVisits: block.convertedVisits, copyActions: block.copyActions });
const destination = `/service/${SERVICE}`;
const FIXTURES = [
  { ref: 'owned-offer-a', experiment: 'EXP-OWNED', arm: 'A', placement: 'owned-post', medium: 'organic_social', creative: 'Offer', campaign: 'exp-owned' },
  { ref: 'owned-question-b', experiment: 'EXP-OWNED', arm: 'B', placement: 'owned-post', medium: 'organic_social', creative: 'Question', campaign: 'exp-owned' },
  { ref: 'paid-offer-a', experiment: 'EXP-PAID', arm: 'A', placement: 'paid-ad', medium: 'paid_social', creative: 'Offer', campaign: 'exp-paid' },
  { ref: 'paid-question-b', experiment: 'EXP-PAID', arm: 'B', placement: 'paid-ad', medium: 'paid_social', creative: 'Question', campaign: 'exp-paid' },
];
const registration = fixture => ({
  ref: fixture.ref, experiment: fixture.experiment, arm: fixture.arm, placement: fixture.placement, channel: 'reddit',
  medium: fixture.medium, creative: fixture.creative, destination,
  utm: { source: 'reddit', medium: fixture.medium, campaign: fixture.campaign, content: 'offer' },
});
const linkFor = fixture => `?utm_source=reddit&utm_medium=${fixture.medium}&utm_campaign=${fixture.campaign}&utm_content=offer&ref=${fixture.ref}`;

test('the analytics dataset stores approved fields only', { skip }, async () => {
  const { rows } = await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'measurement_events' ORDER BY ordinal_position`);
  assert.deepEqual(rows.map(row => row.column_name), [
    'event_id', 'schema_version', 'kind', 'visit_id', 'observed_at', 'received_at', 'surface', 'service_id', 'source_class',
    'placement_ref', 'utm_label', 'utm_mismatch', 'traffic_class', 'qa_label',
  ]);
});

test('the registry registers, verifies and retires references and refuses duplicate bindings', { skip }, async () => {
  const base = { ref: 'reg-a', experiment: 'REG', arm: 'A', placement: 'p', channel: 'reddit', medium: 'organic_social', creative: 'c', destination: '/' };
  assert.equal((await register(base)).status, 201);
  assert.equal((await register(base)).status, 200, 'an identical registration is idempotent');
  const rebind = await register({ ...base, creative: 'other' });
  assert.equal(rebind.status, 409);
  assert.match(rebind.body.error, /never rebound/);
  assert.equal((await register({ ...base, ref: 'reg-a2' })).status, 409, 'one active reference per experiment, arm and placement');
  const verify = await call(mod.placements, { path: '/measurement/v1/placements?ref=reg-a', token: REPORT });
  assert.equal(verify.status, 200);
  assert.equal((await verify.json()).placement.creative, 'c');
  assert.equal((await call(mod.placements, { path: '/measurement/v1/placements?ref=reg-zz', token: REPORT })).status, 404);
  const retired = await call(mod.retire, { method: 'POST', path: '/measurement/v1/placements/reg-a/retire', token: ADMIN, params: { ref: 'reg-a' }, body: { reason: 'test over' } });
  assert.equal(retired.status, 200);
  assert.ok((await retired.json()).placement.retiredAt);
  assert.equal((await register(base)).status, 409, 'a retired reference is never reused');
  assert.equal((await register({ ...base, ref: 'reg-a2' })).status, 201, 'the arm can take a new reference once the old one is retired');
  await assert.rejects(pool.query(`UPDATE measurement_placements SET creative = 'x' WHERE ref = 'reg-a'`), /never changes/);
  await assert.rejects(pool.query(`DELETE FROM measurement_placements WHERE ref = 'reg-a'`), /kept for historical reports/);
  await assert.rejects(pool.query(`UPDATE measurement_placements SET retired_at = NULL WHERE ref = 'reg-a'`), /stays retired/);
  // Access: reads need a token; writes need the admin token.
  assert.equal((await call(mod.placements, { path: '/measurement/v1/placements' })).status, 401);
  assert.equal((await call(mod.placements, { method: 'POST', path: '/measurement/v1/placements', token: REPORT, body: base })).status, 401);
  assert.equal((await call(mod.report, { path: '/measurement/v1/report?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z', token: 'x'.repeat(40) })).status, 401);
});

test('fixture 1: four registered arms, two labeled QA sessions each, read out at 50%', { skip }, async () => {
  for (const fixture of FIXTURES) assert.equal((await register(registration(fixture))).status, 201, fixture.ref);
  const token = await qaToken('release-fixture-1');
  const browser = new Browser();
  for (const fixture of FIXTURES) {
    const search = `${linkFor(fixture)}&daski_qa=${token}`;
    // Session 1: land, move to another supported page, copy, and redeliver the same event.
    const first = browser.tab();
    assert.equal(await browser.open(first, destination, search), 204);
    assert.equal(await browser.open(first, '/agents'), 204);
    assert.equal(await browser.copy(first, '/agents'), 204);
    assert.equal(await browser.post(browser.sent.at(-1)), 204);
    // Session 2: land, the clipboard write is denied.
    const second = browser.tab();
    await browser.open(second, destination, search);
    await browser.copy(second, destination, { denied: true });
  }
  const result = await report({ experiment: 'EXP-OWNED' });
  assert.deepEqual(result.rows.map(item => item.ref), ['owned-offer-a', 'owned-question-b']);
  const all = await report({});
  for (const fixture of FIXTURES) {
    const qa = row(all, fixture.ref).traffic.qa;
    assert.deepEqual(counts(qa), { visits: 2, convertedVisits: 1, copyActions: 1 }, fixture.ref);
    assert.equal(qa.visitToCopyRate, 0.5, fixture.ref);
    assert.equal(qa.utmMismatchVisits, 0);
    const customer = row(all, fixture.ref).traffic.customer;
    assert.deepEqual(counts(customer), { visits: 0, convertedVisits: 0, copyActions: 0 });
    assert.equal(customer.visitToCopyRate, null, 'no customer-eligible observations: the rate is unavailable');
  }
  const qaTotals = FIXTURES.map(fixture => row(all, fixture.ref).traffic.qa)
    .reduce((sum, block) => ({ visits: sum.visits + block.visits, convertedVisits: sum.convertedVisits + block.convertedVisits, copyActions: sum.copyActions + block.copyActions }),
      { visits: 0, convertedVisits: 0, copyActions: 0 });
  assert.deepEqual(qaTotals, { visits: 8, convertedVisits: 4, copyActions: 4 });
  // Organic and paid rows are independently queryable.
  // A QA readout can select one session label; an unverified marker is a separate label.
  const labeled = await report({ ref: 'paid-offer-a', qaLabel: 'release-fixture-1' });
  assert.deepEqual(counts(labeled.rows[0].traffic.qa), { visits: 2, convertedVisits: 1, copyActions: 1 });
  assert.equal((await report({ ref: 'paid-offer-a', qaLabel: 'unverified' })).rows[0].traffic.qa.visits, 0);
  const paidA = await report({ ref: 'paid-offer-a', traffic: 'qa' });
  assert.deepEqual(paidA.rows.map(item => item.ref), ['paid-offer-a']);
  assert.deepEqual(Object.keys(paidA.rows[0].traffic), ['qa']);
  assert.equal(paidA.rows[0].registration.medium, 'paid_social');
  assert.ok(['provisional', 'complete'].includes(all.coverage.status));
});

test('fixture 2: reloads, internal links, repeated copies, a new arm, the 30-minute boundary and invalid or untagged entries', { skip }, async () => {
  const fx = ['fx2-a', 'fx2-b', 'fx2-c'].map((ref, index) => ({
    ref, experiment: 'FX2', arm: String.fromCharCode(65 + index), placement: 'owned', medium: 'organic_social', creative: 'c', campaign: 'fx2',
  }));
  for (const fixture of fx) assert.equal((await register(registration(fixture))).status, 201);
  const token = await qaToken('release-fixture-2');
  let now = Date.now();
  const browser = new Browser({ clock: () => now });
  const before = await report({ traffic: 'qa' });
  const sourceRow = (result, source) => result.rows.find(item => item.source === source && !item.label);

  // Reload a tagged page, follow an untagged internal link, copy twice.
  const tab = browser.tab();
  await browser.open(tab, destination, `${linkFor(fx[0])}&daski_qa=${token}`);
  await browser.open(tab, destination, `${linkFor(fx[0])}&daski_qa=${token}`, 'reload');
  await browser.open(tab, '/');
  await browser.copy(tab, '/');
  await browser.copy(tab, '/');
  // Entering a different tagged placement starts a new visit under the new arm.
  now += 60_000;
  await browser.open(tab, destination, `${linkFor(fx[1])}&daski_qa=${token}`);
  // Both sides of the boundary: a copy at exactly 30 minutes stays; a page after it is a new direct visit.
  now += 30 * 60_000;
  await browser.copy(tab, destination);
  now += 30 * 60_000 + 1;
  await browser.open(tab, '/agents');
  // A fresh untagged tab is direct; duplicate, malformed and unregistered references are unknown.
  await browser.open(browser.tab(), '/', `?daski_qa=${token}`);
  await browser.open(browser.tab(), '/', `?ref=fx2-a&ref=fx2-b&daski_qa=${token}`);
  await browser.open(browser.tab(), '/', `?ref=Not!Valid&daski_qa=${token}`);
  await browser.open(browser.tab(), '/', `?ref=fx2-unregistered&daski_qa=${token}`);
  // A valid reference without UTM tags is attributed; conflicting tags keep the registration and are flagged.
  await browser.open(browser.tab(), '/', `?ref=fx2-c&daski_qa=${token}`);
  await browser.open(browser.tab(), '/', `?ref=fx2-c&utm_medium=paid_social&daski_qa=${token}`);
  // An untagged return from outside the site within 30 minutes is a new direct visit, not the earlier arm.
  const back = browser.tab();
  await browser.open(back, destination, `${linkFor(fx[2])}&daski_qa=${token}`);
  await browser.open(back, '/', '', 'navigate');
  await browser.copy(back, '/');
  // A direct legacy prompt: an untagged visitor copies the plain prompt.
  const legacy = browser.tab();
  await browser.open(legacy, '/agents', `?daski_qa=${token}`);
  await browser.copy(legacy, '/agents');

  const result = await report({ traffic: 'qa' });
  assert.deepEqual(counts(row(result, 'fx2-a').traffic.qa), { visits: 1, convertedVisits: 1, copyActions: 2 });
  assert.deepEqual(counts(row(result, 'fx2-b').traffic.qa), { visits: 1, convertedVisits: 1, copyActions: 1 });
  assert.deepEqual(counts(row(result, 'fx2-c').traffic.qa), { visits: 3, convertedVisits: 0, copyActions: 0 });
  assert.equal(row(result, 'fx2-c').traffic.qa.utmMismatchVisits, 1);
  const delta = source => {
    const after = sourceRow(result, source).traffic.qa;
    const earlier = sourceRow(before, source).traffic.qa;
    return { visits: after.visits - earlier.visits, convertedVisits: after.convertedVisits - earlier.convertedVisits, copyActions: after.copyActions - earlier.copyActions };
  };
  // Direct: the expired visit, the fresh untagged tab, the outside return (which copied once) and the legacy prompt visit (which copied once).
  assert.deepEqual(delta('direct'), { visits: 4, convertedVisits: 2, copyActions: 2 });
  assert.deepEqual(delta('unknown'), { visits: 3, convertedVisits: 0, copyActions: 0 });
});

test('fixture 3: out-of-order and retried delivery converge once; a collector error, bots and coverage gaps stay visible', { skip }, async () => {
  assert.equal((await register(registration({ ref: 'fx3-a', experiment: 'FX3', arm: 'A', placement: 'owned', medium: 'organic_social', creative: 'c', campaign: 'fx3' }))).status, 201);
  const token = await qaToken('release-fixture-3');
  const browser = new Browser();
  const tab = browser.tab();
  const search = `?ref=fx3-a&daski_qa=${token}`;
  const landing = browser.tracker(tab, destination).rendered(mod.schema.entryFromSearch(search), token, 'navigate');
  const copy = browser.tracker(tab, destination).promptCopied();
  // The copy arrives before its landing: it is flagged unmatched, not credited.
  assert.equal(await browser.deliver(copy), 204);
  // One client is limited to 120 events a minute; the browser retries a 429 later with the same IDs.
  const flood = new Browser();
  const visit = () => flood.tracker(flood.tab(), '/').rendered(mod.schema.UNTAGGED, 'unverified', 'navigate');
  const statuses = [];
  for (let i = 0; i < 121; i++) statuses.push(await flood.deliver(visit()));
  assert.equal(statuses.filter(status => status === 204).length, 120);
  assert.equal(statuses.at(-1), 429);
  let result = await report({ ref: 'fx3-a', traffic: 'qa' });
  assert.deepEqual(counts(result.rows[0].traffic.qa), { visits: 0, convertedVisits: 0, copyActions: 0 });
  assert.equal(result.rows[0].traffic.qa.unmatchedCopies, 1);
  // A collector error: the browser keeps the batch and retries with the same IDs.
  const { MeasurementRuntime, measurementRuntime, useMeasurementRuntime } = mod.runtime;
  const healthy = measurementRuntime();
  const broken = new MeasurementRuntime({ ...healthy.config, databaseUrl: 'postgres://nobody@127.0.0.1:1/none' });
  // A process that read the switch as on before its database stopped answering.
  broken.setEnabled(true);
  useMeasurementRuntime(broken);
  try {
    assert.equal(await browser.deliver(landing), 503);
  } finally {
    useMeasurementRuntime(healthy);
    await broken.stop();
  }
  // Retries of both observations, after the collector recovers, count once.
  for (const batch of browser.sent) assert.equal(await browser.post(batch), 204);
  for (const batch of browser.sent) assert.equal(await browser.post(batch), 204);
  result = await report({ ref: 'fx3-a', traffic: 'qa' });
  assert.deepEqual(counts(result.rows[0].traffic.qa), { visits: 1, convertedVisits: 1, copyActions: 1 });
  assert.equal(result.rows[0].traffic.qa.unmatchedCopies, 0);
  // The failed minute stays visible once the database answers again: coverage is incomplete, rates unavailable.
  assert.equal(result.coverage.status, 'incomplete');
  assert.ok(result.coverage.collectorErrorMinutes >= 1);
  assert.equal(result.rows[0].traffic.qa.visitToCopyRate, null);

  // A crawler that runs scripts, and a browser reporting automation, add no customer visits.
  const customerBefore = (await report({ ref: 'fx3-a' })).rows[0].traffic;
  assert.equal(await new Browser({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' }).open(new Browser().tab(), destination, '?ref=fx3-a'), 204);
  assert.equal(await new Browser({ automated: true }).open(new Browser().tab(), destination, '?ref=fx3-a'), 204);
  const afterBots = (await report({ ref: 'fx3-a' })).rows[0].traffic;
  assert.equal(afterBots.customer.visits, customerBefore.customer.visits);
  assert.equal(afterBots.automated.visits, customerBefore.automated.visits + 2);
  // A real customer visit counts as eligible.
  assert.equal(await new Browser().open(new Browser().tab(), destination, '?ref=fx3-a'), 204);
  assert.equal((await report({ ref: 'fx3-a' })).rows[0].traffic.customer.visits, customerBefore.customer.visits + 1);

  // An interval the collector did not cover is incomplete: counts stay, rates are unavailable.
  const gap = await report({ ref: 'fx3-a', from: new Date(startedAt.getTime() - 10 * 60_000).toISOString() });
  assert.equal(gap.coverage.status, 'incomplete');
  assert.equal(gap.coverage.uncoveredMinutes, 10);
  assert.equal(gap.rows[0].traffic.qa.visits, 1);
  assert.equal(gap.rows[0].traffic.qa.visitToCopyRate, null);
  // An interval marked unavailable is incomplete too; a covered interval with no observations reports zeros.
  const later = new Date(Date.now() + 60 * 60_000);
  const mark = await call(mod.unavailable, {
    method: 'POST', path: '/measurement/v1/unavailable', token: ADMIN,
    body: { from: later.toISOString(), to: new Date(later.getTime() + 60_000).toISOString(), reason: 'fixture outage' },
  });
  assert.equal(mark.status, 201);
  const marked = await report({ from: later.toISOString(), to: new Date(later.getTime() + 120_000).toISOString() });
  assert.equal(marked.coverage.status, 'incomplete');
  assert.equal(marked.coverage.unavailable[0].reason, 'fixture outage');
});

test('the switch fails closed until read, turns collection and GA4 off without touching pages, and back on', { skip }, async () => {
  // A process that has not read the switch yet neither collects nor loads GA4, and asks browsers to retry.
  const fresh = new mod.runtime.MeasurementRuntime({ ...mod.runtime.measurementRuntime().config, ga4MeasurementId: 'G-TEST1234' });
  assert.deepEqual(fresh.page('home', null), { collect: false, surface: 'home', service: null, ga: null });
  assert.equal(fresh.switchUnknown, true);
  await fresh.tick();
  assert.deepEqual(fresh.page('home', null), { collect: true, surface: 'home', service: null, ga: 'G-TEST1234' });
  await fresh.stop();
  const runtime = mod.runtime.measurementRuntime();
  assert.equal((await call(mod.toggle, { method: 'PUT', path: '/measurement/v1/switch', token: REPORT, body: { enabled: false } })).status, 401);
  assert.equal((await call(mod.toggle, { method: 'PUT', path: '/measurement/v1/switch', token: ADMIN, body: { enabled: false } })).status, 200);
  assert.deepEqual(runtime.page('home', null), { collect: false, surface: 'home', service: null, ga: null });
  const { rows: [{ count: before }] } = await pool.query('SELECT count(*) FROM measurement_events');
  assert.equal(await new Browser().open(new Browser().tab(), '/', ''), 204);
  const { rows: [{ count: afterOff }] } = await pool.query('SELECT count(*) FROM measurement_events');
  assert.equal(afterOff, before);
  await runtime.tick();
  assert.equal(runtime.collecting, false, 'every instance reads the switch on its next tick');
  assert.equal((await call(mod.toggle, { method: 'PUT', path: '/measurement/v1/switch', token: ADMIN, body: { enabled: true } })).status, 200);
  await runtime.tick();
  assert.equal(runtime.collecting, true);
  const status = await call(mod.toggle, { path: '/measurement/v1/switch', token: REPORT });
  assert.deepEqual(await status.json(), { enabled: true });
});
