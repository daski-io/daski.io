import assert from 'node:assert/strict';
import test from 'node:test';
import {
  atomicUsdc,
  atomicUsdcCents,
  atomicUsdcPrice,
  companyInitials,
  companyName,
  groupThousands,
  shortDescription,
  turnaroundLabel,
} from '../src/lib/displayFormat.ts';

test('groups whole numbers by thousands', () => {
  assert.equal(groupThousands(0), '0');
  assert.equal(groupThousands(999), '999');
  assert.equal(groupThousands('1000'), '1,000');
  assert.equal(groupThousands('9007199254740995'), '9,007,199,254,740,995');
});

test('formats USDC with thousands separators without losing precision', () => {
  assert.equal(atomicUsdc('1000000000'), '1,000');
  assert.equal(atomicUsdc('1234567890'), '1,234.56789');
  assert.equal(atomicUsdc('9007199254740993000000'), '9,007,199,254,740,993');
});

test('formats USDC totals rounded to exactly two decimals', () => {
  assert.equal(atomicUsdcCents('0'), '0.00');
  assert.equal(atomicUsdcCents('4999'), '0.00');
  assert.equal(atomicUsdcCents('5000'), '0.01');
  assert.equal(atomicUsdcCents('1000000000'), '1,000.00');
  assert.equal(atomicUsdcCents('1234567890'), '1,234.57');
  assert.equal(atomicUsdcCents('1234564999'), '1,234.56');
  assert.equal(atomicUsdcCents('999995000'), '1,000.00');
  assert.equal(atomicUsdcCents('9007199254740993000000'), '9,007,199,254,740,993.00');
});

test('shows prices with two decimals or none', () => {
  assert.equal(atomicUsdcPrice('9990000'), '9.99');
  assert.equal(atomicUsdcPrice('4800000'), '4.80');
  assert.equal(atomicUsdcPrice('5000000'), '5');
  assert.equal(atomicUsdcPrice('0'), '0');
  assert.equal(atomicUsdcPrice('1234567'), '1.234567');
});

test('writes turnaround estimates out and leaves other wording alone', () => {
  for (const [value, label] of [
    ['< 60 seconds', 'Under 60 seconds'],
    ['< 1 minute', 'Under 1 minute'],
    ['2-4 days', '2–4 days'],
    ['5 to 11 business days', '5–11 business days'],
    ['5-10 minutes', '5–10 minutes'],
    ['1 day', '1 day'],
    ['Next-day delivery', 'Next-day delivery'],
  ]) assert.equal(turnaroundLabel(value), label);
});

test('shortens a description to its first statement', () => {
  assert.equal(shortDescription('Register and manage domains. Includes DNS.'), 'Register and manage domains.');
  assert.equal(shortDescription('Works with Node.js and e.g. Python on U.S. servers'), 'Works with Node.js and e.g. Python on U.S. servers');
  const long = 'Certified document translation by professional translators: a PDF with a signed certificate of accuracy, the kind immigration offices ask for.';
  assert.equal(shortDescription(long), 'Certified document translation by professional translators.');
  const plain = `${'word '.repeat(40)}end.`;
  const cut = shortDescription(plain);
  assert.ok(cut.length <= 110 && cut.endsWith('word…'), cut);
  assert.equal(shortDescription('\n\nFirst line\nSecond line'), 'First line');
  assert.equal(shortDescription(''), '');
});

test('names a company without its entity suffix and marks it with initials', () => {
  assert.equal(companyName('Blue T Group, LLC'), 'Blue T Group');
  assert.equal(companyName('Acme Inc.'), 'Acme');
  assert.equal(companyName('Zelda'), 'Zelda');
  assert.equal(companyName('Limited'), 'Limited');
  assert.equal(companyInitials('Blue T Group, LLC'), 'BT');
  assert.equal(companyInitials('Zelda'), 'Z');
  assert.equal(companyInitials('“Quoted” name'), 'QN');
});
