import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Tests the actual compiled Astro endpoints, raw guide bundling, MCP streaming,
// and the preserved gateway URL. The gateway is an offline REST fixture.
const calls = [];
let siteUrl;
const gateway = createServer(async (req, res) => {
  if (req.url === '/mcp') { res.writeHead(307, { location: `${siteUrl}/mcp` }); res.end(); return; }
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
  calls.push({ path: req.url, body });
  res.setHeader('content-type', 'application/json');
  if (req.url === '/.well-known/mcp.json') { res.end(JSON.stringify({ name: 'daski-gateway', version: 'gateway-fixture', description: 'Gateway runtime', confirmationSigning: { chainId: 84532 }, transport: { type: 'streamable-http', url: 'https://gateway.example/mcp' }, buyerCli: { version: '0.4.3' } })); return; }
  if (req.url === '/public/v2/outcomes/search') { res.end(JSON.stringify({ outcomes: [], searchHint: { terms: ['domain'] } })); return; }
  if (req.url === '/outcomes/42/domain/purchase') {
    if (!body.paymentPayload) { res.writeHead(402); res.end(JSON.stringify({ x402Version: 2, accepts: [] })); }
    else { res.end(JSON.stringify({ state: 'DISPATCHED', orderHandle: 'smoke-order', receipt: {}, x402OfferReceipt: null })); }
    return;
  }
  res.writeHead(404); res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Unknown fixture route' } }));
});
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
await listen(gateway);
const gatewayUrl = `http://127.0.0.1:${gateway.address().port}`;
process.env.ASTRO_NODE_AUTOSTART = 'disabled';
process.env.DASKI_NETWORK = 'testnet';
process.env.GATEWAY_URL = gatewayUrl;
process.env.GATEWAY_INTERNAL_URL = gatewayUrl;
const { handler } = await import('../dist/server/entry.mjs');
const site = createServer(handler);
await listen(site);
siteUrl = `http://127.0.0.1:${site.address().port}`;
process.env.SITE_URL = siteUrl;
const contract = JSON.parse(await readFile(new URL('../test/fixtures/gateway-wire/mcp-tool-surface.json', import.meta.url), 'utf8'));
async function rpc(base, method, params = {}, protocolVersion = '2025-06-18') {
  const response = await fetch(`${base}/mcp`, { method: 'POST', headers: {
    'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': protocolVersion, 'mcp-method': method,
  }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const raw = await response.text();
  assert.equal(response.status, 200, raw);
  const text = raw.startsWith('event:') || raw.startsWith('data:') ? raw.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('') : raw;
  const value = JSON.parse(text); assert.ok(value.result, JSON.stringify(value)); return value.result;
}
try {
  const clientInfo = { name: 'daski-website-runtime-test', version: '1.0.0' };
  const initialized = await rpc(siteUrl, 'initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo,
  }, '2025-11-25');
  const discovered = await rpc(siteUrl, 'server/discover', { _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {},
    'io.modelcontextprotocol/clientInfo': clientInfo,
  } }, '2026-07-28');
  const info = initialized.serverInfo;
  assert.deepEqual(discovered._meta?.['io.modelcontextprotocol/serverInfo'], info);
  assert.equal(info.name, 'daski');
  assert.equal(info.title, 'Daski');
  assert.ok(info.description?.trim());
  assert.equal(info.websiteUrl, siteUrl);
  assert.deepEqual(info.icons.map(icon => icon.theme).sort(), ['dark', 'light']);
  for (const icon of info.icons) {
    assert.equal(new URL(icon.src).origin, siteUrl);
    const response = await fetch(icon.src);
    assert.equal(response.status, 200, icon.src);
    assert.equal(icon.mimeType, 'image/png');
    assert.match(response.headers.get('content-type'), /^image\/png/);
    const png = Buffer.from(await response.arrayBuffer());
    assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    assert.deepEqual(icon.sizes, [`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`]);
  }
  assert.equal(calls.length, 0, 'MCP branding discovery must not depend on gateway availability');

  const manifest = await (await fetch(`${siteUrl}/.well-known/mcp.json`)).json();
  for (const key of Object.keys(info)) assert.deepEqual(manifest[key], info[key], key);
  assert.deepEqual(manifest.gateway, { name: 'daski-gateway', version: 'gateway-fixture' });
  assert.deepEqual(manifest.buyerCli, { version: '0.4.3' });
  assert.deepEqual(manifest.confirmationSigning, { chainId: 84532 });
  assert.equal(manifest.testnet, undefined, 'Only the mainnet manifest points to the testnet');
  assert.doesNotMatch(initialized.instructions, /testnet|sandbox/i);
  assert.equal(manifest.discovery.openapi, `${gatewayUrl}/openapi.json`);
  assert.equal(manifest.discovery.x402, `${gatewayUrl}/.well-known/x402`);
  assert.equal((await fetch(`${siteUrl}/openapi.json`)).status, 404, 'Paid routes belong to the gateway origin');

  const indexResponse = await fetch(`${siteUrl}/.well-known/agent-skills/index.json`);
  assert.equal(indexResponse.status, 200);
  const index = await indexResponse.json();
  for (const guide of index.skills) {
    const response = await fetch(guide.url); assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/markdown/);
    const text = await response.text(); assert.doesNotMatch(text, /\{\{/);
    assert.equal(createHash('sha256').update(text).digest('hex'), guide.sha256);
  }
  for (const path of ['/llms.txt', '/llms-full.txt', '/.well-known/skills/index.json']) {
    assert.equal((await fetch(siteUrl + path)).status, 200, path);
  }
  const skillResponse = await fetch(`${siteUrl}/skills/SKILL.md`);
  assert.equal(skillResponse.status, 200);
  const skillContent = await skillResponse.text();
  const skillHeaders = ['content-type', 'cache-control', 'access-control-allow-origin', 'x-content-type-options', 'etag'];
  for (const path of ['/skill.md', '/SKILL.md', '/.well-known/skills/daski/SKILL.md']) {
    const response = await fetch(siteUrl + path, { redirect: 'manual' });
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), skillContent, path);
    for (const header of skillHeaders) assert.equal(response.headers.get(header), skillResponse.headers.get(header), `${path}: ${header}`);
    const head = await fetch(siteUrl + path, { method: 'HEAD', redirect: 'manual' });
    assert.equal(head.status, 200, path);
    assert.equal(await head.text(), '', path);
    for (const header of skillHeaders) assert.equal(head.headers.get(header), skillResponse.headers.get(header), `${path} HEAD: ${header}`);
  }
  for (const path of ['/not-a-guide.md', '/Skill.md', '/skills/not-a-guide.md']) {
    assert.equal((await fetch(siteUrl + path, { redirect: 'manual' })).status, 404, path);
  }
  const metadata = await (await fetch(`${siteUrl}/.well-known/mcp.json`)).json();
  assert.equal(metadata.transport.url, siteUrl + '/mcp');
  const agents = await (await fetch(siteUrl + '/agents')).text();
  assert.ok(agents.includes(`Fetch ${siteUrl}/skills/setup.md`));
  const listed = await rpc(siteUrl, 'tools/list');
  assert.deepEqual(listed.tools.map(({name,inputSchema,outputSchema,annotations,_meta}) => ({name,inputSchema,outputSchema,annotations,...(_meta ? {_meta} : {})})).sort((a,b) => a.name.localeCompare(b.name)), contract.tools);
  assert.deepEqual(listed.tools.find(tool => tool.name === 'daski_call_free_skill')?._meta, { 'openai/fileParams': ['file'] });
  const guide = await rpc(siteUrl, 'tools/call', { name: 'daski_get_setup_guide', arguments: {} });
  assert.equal(guide.structuredContent.markdown, await (await fetch(siteUrl + '/skills/setup.md')).text());
  const search = await rpc(gatewayUrl, 'tools/call', { name: 'daski_list_outcomes', arguments: { text: 'domain' } });
  assert.deepEqual(search.structuredContent.outcomes, []);
  assert.ok(calls.some(call => call.path === '/public/v2/outcomes/search' && call.body.text === 'domain'));
  const args = { providerAgentId: '42', outcomeId: 'domain', request: { name: 'example.info' } };
  assert.equal((await rpc(gatewayUrl, 'tools/call', { name: 'daski_buy_outcome', arguments: args })).isError, true);
  const paid = await rpc(gatewayUrl, 'tools/call', { name: 'daski_buy_outcome', arguments: { ...args, paymentPayload: { fixture: true } } });
  assert.equal(paid.structuredContent.status, 'DISPATCHED');
  assert.equal(calls.filter(call => call.path === '/outcomes/42/domain/purchase' && call.body.paymentPayload).length, 1);
  // This fixture has no sales status endpoint, like a gateway released before it: sales stay open.
  assert.ok(calls.some(call => call.path === '/public/v1/status'));
  console.log('Built website: MCP branding and icons, all guide routes, rendered prompt, MCP contract, legacy redirect, and REST purchase handoff passed.');
} finally {
  for (const server of [site, gateway]) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
