import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Campaign measurement in the built site: which pages carry the GA4 tag and
// the first-party configuration on each network, and what the collector and
// the authenticated routes answer. Each scenario runs in a fresh process. The
// "collect" scenario needs MEASUREMENT_TEST_DATABASE_URL (a Postgres user that
// may create databases); without it, it is skipped locally and fails in CI.
const scenario = process.argv[2];
if (!scenario) {
  const scenarios = ['mainnet', 'mainnet-off', 'testnet'];
  if (process.env.MEASUREMENT_TEST_DATABASE_URL) scenarios.push('collect');
  else if (process.env.CI) throw new Error('MEASUREMENT_TEST_DATABASE_URL is required in CI');
  else console.log('Built website measurement: collect scenario skipped (MEASUREMENT_TEST_DATABASE_URL is not set).');
  for (const name of scenarios) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit', timeout: 60_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `Measurement scenario ${name} failed`);
  }
  process.exit(0);
}

const catalog = JSON.parse(await readFile(new URL('../test/vectors/public-v3-services.json', import.meta.url), 'utf8'));
const rail = JSON.parse(await readFile(new URL('../test/vectors/daski-chain-v3.json', import.meta.url), 'utf8'));
const mainnet = scenario.startsWith('mainnet');
if (mainnet) {
  rail.chainId = 8453;
  rail.network = 'base';
  rail.paymentRail.network = 'eip155:8453';
}
const service = catalog.services[0];
const gateway = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/.well-known/daski-chain.json') return res.end(JSON.stringify(rail));
  if (req.url === '/public/v1/status') return res.end(JSON.stringify({ salesOpen: true }));
  if (req.url === '/public/v3/services?limit=100') return res.end(JSON.stringify(catalog));
  if (req.url === `/public/v3/services/${service.serviceId}`) return res.end(JSON.stringify(service));
  res.writeHead(404);
  res.end(JSON.stringify({ error: 'not found' }));
});
const listen = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
await listen(gateway);

const ADMIN = 'admin-' + 'm'.repeat(40);
let database = null;
let adminUrl = null;
if (scenario === 'collect') {
  adminUrl = process.env.MEASUREMENT_TEST_DATABASE_URL;
  database = `measurement_runtime_${process.pid}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${database}`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${database}`;
  process.env.MEASUREMENT_DATABASE_URL = url.toString();
  process.env.MEASUREMENT_ADMIN_TOKEN = ADMIN;
} else {
  delete process.env.MEASUREMENT_DATABASE_URL;
  delete process.env.MEASUREMENT_ADMIN_TOKEN;
}
delete process.env.MEASUREMENT_REPORT_TOKEN;
if (scenario === 'mainnet-off') process.env.GA4_MEASUREMENT_ID = 'off';
else delete process.env.GA4_MEASUREMENT_ID;
process.env.ASTRO_NODE_AUTOSTART = 'disabled';
process.env.DASKI_NETWORK = mainnet ? 'mainnet' : 'testnet';
process.env.GATEWAY_URL = `http://127.0.0.1:${gateway.address().port}`;
process.env.GATEWAY_INTERNAL_URL = '';
process.env.PROMOTIONS_INTERNAL_URL = '';
const { handler } = await import('../dist/server/entry.mjs');
const site = createServer(handler);
await listen(site);
const origin = `http://127.0.0.1:${site.address().port}`;

async function page(path) {
  const response = await fetch(origin + path);
  assert.equal(response.status, 200, path);
  const html = await response.text();
  const match = /<script type="application\/json" id="daski-measurement">([^<]*)<\/script>/.exec(html);
  return { html, config: match ? JSON.parse(match[1]) : null };
}
const collect = body => fetch(`${origin}/measurement/v1/events`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0 Chrome/131.0' },
  body: JSON.stringify(body),
});
const servicePath = `/service/${service.serviceId}`;
const event = (kind, visit) => ({
  id: randomUUID(), kind, visit, at: Date.now(), surface: 'service', service: service.serviceId,
  entry: { ref: null, refInvalid: false, utm: null }, qa: null, automated: false,
});

try {
  const home = await page('/');
  // Every page carries the browser runtime; it does nothing without a configuration.
  assert.match(home.html, /<script type="module" src="\/_astro\/[^"]+\.js"><\/script>/);
  if (scenario === 'mainnet') {
    assert.deepEqual(home.config, { collect: false, surface: 'home', service: null, ga: 'G-PSCGLVFHHW' });
    assert.deepEqual((await page('/agents')).config, { collect: false, surface: 'agents', service: null, ga: 'G-PSCGLVFHHW' });
    assert.deepEqual((await page(servicePath)).config, { collect: false, surface: 'service', service: service.serviceId, ga: 'G-PSCGLVFHHW' });
    assert.deepEqual((await page('/providers')).config, { collect: false, surface: null, service: null, ga: 'G-PSCGLVFHHW' });
    // The tag is loaded by the runtime, not inline; no Google script is in the first byte.
    assert.doesNotMatch(home.html, /googletagmanager/);
  } else if (scenario === 'mainnet-off' || scenario === 'testnet') {
    assert.equal(home.config, null);
    assert.equal((await page(servicePath)).config, null);
  }
  if (scenario !== 'collect') {
    // Without a database the collector accepts and drops, and the other routes do not exist.
    assert.equal((await collect({ v: 1, sentAt: Date.now(), events: [event('landing_view', randomUUID())] })).status, 204);
    for (const path of ['/measurement/v1/report?from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z', '/measurement/v1/placements']) {
      assert.equal((await fetch(origin + path, { headers: { authorization: 'Bearer x' } })).status, 404, path);
    }
  } else {
    // Until the process reads the switch, measurement is off and the collector asks for a retry.
    let config = home.config;
    for (let i = 0; i < 50 && !config?.collect; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
      config = (await page('/')).config;
    }
    assert.deepEqual((await page(servicePath)).config, { collect: true, surface: 'service', service: service.serviceId, ga: null });
    const visit = randomUUID();
    assert.equal((await collect({ v: 1, sentAt: Date.now(), events: [event('landing_view', visit), event('prompt_copy_succeeded', visit)] })).status, 204);
    assert.equal((await fetch(`${origin}/measurement/v1/events`, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: '{}' })).status, 403);
    assert.equal((await collect({ v: 1, sentAt: Date.now(), events: [] })).status, 400);
    const from = new Date(Date.now() - 60_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    const response = await fetch(`${origin}/measurement/v1/report?from=${from}&to=${to}`, { headers: { authorization: `Bearer ${ADMIN}` } });
    assert.equal(response.status, 200);
    const report = await response.json();
    const direct = report.rows.find(row => row.source === 'direct').traffic.customer;
    assert.deepEqual([direct.visits, direct.convertedVisits, direct.copyActions], [1, 1, 1]);
  }
  console.log(`Built website measurement: ${scenario} — page configuration, collector and authenticated routes passed.`);
} finally {
  site.close();
  gateway.close();
  if (database) {
    // FORCE ends the built server's pool connections; its pool logs that once per connection.
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.end();
  }
}
process.exit(0);
