import assert from 'node:assert/strict';
import test from 'node:test';
import { promptCopyPath } from '../src/lib/promptCopy.ts';
import { ALL } from '../src/pages/events/prompt-copy/[...dimensions].ts';

const origin = 'https://daski.io';
const path = '/events/prompt-copy/';
const known = 'agents/reddit/offer';
function receive(dimensions, options = {}, query = '') {
  const request = new Request(origin + path + dimensions + query, {
    method: 'POST', headers: { 'sec-fetch-site': 'same-origin' }, ...options,
  });
  return ALL({ request, params: { dimensions } });
}

test('copy paths contain only recognized campaign tags from the current page', () => {
  assert.equal(promptCopyPath('agents', '?utm_content=offer&utm_source=reddit'), path + known);
  assert.equal(promptCopyPath('service', ''), path + 'service/direct/untagged');
  assert.equal(promptCopyPath('home', '?utm_source=private-value&utm_content=unlisted&email=hidden'), path + 'home/other/other');
  assert.equal(promptCopyPath('service', '?utm_source=near&utm_content=inference'), path + 'service/near/inference');
});

test('only valid same-origin POSTs with bounded placement, source and creative are counted', async () => {
  for (const headers of [
    { 'sec-fetch-site': 'same-origin' },
    { 'sec-fetch-site': 'same-origin', origin: 'null' },
    { origin },
  ]) {
    const response = await receive(known, { headers });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(await response.text(), '');
  }
  for (const headers of [
    {}, { origin: 'null' }, { origin: 'https://example.com' },
    { 'sec-fetch-site': 'cross-site', origin }, { 'sec-fetch-site': 'same-site', origin },
    { 'sec-fetch-site': 'same-origin', origin: 'https://example.com' },
  ]) assert.equal((await receive(known, { headers })).status, 403);
  for (const method of ['GET', 'HEAD', 'PUT', 'OPTIONS']) {
    const response = await receive(known, { method });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'POST');
  }
  for (const dimensions of ['', 'agents/reddit', 'unknown/reddit/demo', 'agents/unknown/demo',
    'agents/reddit/unknown', 'agents/reddit/demo/extra']) {
    assert.equal((await receive(dimensions)).status, 400, dimensions);
  }
  assert.equal((await receive(known, {}, '?extra=unknown')).status, 400);
});
