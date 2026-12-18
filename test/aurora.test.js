'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const api = import('../functions/api/aurora.js');
const atmosphereScript = readFileSync(join(__dirname, '../src/js/features/weather/atmosphere.js'), 'utf8');
const minute = 60_000;
const now = Date.parse('2026-10-25T00:05:00Z');

function ovation(overrides) {
  return {
    'Observation Time': '2026-10-24T23:45:00Z',
    'Forecast Time': '2026-10-25T00:15:00Z',
    coordinates: [[0, 60, 25]],
    ...overrides
  };
}

function createBrowser(fetch) {
  let time = now;
  const window = { DusklineWeather: { active: true }, fetch };
  class Clock extends Date {
    static now() { return time; }
  }
  vm.runInNewContext(atmosphereScript, { window, Date: Clock, AbortSignal });
  return {
    aurora: window.DusklineWeather.atmosphere.aurora,
    advance(ms) { time += ms; }
  };
}

function mockEndpoint(t, fetch, cacheError) {
  const entries = new Map();
  const key = request => typeof request === 'string' ? request : request.url;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'caches');
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: { default: {
      async match(request) {
        if (cacheError) throw cacheError;
        return entries.get(key(request))?.clone();
      },
      async put(request, response) { entries.set(key(request), response.clone()); }
    } }
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'caches', original);
    else delete globalThis.caches;
  });
  t.mock.method(Date, 'now', () => now);
  const upstream = t.mock.method(globalThis, 'fetch', fetch);

  return {
    entries, upstream,
    async get(query = '') {
      const { onRequestGet } = await api;
      const pending = [];
      const response = await onRequestGet({
        request: new Request(`https://duskline.test/api/aurora${query}`),
        waitUntil: promise => pending.push(promise)
      });
      await Promise.all(pending);
      return response;
    }
  };
}

test('the aurora grid keeps valid polar cells at the inclusive strength threshold', async () => {
  const { compactForecast } = await api;
  const data = ovation({ coordinates: [
    [359, 60, 25], [0, 50, 25], [180, -90, 100], [1, 60, 24], [360, 60, 99],
    [-1, 60, 99], [0.5, 60, 99], [0, 49, 99], [0, -91, 99], [1, 60.5, 99],
    [1, 60, '25'], [1, 60, 101], [1, 60], null
  ] });

  assert.deepEqual(compactForecast(data, now), {
    forecast: Date.parse('2026-10-25T00:15:00Z'),
    active: [65_129, 140, 32_580]
  });
  assert.deepEqual(compactForecast(ovation({ coordinates: [[0, 60, 24]] }), now)?.active, []);
});

test('forecast and observation freshness use absolute timestamps across UTC midnight', async () => {
  const { compactForecast } = await api;
  const crossingMidnight = ovation({ 'Forecast Time': '2026-10-24T20:15:00-04:00' });
  assert.equal(compactForecast(crossingMidnight, now)?.forecast, Date.UTC(2026, 9, 25, 0, 15));

  for (const [field, offset] of [
    ['Observation Time', -90 * minute - 1], ['Observation Time', minute + 1],
    ['Forecast Time', -15 * minute - 1], ['Forecast Time', 120 * minute + 1]
  ]) {
    assert.equal(compactForecast(ovation({ [field]: new Date(now + offset).toISOString() }), now), null,
      `${field} at ${offset} ms from now`);
  }
  for (const data of [null, {}, ovation({ coordinates: {} }), ovation({ 'Forecast Time': 'invalid' })]) {
    assert.equal(compactForecast(data, now), null);
  }
});

test('the aurora endpoint shares the cached grid across query parameters', async t => {
  const endpoint = mockEndpoint(t, async () => Response.json(ovation()));
  const first = await endpoint.get('?lat=60&lon=0');
  const second = await endpoint.get('?lat=-60&lon=179');

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.deepEqual(await first.json(), { forecast: Date.UTC(2026, 9, 25, 0, 15), active: [150] });
  assert.deepEqual(await second.json(), { forecast: Date.UTC(2026, 9, 25, 0, 15), active: [150] });
  assert.deepEqual([...endpoint.entries.keys()], ['https://duskline.test/api/aurora']);
  assert.equal(endpoint.upstream.mock.callCount(), 1);
  assert.equal(endpoint.upstream.mock.calls[0].arguments[0], 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json');
});

test('a cache read failure falls back to the upstream forecast', async t => {
  const endpoint = mockEndpoint(t, async () => Response.json(ovation()), new Error('cache unavailable'));
  const response = await endpoint.get();
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).active, [150]);
});

test('invalid or unavailable upstream data produces an empty optional response', async t => {
  const replies = [
    () => Response.json(ovation({ 'Forecast Time': '2026-10-24T23:00:00Z' })),
    () => new Response('not JSON'),
    () => new Response(null, { status: 503 }),
    () => { throw new Error('offline'); }
  ];
  const endpoint = mockEndpoint(t, async () => replies.shift()());

  for (let i = 0; i < 4; i++) {
    const response = await endpoint.get();
    assert.equal(response.status, 204);
    assert.equal(await response.text(), '');
  }
  assert.equal(endpoint.upstream.mock.callCount(), 4);
});

test('browser lookups round city coordinates, wrap longitude and reuse a pending grid', async () => {
  const { compactForecast } = await api;
  const grid = compactForecast(ovation({ coordinates: [[359, 60, 25], [0, 61, 25], [180, -60, 25]] }), now);
  const calls = [];
  let resolveFirst;
  const first = new Promise(resolve => { resolveFirst = resolve; });
  const browser = createBrowser(url => {
    calls.push(url);
    return calls.length === 1 ? first : Promise.resolve(Response.json({ ...grid, active: [] }));
  });

  const west = browser.aurora(60.2, -1.2);
  const seam = browser.aurora(61.1, -0.2);
  assert.deepEqual(calls, ['/api/aurora']);
  resolveFirst(Response.json(grid));

  assert.deepEqual(await Promise.all([west, seam]), [true, true]);
  assert.equal(await browser.aurora(-60, -180), true);
  assert.equal(await browser.aurora(-60, 180), true);
  assert.equal(await browser.aurora(59, -1), false);
  browser.advance(5 * minute - 1);
  assert.equal(await browser.aurora(60, -1), true);
  browser.advance(1);
  assert.equal(await browser.aurora(60, -1), false);
  assert.deepEqual(calls, ['/api/aurora', '/api/aurora']);
});

test('the browser suppresses the optional aurora for unavailable, invalid or stale grids', async () => {
  const replies = [
    () => new Response(null, { status: 204 }),
    () => new Response('not JSON'),
    () => { throw new Error('offline'); },
    () => Response.json({ forecast: now, active: null }),
    () => Response.json({ forecast: now - 15 * minute - 1, active: [150] }),
    () => Response.json({ forecast: now + 120 * minute + 1, active: [150] })
  ];
  for (const reply of replies) {
    const browser = createBrowser(async () => reply());
    assert.equal(await browser.aurora(60, 0), false);
  }
  const browser = createBrowser(() => { throw new Error('fetch unavailable'); });
  assert.equal(await browser.aurora(60, 0), false);
});
