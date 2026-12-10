const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
require('ts-node/register/transpile-only');
const { emailLinkOrigin, configuredDelivery, MailDeliveryError } = require('../src/mail/delivery');
const { validEmailToken } = require('../src/auth/recovery');
const keys = ['NODE_ENV', 'PUBLIC_APP_ORIGIN', 'EMAIL_DELIVERY', 'EMAIL_HTTP_URL', 'EMAIL_HTTP_TOKEN', 'EMAIL_FROM'];
function restore(t) {
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  t.after(() => { for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value; });
}
test('email configuration fails closed in production and token syntax is canonical', t => {
  restore(t);
  process.env.NODE_ENV = 'production'; delete process.env.PUBLIC_APP_ORIGIN;
  assert.throws(emailLinkOrigin, MailDeliveryError);
  for (const origin of ['http://app.example', 'https://evil@app.example', 'https://app.example/path', 'https://app.example/#token=invalid']) {
    process.env.PUBLIC_APP_ORIGIN = origin; assert.throws(emailLinkOrigin, MailDeliveryError);
  }
  process.env.PUBLIC_APP_ORIGIN = 'https://app.example';
  assert.equal(emailLinkOrigin(), 'https://app.example');
  process.env.EMAIL_DELIVERY = 'http'; process.env.EMAIL_FROM = 'service@example.invalid';
  process.env.EMAIL_HTTP_URL = 'http://127.0.0.1:12345'; process.env.EMAIL_HTTP_TOKEN = 'synthetic-test-value';
  assert.throws(configuredDelivery, MailDeliveryError);
  process.env.EMAIL_HTTP_URL = 'https://gateway.example/messages'; delete process.env.EMAIL_HTTP_TOKEN;
  assert.throws(configuredDelivery, MailDeliveryError);
  const valid = require('node:crypto').randomBytes(32).toString('base64url');
  assert.equal(validEmailToken(valid), true);
  for (const token of [null, {}, 'short', 'A'.repeat(42) + 'B', valid + '=', '../' + valid, 'https://app.example/#token=' + valid]) assert.equal(validEmailToken(token), false);
});
test('real loopback gateway verifies receipt, rejects errors and never follows redirects', async t => {
  restore(t);
  let mode = 'ok';
  let received = 0;
  const server = http.createServer(async (req, res) => {
    received++;
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(body.to, 'recipient@example.invalid');
    assert.equal(req.headers.authorization, 'Bearer synthetic-test-value');
    assert.equal(req.headers['idempotency-key'], 'synthetic-job');
    if (mode === 'failure') { res.statusCode = 503; res.end('provider details must not escape'); }
    else if (mode === 'redirect') { res.writeHead(302, { Location: 'https://must-not-be-requested.example' }); res.end(); }
    else if (mode === 'bad-json') res.end('invalid');
    else if (mode === 'oversize') res.end('x'.repeat(5000));
    else if (mode === 'bad-receipt') res.end('{}');
    else res.end('{"id":"synthetic-receipt"}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  process.env.NODE_ENV = 'test'; process.env.PUBLIC_APP_ORIGIN = 'http://localhost:3000';
  process.env.EMAIL_DELIVERY = 'http'; process.env.EMAIL_HTTP_URL = `http://127.0.0.1:${server.address().port}/messages`;
  process.env.EMAIL_HTTP_TOKEN = 'synthetic-test-value'; process.env.EMAIL_FROM = 'service@example.invalid';
  const mail = configuredDelivery();
  const message = { to: 'recipient@example.invalid', subject: 'Synthetic', text: 'Synthetic message without a real token', idempotencyKey: 'synthetic-job' };
  await mail.send(message);
  for (mode of ['failure', 'redirect', 'bad-json', 'oversize', 'bad-receipt']) {
    await assert.rejects(mail.send(message), error => error instanceof MailDeliveryError && error.message === 'EMAIL_DELIVERY_FAILED');
  }
  assert.equal(received, 6);
});
