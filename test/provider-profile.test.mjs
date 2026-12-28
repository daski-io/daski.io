import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  parseServiceIndex,
  providerDetailFromServices,
  providerPath,
  providerIdentityUrl,
} from '../src/lib/api.ts';
import { ownershipDisclosure } from '../src/lib/ownership.ts';
import { providerProfilePresentation } from '../src/lib/providerPresentation.ts';
import { parseRailMetadata } from '../src/lib/railMetadata.ts';

const ROOT = new URL('../', import.meta.url);
const serviceFixture = JSON.parse(readFileSync(
  new URL('./vectors/public-v3-services.json', import.meta.url),
  'utf8',
));
const railFixture = JSON.parse(readFileSync(
  new URL('./vectors/daski-chain-v3.json', import.meta.url),
  'utf8',
));
const read = (path) => readFile(new URL(path, ROOT), 'utf8');

function catalogService() {
  return parseServiceIndex(structuredClone(serviceFixture)).services[0];
}

test('groups catalog services into a provider detail and canonical route', () => {
  const service = catalogService();
  const sibling = structuredClone(service);
  sibling.gatewayRegistrationId = 'second-registration';
  sibling.serviceId = `0x${'cd'.repeat(32)}`;
  sibling.name = 'Second laboratory service';

  const outsider = structuredClone(service);
  outsider.gatewayRegistrationId = 'other-registration';
  outsider.providerAgentId = '99';
  outsider.serviceId = `0x${'ef'.repeat(32)}`;

  const provider = providerDetailFromServices([service, sibling, outsider], '41');

  assert.ok(provider);
  assert.equal(provider.providerName, 'Example Research LLC');
  assert.deepEqual(provider.services.map(({ name }) => name), [
    'Laboratory Analysis',
    'Second laboratory service',
  ]);
  assert.equal(providerPath(provider), '/provider/41');
  assert.equal(providerDetailFromServices([service], '99'), null);
  assert.throws(
    () => providerDetailFromServices([service], 'not-an-agent'),
    /provider agent ID is invalid/,
  );
});

test('takes the provider website from the catalog, never the API origin, and shows none when there is none', async () => {
  const withWebsite = (value) => {
    const index = structuredClone(serviceFixture);
    index.services[0].providerWebsiteUrl = value;
    return parseServiceIndex(index).services[0];
  };
  // The gateway's golden vector carries the provider's website.
  assert.equal(catalogService().providerWebsiteUrl, 'https://example-research.example/');
  assert.equal(withWebsite('https://provider-site.example/').providerWebsiteUrl, 'https://provider-site.example/');
  for (const bad of ['http://example.com/', 'https://user:pass@example.com/', 'https://example.com/#about', '', null, 'not a url', 42]) {
    assert.equal(withWebsite(bad).providerWebsiteUrl, null, String(bad));
  }
  // A provider's detail takes the website any of its services carries.
  const first = withWebsite(null);
  const second = catalogService();
  second.gatewayRegistrationId = 'second-registration';
  second.serviceId = `0x${'cd'.repeat(32)}`;
  assert.equal(providerDetailFromServices([first, second], '41').providerWebsiteUrl, 'https://example-research.example/');
  assert.equal(providerDetailFromServices([first], '41').providerWebsiteUrl, null);

  const view = await read('src/views/ProviderProfilePage.tsx');
  assert.doesNotMatch(view, /providerA2AUrl\}>Website/);
  assert.match(view, /provider\.providerWebsiteUrl \? \(/);
  assert.match(view, /rel=\{provided \? 'noreferrer nofollow' : 'noreferrer'\}/);
});

test('joins provider services and purchases to standard-rail outcomes', () => {
  const service = catalogService();
  const provider = providerDetailFromServices([service], service.providerAgentId);
  const metadata = parseRailMetadata(structuredClone(railFixture));
  const outcome = metadata.outcomes[0];

  assert.ok(provider);
  outcome.providerAgentId = provider.providerAgentId;
  outcome.serviceId = service.serviceId;
  outcome.service = { id: service.serviceId, name: service.name };
  outcome.skill = { id: service.skills[0].skillId, name: service.skills[0].name };
  outcome.providerReputation.recentPurchases = structuredClone(
    outcome.serviceReputation.recentPurchases,
  );

  const presentation = providerProfilePresentation(provider, metadata);

  assert.equal(presentation.reputation?.transactionCount, '2');
  assert.equal(presentation.services[0].reputation?.totalPaid, '5000000');
  assert.equal(presentation.purchases.length, 1);
  assert.equal(presentation.purchases[0].outcome.serviceId, service.serviceId);
  assert.equal(presentation.purchases[0].buyerName, 'Test Buyer');
});

// The vector's outcome joined to the catalog provider, with the recovered
// counts set (or left absent) on a copy of its reputation blocks.
function joinedPresentation(recovered) {
  const service = catalogService();
  const provider = providerDetailFromServices([service], service.providerAgentId);
  const raw = structuredClone(railFixture);
  const source = raw.outcomes[0];
  // Two failed orders at provider scope, so both can be recovered.
  Object.assign(source.providerReputation, {
    transactionCount: '3', failedCount: '2', completionSampleSize: '3', completionRate: 33.33,
  });
  if ('provider' in recovered) source.providerReputation.recoveredCount = recovered.provider;
  if ('service' in recovered) source.serviceReputation.recoveredCount = recovered.service;
  const metadata = parseRailMetadata(raw);
  const outcome = metadata.outcomes[0];
  outcome.providerAgentId = provider.providerAgentId;
  outcome.serviceId = service.serviceId;
  return providerProfilePresentation(provider, metadata);
}

test('leaves every figure as read when no order was recovered', () => {
  for (const recovered of [{}, { provider: null, service: null }, { provider: '0', service: '0' }]) {
    const presentation = joinedPresentation(recovered);
    assert.equal(presentation.reputation?.completionRate, 33.33);
    assert.equal(presentation.reputation?.failedCount, '2');
    assert.equal(presentation.services[0].reputation?.completionRate, 50);
  }
});

test('counts failed orders later recovered as completed, completion rate included', () => {
  const presentation = joinedPresentation({ provider: '2', service: '1' });
  const unrecovered = joinedPresentation({});
  assert.equal(presentation.reputation?.failedCount, '0');
  assert.equal(
    presentation.reputation?.completedCount,
    String(BigInt(unrecovered.reputation.completedCount) + 2n),
  );
  assert.equal(presentation.reputation?.completionRate, 100);
  assert.equal(presentation.services[0].reputation?.failedCount, '0');
  assert.equal(presentation.services[0].reputation?.completionRate, 100);
  assert.equal('recovered' in presentation, false);
  assert.equal('recovered' in presentation.services[0], false);
  // More recoveries than failures never make a count negative.
  assert.equal(joinedPresentation({ provider: '5', service: '5' }).reputation?.failedCount, '0');
});

test('renders no separate recovered figure', async () => {
  const view = await read('src/views/ProviderProfilePage.tsx');
  assert.doesNotMatch(view, /recovered/i);
  assert.match(
    view,
    /label: 'Completion rate', value: reputationRate\(reputation\?\.completionRate \?\? null\)/,
  );
});

test('serves provider details from the catalog and links them from services', async () => {
  const [route, view, facts, record] = await Promise.all([
    read('src/pages/provider/[providerAgentId].astro'),
    read('src/views/ProviderProfilePage.tsx'),
    read('src/components/service/ServiceFacts.tsx'),
    read('src/components/service/ServiceTrackRecord.tsx'),
  ]);

  // Both reads address the instance's gateway target, never a module default.
  assert.match(route, /getProviderDetail\(target, providerAgentId\)/);
  assert.match(route, /getRailMetadata\(target\)/);
  assert.deepEqual([...view.matchAll(/label: '([^']+)'/g)].map(([, label]) => label),
    ['Purchases', 'Sales', 'Completion rate', 'Buyer satisfaction']);
  assert.match(view, />Services<\/h2>/);
  assert.match(view, />Recent purchases<\/h2>/);
  assert.match(facts, /href=\{providerPath\(service\)\}/);
  assert.match(record, /href=\{providerPath\(service\)\}>Seller profile →/);
});

test('finds the identity document beside the agent cards, under a hosted provider\'s own path', () => {
  assert.equal(providerIdentityUrl('https://provider.example/agent-cards/lab.json'), 'https://provider.example/.well-known/agent.json');
  assert.equal(providerIdentityUrl('https://hosted.example/p/7/agent-cards/hosted-service.json'), 'https://hosted.example/p/7/.well-known/agent.json');
  assert.equal(providerIdentityUrl('https://provider.example/cards/lab.json'), null);
});

test('discloses founder ownership by the seller\'s own domain, never by its name', () => {
  const said = "Blue T Group is owned by Daski's founder.";
  assert.equal(ownershipDisclosure('https://provider.bluetgroup.com/agent-cards/mailboxes.json', 'Blue T Group'), said);
  assert.equal(ownershipDisclosure('https://sandbox-provider.bluetgroup.com/agent-cards/mailboxes.json', 'Blue T Group'), said);
  assert.equal(ownershipDisclosure('https://bluetgroup.com.example/agent-cards/x.json', 'Blue T Group'), null);
  assert.equal(ownershipDisclosure('https://notbluetgroup.com/agent-cards/x.json', 'Blue T Group'), null);
  assert.equal(ownershipDisclosure('not a url', 'Blue T Group'), null);
});
