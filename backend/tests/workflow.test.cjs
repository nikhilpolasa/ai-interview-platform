const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const fixtures = require('./fixtures/workflow.json');
const { assertDatabase } = require('./db-safety.cjs');

function barrier(parties) {
  let arrived = 0;
  let release;
  let ready;
  let rejectReady;
  const gate = new Promise(resolve => { release = resolve; });
  const reached = new Promise((resolve, reject) => { ready = resolve; rejectReady = reject; });
  const timer = setTimeout(() => { release(); rejectReady(new Error('Concurrent requests did not reach the controlled barrier')); }, 8000);
  timer.unref();
  return {
    reached,
    release() { clearTimeout(timer); release(); },
    async wait() { if (++arrived === parties) ready(); await gate; },
  };
}
async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return `http://127.0.0.1:${server.address().port}`;
}
async function close(server) {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}

test('real Express + Prisma workflow on verified disposable PostgreSQL', { timeout: 150000 }, async t => {
  // Direct invocation without the provisioning runner must fail before any DB access.
  const isolation = JSON.parse(process.env.INTERVIEW_TEST_ISOLATION || 'null');
  assertDatabase(process.env.DATABASE_URL, isolation);
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(fs.readFileSync(path.join(isolation.root, 'owner'), 'utf8'), isolation.token);
  require('ts-node/register/transpile-only');
  const { prisma } = require('../src/lib/prisma');
  t.after(() => prisma.$disconnect());
  const [identity] = await prisma.$queryRawUnsafe("SELECT current_database() AS db, current_setting('data_directory') AS dir, current_setting('interview_test.token') AS token");
  assert.equal(identity.db, 'interview_test');
  assert.equal(identity.token, isolation.token);
  assert.equal(path.resolve(identity.dir), path.resolve(isolation.dataDir));
  assert.equal(await prisma.user.count(), 3); // Legacy collision plus preserved credentialed account.
  assert.equal(await prisma.interview.count(), 1);
  const migrations = await prisma.$queryRawUnsafe('SELECT migration_name FROM "_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name');
  assert.deepEqual(migrations.map(row => row.migration_name), ['20260513111822_init', '20261019061331_interview_session_tracking', '20261027000100_password_sessions', '20261027000200_email_recovery', '20261027000300_durable_interviews', '20261027000400_rephrase_jobs', '20261101000100_grounded_preparation', '20261106000100_general_practice', '20261207000100_preparation_preferences']);

  const captured = [];
  const replies = { '/resume/analyze': fixtures.profile, '/interview/plan': fixtures.blueprint,
    '/interview/question': fixtures.question, '/interview/evaluate': fixtures.evaluation,
    '/interview/next-action': fixtures.decision };
  let behavior;
  const stub = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      captured.push({ path: req.url, body });
      assert.equal(req.method, 'POST');
      assert.equal(req.headers['content-type'], 'application/json');
      assert.ok(Object.hasOwn(replies, req.url), 'unexpected AI endpoint');
      if (behavior && await behavior(req.url, body, res)) return;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(replies[req.url]));
    } catch (error) {
      res.statusCode = 500;
      res.end(JSON.stringify({ testStubError: error.message }));
    }
  });
  const aiUrl = await listen(stub);
  t.after(() => close(stub));
  process.env.AI_SERVICE_URL = aiUrl;
  const { createApp } = require('../src/app');
  const application = createApp();
  let ingress;
  const server = http.createServer(async (req, res) => {
    if (ingress) await ingress(req);
    application(req, res);
  });
  const base = await listen(server);
  t.after(() => close(server));
  // Prevent accidental live provider/service calls, even if application code changes.
  const nativeFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.ok([base, aiUrl].includes(new URL(url).origin), 'non-test outbound request blocked');
    return nativeFetch(url, options);
  });
  t.mock.method(console, 'error', () => {});
  t.after(() => fs.writeFileSync(path.join(isolation.root, 'captures.json'), JSON.stringify(captured)));
  const origin = 'http://localhost:3000';
  let userClient;
  async function request(route, { method = 'POST', body = {}, client = userClient, headers = {} } = {}) {
    const result = await fetch(base + route, { method,
      headers: { 'Content-Type': 'application/json', Origin: origin,
        ...(client ? { Cookie: client.cookie, 'X-CSRF-Token': client.csrfToken } : {}), ...headers },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
    return { status: result.status, body: await result.json(), headers: result.headers };
  }
  async function post(route, body = {}, client = userClient) { return request(route, { body, client }); }
  async function register(email, password = 'Synthetic test passphrase 123!') {
    const result = await request('/auth/register', { client: null, body: { email, password } });
    assert.equal(result.status, 201);
    const client = { ...result.body, cookie: result.headers.get('set-cookie').split(';')[0] };
    const { MemoryDelivery } = require('../src/mail/delivery');
    const { processMailBatch } = require('../src/mail/worker');
    const mailbox = new MemoryDelivery();
    await processMailBatch(mailbox, 100);
    const message = mailbox.messages.findLast(message => message.to === email);
    assert.ok(message, 'Verification mail was not accepted by test mailbox');
    const token = new URLSearchParams(new URL(message.text.match(/http[^\s]+/)[0]).hash.slice(1)).get('token');
    assert.equal((await request('/auth/email-verification/confirm', { client, body: { token } })).status, 200);
    client.user = (await request('/auth/me', { method: 'GET', client })).body.user;
    return client;
  }
  userClient = await register('candidate@example.invalid');
  const otherClient = await register('other@example.invalid');
  const user = userClient.user;
  const otherUser = otherClient.user;
  async function create(data = {}, client = userClient) {
    const result = await post('/interviews', { jobTitle: 'Backend Engineer', resumeText: fixtures.resumeText, ...data }, client);
    assert.equal(result.status, 201);
    return result.body.interview;
  }
  const prepare = id => post(`/interviews/${id}/prepare`, { experienceLevel: 'junior' });
  const first = id => post(`/interviews/${id}/questions/first`);
  const answer = (id, q, text = 'Indexes speed reads but add write and storage overhead.') => post(`/interviews/${id}/questions/${q}/answer`, { answer: text });
  const decision = (id, q) => post(`/interviews/${id}/questions/${q}/decision`);
  async function active(withQuestion = false) {
    const interview = await create();
    assert.equal((await prepare(interview.id)).status, 200);
    assert.equal((await post(`/interviews/${interview.id}/start`)).status, 200);
    if (withQuestion) interview.question = (await first(interview.id)).body.question;
    return interview;
  }
  async function db(id) { return prisma.interview.findUniqueOrThrow({ where: { id }, include: { questions: true } }); }

  await t.test('registration/login expose only public identity and hash credentials and session tokens', async () => {
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.match(stored.passwordHash, /^scrypt\$131072\$8\$1\$/);
    assert.ok(!stored.passwordHash.includes('Synthetic test passphrase'));
    assert.equal(stored.normalizedEmail, 'candidate@example.invalid');
    const raw = userClient.cookie.split('=')[1];
    const session = await prisma.authSession.findUniqueOrThrow({ where: { tokenHash: require('node:crypto').createHash('sha256').update(raw).digest('hex') } });
    assert.notEqual(session.tokenHash, raw);
    assert.equal(session.userId, user.id);
    assert.ok(session.expiresAt.getTime() - session.createdAt.getTime() >= 8 * 60 * 60 * 1000 - 1000);
    const me = await request('/auth/me', { method: 'GET' });
    assert.equal(me.status, 200); assert.deepEqual(me.body.user, user);
    assert.deepEqual(Object.keys(me.body.user).sort(), ['email', 'emailVerificationRequired', 'emailVerifiedAt', 'id', 'name']);
    assert.equal(me.headers.get('cache-control'), 'no-store');
    assert.equal(me.body.csrfToken, userClient.csrfToken);
    const login = await request('/auth/login', { client: null, body: { email: 'CANDIDATE@EXAMPLE.INVALID', password: 'Synthetic test passphrase 123!' } });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Lax/i); assert.match(cookie, /Path=\//);
    assert.doesNotMatch(cookie, /Domain=|; Secure/i);
    assert.ok(!JSON.stringify(login.body).includes(stored.passwordHash));
    assert.ok(!JSON.stringify(login.body).includes(cookie.split(';')[0].split('=')[1]));
  });

  await t.test('invalid credentials, duplicates and legacy claims fail without altering legacy data', async () => {
    for (const email of ['candidate@example.invalid', 'missing@example.invalid', 'Legacy@Example.invalid']) {
      const response = await request('/auth/login', { client: null, body: { email, password: 'Incorrect passphrase 123!' } });
      assert.equal(response.status, 401); assert.deepEqual(response.body, { message: 'Invalid email or password' });
    }
    for (const email of ['CANDIDATE@example.invalid', 'legacy@example.invalid']) {
      const response = await request('/auth/register', { client: null, body: { email, password: 'Synthetic test passphrase 123!' } });
      assert.equal(response.status, 409);
    }
    for (const body of [{}, { email: 'invalid', password: 'Synthetic test passphrase 123!' }, { email: 'valid@example.invalid', password: 'short' }, { email: 'valid@example.invalid', password: 'x'.repeat(129) }, { email: 'valid@example.invalid', password: 'Synthetic test passphrase 123!', name: { bad: true } }]) {
      assert.equal((await request('/auth/register', { body, client: null })).status, 400);
    }
    assert.equal((await request('/auth/login', { body: {}, client: null })).status, 400);
    const legacy = await prisma.user.findUniqueOrThrow({ where: { id: 'legacy-user' } });
    assert.equal(legacy.passwordHash, null); assert.equal(legacy.normalizedEmail, null);
    assert.equal(await prisma.user.count({ where: { email: { equals: 'legacy@example.invalid', mode: 'insensitive' } } }), 2);
    assert.equal((await db('legacy-interview')).questions[0].answerText, 'Synthetic answer');
  });

  await t.test('concurrent normalized-email registration creates one account and one session', async () => {
    const responses = await Promise.all(['concurrent@example.invalid', 'CONCURRENT@example.invalid'].map(email => request('/auth/register', { client: null, body: { email, password: 'Synthetic test passphrase 123!' } })));
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const users = await prisma.user.findMany({ where: { normalizedEmail: 'concurrent@example.invalid' } });
    assert.equal(users.length, 1);
    assert.equal(await prisma.authSession.count({ where: { userId: users[0].id } }), 1);
  });

  await t.test('login rotates sessions; logout, expiry and explicit revocation reject replay', async () => {
    const client = await register('sessions@example.invalid');
    const old = client.cookie;
    const login = await request('/auth/login', { client, body: { email: client.user.email, password: 'Synthetic test passphrase 123!' } });
    assert.equal(login.status, 200);
    const current = { ...login.body, cookie: login.headers.get('set-cookie').split(';')[0] };
    assert.notEqual(current.cookie, old);
    assert.equal((await request('/auth/me', { method: 'GET', client })).status, 401);
    assert.equal((await request('/auth/me', { method: 'GET', client: current })).status, 200);
    assert.equal((await request('/auth/logout', { client: current, headers: { 'X-CSRF-Token': '' } })).status, 403);
    assert.equal((await request('/auth/me', { method: 'GET', client: current })).status, 200);
    const logout = await request('/auth/logout', { client: current });
    assert.equal(logout.status, 200); assert.match(logout.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/i);
    assert.equal((await request('/auth/me', { method: 'GET', client: current })).status, 401);
    for (const data of [{ expiresAt: new Date(Date.now() - 1000) }, { revokedAt: new Date() }]) {
      const result = await request('/auth/login', { client: null, body: { email: client.user.email, password: 'Synthetic test passphrase 123!' } });
      assert.equal(result.status, 200);
      const expired = { ...result.body, cookie: result.headers.get('set-cookie').split(';')[0] };
      const digest = require('node:crypto').createHash('sha256').update(expired.cookie.split('=')[1]).digest('hex');
      await prisma.authSession.update({ where: { tokenHash: digest }, data });
      assert.equal((await request('/auth/me', { method: 'GET', client: expired })).status, 401);
      assert.equal((await post('/interviews', { jobTitle: 'Backend', resumeText: fixtures.resumeText }, expired)).status, 401);
    }
    assert.equal((await request('/auth/me', { method: 'GET', client: null, headers: { Authorization: 'Bearer forged' } })).status, 401);
    assert.equal((await request('/auth/me', { method: 'GET', client: null, headers: { Cookie: userClient.cookie + '; ' + userClient.cookie } })).status, 401);
  });

  await t.test('Origin, CSRF, JSON and credentialed CORS controls reject browser-forged mutations', async () => {
    const body = { jobTitle: 'Backend', resumeText: fixtures.resumeText };
    const before = await prisma.interview.count();
    for (const headers of [{ Origin: '' }, { Origin: 'null' }, { Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'X-CSRF-Token': '' }, { 'X-CSRF-Token': otherClient.csrfToken }, { 'X-CSRF-Token': 'wrong' }]) {
      assert.equal((await request('/interviews', { body, headers })).status, 403);
    }
    assert.equal((await request('/interviews', { body, headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await request('/auth/login', { client: null, body: {}, headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await request('/auth/register', { client: null, body: {}, headers: { Origin: '' } })).status, 403);
    assert.equal(await prisma.interview.count(), before);
    const me = await request('/auth/me', { method: 'GET' });
    assert.equal(me.headers.get('access-control-allow-origin'), origin);
    assert.equal(me.headers.get('access-control-allow-credentials'), 'true');
    const denied = await request('/auth/me', { method: 'GET', headers: { Origin: 'https://evil.example' } });
    assert.equal(denied.status, 403); assert.equal(denied.headers.get('access-control-allow-origin'), null);
  });

  await t.test('all six interview endpoints reject missing, invalid, expired and revoked sessions', async () => {
    const session = await active(true);
    const routes = [
      ['/interviews', { jobTitle: 'Backend', resumeText: fixtures.resumeText }],
      [`/interviews/${session.id}/start`, {}], [`/interviews/${session.id}/prepare`, { experienceLevel: 'junior' }],
      [`/interviews/${session.id}/questions/first`, {}],
      [`/interviews/${session.id}/questions/${session.question.id}/answer`, { answer: 'Synthetic answer' }],
      [`/interviews/${session.id}/questions/${session.question.id}/decision`, {}],
    ];
    const stale = await register('stale@example.invalid');
    const hash = require('node:crypto').createHash('sha256').update(stale.cookie.split('=')[1]).digest('hex');
    const clients = [null, { cookie: 'interview_session=invalid', csrfToken: userClient.csrfToken }];
    const calls = captured.length;
    const before = await db(session.id);
    for (const client of clients) for (const [route, body] of routes) assert.equal((await post(route, body, client)).status, 401);
    for (const [route, body] of routes) {
      assert.equal((await request(route, { body, headers: { 'X-CSRF-Token': '' } })).status, 403);
    }
    for (const data of [{ expiresAt: new Date(Date.now() - 1000) }, { expiresAt: new Date(Date.now() + 60000), revokedAt: new Date() }]) {
      await prisma.authSession.update({ where: { tokenHash: hash }, data });
      for (const [route, body] of routes) assert.equal((await post(route, body, stale)).status, 401);
    }
    assert.equal(captured.length, calls); assert.deepEqual(await db(session.id), before);
  });

  await t.test('foreign owners receive 404 on every existing interview mutation, including concurrent attempts', async () => {
    const session = await active(true);
    const calls = captured.length;
    const before = await db(session.id);
    const routes = [
      [`/interviews/${session.id}/start`, {}], [`/interviews/${session.id}/prepare`, { experienceLevel: 'junior', userId: user.id }],
      [`/interviews/${session.id}/questions/first`, {}],
      [`/interviews/${session.id}/questions/${session.question.id}/answer`, { answer: 'Forged answer', userId: user.id }],
      [`/interviews/${session.id}/questions/${session.question.id}/decision`, {}],
    ];
    const responses = await Promise.all(routes.flatMap(([route, body]) => [post(route, body, otherClient), post(route + '?userId=' + user.id, body, otherClient)]));
    assert.ok(responses.every(r => r.status === 404));
    assert.deepEqual(await db(session.id), before); assert.equal(captured.length, calls);
    const count = await prisma.interview.count();
    assert.equal((await post('/interviews', { userId: user.id, jobTitle: 'Backend', resumeText: fixtures.resumeText }, otherClient)).status, 400);
    assert.equal(await prisma.interview.count(), count);
    const owned = await create({}, otherClient);
    assert.equal((await db(owned.id)).userId, otherUser.id);
    const spoofed = await request('/interviews?userId=' + otherUser.id, {
      body: { jobTitle: 'Backend', resumeText: fixtures.resumeText, ownerId: otherUser.id },
      headers: { 'X-User-Id': otherUser.id, Authorization: 'Bearer forged' },
    });
    assert.equal(spoofed.status, 201);
    assert.equal((await db(spoofed.body.interview.id)).userId, user.id);
    const pending = await create();
    const starts = await Promise.all([post(`/interviews/${pending.id}/start`), post(`/interviews/${pending.id}/start`, { userId: user.id }, otherClient)]);
    assert.deepEqual(starts.map(r => r.status), [200, 404]);
    assert.equal((await db(pending.id)).userId, user.id);
    assert.equal((await db(pending.id)).status, 'IN_PROGRESS');
  });

  await t.test('foreign mutations remain denied while owner preparation and evaluation are in flight', async () => {
    const session = await create();
    let gate = barrier(1);
    try {
      behavior = async endpoint => { if (endpoint === '/interview/plan') await gate.wait(); return false; };
      const preparation = prepare(session.id);
      await gate.reached;
      let calls = captured.length;
      const denied = await Promise.all([
        post(`/interviews/${session.id}/prepare`, { experienceLevel: 'junior' }, otherClient),
        post(`/interviews/${session.id}/start`, {}, otherClient),
        post(`/interviews/${session.id}/questions/first`, {}, otherClient),
      ]);
      assert.ok(denied.every(r => r.status === 404));
      assert.equal(captured.length, calls);
      assert.equal((await db(session.id)).blueprint, null);
      gate.release(); assert.equal((await preparation).status, 200);
      behavior = undefined;
      await post(`/interviews/${session.id}/start`);
      const question = (await first(session.id)).body.question;
      gate = barrier(1);
      behavior = async endpoint => { if (endpoint === '/interview/evaluate') await gate.wait(); return false; };
      const evaluation = answer(session.id, question.id);
      await gate.reached;
      calls = captured.length;
      const foreign = await Promise.all([
        post(`/interviews/${session.id}/questions/${question.id}/answer`, { answer: 'Attacker answer' }, otherClient),
        post(`/interviews/${session.id}/questions/${question.id}/decision`, {}, otherClient),
      ]);
      assert.ok(foreign.every(r => r.status === 404)); assert.equal(captured.length, calls);
      gate.release(); assert.equal((await evaluation).status, 200);
      const saved = await db(session.id);
      assert.equal(saved.userId, user.id); assert.deepEqual(saved.questions[0].evaluation, fixtures.evaluation);
      assert.notEqual(saved.questions[0].answerText, 'Attacker answer');
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('create/start/prepare/generate/answer/decision persist associated data', async () => {
    const interview = await create();
    let saved = await db(interview.id);
    assert.equal(saved.userId, user.id);
    assert.equal(saved.status, 'PENDING');
    assert.equal(saved.currentPrimaryIndex, 0);
    assert.equal(saved.startedAt, null);
    assert.equal((await post(`/interviews/${interview.id}/start`)).status, 200);
    assert.equal((await prepare(interview.id)).status, 200);
    const generated = await first(interview.id);
    assert.equal(generated.status, 201);
    const q = generated.body.question;
    assert.equal((await decision(interview.id, q.id)).status, 409);
    assert.equal((await answer(interview.id, q.id)).status, 200);
    const result = await decision(interview.id, q.id);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.decision, fixtures.decision);
    saved = await db(interview.id);
    assert.deepEqual(saved.resumeProfile, fixtures.profile);
    assert.deepEqual(saved.blueprint, fixtures.blueprint);
    assert.equal(saved.status, 'IN_PROGRESS');
    assert.ok(saved.startedAt instanceof Date);
    assert.equal(saved.currentPrimaryIndex, 1);
    assert.equal(saved.questions.length, 1);
    assert.equal(saved.questions[0].interviewId, interview.id);
    assert.equal(saved.questions[0].sequence, 1);
    assert.equal(saved.questions[0].parentQuestionId, null);
    assert.equal(saved.questions[0].score, 7);
    assert.deepEqual(saved.questions[0].evaluation, fixtures.evaluation);
    assert.equal(saved.questions[0].feedback, fixtures.evaluation.feedback);
    assert.equal(saved.questions[0].answerText, 'Indexes speed reads but add write and storage overhead.');
    assert.equal((await prepare(interview.id)).status, 409);
    assert.equal((await first(interview.id)).status, 409);
    assert.equal((await answer(interview.id, q.id, 'different answer')).status, 409);
    assert.deepEqual((await db(interview.id)).questions, saved.questions);
  });

  await t.test('invalid input and missing resources do not mutate state or call AI', async () => {
    const count = await prisma.interview.count();
    const calls = captured.length;
    for (const body of [{}, { userId: 1 }, { userId: user.id, jobTitle: ' ', resumeText: 'x' },
      { userId: user.id, jobTitle: 'x'.repeat(121), resumeText: fixtures.resumeText },
      { userId: user.id, jobTitle: 'Backend', resumeText: 'x'.repeat(50001) }]) {
      assert.equal((await post('/interviews', body)).status, 400);
    }
    assert.equal((await post('/interviews', { userId: 'missing', jobTitle: 'Backend', resumeText: fixtures.resumeText })).status, 400);
    for (const route of ['/start', '/prepare', '/questions/first', '/questions/missing/answer', '/questions/missing/decision']) {
      assert.equal((await post('/interviews/missing' + route, { experienceLevel: 'junior', answer: 'valid answer' })).status, 404);
    }
    const pending = await create();
    assert.equal((await post(`/interviews/${pending.id}/prepare`, { experienceLevel: 'expert' })).status, 400);
    assert.equal((await first(pending.id)).status, 409);
    assert.equal((await answer(pending.id, 'missing')).status, 409);
    assert.equal((await decision(pending.id, 'missing')).status, 409);
    const short = await create({ resumeText: 'short' });
    assert.equal((await prepare(short.id)).status, 400);
    assert.equal(await prisma.interview.count(), count + 2);
    assert.equal(captured.length, calls);
  });

  await t.test('creation is currently non-idempotent: repeated valid requests create independent sessions', async () => {
    const before = await prisma.interview.count();
    const a = await create();
    const b = await create();
    assert.notEqual(a.id, b.id);
    assert.equal(await prisma.interview.count(), before + 2);
    assert.equal((await db(a.id)).userId, user.id);
    assert.equal((await db(b.id)).questions.length, 0);
  });

  await t.test('active unprepared, terminal, noncurrent and incomplete question states reject writes', async () => {
    const session = await create();
    await post(`/interviews/${session.id}/start`);
    assert.equal((await first(session.id)).status, 409);
    await prisma.interview.update({ where: { id: session.id }, data: { status: 'COMPLETED' } });
    assert.equal((await prepare(session.id)).status, 409);
    assert.equal((await post(`/interviews/${session.id}/start`)).status, 409);
    const live = await active(true);
    for (const text of ['', ' ', 42, 'x'.repeat(5001)]) assert.equal((await answer(live.id, live.question.id, text)).status, 400);
    assert.equal((await answer(live.id, 'missing')).status, 404);
    for (const data of [{ sequence: 2 }, { kind: 'FOLLOW_UP' }, { topic: null }, { difficulty: 'impossible' }]) {
      await prisma.question.update({ where: { id: live.question.id }, data });
      assert.equal((await answer(live.id, live.question.id)).status, 409);
      await prisma.question.update({ where: { id: live.question.id }, data: { sequence: 1, kind: 'PRIMARY', topic: 'PostgreSQL', difficulty: 'medium' } });
    }
    assert.equal((await db(live.id)).questions[0].answerText, null);
  });

  await t.test('question/session associations reject cross-user-session substitution', async () => {
    const a = await active(true);
    const b = await create({}, otherClient);
    await post(`/interviews/${b.id}/prepare`, { experienceLevel: 'junior' }, otherClient);
    await post(`/interviews/${b.id}/start`, {}, otherClient);
    const calls = captured.length;
    assert.equal((await answer(b.id, a.question.id)).status, 404);
    assert.equal((await decision(b.id, a.question.id)).status, 404);
    assert.equal((await post(`/interviews/${b.id}/questions/${a.question.id}/answer`, { answer: 'Foreign question' }, otherClient)).status, 404);
    assert.equal((await post(`/interviews/${b.id}/questions/${a.question.id}/decision`, {}, otherClient)).status, 404);
    assert.equal(captured.length, calls);
    assert.equal((await db(a.id)).questions[0].answerText, null);
    assert.equal((await db(b.id)).questions.length, 0);
    assert.equal((await db(b.id)).userId, otherUser.id);
    // Foreign interviews are concealed before question lookup; neither row may change.
  });

  await t.test('upstream errors, invalid JSON and malformed profiles/plans/questions leave no partial writes', async () => {
    try {
      for (const failure of ['status', 'json', 'profile', 'plan']) {
        const session = await create();
        behavior = async (endpoint, body, res) => {
          if (failure === 'plan' && endpoint !== '/interview/plan') return false;
          if (failure === 'status') { res.statusCode = 503; res.end('{}'); }
          else if (failure === 'json') res.end('not-json');
          else res.end(JSON.stringify(failure === 'profile' ? { skills: 'wrong' } : { sections: [], total_questions: 0 }));
          return true;
        };
        assert.equal((await prepare(session.id)).status, 502);
        const saved = await db(session.id);
        assert.equal(saved.resumeProfile, null); assert.equal(saved.blueprint, null);
      }
      behavior = undefined;
      const session = await active();
      for (const malformed of [{}, { ...fixtures.question, difficulty: 'invalid' }, { ...fixtures.question, topic: '' }]) {
        behavior = async (_, body, res) => { res.end(JSON.stringify(malformed)); return true; };
        assert.equal((await first(session.id)).status, 502);
        const saved = await db(session.id);
        assert.equal(saved.currentPrimaryIndex, 0); assert.equal(saved.questions.length, 0);
      }
    } finally { behavior = undefined; }
  });

  await t.test('invalid score contracts never persist answer, feedback or evaluation', async () => {
    const session = await active(true);
    const bad = [{}, { ...fixtures.evaluation, total_score: 8 },
      { ...fixtures.evaluation, scores: { ...fixtures.evaluation.scores, technical_accuracy: 5 } },
      { ...fixtures.evaluation, scores: { ...fixtures.evaluation.scores, technical_accuracy: -1 } },
      { ...fixtures.evaluation, scores: { ...fixtures.evaluation.scores, reasoning: 1.5 } },
      { ...fixtures.evaluation, strengths: [42] }, { ...fixtures.evaluation, feedback: 'short' }];
    try {
      for (const value of bad) {
        behavior = async (_, body, res) => { res.end(JSON.stringify(value)); return true; };
        assert.equal((await answer(session.id, session.question.id)).status, 502);
        const q = (await db(session.id)).questions[0];
        for (const field of ['answerText', 'score', 'feedback', 'evaluation']) assert.equal(q[field], null);
      }
    } finally { behavior = undefined; }
  });

  await t.test('valid zero and maximum rubric totals persist without coercion', async () => {
    try {
      for (const scores of [
        { technical_accuracy: 0, completeness: 0, reasoning: 0, clarity: 0 },
        { technical_accuracy: 4, completeness: 3, reasoning: 2, clarity: 1 },
      ]) {
        behavior = undefined;
        const session = await active(true);
        const total = Object.values(scores).reduce((a, b) => a + b, 0);
        behavior = async (_, body, res) => { res.end(JSON.stringify({ ...fixtures.evaluation, scores, total_score: total })); return true; };
        assert.equal((await answer(session.id, session.question.id)).status, 200);
        const q = (await db(session.id)).questions[0];
        assert.equal(q.score, total);
        assert.deepEqual(q.evaluation.scores, scores);
      }
    } finally { behavior = undefined; }
  });

  await t.test('decision sends persisted evaluation and child count, rejects malformed upstream decision', async () => {
    const session = await active(true);
    await answer(session.id, session.question.id);
    await prisma.question.create({ data: { interviewId: session.id, content: 'Explain the write overhead.', kind: 'FOLLOW_UP', parentQuestionId: session.question.id, sequence: 2 } });
    assert.equal((await decision(session.id, session.question.id)).status, 200);
    assert.deepEqual(captured.at(-1).body, { evaluation: fixtures.evaluation, followups_used: 1, max_followups: 1 });
    try {
      behavior = async (_, body, res) => { res.end('{"action":"invalid"}'); return true; };
      assert.equal((await decision(session.id, session.question.id)).status, 502);
      assert.equal((await db(session.id)).questions.length, 2);
    } finally { behavior = undefined; }
  });

  await t.test('concurrent starts commit exactly one start and do not reset timestamps', async () => {
    const session = await create();
    const gate = barrier(2);
    try {
      ingress = async req => { if (req.url === `/interviews/${session.id}/start`) await gate.wait(); };
      const pending = [post(`/interviews/${session.id}/start`), post(`/interviews/${session.id}/start`)];
      await gate.reached;
      assert.equal((await db(session.id)).status, 'PENDING');
      gate.release();
      const results = await Promise.all(pending);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
      const saved = await db(session.id);
      assert.equal(saved.status, 'IN_PROGRESS'); assert.equal(saved.currentPrimaryIndex, 0);
      assert.ok(saved.startedAt); assert.equal(saved.questions.length, 0);
      assert.equal((await post(`/interviews/${session.id}/start`)).status, 409);
      assert.equal((await db(session.id)).startedAt.getTime(), saved.startedAt.getTime());
    } finally { gate.release(); ingress = undefined; }
  });

  await t.test('concurrent prepares cannot overwrite the winning profile/plan', async () => {
    const session = await create();
    const gate = barrier(2);
    let index = 0;
    try {
      behavior = async (endpoint, body, res) => {
        if (endpoint !== '/interview/plan') return false;
        const n = ++index;
        await gate.wait();
        res.end(JSON.stringify({ ...fixtures.blueprint, focus_skills: ['winner-' + n] })); return true;
      };
      const pending = [prepare(session.id), prepare(session.id)];
      await gate.reached; gate.release();
      const results = await Promise.all(pending);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
      const saved = await db(session.id);
      const winner = results.find(r => r.status === 200).body.interview.blueprint;
      assert.deepEqual(saved.blueprint, winner);
      assert.deepEqual(saved.resumeProfile, fixtures.profile);
      assert.equal(saved.status, 'PENDING'); assert.equal(saved.currentPrimaryIndex, 0);
      assert.equal(saved.questions.length, 0);
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('concurrent first questions keep cursor and unique question creation atomic', async () => {
    const session = await active();
    const gate = barrier(2);
    try {
      behavior = async endpoint => { if (endpoint === '/interview/question') await gate.wait(); return false; };
      const pending = [first(session.id), first(session.id)];
      await gate.reached; gate.release();
      const results = await Promise.all(pending);
      assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
      const saved = await db(session.id);
      assert.equal(saved.currentPrimaryIndex, 1); assert.equal(saved.questions.length, 1);
      assert.equal(saved.questions[0].sequence, 1); assert.equal(saved.questions[0].interviewId, session.id);
      await assert.rejects(prisma.question.create({ data: { interviewId: session.id, content: 'duplicate', sequence: 1 } }), error => error.code === 'P2002');
      assert.equal((await db(session.id)).questions.length, 1);
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('concurrent answers commit one matching answer/evaluation pair', async () => {
    const session = await active(true);
    const gate = barrier(2);
    try {
      behavior = async (endpoint, body, res) => {
        if (endpoint !== '/interview/evaluate') return false;
        await gate.wait();
        res.end(JSON.stringify({ ...fixtures.evaluation, feedback: 'Evaluation for: ' + body.answer })); return true;
      };
      const texts = ['Synthetic answer alpha', 'Synthetic answer beta'];
      const pending = texts.map(text => answer(session.id, session.question.id, text));
      await gate.reached; gate.release();
      const results = await Promise.all(pending);
      assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
      const saved = await db(session.id);
      const winner = texts[results.findIndex(r => r.status === 200)];
      const q = saved.questions[0];
      assert.equal(q.answerText, winner); assert.equal(q.feedback, 'Evaluation for: ' + winner);
      assert.equal(q.evaluation.feedback, q.feedback); assert.equal(q.score, 7);
      assert.equal(saved.currentPrimaryIndex, 1); assert.equal(saved.questions.length, 1);
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('first-question transaction rolls back cursor when a question appeared during generation', async () => {
    const session = await active();
    const gate = barrier(1);
    try {
      behavior = async endpoint => { if (endpoint === '/interview/question') await gate.wait(); return false; };
      const pending = first(session.id);
      await gate.reached;
      const existing = await prisma.question.create({ data: { interviewId: session.id, content: 'Existing synthetic legacy question', sequence: 2 } });
      gate.release();
      assert.equal((await pending).status, 409);
      const saved = await db(session.id);
      assert.equal(saved.currentPrimaryIndex, 0);
      assert.deepEqual(saved.questions.map(q => q.id), [existing.id]);
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('late first question cannot persist after session became terminal', async () => {
    const session = await active();
    const gate = barrier(1);
    try {
      behavior = async endpoint => { if (endpoint === '/interview/question') await gate.wait(); return false; };
      const pending = first(session.id);
      await gate.reached;
      await prisma.interview.update({ where: { id: session.id }, data: { status: 'COMPLETED' } });
      gate.release();
      assert.equal((await pending).status, 409);
      const saved = await db(session.id);
      assert.equal(saved.currentPrimaryIndex, 0); assert.equal(saved.questions.length, 0);
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('late preparation cannot write after session became terminal', async () => {
    const session = await create();
    const gate = barrier(1);
    try {
      behavior = async endpoint => { if (endpoint === '/interview/plan') await gate.wait(); return false; };
      const pending = prepare(session.id);
      await gate.reached;
      await prisma.interview.update({ where: { id: session.id }, data: { status: 'COMPLETED' } });
      gate.release();
      assert.equal((await pending).status, 409);
      assert.equal((await db(session.id)).blueprint, null);
    } finally { gate.release(); behavior = undefined; }
  });

  await t.test('late answer evaluation cannot write after session became terminal', async () => {
    const session = await active(true);
    const gate = barrier(1);
    try {
      behavior = async endpoint => { if (endpoint === '/interview/evaluate') await gate.wait(); return false; };
      const pending = answer(session.id, session.question.id);
      await gate.reached;
      await prisma.interview.update({ where: { id: session.id }, data: { status: 'COMPLETED' } });
      gate.release();
      assert.equal((await pending).status, 409);
      const q = (await db(session.id)).questions[0];
      assert.equal(q.answerText, null); assert.equal(q.evaluation, null); assert.equal(q.score, null);
    } finally { gate.release(); behavior = undefined; }
  });
  await t.test('login rate limits fail closed and cannot be bypassed by spoofed forwarding headers', async () => {
    const count = await prisma.authSession.count();
    // There have been fewer than ten earlier login requests from this IP.
    // Hit the account limit first; case variants share the same bucket.
    for (let i = 0; i < 10; i++) {
      const response = await request('/auth/login', { client: null, body: {
        email: i % 2 ? 'RATE@example.invalid' : 'rate@example.invalid', password: 'Synthetic test passphrase 123!',
      } });
      assert.equal(response.status, 401);
    }
    assert.equal((await request('/auth/login', { client: null, body: { email: 'rate@example.invalid', password: 'Synthetic test passphrase 123!' } })).status, 429);
    const statuses = [];
    for (let i = 0; i < 22; i++) {
      const response = await request('/auth/login', { client: null, body: { email: 'invalid', password: 'short' }, headers: { 'X-Forwarded-For': '198.51.100.' + i } });
      statuses.push(response.status);
      if (response.status === 429) assert.equal(response.headers.get('retry-after'), '900');
    }
    assert.ok(statuses.includes(429));
    const blocked = await request('/auth/login', { client: null, body: { email: user.email, password: 'Synthetic test passphrase 123!' } });
    assert.equal(blocked.status, 429);
    for (const route of ['/auth/LOGIN', '/auth/login/']) {
      assert.equal((await request(route, { client: null, body: { email: user.email, password: 'Synthetic test passphrase 123!' } })).status, 429);
    }
    assert.equal(await prisma.authSession.count(), count);
  });

});
