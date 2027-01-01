import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  parseServiceIndex,
  reputationRates,
  reputationTiles,
  serviceCardData,
  servicePath,
} from '../src/lib/api.ts';
import { fileSizeLimit } from '../src/lib/fileInputs.ts';
import { within } from '../src/lib/within.ts';
import { priceLabel, pricesTaxNote, priceTermNote, priceTermSuffix, servicePrice } from '../src/lib/price.ts';

const serviceIndex = JSON.parse(readFileSync(
  new URL('./vectors/public-v3-services.json', import.meta.url),
  'utf8',
));
const service = serviceIndex.services[0];
const copyServiceIndex = () => structuredClone(serviceIndex);

test('parses the gateway-owned public services contract', () => {
  const parsed = parseServiceIndex(copyServiceIndex());

  assert.equal(parsed.services.length, 1);
  assert.equal(parsed.services[0].categoryFamily, 'scientific-services');
  assert.equal(parsed.services[0].providerName, 'Example Research LLC');
  assert.equal(parsed.services[0].skills[0].skillId, 'analyze-sample');
  assert.equal(parsed.services[0].skills[0].acceptingNewOrders, true);
  assert.match(parsed.services[0].skills[0].description, /\nReturns a signed result\./);
  assert.equal(priceLabel(parsed.services[0].price), '2.50 USDC');
  assert.equal(servicePath(parsed.services[0]), `/service/${service.serviceId}`);
  assert.equal(service.skills[0].contract.acceptingNewOrders, undefined);
});

test('reads mutable skill availability outside the hashed contract', () => {
  const paused = copyServiceIndex();
  paused.services[0].skills[0].acceptingNewOrders = false;
  paused.services[0].skills[0].contract.acceptingNewOrders = true;
  assert.equal(parseServiceIndex(paused).services[0].skills[0].acceptingNewOrders, false);

  const nestedOnly = copyServiceIndex();
  delete nestedOnly.services[0].skills[0].acceptingNewOrders;
  nestedOnly.services[0].skills[0].contract.acceptingNewOrders = true;
  assert.throws(
    () => parseServiceIndex(nestedOnly),
    /skill acceptingNewOrders is invalid/,
  );
});

test('rejects duplicate canonical service ids', () => {
  assert.throws(
    () => parseServiceIndex({ services: [service, service] }),
    /duplicate service IDs/,
  );
});

test('rejects unsafe provider URLs', () => {
  assert.throws(
    () => parseServiceIndex({
      services: [{ ...service, agentCardUrl: 'http://provider.example/card' }],
    }),
    /Agent Card URL is invalid/,
  );
});

test('parses nullable reputation blocks and derives display rates', () => {
  const enriched = {
    ...service,
    serviceReputation: {
      completed: '8', failed: '1', canceled: '1', confirmed: '6',
      notConfirmed: '2', refundedAmount: '2500000', transactions: '10',
      safeBlock: '4575440',
    },
    providerReputation: {
      completed: '12', failed: '2', canceled: '2', confirmed: '9',
      notConfirmed: '3', transactions: '16', safeBlock: '4575440',
    },
  };
  const parsed = parseServiceIndex({ services: [enriched] }).services[0];
  assert.equal(parsed.serviceReputation.refundedAmount, '2500000');
  assert.equal(parsed.providerReputation.refundedAmount, null);
  const rates = reputationRates(parsed.serviceReputation);
  assert.equal(rates.purchases, 10);
  assert.equal(rates.completionRate, 80);
  assert.equal(rates.buyerSatisfaction, 75);

  const bare = parseServiceIndex({ services: [service] }).services[0];
  assert.equal(bare.serviceReputation, null);
  assert.equal(bare.providerReputation, null);
});

test('rejects malformed reputation counters', () => {
  assert.throws(
    () => parseServiceIndex({
      services: [{
        ...service,
        serviceReputation: {
          completed: '8', failed: '1', canceled: '1', confirmed: '6',
          notConfirmed: '2', transactions: 'many', safeBlock: '4575440',
        },
      }],
    }),
    /transactions is invalid/,
  );
});

const aggregateStats = {
  completed: '8', failed: '2', canceled: '0', confirmed: '6',
  notConfirmed: '2', transactions: '10', safeBlock: '4575440',
};

test('counts failed orders later recovered as completed on aggregate reputation', () => {
  const parse = (extra) => parseServiceIndex({
    services: [{
      ...service,
      serviceReputation: { ...aggregateStats, ...extra },
      providerReputation: { ...aggregateStats, ...extra },
    }],
  }).services[0];
  for (const [extra, completed, failed] of [
    [{}, '8', '2'], [{ recovered: null }, '8', '2'], [{ recovered: '0' }, '8', '2'],
    [{ recovered: '2' }, '10', '0'], [{ recovered: '5' }, '10', '0'],
  ]) {
    const parsed = parse(extra);
    for (const stats of [parsed.serviceReputation, parsed.providerReputation]) {
      assert.equal(stats.completed, completed);
      assert.equal(stats.failed, failed);
      assert.equal('recovered' in stats, false);
    }
  }
  for (const recovered of [2, '1.5', '-1', '', 'many', {}]) {
    assert.throws(
      () => parseServiceIndex({
        services: [{ ...service, serviceReputation: { ...aggregateStats, recovered } }],
      }),
      /service reputation recovered is invalid/,
      `accepted ${JSON.stringify(recovered)}`,
    );
    assert.throws(
      () => parseServiceIndex({
        services: [{ ...service, providerReputation: { ...aggregateStats, recovered } }],
      }),
      /provider reputation recovered is invalid/,
      `accepted ${JSON.stringify(recovered)}`,
    );
  }
});

test('the reputation tiles show recovered orders as completed and nothing of their own', async () => {
  const parsed = parseServiceIndex({
    services: [{
      ...service,
      serviceReputation: { ...aggregateStats, refundedAmount: '2500000', recovered: '2' },
    }],
  }).services[0];
  assert.deepEqual(reputationTiles(parsed.serviceReputation), [
    { label: 'Purchases', value: '10' },
    { label: 'Completion rate', value: '100%' },
    { label: 'Buyer satisfaction', value: '75%' },
    { label: 'Refunded', value: '2.5 USDC' },
  ]);
  const component = await readFile(
    new URL('../src/components/service/ServiceTrackRecord.tsx', import.meta.url),
    'utf8',
  );
  assert.match(component, /<Stats items=\{reputationTiles\(stats\)\} \/>/);
  assert.doesNotMatch(component, /recovered/i);
});

test('trims catalog rows to the fields a service card renders', () => {
  const [full] = parseServiceIndex(copyServiceIndex()).services;
  const card = serviceCardData(full);

  assert.deepEqual(Object.keys(card).sort(), [
    'categoryFamily', 'description', 'fulfilledBy', 'name', 'price', 'priceTerm',
    'providerLogoUrl', 'providerName', 'serviceId', 'turnaroundEstimate',
  ]);
  assert.deepEqual(card.price, full.price);
  assert.equal(servicePath(card), servicePath(full));
  assert.ok(JSON.stringify(card).length < JSON.stringify(full).length / 2);
});

test('parses owner actions and free skills alongside the listings', () => {
  const parsed = parseServiceIndex(copyServiceIndex()).services[0];

  assert.deepEqual(parsed.ownerActions, [
    {
      actionId: 'get-sample-report',
      name: 'Get Sample Report',
      description: 'Read the latest report for a sample you own. Free; wallet-authorized.',
      documentationUrl: 'https://provider.example/skills/get-sample-report.md',
      assetType: 'lab-sample',
      destructive: false,
    },
    {
      actionId: 'discard-sample',
      name: 'discard-sample',
      description: null,
      documentationUrl: null,
      assetType: 'lab-sample',
      destructive: true,
    },
  ]);
  assert.deepEqual(parsed.freeSkills, [{
    skillId: 'get-pricing',
    name: 'Get Pricing',
    description: 'Current analysis prices. Free; call the provider directly.',
    documentationUrl: 'https://provider.example/skills/get-pricing.md',
    fileInputs: [],
  }, {
    skillId: 'check-sample-photo',
    name: 'Check Sample Photo',
    description: 'Check a photo of a sample before you send it. Free; call the provider directly.\n' +
      'Give an HTTPS link in photoUrl, or upload the file and use the returned input.',
    documentationUrl: 'https://provider.example/skills/check-sample-photo.md',
    fileInputs: [{
      field: 'photoUrl',
      mediaTypes: ['image/jpeg', 'image/png'],
      maxBytes: 10485760,
      uploadUrl: 'https://provider.example/files/lab-analysis/check-sample-photo/photoUrl',
    }],
  }]);
  // Owner actions and free skills never change the listing-derived price.
  assert.equal(priceLabel(parsed.price), '2.50 USDC');
});

test('reads a gateway without owner actions or free skills as having none', () => {
  const older = copyServiceIndex();
  delete older.services[0].ownerActions;
  delete older.services[0].freeSkills;
  const parsed = parseServiceIndex(older).services[0];
  assert.deepEqual(parsed.ownerActions, []);
  assert.deepEqual(parsed.freeSkills, []);
});

test('a malformed file-input declaration is left out and its free skill kept as taking a link only', () => {
  const declared = copyServiceIndex().services[0].freeSkills[1];
  const [entry] = declared.fileInputs;
  const variants = [
    [],
    [entry, { ...entry, field: 'otherUrl' }, { ...entry, field: 'thirdUrl' }, { ...entry, field: 'fourthUrl' }, { ...entry, field: 'fifthUrl' }],
    [entry, entry],
    [{ ...entry, field: '1photo' }],
    [{ ...entry, field: 'photo-url' }],
    [{ ...entry, mediaTypes: [] }],
    [{ ...entry, mediaTypes: ['Image/PNG'] }],
    [{ ...entry, mediaTypes: ['image/png; charset=binary'] }],
    [{ ...entry, mediaTypes: ['image/*'] }],
    [{ ...entry, mediaTypes: ['*/*'] }],
    [{ ...entry, mediaTypes: ['image'] }],
    [{ ...entry, mediaTypes: Array.from({ length: 17 }, (_, index) => `image/x-${index}`) }],
    [{ ...entry, maxBytes: 0 }],
    [{ ...entry, maxBytes: 104_857_601 }],
    [{ ...entry, maxBytes: 1.5 }],
    [{ ...entry, maxBytes: '20971520' }],
    [{ ...entry, uploadUrl: 'http://provider.example/files/lab-analysis/check-sample-photo/photoUrl' }],
    [{ ...entry, uploadUrl: 'https://elsewhere.example/files/lab-analysis/check-sample-photo/photoUrl' }],
    [{ ...entry, uploadUrl: 'https://user:secret@provider.example/files/photoUrl' }],
    [{ ...entry, uploadUrl: 'https://provider.example/files/photoUrl#fragment' }],
    [{ ...entry, uploadUrl: undefined }],
    [null],
    'photoUrl',
    {},
  ];
  for (const fileInputs of variants) {
    const index = copyServiceIndex();
    index.services[0].freeSkills[1].fileInputs = fileInputs;
    const parsed = parseServiceIndex(index).services[0];
    assert.deepEqual(parsed.freeSkills.map((skill) => skill.skillId), ['get-pricing', 'check-sample-photo'], JSON.stringify(fileInputs));
    assert.deepEqual(parsed.freeSkills[1].fileInputs, [], JSON.stringify(fileInputs));
  }
  // The largest declaration the rules allow, with a key this site does not know, is kept.
  const widest = copyServiceIndex();
  widest.services[0].freeSkills[1].fileInputs = ['aUrl', 'bUrl', 'cUrl', 'dUrl'].map((field) => ({ ...entry, field,
    maxBytes: 104_857_600, mediaTypes: Array.from({ length: 16 }, (_, index) => `image/x-${index}+xml`), label: 'ignored' }));
  const kept = parseServiceIndex(widest).services[0].freeSkills[1].fileInputs;
  assert.deepEqual(kept.map((item) => item.field), ['aUrl', 'bUrl', 'cUrl', 'dUrl']);
  assert.equal(kept[0].label, undefined);
  // The upload address is kept in its normalized form, as the gateway publishes it.
  const spelled = copyServiceIndex();
  spelled.services[0].freeSkills[1].fileInputs = [{ ...entry, uploadUrl: 'https://PROVIDER.example:443/files/photoUrl' }];
  assert.equal(parseServiceIndex(spelled).services[0].freeSkills[1].fileInputs[0].uploadUrl, 'https://provider.example/files/photoUrl');
  // Only free skills carry a declaration: a paid listing's is never read.
  assert.equal(parseServiceIndex(copyServiceIndex()).services[0].skills[0].fileInputs, undefined);
});

test('leaves out malformed owner actions and free skills without failing the service', () => {
  const malformed = copyServiceIndex();
  const [good] = malformed.services[0].ownerActions;
  malformed.services[0].ownerActions = [
    null,
    { ...good, actionId: '' },
    { ...good, paymentRequired: true },
    { ...good, documentationUrl: 'http://provider.example/insecure' },
    { ...good, destructive: 'no' },
    good,
  ];
  malformed.services[0].freeSkills = [{ skillId: 'get-pricing', name: 'Get Pricing' }];
  const parsed = parseServiceIndex(malformed).services[0];
  assert.deepEqual(parsed.ownerActions.map((action) => action.actionId), ['get-sample-report']);
  assert.deepEqual(parsed.freeSkills, []);
  assert.equal(parsed.skills.length, 1);
});

test('a file size limit reads in whole or one-decimal units', () => {
  assert.equal(fileSizeLimit(20_971_520), '20 MB');
  assert.equal(fileSizeLimit(104_857_600), '100 MB');
  assert.equal(fileSizeLimit(1_572_864), '1.5 MB');
  assert.equal(fileSizeLimit(524_288), '512 KB');
  assert.equal(fileSizeLimit(1_000), '1000 bytes');
  assert.equal(fileSizeLimit(1), '1 byte');
});

const skill = (fixed, minimum, more = {}) => ({
  paymentRequired: true, fixedAmountAtomic: fixed, minimumAmountAtomic: minimum, startsPurchase: null, ...more,
});
const label = (...skills) => priceLabel(servicePrice(skills));

test('shows a fixed price, a genuine starting price, or By quote', () => {
  assert.equal(label(skill('9990000', null)), '9.99 USDC');
  assert.equal(label(skill(null, '4800000')), 'From 4.80 USDC');
  assert.equal(label(skill(null, '5000000')), 'From 5 USDC');
  assert.equal(label(skill(null, null)), 'By quote');
  assert.equal(label(skill('0', null)), 'By quote');
  assert.equal(label(skill(null, '0')), 'By quote');
  assert.equal(label({ ...skill('0', null), paymentRequired: false }), 'Free');
  assert.equal(label(), 'Free');
});

test('prices a service with several paid skills from the ones that start a purchase', () => {
  assert.equal(label(skill('9990000', null), skill('9990000', null)), '9.99 USDC');
  assert.equal(label(skill('9990000', null), skill('4000000', null)), 'From 4 USDC');
  assert.equal(label(skill('9990000', null), skill(null, '9990000')), 'From 9.99 USDC');
  // Unknown stays unknown: one unpriced skill hides the others' amounts.
  assert.equal(label(skill('9990000', null), skill(null, null)), 'By quote');
  // Once the gateway says which skill starts a purchase, only that one counts.
  assert.equal(label(skill(null, '1000000', { startsPurchase: true }), skill(null, null, { startsPurchase: false })), 'From 1 USDC');
  assert.equal(label(skill(null, null, { startsPurchase: true }), skill('1000000', null, { startsPurchase: false })), 'By quote');
  // A missing mark is not a "no": then every paid skill counts.
  assert.equal(label(skill('9990000', null, { startsPurchase: true }), skill(null, null)), 'By quote');
  // Free skills never lower a price.
  assert.equal(label(skill('9990000', null), { ...skill('0', null), paymentRequired: false }), '9.99 USDC');
});

test('shows a listing\'s starting price only where the signed contracts state no amount', () => {
  const starting = { currency: 'USDC', amountAtomic: '197500000' };
  const priced = (...skills) => priceLabel(servicePrice(skills, starting));
  assert.equal(priced(skill(null, null)), 'From 197.50 USDC');
  assert.equal(priced(skill(null, '0', { startsPurchase: true }), skill('1000000', null, { startsPurchase: false })), 'From 197.50 USDC');
  // A signed amount wins, and a free service stays free.
  assert.equal(priced(skill('9990000', null)), '9.99 USDC');
  assert.equal(priced(skill(null, '4800000')), 'From 4.80 USDC');
  assert.equal(priced(), 'Free');

  const index = copyServiceIndex();
  const [service] = index.services;
  service.skills[0].contract.pricing = { USDC: { type: 'one-time', min_amount: '0' } };
  const read = (startingPrice) => {
    service.listing = { ...service.listing, startingPrice };
    return priceLabel(parseServiceIndex(index).services[0].price);
  };
  assert.equal(read(starting), 'From 197.50 USDC');
  for (const bad of [undefined, null, '197.50', { ...starting, currency: 'EUR' }, { currency: 'USDC' },
    ...['0', '-1', '197.5', '', 197500000].map((amountAtomic) => ({ currency: 'USDC', amountAtomic }))]) {
    assert.equal(read(bad), 'By quote', JSON.stringify(bad));
  }
});

test('adds the period a price covers only next to an amount', () => {
  const year = { unit: 'year', count: 1 };
  const fixed = servicePrice([skill('9990000', null)]);
  const quote = servicePrice([skill(null, null)]);
  const from = servicePrice([skill(null, '1000000')]);
  assert.equal(priceTermSuffix(fixed, year), ' / year');
  assert.equal(priceTermSuffix(fixed, { unit: 'month', count: 3 }), ' / 3 months');
  assert.equal(priceTermNote(fixed, year), 'fixed, 1 year');
  assert.equal(priceTermNote(from, year), '1 year, plus tax where it applies');
  assert.equal(priceTermNote(from, null), 'plus tax where it applies');
  assert.equal(priceTermSuffix(fixed, null) + priceTermSuffix(quote, year), '');
  assert.equal(priceTermNote(fixed, null) ?? priceTermNote(quote, year), null);
  assert.equal(pricesTaxNote([fixed, from]), '“From” prices are before tax, where it applies.');
  assert.equal(pricesTaxNote([fixed, quote]), null);
});

test('reads the gateway\'s minimum, inputs and optional purchase-starting mark', () => {
  const index = copyServiceIndex();
  delete index.services[0].listing.startingPrice;
  const raw = index.services[0].skills[0];
  raw.contract.pricing = { USDC: { type: 'one-time', min_amount: '4800000' } };
  raw.contract.inputSchema = { type: 'object', required: ['b', 'b', 7], properties: { a: {}, b: {} } };
  raw.startsPurchase = true;
  const [parsed] = parseServiceIndex(index).services;
  assert.equal(priceLabel(parsed.price), 'From 4.80 USDC');
  assert.deepEqual(parsed.skills[0].inputs, { required: ['b'], optional: ['a'] });
  assert.equal(parsed.skills[0].startsPurchase, true);

  // Recurring and metered amounts are not the price of a purchase.
  for (const type of ['monthly', 'usage', 7]) {
    raw.contract.pricing = { USDC: { type, fixed_amount: '9990000' } };
    assert.equal(priceLabel(parseServiceIndex(index).services[0].price), 'By quote', String(type));
  }

  for (const minimum of ['0', '-1', '4.8', 4800000, '', null]) {
    raw.contract.pricing = { USDC: { type: 'one-time', min_amount: minimum } };
    assert.equal(priceLabel(parseServiceIndex(index).services[0].price), 'By quote', String(minimum));
  }
});

test('takes optional listing information and drops only its malformed parts', () => {
  const parse = (listing, providerLogoUrl) => {
    const index = copyServiceIndex();
    Object.assign(index.services[0], { listing, providerLogoUrl });
    return parseServiceIndex(index).services[0];
  };
  const none = { fulfilledBy: null, priceTerm: null, startingPrice: null, beforeYouBuy: null };
  // The gateway's own example carries a complete listing; an older gateway sends none.
  const example = parseServiceIndex(copyServiceIndex()).services[0];
  assert.deepEqual(example.listing, copyServiceIndex().services[0].listing);
  assert.deepEqual(parse(undefined).listing, none);
  assert.equal(parse(undefined).providerLogoUrl, null);

  const full = parse({
    fulfilledBy: { name: 'Partner', websiteUrl: 'https://partner.example/', logoUrl: 'https://partner.example/logo.png' },
    priceTerm: { unit: 'year', count: 1 },
    beforeYouBuy: { asksFor: ['The document'], goodToKnow: ['No cancellation after payment.'] },
  }, 'https://seller.example/logo.png');
  assert.equal(full.listing.fulfilledBy.name, 'Partner');
  assert.deepEqual(full.listing.priceTerm, { unit: 'year', count: 1 });
  assert.deepEqual(full.listing.beforeYouBuy.goodToKnow, ['No cancellation after payment.']);
  assert.equal(full.providerLogoUrl, 'https://seller.example/logo.png');

  for (const bad of [null, 'text', 7, [], { fulfilledBy: 'x', priceTerm: 'year', beforeYouBuy: [] },
    { fulfilledBy: { name: ' ' }, priceTerm: { unit: 'week', count: 1 }, beforeYouBuy: { asksFor: [7, ''] } },
    { fulfilledBy: { websiteUrl: 'https://partner.example/' }, priceTerm: { unit: 'year', count: 0 }, beforeYouBuy: { goodToKnow: 'x' } }]) {
    assert.deepEqual(parse(bad).listing, none, JSON.stringify(bad));
  }
  const partly = parse({ fulfilledBy: { name: 'Partner', websiteUrl: 'http://partner.example/', logoUrl: 'javascript:alert(1)' } }, 'http://seller.example/logo.png');
  assert.deepEqual(partly.listing.fulfilledBy, { name: 'Partner', websiteUrl: null, logoUrl: null });
  assert.equal(partly.providerLogoUrl, null);
});

test('ships none of the design\'s placeholder names', async () => {
  const { readdir } = await import('node:fs/promises');
  const root = new URL('../src/', import.meta.url);
  for (const entry of await readdir(root, { recursive: true })) {
    if (!/\.(?:astro|tsx?|css|md)$/.test(entry)) continue;
    assert.doesNotMatch(await readFile(new URL(entry, root), 'utf8'), /Example (?:Hosting|Mail|Registrar)\b/, entry);
  }
});

test('a late read answers null in time, and its later failure stays handled', async () => {
  assert.equal(await within(Promise.resolve('read'), 50), 'read');
  await assert.rejects(within(Promise.reject(new Error('down')), 50), /down/);
  let fail;
  const started = Date.now();
  assert.equal(await within(new Promise((_, reject) => { fail = reject; }), 20), null);
  assert.ok(Date.now() - started < 1_000);
  fail(new Error('too late'));
  await new Promise((resolve) => setTimeout(resolve, 5));
});
