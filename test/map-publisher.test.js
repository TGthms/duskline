'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const worker = import('../workers/map-publisher/src/index.js');

test('map scheduler dispatches main and reports failed requests', async () => {
  const { dispatchPublisher } = await worker;
  await assert.rejects(dispatchPublisher(''), /credential is missing/);
  await dispatchPublisher('test-token', async (url, options) => {
    assert.match(url, /map-tiles.yml\/dispatches$/);
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.deepEqual(JSON.parse(options.body), { ref: 'main' });
    return new Response(null, { status: 204 });
  });
  await assert.rejects(dispatchPublisher('test-token', async () => new Response(null, { status: 403 })), /403/);
});
