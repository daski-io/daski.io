import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// GA4 in the built site: which pages carry its measurement ID on each network,
// that the tag is not in the first-byte HTML and that the prompt's Copy button
// sends prompt_copy_succeeded. Each scenario runs in a fresh process.
const scenario = process.argv[2];
if (!scenario) {
  for (const name of ['mainnet', 'mainnet-off', 'testnet', 'testnet-named']) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit', timeout: 60_000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `GA4 scenario ${name} failed`);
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

if (scenario === 'mainnet-off') process.env.GA4_MEASUREMENT_ID = 'off';
else if (scenario === 'testnet-named') process.env.GA4_MEASUREMENT_ID = 'G-TEST1234';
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
  const match = /<script type="application\/json" id="daski-ga4">([^<]*)<\/script>/.exec(html);
  return { html, config: match ? JSON.parse(match[1]) : null };
}

/** The layout's GA4 loader: inlined as a module script when small, otherwise a bundled module. */
async function loaderSource(html) {
  for (const [, body] of html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)) {
    if (body.includes('daski-ga4')) return body;
  }
  for (const [, src] of html.matchAll(/<script type="module" src="(\/_astro\/[^"]+\.js)"><\/script>/g)) {
    const body = await (await fetch(origin + src)).text();
    if (body.includes('daski-ga4')) return body;
  }
  return null;
}

try {
  const expected = { mainnet: { id: 'G-PSCGLVFHHW' }, 'mainnet-off': null, testnet: null, 'testnet-named': { id: 'G-TEST1234' } }[scenario];
  for (const path of ['/', '/agents', `/service/${service.serviceId}`, '/providers']) {
    const { html, config } = await page(path);
    assert.deepEqual(config, expected, path);
    // Every page carries the loader; it loads the tag only after the page is
    // visible, so no Google script is in the first-byte HTML.
    const loader = await loaderSource(html);
    assert.ok(loader, `${path} carries the GA4 loader`);
    assert.match(loader, /googletagmanager\.com\/gtag\/js/, path);
    assert.doesNotMatch(html.replace(loader, ''), /googletagmanager/, path);
  }
  // The prompt's Copy button sends the event through the page's gtag.
  const assets = new URL('../dist/client/_astro/', import.meta.url);
  const sources = await Promise.all((await readdir(assets)).filter(name => name.endsWith('.js'))
    .map(name => readFile(new URL(name, assets), 'utf8')));
  assert.ok(sources.some(source => source.includes('prompt_copy_succeeded') && source.includes('gtag')), 'the Copy handler sends prompt_copy_succeeded');
  console.log(`Built website GA4: ${scenario} — page configuration and runtime passed.`);
} finally {
  site.close();
  gateway.close();
}
process.exit(0);
