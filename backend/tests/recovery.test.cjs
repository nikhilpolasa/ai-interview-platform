const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { assertDatabase } = require('./db-safety.cjs');

test('email verification and recovery on verified disposable PostgreSQL', { timeout: 150000 }, async t => {
  const isolation = JSON.parse(process.env.INTERVIEW_TEST_ISOLATION || 'null');
  assertDatabase(process.env.DATABASE_URL, isolation);
  assert.equal(fs.readFileSync(path.join(isolation.root, 'owner'), 'utf8'), isolation.token);
  assert.equal(process.env.NODE_ENV, 'test');
  require('ts-node/register/transpile-only');
  const { prisma } = require('../src/lib/prisma');
  t.after(() => prisma.$disconnect());
  const [identity] = await prisma.$queryRawUnsafe("SELECT current_setting('interview_test.token') AS token, current_setting('data_directory') AS dir, current_database() AS db");
  assert.equal(identity.token, isolation.token); assert.equal(identity.db, 'interview_test');
  assert.equal(path.resolve(identity.dir), path.resolve(isolation.dataDir));
  const { createApp } = require('../src/app');
  const { processMailBatch } = require('../src/mail/worker');
  const { MemoryDelivery } = require('../src/mail/delivery');
  const server = http.createServer(createApp());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const allowedOrigins = new Set([base]);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const nativeFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.ok(allowedOrigins.has(new URL(url).origin), 'Non-test network request blocked');
    return nativeFetch(url, options);
  });
  const password = 'Synthetic recovery passphrase 123!';
  const replacement = 'Synthetic replacement passphrase 456!';
  const mailbox = new MemoryDelivery();
  async function request(route, body = {}, client = null, headers = {}, method = 'POST') {
    const res = await fetch(base + route, { method, headers: { Origin: 'http://localhost:3000', 'Content-Type': 'application/json',
      ...(client ? { Cookie: client.cookie, 'X-CSRF-Token': client.csrfToken } : {}), ...headers },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
    const text = await res.text();
    let parsed; try { parsed = JSON.parse(text); } catch { parsed = null; }
    return { status: res.status, body: parsed, headers: res.headers };
  }
  async function register(local) {
    const response = await request('/auth/register', { email: `${local}@example.invalid`, password });
    assert.equal(response.status, 201);
    return { ...response.body, cookie: response.headers.get('set-cookie').split(';')[0] };
  }
  const me = client => request('/auth/me', {}, client, {}, 'GET');
  const hash = value => crypto.createHash('sha256').update(value).digest('hex');
  function extract(message) {
    assert.ok(message, 'Expected a controlled mailbox message');
    const link = new URL(message.text.match(/http[^\s]+/)[0]);
    assert.equal(link.origin, 'http://localhost:3000');
    assert.equal(link.search, '');
    return new URLSearchParams(link.hash.slice(1)).get('token');
  }
  async function deliveredToken(client, purpose) {
    await processMailBatch(mailbox, 100);
    return extract(mailbox.messages.findLast(m => m.to === client.user.email && m.subject === (purpose === 'VERIFY_EMAIL' ? 'Verify your email' : 'Reset your password')));
  }
  async function verified(local) {
    const client = await register(local);
    const token = await deliveredToken(client, 'VERIFY_EMAIL');
    assert.equal((await request('/auth/email-verification/confirm', { token })).status, 200);
    client.user = (await me(client)).body.user;
    return client;
  }
  async function resetToken(client) {
    assert.equal((await request('/auth/password-reset/request', { email: client.user.email })).status, 202);
    return deliveredToken(client, 'RESET_PASSWORD');
  }
  function gate() {
    let release; let ready; let reject;
    const waiting = new Promise(resolve => { release = resolve; });
    const reached = new Promise((resolve, fail) => { ready = resolve; reject = fail; });
    const timer = setTimeout(() => { release(); reject(new Error('Controlled recovery barrier not reached')); }, 8000);
    timer.unref();
    return { reached, async wait() { ready(); await waiting; }, release() { clearTimeout(timer); release(); } };
  }

  await t.test('pre-existing credentialed account and session survive without silent verification lockout', async () => {
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: 'grandfather-user' } });
    assert.equal(stored.emailVerificationRequired, false); assert.equal(stored.emailVerifiedAt, null);
    assert.ok(await prisma.authSession.count({ where: { userId: stored.id, revokedAt: null } }) >= 1);
    const login = await request('/auth/login', { email: stored.email, password: 'Synthetic grandfather passphrase 123!' });
    assert.equal(login.status, 200);
    const client = { ...login.body, cookie: login.headers.get('set-cookie').split(';')[0] };
    assert.equal((await request('/interviews', { jobTitle: 'Preserved account', resumeText: 'Synthetic resume text' }, client)).status, 201);
  });

  await t.test('registration queues verification; unverified sessions are restricted; link origin ignores Host', async () => {
    const response = await request('/auth/register', { email: 'verify-new@example.invalid', password }, null, { Host: 'attacker.example', 'X-Forwarded-Host': 'attacker.example' });
    assert.equal(response.status, 201);
    const client = { ...response.body, cookie: response.headers.get('set-cookie').split(';')[0] };
    assert.equal(response.body.verificationDelivery, 'QUEUED');
    assert.equal(client.user.emailVerifiedAt, null); assert.equal(client.user.emailVerificationRequired, true);
    assert.equal((await me(client)).status, 200);
    assert.equal((await request('/interviews', { jobTitle: 'Backend', resumeText: 'Synthetic text' }, client)).status, 403);
    const before = await request('/auth/email/status', {}, client, {}, 'GET');
    assert.equal(before.body.delivery.status, 'PENDING');
    const token = await deliveredToken(client, 'VERIFY_EMAIL');
    const stored = await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(token) } });
    assert.equal(stored.userId, client.user.id); assert.equal(stored.purpose, 'VERIFY_EMAIL');
    assert.equal(JSON.stringify(response.body).includes(token), false);
    assert.equal(JSON.stringify(await prisma.accountMailJob.findMany({ where: { userId: client.user.id } })).includes(token), false);
    assert.ok(stored.expiresAt.getTime() - stored.createdAt.getTime() >= 24 * 3600000 - 1000);
    for (const page of ['/verify-email', '/reset-password']) {
      const res = await fetch(base + page + '?token=' + token, { headers: { Host: 'attacker.example' } });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
      assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.equal((await res.text()).includes(token), false);
    }
    assert.equal((await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(token) } })).usedAt, null);
    assert.equal((await request('/auth/email-verification/confirm', { token })).status, 200);
    assert.equal((await request('/auth/email-verification/confirm', { token })).status, 400);
    assert.ok((await me(client)).body.user.emailVerifiedAt);
    assert.equal((await request('/interviews', { jobTitle: 'Backend', resumeText: 'Synthetic text' }, client)).status, 201);
  });

  await t.test('verification expiry, failed delivery and resend retain/revoke the correct links', async () => {
    const client = await register('verify-resend');
    const first = await deliveredToken(client, 'VERIFY_EMAIL');
    await prisma.accountEmailToken.update({ where: { tokenHash: hash(first) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await request('/auth/email-verification/confirm', { token: first })).status, 400);
    assert.equal((await request('/auth/email-verification/resend', {}, client, { 'X-CSRF-Token': '' })).status, 403);
    assert.equal((await request('/auth/email-verification/resend', { email: 'other@example.invalid' }, client)).status, 400);
    assert.equal((await request('/auth/email-verification/resend', {}, client)).status, 202);
    const second = await deliveredToken(client, 'VERIFY_EMAIL');
    assert.equal((await request('/auth/email-verification/resend', {}, client)).status, 202);
    let failedToken;
    const failure = await processMailBatch({ async send(message) { failedToken = extract(message); throw new Error('Synthetic rejected delivery'); } }, 100);
    assert.equal(failure.failed, 1);
    assert.equal((await request('/auth/email/status', {}, client, {}, 'GET')).body.delivery.status, 'FAILED');
    assert.equal((await request('/auth/email-verification/confirm', { token: failedToken })).status, 400);
    assert.equal((await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(second) } })).revokedAt, null);
    assert.equal((await request('/auth/email-verification/resend', {}, client)).status, 202);
    const third = await deliveredToken(client, 'VERIFY_EMAIL');
    assert.ok((await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(second) } })).revokedAt);
    assert.equal((await request('/auth/email-verification/confirm', { token: second })).status, 400);
    assert.equal((await request('/auth/email-verification/confirm', { token: third })).status, 200);
  });

  await t.test('concurrent verification consumes one token and cannot be used as password reset', async () => {
    const client = await register('verify-concurrent'); const token = await deliveredToken(client, 'VERIFY_EMAIL');
    assert.equal((await request('/auth/password-reset/confirm', { token, password: replacement })).status, 400);
    assert.equal((await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(token) } })).usedAt, null);
    const results = await Promise.all([request('/auth/email-verification/confirm', { token }), request('/auth/email-verification/confirm', { token })]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: client.user.id } })).emailVerifiedAt);
  });

  await t.test('real gateway rejection and acceptance propagate into durable job/token status', async () => {
    await processMailBatch(mailbox, 100);
    const client = await register('gateway-recovery');
    let reject = true; let captured;
    const gateway = http.createServer(async (req, res) => {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      captured = JSON.parse(Buffer.concat(chunks).toString());
      if (reject) { res.statusCode = 503; res.end('Synthetic gateway rejection'); }
      else res.end('{"id":"controlled-acceptance"}');
    });
    await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
    const gatewayOrigin = `http://127.0.0.1:${gateway.address().port}`;
    allowedOrigins.add(gatewayOrigin);
    const keys = ['EMAIL_DELIVERY', 'EMAIL_HTTP_URL', 'EMAIL_HTTP_TOKEN', 'EMAIL_FROM'];
    const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    try {
      process.env.EMAIL_DELIVERY = 'http'; process.env.EMAIL_HTTP_URL = gatewayOrigin + '/messages';
      process.env.EMAIL_HTTP_TOKEN = 'synthetic-gateway-credential'; process.env.EMAIL_FROM = 'service@example.invalid';
      const { configuredDelivery } = require('../src/mail/delivery');
      assert.equal((await processMailBatch(configuredDelivery(), 1)).failed, 1);
      assert.equal((await request('/auth/email/status', {}, client, {}, 'GET')).body.delivery.status, 'FAILED');
      const failedToken = extract(captured);
      const stored = await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(failedToken) } });
      assert.equal(stored.deliveredAt, null); assert.ok(stored.revokedAt);
      reject = false;
      assert.equal((await request('/auth/email-verification/resend', {}, client)).status, 202);
      assert.equal((await processMailBatch(configuredDelivery(), 1)).sent, 1);
      assert.equal((await request('/auth/email/status', {}, client, {}, 'GET')).body.delivery.status, 'SENT');
      assert.equal((await request('/auth/email-verification/confirm', { token: extract(captured) })).status, 200);
    } finally {
      for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
      allowedOrigins.delete(gatewayOrigin); gateway.closeAllConnections(); await new Promise(resolve => gateway.close(resolve));
    }
  });

  await t.test('reset request acknowledgments conceal known, unknown and legacy identities', async () => {
    const client = await verified('reset-enumeration');
    const responses = [];
    for (const email of [client.user.email.toUpperCase(), 'unknown-reset@example.invalid', 'legacy@example.invalid']) {
      responses.push(await request('/auth/password-reset/request', { email }));
    }
    assert.ok(responses.every(r => r.status === 202));
    assert.deepEqual(responses[0].body, responses[1].body); assert.deepEqual(responses[1].body, responses[2].body);
    const before = mailbox.messages.length;
    const counts = await processMailBatch(mailbox, 100);
    assert.equal(counts.sent, 1); assert.equal(counts.ignored, 2);
    assert.equal(mailbox.messages.length, before + 1);
    assert.equal(mailbox.messages.at(-1).to, client.user.email);
    assert.equal(await prisma.accountEmailToken.count({ where: { userId: { in: ['legacy-user', 'legacy-case-collision'] } } }), 0);
  });

  await t.test('reset enforces purpose, expiry, account binding, single use and session revocation', async () => {
    const target = await verified('reset-target'); const other = await verified('reset-other');
    const oldVerification = mailbox.messages.findLast(m => m.to === target.user.email && m.subject === 'Verify your email');
    assert.equal((await request('/auth/password-reset/confirm', { token: extract(oldVerification), password: replacement })).status, 400);
    const expired = await resetToken(target);
    await prisma.accountEmailToken.update({ where: { tokenHash: hash(expired) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await request('/auth/password-reset/confirm', { token: expired, password: replacement })).status, 400);
    const token = await resetToken(target);
    const oldHash = (await prisma.user.findUniqueOrThrow({ where: { id: other.user.id } })).passwordHash;
    assert.equal((await request('/auth/password-reset/confirm', { token, password: replacement, userId: other.user.id }, other)).status, 400);
    assert.equal((await request('/auth/password-reset/confirm', { token, password: 'short' })).status, 400);
    assert.equal((await request('/auth/password-reset/confirm', { token, password: replacement }, other)).status, 200);
    assert.equal((await request('/auth/password-reset/confirm', { token, password: replacement })).status, 400);
    assert.equal((await me(target)).status, 401); assert.equal((await me(other)).status, 200);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: other.user.id } })).passwordHash, oldHash);
    assert.equal(await prisma.authSession.count({ where: { userId: target.user.id, revokedAt: null } }), 0);
    assert.equal((await request('/auth/login', { email: target.user.email, password })).status, 401);
    assert.equal((await request('/auth/login', { email: target.user.email, password: replacement })).status, 200);
    assert.equal((await prisma.accountEmailToken.findUniqueOrThrow({ where: { tokenHash: hash(token) } })).usedAt instanceof Date, true);
  });

  await t.test('concurrent reset redemption commits exactly one password and version increment', async () => {
    const client = await verified('reset-race'); const token = await resetToken(client);
    const passwords = [replacement, 'Another synthetic passphrase 789!'];
    const results = await Promise.all(passwords.map(password => request('/auth/password-reset/confirm', { token, password })));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: client.user.id } });
    assert.equal(user.credentialVersion, 1);
    const { verifyPassword } = require('../src/auth/passwords');
    assert.equal(await verifyPassword(passwords[results.findIndex(r => r.status === 200)], user.passwordHash), true);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 0);
  });

  await t.test('a login already verifying the old password cannot install a session after reset', async () => {
    const client = await verified('login-reset-race'); const token = await resetToken(client);
    const passwords = require('../src/auth/passwords'); const original = passwords.verifyPassword;
    const held = gate();
    const mocked = t.mock.method(passwords, 'verifyPassword', async (...args) => { const result = await original(...args); await held.wait(); return result; });
    try {
      const login = request('/auth/login', { email: client.user.email, password });
      await held.reached;
      assert.equal((await request('/auth/password-reset/confirm', { token, password: replacement })).status, 200);
      held.release();
      assert.equal((await login).status, 401);
      assert.equal(await prisma.authSession.count({ where: { userId: client.user.id, revokedAt: null } }), 0);
    } finally { held.release(); mocked.mock.restore(); }
  });

  await t.test('out-of-order mail completion cannot revive an older verification link', async () => {
    const client = await register('delivery-race');
    await request('/auth/email-verification/resend', {}, client);
    const held = gate(); let oldToken;
    try {
      const first = processMailBatch({ async send(message) { oldToken = extract(message); await held.wait(); } }, 1);
      await held.reached;
      const newer = new MemoryDelivery();
      assert.equal((await processMailBatch(newer, 1)).sent, 1);
      held.release(); await first;
      assert.equal((await request('/auth/email-verification/confirm', { token: oldToken })).status, 400);
      assert.equal((await request('/auth/email-verification/confirm', { token: extract(newer.messages[0]) })).status, 200);
    } finally { held.release(); }
  });

  await t.test('expired worker leases are fenced and recovered without reviving the first token', async () => {
    await processMailBatch(mailbox, 100);
    const client = await register('lease-recovery');
    const held = gate(); let oldToken;
    try {
      const first = processMailBatch({ async send(message) { oldToken = extract(message); await held.wait(); } }, 1);
      await Promise.race([held.reached, first.then(result => { throw new Error('Worker returned before controlled delivery: ' + JSON.stringify(result)); })]);
      const job = await prisma.accountMailJob.findFirstOrThrow({ where: { userId: client.user.id, status: 'PROCESSING' } });
      const notReclaimed = await processMailBatch(new MemoryDelivery(), 1);
      assert.deepEqual(notReclaimed, { sent: 0, failed: 0, ignored: 0 });
      await prisma.accountMailJob.update({ where: { id: job.id }, data: { leaseExpiresAt: new Date(Date.now() - 1000) } });
      const recovered = new MemoryDelivery();
      assert.equal((await processMailBatch(recovered, 1)).sent, 1);
      held.release(); await first;
      assert.equal((await request('/auth/email-verification/confirm', { token: oldToken })).status, 400);
      assert.equal((await request('/auth/email-verification/confirm', { token: extract(recovered.messages[0]) })).status, 200);
      assert.equal((await prisma.accountMailJob.findUniqueOrThrow({ where: { id: job.id } })).attempts, 2);
    } finally { held.release(); }
  });

  await t.test('legacy recovery is restricted to a manual-review record and never changes credentials', async () => {
    const before = await prisma.user.findMany({ where: { id: { in: ['legacy-user', 'legacy-case-collision'] } }, orderBy: { id: 'asc' } });
    const reviewCount = await prisma.legacyRecoveryReview.count();
    for (const email of ['legacy@example.invalid', 'unknown-legacy@example.invalid']) {
      assert.equal((await request('/auth/legacy-recovery/request', { email })).status, 202);
    }
    assert.equal((await request('/auth/legacy-recovery/request', { email: 'legacy@example.invalid', password: replacement, userId: 'legacy-user' })).status, 400);
    assert.equal((await request('/auth/legacy-recovery/confirm', { userId: 'legacy-user', password: replacement })).status, 404);
    assert.equal(await prisma.legacyRecoveryReview.count(), reviewCount + 2);
    assert.deepEqual(await prisma.user.findMany({ where: { id: { in: ['legacy-user', 'legacy-case-collision'] } }, orderBy: { id: 'asc' } }), before);
  });

  await t.test('invalid links, hostile Origins and ownership selectors cannot consume tokens', async () => {
    for (const token of [null, {}, '', 'short', 'A'.repeat(42) + 'B', 'x'.repeat(10000), crypto.randomBytes(32).toString('base64url')]) {
      assert.equal((await request('/auth/password-reset/confirm', { token, password: replacement })).status, 400);
    }
    for (const route of ['/auth/password-reset/request', '/auth/password-reset/confirm', '/auth/email-verification/confirm', '/auth/legacy-recovery/request']) {
      assert.equal((await request(route, {}, null, { Origin: 'https://attacker.example' })).status, 403);
      assert.equal((await request(route, {}, null, { Origin: '' })).status, 403);
    }
  });

  await t.test('recovery request and token redemption rate limits resist forwarding and route aliases', async () => {
    for (let i = 0; i < 10; i++) {
      assert.equal((await request('/auth/password-reset/request', { email: i % 2 ? 'RATE-RESET@example.invalid' : 'rate-reset@example.invalid' })).status, 202);
    }
    assert.equal((await request('/auth/password-reset/request', { email: 'rate-reset@example.invalid' })).status, 429);
    let limited = false;
    for (let i = 0; i < 21; i++) {
      const result = await request('/auth/password-reset/confirm', { token: 'invalid', password: replacement }, null, { 'X-Forwarded-For': '198.51.100.' + i });
      assert.ok([400, 429].includes(result.status)); limited ||= result.status === 429;
    }
    assert.ok(limited);
    assert.equal((await request('/auth/PASSWORD-RESET/confirm/', { token: 'invalid', password: replacement })).status, 429);
  });
});
