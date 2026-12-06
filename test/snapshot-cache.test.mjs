import assert from 'node:assert/strict';
import test from 'node:test';
import { createSnapshotCache } from '../src/lib/snapshotCache.ts';

const FRESH_MS = 30_000;
const MAX_AGE_MS = 5 * 60_000;
const WAIT_MS = 25;

// A cache on a hand-driven clock, with loads the test resolves itself.
function setup(options = {}) {
  const clock = { time: 1_000_000 };
  const backgroundErrors = [];
  const read = createSnapshotCache({
    freshMs: FRESH_MS,
    now: () => clock.time,
    onBackgroundError: (key, error) => backgroundErrors.push([key, error.message]),
    ...options,
  });
  const loads = [];
  const load = () => new Promise((resolve, reject) => loads.push({ resolve, reject }));
  return { clock, read, load, loads, backgroundErrors };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('the first read waits for the service and stores what it returns', async () => {
  const { clock, read, load, loads } = setup();
  const first = read('current', load);
  assert.equal(loads.length, 1);
  loads[0].resolve('v1');
  assert.deepEqual(await first, { value: 'v1', fetchedAt: clock.time });

  clock.time += FRESH_MS - 1;
  assert.equal((await read('current', load)).value, 'v1');
  assert.equal(loads.length, 1, 'a fresh copy starts no refresh');
});

test('a stale copy is served at once while one background refresh replaces it', async () => {
  const { clock, read, load, loads } = setup();
  const first = read('current', load);
  loads[0].resolve('v1');
  await first;

  clock.time += FRESH_MS;
  assert.equal((await read('current', load)).value, 'v1');
  assert.equal((await read('current', load)).value, 'v1');
  assert.equal(loads.length, 2, 'concurrent stale reads share one refresh');
  loads[1].resolve('v2');
  await settle();
  assert.equal((await read('current', load)).value, 'v2');
});

test('a copy past the reader\'s maximum age is not served: the read waits for a new one', async () => {
  const { clock, read, load, loads } = setup();
  const first = read('current', load);
  loads[0].resolve('v1');
  await first;

  // Nobody read for five minutes, so the cached copy is too old to advertise.
  clock.time += MAX_AGE_MS;
  const waiting = read('current', load, MAX_AGE_MS);
  const otherReader = read('current', load);
  assert.equal((await otherReader).value, 'v1', 'a reader without a maximum age still gets the old copy at once');
  assert.equal(loads.length, 2, 'both readers share one refresh');
  loads[1].resolve('v2');
  assert.deepEqual(await waiting, { value: 'v2', fetchedAt: clock.time });

  // Younger than the maximum age: served from the cache again.
  clock.time += MAX_AGE_MS - 1;
  assert.equal((await read('current', load, MAX_AGE_MS)).value, 'v2');
});

test('a reader with a wait gets the new copy when it arrives in time', async () => {
  const { clock, read, load, loads } = setup();
  const first = read('launch', load);
  loads[0].resolve('v1');
  await first;

  // Under its maximum age the copy is served at once, with no refresh.
  clock.time += FRESH_MS - 1;
  assert.equal((await read('launch', load, FRESH_MS, WAIT_MS)).value, 'v1');
  assert.equal(loads.length, 1);

  // Nobody read for an hour: the reader waits for the new copy instead of serving the old one.
  clock.time += 60 * 60_000;
  const waiting = read('launch', load, FRESH_MS, WAIT_MS);
  assert.equal(loads.length, 2);
  loads[1].resolve('v2');
  assert.deepEqual(await waiting, { value: 'v2', fetchedAt: clock.time });
});

test('a reader with a wait gets the old copy when the new one is late, and the late copy still replaces it', async () => {
  const { clock, read, load, loads, backgroundErrors } = setup();
  const first = read('launch', load);
  loads[0].resolve('v1');
  await first;

  clock.time += 60 * 60_000;
  const started = Date.now();
  assert.equal((await read('launch', load, FRESH_MS, WAIT_MS)).value, 'v1');
  assert.ok(Date.now() - started >= WAIT_MS - 5, 'the reader waited before serving the old copy');
  loads[1].resolve('v2');
  await settle();
  assert.equal((await read('launch', load)).value, 'v2');

  // A late refresh that then fails is reported like a background one.
  clock.time += 60 * 60_000;
  assert.equal((await read('launch', load, FRESH_MS, WAIT_MS)).value, 'v2');
  loads[2].reject(new Error('timed out'));
  await settle();
  assert.deepEqual(backgroundErrors, [['launch', 'timed out']]);
  assert.equal((await read('launch', load)).value, 'v2', 'the failure kept the copy');
});

test('a reader with a wait gets the old copy when the refresh fails, unless the failure drops it', async () => {
  const notFound = new Error('promotions /v1/promotions/launch → 404');
  const { clock, read, load, loads, backgroundErrors } = setup({ dropOn: (error) => error === notFound });
  const first = read('launch', load);
  loads[0].resolve('v1');
  await first;

  clock.time += 60 * 60_000;
  const failing = read('launch', load, FRESH_MS, WAIT_MS);
  const alsoFailing = read('launch', load, FRESH_MS, WAIT_MS);
  assert.equal(loads.length, 2, 'concurrent waiting readers share one refresh');
  loads[1].reject(new Error('fetch failed'));
  assert.equal((await failing).value, 'v1');
  assert.equal((await alsoFailing).value, 'v1');
  await settle();
  assert.deepEqual(backgroundErrors, [['launch', 'fetch failed']], 'one failure is reported once');

  // The service no longer knows the promotion: the copy is gone, so the reader sees the failure.
  const dropped = read('launch', load, FRESH_MS, WAIT_MS);
  loads[2].reject(notFound);
  await assert.rejects(dropped, (error) => error === notFound);
  assert.equal(backgroundErrors.length, 1, 'a dropping failure is not reported');
  const next = read('launch', load, FRESH_MS, WAIT_MS);
  assert.equal(loads.length, 4, 'with no copy left the read waits for the service');
  loads[3].resolve('v2');
  assert.equal((await next).value, 'v2');
});

test('a refresh already late is not waited for again', async () => {
  const { clock, read, load, loads } = setup();
  const first = read('launch', load);
  loads[0].resolve('v1');
  await first;

  // The service hangs: the first reader waits, then gets the old copy.
  clock.time += 60 * 60_000;
  assert.equal((await read('launch', load, FRESH_MS, WAIT_MS)).value, 'v1');
  assert.equal(loads.length, 2);

  // Later readers on the same hung refresh get the old copy at once.
  clock.time += WAIT_MS;
  const quick = read('launch', load, FRESH_MS, WAIT_MS);
  const winner = await Promise.race([quick.then(() => 'read'), settle().then(() => 'tick')]);
  assert.equal(winner, 'read', 'no second wait: the read settles before the next event-loop turn');
  assert.equal((await quick).value, 'v1');
  assert.equal(loads.length, 2, 'still the one refresh');

  // Once it settles, the next stale read starts a new refresh and waits for it again.
  loads[1].resolve('v2');
  await settle();
  clock.time += 60 * 60_000;
  const waiting = read('launch', load, FRESH_MS, WAIT_MS);
  loads[2].resolve('v3');
  assert.equal((await waiting).value, 'v3');
});

test('a refresh that drops the copy after the wait leaves the old copy served and reports nothing', async () => {
  const notFound = new Error('promotions /v1/promotions/launch → 404');
  const { clock, read, load, loads, backgroundErrors } = setup({ dropOn: (error) => error === notFound });
  const first = read('launch', load);
  loads[0].resolve('v1');
  await first;

  clock.time += 60 * 60_000;
  assert.equal((await read('launch', load, FRESH_MS, WAIT_MS)).value, 'v1');
  loads[1].reject(notFound);
  await settle();
  assert.deepEqual(backgroundErrors, []);
  const next = read('launch', load, FRESH_MS, WAIT_MS);
  assert.equal(loads.length, 3, 'the copy is gone, so the next reader waits for the service');
  loads[2].resolve('v2');
  assert.equal((await next).value, 'v2');
});

test('a reader with no copy waits for the load past its wait', async () => {
  const { read, load, loads } = setup();
  const first = read('launch', load, FRESH_MS, WAIT_MS);
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS * 2));
  loads[0].resolve('v1');
  assert.equal((await first).value, 'v1');
});

test('a failed refresh keeps the copy unless it is dropped, and only background failures are reported', async () => {
  const notFound = new Error('promotions /v1/promotions/launch → 404');
  const { clock, read, load, loads, backgroundErrors } = setup({ dropOn: (error) => error === notFound });
  const first = read('launch', load);
  loads[0].resolve('v1');
  await first;

  // A reader that waits sees the failure itself; the old copy stays for other readers.
  clock.time += MAX_AGE_MS;
  const waiting = read('launch', load, MAX_AGE_MS);
  loads[1].reject(new Error('fetch failed'));
  await assert.rejects(waiting, /fetch failed/);
  assert.equal((await read('launch', load)).value, 'v1');
  assert.equal(loads.length, 3, 'the stale read above started a new background refresh');

  // A background failure is reported and keeps the copy.
  loads[2].reject(new Error('timed out'));
  await settle();
  assert.deepEqual(backgroundErrors, [['launch', 'timed out']]);
  assert.equal((await read('launch', load)).value, 'v1');

  // A dropped failure (the service no longer knows the promotion) removes the copy silently.
  loads[3].reject(notFound);
  await settle();
  assert.equal(backgroundErrors.length, 1);
  const next = read('launch', load);
  assert.equal(loads.length, 5, 'with no copy left the read waits for the service');
  loads[4].resolve('v2');
  assert.equal((await next).value, 'v2');
});
