import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  activityView,
  marketplacePresentation,
  relativeTime,
  servicePurchaseRows,
  timeAgo,
} from '../src/lib/marketplacePresentation.ts';
import { parseRailMetadata } from '../src/lib/railMetadata.ts';

const chainFixture = JSON.parse(readFileSync(
  new URL('./vectors/daski-chain-v3.json', import.meta.url),
  'utf8',
));

function reputation(overrides = {}) {
  return {
    transactionCount: '0', totalPaid: '0', recentPurchases: [], safeBlock: null,
    ...overrides,
  };
}

function outcome(outcomeId, outcomeReputation) {
  return {
    outcomeId,
    serviceId: `0x${(outcomeId === 'domain' ? '11' : '22').repeat(32)}`,
    providerAgentId: '1',
    serviceReputation: outcomeReputation,
  };
}

const domainReputation = reputation({
  transactionCount: '9007199254740993', totalPaid: '5000000000', safeBlock: '100',
  recentPurchases: [{
    amount: '5000000', outcomeId: 'domain', timestamp: '2026-08-16T12:00:00.000Z',
  }],
});

test('derives marketplace totals and public purchase rows from the new rail', () => {
  const domain = outcome('domain', domainReputation);
  const presented = marketplacePresentation({
    outcomes: [
      domain,
      { ...outcome('domain-renewal', domainReputation), serviceId: domain.serviceId },
      outcome('mailbox', reputation({
        transactionCount: '2', totalPaid: '1250000', safeBlock: '101',
        recentPurchases: [{
          amount: '1250000', outcomeId: 'mailbox', timestamp: '2026-08-17T12:00:00.000Z',
        }],
      })),
    ],
  });

  assert.equal(presented.serviceCount, 2);
  assert.equal(presented.transactionCount, '9007199254740995');
  assert.equal(presented.totalPaid, '5,001.25');
  assert.equal(presented.safeBlock, '101');
  assert.deepEqual(presented.purchases.map((purchase) => purchase.outcome.outcomeId), [
    'mailbox', 'domain',
  ]);
  assert.equal(relativeTime('2026-08-17T11:59:00.000Z', Date.parse('2026-08-17T12:00:00.000Z')), '1m ago');
});

test('retains the established marketplace hierarchy while using rail data', async () => {
  const root = new URL('../', import.meta.url);
  const read = (path) => readFile(new URL(path, root), 'utf8');
  const [activity, facts, folds, skills, directory, table] = await Promise.all([
    read('src/views/ActivityPage.tsx'),
    read('src/components/service/ServiceFacts.tsx'),
    read('src/components/service/ServiceFolds.tsx'),
    read('src/components/service/ServiceSkillsTable.tsx'),
    read('src/components/home/ServicesDirectory.tsx'),
    read('src/components/PurchasesTable.tsx'),
  ]);

  assert.match(activity, /What&apos;s happening on/);
  assert.deepEqual([...activity.matchAll(/label: '([^']+)'/g)].map(([, label]) => label), ['Services', 'Purchases', 'Total spent']);
  assert.match(activity, /Latest purchases/);
  assert.match(activity, /Chain data unavailable\./);
  assert.match(activity, /Showing the last verified projection/);
  assert.match(activity, /No finalized paid activity yet\./);
  // The settlement layer and its contracts are documented for agents, not shown to buyers.
  assert.doesNotMatch(activity, /contracts|splitter|safe ?block/i);
  assert.match(table, /explorerTx\(explorerUrl, row\.txHash\)/);
  // Counts are grouped by thousands and payments always show cents.
  assert.match(activity, /groupThousands\(view\.serviceCount\)/);
  assert.match(activity, /groupThousands\(view\.transactionCount\)/);
  assert.match(table, /\{atomicUsdcCents\(row\.amount\)\} USDC/);

  // Cards and service pages state the same four facts through the same helpers.
  for (const source of [directory, facts]) {
    for (const label of ['Price', 'Turnaround', 'Sold by', 'Fulfilled by']) assert.ok(source.includes(`<dt>${label}</dt>`), label);
    assert.match(source, /priceLabel\(service\.price\)/);
    assert.match(source, /turnaroundLabel\(service\.turnaroundEstimate\)/);
    assert.match(source, /fulfilledBy && \(/);
  }
  for (const label of ['Setup guide', 'MCP endpoint', 'Service specification (JSON)', 'Provider identity (JSON)', 'Service ID']) {
    assert.ok(folds.includes(`<dt>${label}</dt>`), label);
  }
  assert.match(folds, /<details className="fold" id="for-agents">/);
  for (const source of [facts, folds, skills]) {
    assert.doesNotMatch(source, /signed (?:delivery )?deadline|x402-v2|exact-evm|bindingProfile|Outcome splitter/i);
  }
});

test('flattens the activity view into serializable rows for the island', () => {
  const metadata = parseRailMetadata(structuredClone(chainFixture));
  const view = activityView(metadata, 1);

  assert.equal(view.chainId, 84532);
  assert.equal(view.network, metadata.network);
  assert.ok(!('contracts' in view), 'the page shows no contracts');
  assert.equal(view.serviceCount, 1);
  assert.equal(view.purchases.length, 1);
  const [row] = view.purchases;
  const [purchase] = metadata.outcomes[0].serviceReputation.recentPurchases;
  assert.equal(row.serviceId, metadata.outcomes[0].serviceId);
  assert.equal(row.serviceName, 'Domain Management');
  assert.equal(row.skillName, 'Register Domain');
  assert.equal(row.amount, purchase.amount);
  assert.equal(row.orderKey, purchase.orderKey);
  assert.ok(!('outcome' in row), 'rows must not drag the full outcome along');
  assert.ok(JSON.stringify(view).length < JSON.stringify(metadata).length);
  assert.equal(activityView(metadata, 0).purchases.length, 0);
});


test('Activity preserves parsed checkout names after a rename or retirement', () => {
  const raw = structuredClone(chainFixture);
  const source = raw.outcomes[0];
  const purchase = source.serviceReputation.recentPurchases[0];
  purchase.serviceName = 'Original Service';
  purchase.skillName = 'Form Entity';
  source.service.name = 'Renamed Service';
  source.skill.name = 'Renamed Skill';
  let metadata = parseRailMetadata(raw);
  assert.equal(activityView(metadata).purchases[0].serviceName, 'Original Service');
  assert.equal(activityView(metadata).purchases[0].skillName, 'Form Entity');
  source.outcomeId = 'renew-registered-agent';
  source.skill.name = 'Renew Registered Agent';
  metadata = parseRailMetadata(raw);
  assert.equal(activityView(metadata).purchases[0].skillName, 'Form Entity');
});

test('Activity never substitutes another skill for an unresolved historical purchase', () => {
  const metadata = parseRailMetadata(structuredClone(chainFixture));
  const source = metadata.outcomes[0];
  const purchase = source.serviceReputation.recentPurchases[0];
  source.skill.name = 'Renew Registered Agent';
  purchase.outcomeId = 'form-entity';
  assert.equal(activityView(metadata).purchases[0].skillName, 'form-entity');
  purchase.outcomeId = 'unknown';
  assert.equal(activityView(metadata).purchases[0].skillName, 'Unknown skill');
});

test('shows the marketplace total spent rounded to two decimals', () => {
  const presented = marketplacePresentation({
    outcomes: [outcome('domain', reputation({ totalPaid: '12345678' }))],
  });
  assert.equal(presented.totalPaid, '12.35');
});

test('writes ages in words', () => {
  const now = Date.parse('2026-08-17T12:00:00.000Z');
  assert.equal(timeAgo('2026-08-17T11:59:30.000Z', now), 'just now');
  assert.equal(timeAgo('2026-08-17T11:59:00.000Z', now), '1 minute ago');
  assert.equal(timeAgo('2026-08-17T09:00:00.000Z', now), '3 hours ago');
  assert.equal(timeAgo('2026-08-16T12:00:00.000Z', now), '1 day ago');
  assert.equal(timeAgo('2026-07-17T12:00:00.000Z', now), '31 days ago');
  assert.equal(timeAgo('2023-11-21T12:00:00.000Z', now), '1,000 days ago');
  assert.equal(timeAgo('unknown', now), 'unknown');
});

test('lists the purchases of one service only', () => {
  const metadata = parseRailMetadata(structuredClone(chainFixture));
  const [outcome] = metadata.outcomes;
  const rows = servicePurchaseRows(metadata, outcome.serviceId.toUpperCase().replace('0X', '0x'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].skillName, 'Register Domain');
  assert.deepEqual(servicePurchaseRows(metadata, `0x${'00'.repeat(32)}`), []);
});
