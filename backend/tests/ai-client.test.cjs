const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { callAIService, AIServiceError } = require('../src/lib/ai-client');
test('AI client serialization, trailing slash, bad JSON and upstream failures', async t => {
  const original = process.env.AI_SERVICE_URL;
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:12345/';
  t.after(() => { if (original === undefined) delete process.env.AI_SERVICE_URL; else process.env.AI_SERVICE_URL = original; });
  t.mock.method(console, 'error', () => {});
  const stub = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:12345/example');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(options.body), { input: 'synthetic' });
    assert.ok(options.signal instanceof AbortSignal);
    return new Response('{"ok":true}');
  });
  assert.deepEqual(await callAIService('/example', { input: 'synthetic' }), { ok: true });
  const cases = [
    [async () => new Response('invalid json'), 502],
    [async () => new Response('synthetic failure', { status: 422 }), 502],
    [async () => { throw new TypeError('connection refused'); }, 503],
    [async () => { throw new DOMException('deadline', 'TimeoutError'); }, 503],
  ];
  for (const [implementation, status] of cases) {
    stub.mock.mockImplementation(implementation);
    await assert.rejects(callAIService('/example', {}), error => error instanceof AIServiceError && error.statusCode === status);
  }
  stub.mock.mockImplementation(async () => new Response('x'.repeat(2 * 1024 * 1024 + 1)));
  await assert.rejects(callAIService('/example', {}), error => error.statusCode === 502);
  stub.mock.mockImplementation(async () => new Response(new ReadableStream({ start(controller) { controller.error(new DOMException('Synthetic interrupted body', 'AbortError')); } })));
  await assert.rejects(callAIService('/example', {}), error => error.statusCode === 503);
  stub.mock.mockImplementation(async () => new Response('{}', { status: 503, headers: { 'Retry-After': '2' } }));
  await assert.rejects(callAIService('/example', {}), error => error.statusCode === 502 && error.retryable && error.retryAfterMs === 2000);
});
