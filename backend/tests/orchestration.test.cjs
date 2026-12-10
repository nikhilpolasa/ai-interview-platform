const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const fixture = require('./fixtures/workflow.json');
const { assertDatabase } = require('./db-safety.cjs');

test('durable interview commands, progression and recovery', { timeout: 150000 }, async t => {
  const isolation = JSON.parse(process.env.INTERVIEW_TEST_ISOLATION || 'null');
  assertDatabase(process.env.DATABASE_URL, isolation);
  assert.equal(fs.readFileSync(path.join(isolation.root, 'owner'), 'utf8'), isolation.token);
  assert.equal(process.env.NODE_ENV, 'test');
  require('ts-node/register/transpile-only');
  const { prisma } = require('../src/lib/prisma');
  t.after(() => prisma.$disconnect());
  const [identity] = await prisma.$queryRawUnsafe("SELECT current_database() AS db, current_setting('interview_test.token') AS token, current_setting('data_directory') AS dir");
  assert.equal(identity.db, 'interview_test'); assert.equal(identity.token, isolation.token);
  assert.equal(path.resolve(identity.dir), path.resolve(isolation.dataDir));
  const { processInterviewBatch } = require('../src/interviews/worker');
  const { processMailBatch } = require('../src/mail/worker');
  const { MemoryDelivery } = require('../src/mail/delivery');
  const { createApp } = require('../src/app');
  const captures = [];
  let behavior;
  let totalPrimaries = 3;
  let evaluation = fixture.evaluation;
  let serial = 0;
  const ai = http.createServer(async (req, res) => {
    try {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      captures.push({ path: req.url, body });
      if (behavior && await behavior(req.url, body, res)) return;
      let result;
      if (req.url === '/resume/analyze') result = fixture.profile;
      else if (req.url === '/interview/plan') result = { ...fixture.blueprint, target_role: body.target_role, experience_level: body.experience_level,
        sections: totalPrimaries === 1 ? [{ ...fixture.blueprint.sections[0], question_count: 1 }] : [
          { ...fixture.blueprint.sections[0], name: 'Databases', question_count: totalPrimaries - 1 },
          { ...fixture.blueprint.sections[0], name: 'API Design', question_count: 1 },
        ], total_questions: totalPrimaries };
      else if (req.url === '/interview/question') result = { question: `Explain the engineering trade-offs for primary question ${++serial}.`, topic: 'Engineering', section_name: body.blueprint.sections[body.section_index].name, difficulty: body.blueprint.sections[body.section_index].difficulty };
      else if (req.url === '/interview/rephrase') result = { ...body.question, question: `Describe the same engineering trade-offs using another framing ${++serial}.` };
      else if (req.url === '/interview/evaluate') result = evaluation;
      else if (req.url === '/interview/next-action') {
        const focus = body.evaluation.improvements.map(s => s.trim()).find(Boolean);
        const action = body.evaluation.total_score >= 8 || body.followups_used >= body.max_followups || !focus ? 'advance' : body.evaluation.total_score <= 4 ? 'clarify' : 'follow_up';
        result = { action, reason: 'Deterministic policy decision from saved evidence.', focus_area: action === 'advance' ? null : focus };
      } else if (req.url === '/interview/follow-up') result = { question: `Explain the missing concept for follow-up question ${++serial}.`, topic: 'Engineering', section_name: body.original_question.section_name, difficulty: body.original_question.difficulty };
      else { res.statusCode = 500; result = { message: 'Unexpected test endpoint' }; }
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(result));
    } catch { res.statusCode = 500; res.end('{}'); }
  });
  async function listen(server) { await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); return `http://127.0.0.1:${server.address().port}`; }
  async function close(server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  const aiUrl = await listen(ai); process.env.AI_SERVICE_URL = aiUrl;
  t.after(() => close(ai));
  const server = http.createServer(createApp()); const base = await listen(server);
  t.after(() => close(server));
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => { assert.ok([base, aiUrl].includes(new URL(url).origin), 'External network blocked'); return originalFetch(url, options); });
  t.after(() => {
    const target = path.join(isolation.root, 'captures.json');
    fs.writeFileSync(target, JSON.stringify([...JSON.parse(fs.readFileSync(target, 'utf8')), ...captures]));
  });
  async function request(route, { method = 'POST', body = {}, client = owner, headers = {} } = {}) {
    const response = await fetch(base + route, { method, headers: { Origin: 'http://localhost:3000', 'Content-Type': 'application/json',
      ...(client ? { Cookie: client.cookie, 'X-CSRF-Token': client.csrfToken } : {}), ...headers },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
    const text = await response.text(); let parsed; try { parsed = JSON.parse(text); } catch { parsed = null; }
    return { status: response.status, body: parsed, headers: response.headers };
  }
  let owner;
  async function account(email) {
    const registered = await request('/auth/register', { client: null, body: { email, password: 'Synthetic durable passphrase 123!' } });
    assert.equal(registered.status, 201);
    const client = { ...registered.body, cookie: registered.headers.get('set-cookie').split(';')[0] };
    const mailbox = new MemoryDelivery(); await processMailBatch(mailbox, 100);
    const message = mailbox.messages.findLast(m => m.to === email);
    const token = new URLSearchParams(new URL(message.text.match(/http[^\s]+/)[0]).hash.slice(1)).get('token');
    assert.equal((await request('/auth/email-verification/confirm', { body: { token }, client })).status, 200);
    return client;
  }
  owner = await account('durable-owner@example.invalid');
  const foreign = await account('durable-foreign@example.invalid');
  const snapshot = (id, client = owner) => request(`/interviews/${id}`, { method: 'GET', client });
  async function create() {
    const result = await request('/interviews', { body: { jobTitle: 'Backend Engineer', resumeText: fixture.resumeText } });
    assert.equal(result.status, 201); return result.body.interview.id;
  }
  async function command(id, type, payload = {}, options = {}) {
    const client = Object.hasOwn(options, 'client') ? options.client : owner;
    const version = options.version ?? (await snapshot(id, client)).body.workflowVersion;
    return request(`/interviews/${id}/commands`, { client, body: { type, payload }, headers: {
      'Idempotency-Key': options.key ?? crypto.randomUUID(), 'If-Match': `"${version}"`, ...(options.headers ?? {}),
    } });
  }
  async function ready(config = {}) {
    const id = await create();
    assert.equal((await command(id, 'prepare', { experienceLevel: 'junior', ...config })).status, 202);
    await processInterviewBatch(10);
    assert.equal((await snapshot(id)).body.status, 'READY');
    return id;
  }
  async function active(config = {}) {
    const id = await ready(config);
    assert.equal((await command(id, 'start')).status, 202); await processInterviewBatch(10);
    assert.equal((await snapshot(id)).body.workflowPhase, 'AWAITING_ANSWER'); return id;
  }
  async function answer(id, text = 'Synthetic answer explaining trade-offs.') {
    const state = (await snapshot(id)).body;
    return command(id, 'answer', { questionId: state.currentQuestionId, answer: text });
  }
  function gate() {
    let release; let ready; let reject;
    const waiting = new Promise(resolve => { release = resolve; });
    const reached = new Promise((resolve, fail) => { ready = resolve; reject = fail; });
    const timer = setTimeout(() => { release(); reject(new Error('Controlled worker barrier not reached')); }, 8000); timer.unref();
    return { reached, async wait() { ready(); await waiting; }, release() { clearTimeout(timer); release(); } };
  }

  await t.test('concurrent command retries create one receipt/job; stale versions and conflicting keys reject', async () => {
    const id = await create(); const key = crypto.randomUUID(); const version = 0;
    const calls = captures.length;
    const payload = { experienceLevel: 'junior' };
    const results = await Promise.all([command(id, 'prepare', payload, { key, version }), command(id, 'prepare', payload, { key, version })]);
    assert.ok(results.every(r => r.status === 202)); assert.deepEqual(results[0].body, results[1].body);
    assert.equal(captures.length, calls);
    assert.equal(await prisma.interviewJob.count({ where: { interviewId: id } }), 1);
    assert.equal(await prisma.interviewCommand.count({ where: { interviewId: id } }), 1);
    assert.equal((await command(id, 'prepare', { experienceLevel: 'senior' }, { key, version })).status, 409);
    assert.equal((await command(id, 'start', {}, { version })).status, 412);
    const processed = await processInterviewBatch(10);
    const checked = (await snapshot(id)).body;
    assert.equal(checked.status, 'READY', JSON.stringify({ processed, phase: checked.workflowPhase, operation: checked.operation }));
    const replay = await command(id, 'prepare', payload, { key, version });
    assert.equal(replay.status, 202); assert.deepEqual(replay.body, results[0].body);
    assert.equal(replay.headers.get('x-idempotent-replay'), 'true');
    assert.equal((await request(`/interviews/${id}/start`)).status, 409);
    assert.equal((await request(`/interviews/${id}/commands`, { body: { type: 'start' } })).status, 428);
  });

  await t.test('owner-scoped history and bounded idempotent repeat/rephrase preserve question identity', async () => {
    const id = await active(); const before = (await snapshot(id)).body; const questionId = before.currentQuestionId;
    const foreignHistory = await request('/interviews', { method: 'GET', client: foreign });
    assert.equal(foreignHistory.status, 200); assert.ok(!foreignHistory.body.items.some(i => i.id === id));
    assert.equal((await request('/interviews?cursor=' + id, { method: 'GET', client: foreign })).status, 404);
    assert.equal((await request('/interviews', { method: 'GET', client: null })).status, 401);
    assert.equal((await command(id, 'rephrase', { questionId }, { client: foreign, version: before.workflowVersion })).status, 404);
    const key = crypto.randomUUID();
    const results = await Promise.all([command(id, 'rephrase', { questionId }, { key, version: before.workflowVersion }), command(id, 'rephrase', { questionId }, { key, version: before.workflowVersion })]);
    assert.ok(results.every(r => r.status === 202)); assert.deepEqual(results[0].body, results[1].body);
    await processInterviewBatch(10);
    const after = (await snapshot(id)).body;
    assert.equal(after.currentQuestionId, questionId); assert.equal(after.questions.length, 1);
    assert.equal(after.questions[0].content, before.questions[0].content); assert.equal(after.questions[0].score, null);
    assert.equal(await prisma.interviewEvent.count({ where: { interviewId: id, type: 'interviewer.rephrase' } }), 1);
    assert.equal((await command(id, 'rephrase', { questionId })).status, 202); await processInterviewBatch(10);
    assert.equal((await command(id, 'rephrase', { questionId })).status, 409);
    for (let i=0;i<3;i++) assert.equal((await command(id, 'repeat', { questionId })).status, 200);
    assert.equal((await command(id, 'repeat', { questionId })).status, 409);
    assert.equal((await command(id, 'repeat', { questionId: 'foreign-question' })).status, 409);
  });

  await t.test('complete adaptive session persists primary/follow-up lineage, evaluation, events and report', async () => {
    const id = await active();
    for (let step = 0; step < 6; step++) {
      assert.equal((await answer(id)).status, 202);
      const before = (await snapshot(id)).body;
      assert.equal(before.workflowPhase, 'EVALUATING'); assert.ok(before.questions.at(-1).answerText); assert.equal(before.questions.at(-1).score, null);
      await processInterviewBatch(10);
    }
    const saved = (await snapshot(id)).body;
    assert.equal(saved.status, 'COMPLETED'); assert.equal(saved.pendingJobId, null); assert.ok(saved.completedAt);
    assert.equal(saved.questions.length, 6); assert.equal(saved.currentPrimaryIndex, 3);
    assert.deepEqual(saved.questions.map(q => q.sequence), [1,2,3,4,5,6]);
    assert.deepEqual(saved.questions.map(q => q.workflowPrimaryIndex), [1,1,2,2,3,3]);
    assert.ok(saved.questions.every(q => q.score === 7 && q.evaluation.total_score === 7 && q.decision));
    for (let i = 0; i < 6; i += 2) { assert.equal(saved.questions[i].kind, 'PRIMARY'); assert.equal(saved.questions[i+1].parentQuestionId, saved.questions[i].id); assert.equal(saved.questions[i+1].rootPrimaryId, saved.questions[i].id); }
    assert.equal(saved.questions.at(-1).sectionIndex, 1);
    const report = await request(`/interviews/${id}/report`, { method: 'GET' });
    assert.equal(report.status, 200); assert.equal(report.body.meanScore10, 7); assert.equal(report.body.evaluated, 6); assert.equal(report.body.reason, 'PLAN_EXHAUSTED');
    const replay = await request(`/interviews/${id}/events?after=0`, { method: 'GET' });
    assert.equal(replay.status, 200); assert.ok(replay.body.events.some(e => e.type === 'interviewer.introduction'));
    assert.ok(replay.body.events.some(e => e.type === 'interview.completed'));
    assert.deepEqual(replay.body.events.map(e => e.sequence), Array.from({ length: replay.body.events.length }, (_, i) => i+1));
    assert.equal((await request(`/interviews/${id}/events?after=${replay.body.nextCursor}`, { method: 'GET' })).body.events.length, 0);
    assert.equal((await command(id, 'start')).status, 409);
  });

  await t.test('clarification cap two consumes root budget and all follow-up answers are evaluated', async () => {
    totalPrimaries = 1; evaluation = { ...fixture.evaluation, scores: { technical_accuracy: 1, completeness: 1, reasoning: 0, clarity: 0 }, total_score: 2 };
    try {
      const id = await active({ maxFollowups: 2 });
      for (let step = 0; step < 3; step++) { assert.equal((await answer(id)).status, 202); await processInterviewBatch(10); }
      const state = (await snapshot(id)).body;
      assert.equal(state.status, 'COMPLETED'); assert.deepEqual(state.questions.map(q => q.kind), ['PRIMARY','CLARIFICATION','CLARIFICATION']);
      assert.equal(state.questions[2].parentQuestionId, state.questions[1].id); assert.equal(state.questions[2].rootPrimaryId, state.questions[0].id);
      assert.ok(state.questions.every(q => q.score === 2));
    } finally { totalPrimaries = 3; evaluation = fixture.evaluation; }
  });

  await t.test('concurrent answers commit one immutable text and one evaluation job', async () => {
    const id = await active(); const state = (await snapshot(id)).body;
    const results = await Promise.all(['answer alpha','answer beta'].map(answer => command(id, 'answer', { questionId: state.currentQuestionId, answer }, { version: state.workflowVersion })));
    assert.deepEqual(results.map(r => r.status).sort(), [202,412]);
    const accepted = ['answer alpha','answer beta'][results.findIndex(r => r.status === 202)];
    assert.equal((await snapshot(id)).body.questions[0].answerText, accepted);
    assert.equal(await prisma.interviewJob.count({ where: { interviewId: id, kind: 'EVALUATE' } }), 1);
    await processInterviewBatch(10);
    assert.equal((await snapshot(id)).body.questions[0].answerText, accepted);
    assert.equal((await command(id, 'answer', { questionId: state.currentQuestionId, answer: 'replacement' })).status, 409);
    await command(id, 'finish');
  });

  await t.test('pause/resume/skip and server response-time expiry preserve state without fabricated scores', async () => {
    const id = await active(); let state = (await snapshot(id)).body;
    await prisma.interview.update({ where: { id }, data: { responseStartedAt: new Date(Date.now() - 1000) } });
    assert.equal((await command(id, 'pause')).status, 200);
    state = (await snapshot(id)).body; assert.equal(state.status, 'PAUSED'); assert.equal(state.responseStartedAt, null); assert.ok(state.activeElapsedMs >= 1000);
    assert.equal((await answer(id)).status, 409);
    assert.equal((await command(id, 'resume')).status, 200);
    state = (await snapshot(id)).body;
    assert.equal((await command(id, 'skip', { questionId: state.currentQuestionId })).status, 202);
    await processInterviewBatch(10);
    state = (await snapshot(id)).body; assert.equal(state.currentPrimaryIndex, 2); assert.equal(state.questions[0].score, null); assert.equal(state.questions[0].answerText, null);
    await prisma.interview.update({ where: { id }, data: { responseStartedAt: new Date(Date.now() - 1900000) } });
    assert.equal((await answer(id)).status, 409);
    await processInterviewBatch(0);
    assert.equal((await snapshot(id)).body.status, 'COMPLETED');
    assert.equal((await request(`/interviews/${id}/report`, { method: 'GET' })).body.reason, 'TIME_LIMIT');
  });

  await t.test('finish waits for an accepted answer evaluation; cancel fences an in-flight generation', async () => {
    const id = await active(); await answer(id);
    let held = gate();
    try {
      behavior = async endpoint => { if (endpoint === '/interview/evaluate') await held.wait(); return false; };
      const work = processInterviewBatch(1); await held.reached;
      assert.equal((await command(id, 'finish')).status, 202);
      held.release(); await work;
      let state = (await snapshot(id)).body; assert.equal(state.status, 'COMPLETED'); assert.equal(state.questions[0].score, 7);
      behavior = undefined;
      const cancelled = await ready(); await command(cancelled, 'start'); held = gate();
      behavior = async endpoint => { if (endpoint === '/interview/question') await held.wait(); return false; };
      const late = processInterviewBatch(1); await held.reached;
      assert.equal((await command(cancelled, 'cancel')).status, 200);
      held.release(); await late;
      state = (await snapshot(cancelled)).body; assert.equal(state.status, 'ABORTED'); assert.equal(state.questions.length, 0); assert.equal(state.pendingJobId, null);
    } finally { held.release(); behavior = undefined; }
  });

  await t.test('transient upstream errors retry with a deadline/backoff then expose a recoverable failed job', async () => {
    const id = await create(); await command(id, 'prepare', { experienceLevel: 'junior' });
    try {
      behavior = async (_endpoint, _body, res) => { res.statusCode = 503; res.setHeader('Retry-After', '2'); res.end('{}'); return true; };
      for (let i = 1; i <= 3; i++) {
        const before = Date.now(); await processInterviewBatch(1);
        const session = (await snapshot(id)).body;
        assert.equal(session.operation.attempts, i);
        assert.equal(session.operation.status, i === 3 ? 'FAILED' : 'PENDING');
        assert.ok(new Date(session.operation.availableAt).getTime() >= before + 1900);
        if (i < 3) await prisma.interviewJob.update({ where: { id: session.pendingJobId }, data: { availableAt: new Date(Date.now() - 1) } });
      }
      const failed = (await snapshot(id)).body;
      assert.equal(failed.workflowPhase, 'JOB_FAILED'); assert.equal(failed.operation.errorCode, 'AI_UNAVAILABLE');
      behavior = undefined;
      assert.equal((await command(id, 'retry', { jobId: failed.pendingJobId })).status, 202);
      await processInterviewBatch(10);
      assert.equal((await snapshot(id)).body.status, 'READY');
      assert.equal(await prisma.interviewJob.count({ where: { interviewId: id, status: 'FAILED' } }), 1);
    } finally { behavior = undefined; }
  });

  await t.test('malformed evaluation leaves accepted answer intact, fails without scores, then retries safely', async () => {
    const id = await active(); await answer(id, 'Persist this answer before model work.');
    try {
      behavior = async (endpoint, _body, res) => { if (endpoint !== '/interview/evaluate') return false; res.end(JSON.stringify({ ...fixture.evaluation, total_score: 9 })); return true; };
      await processInterviewBatch(1);
      let state = (await snapshot(id)).body; assert.equal(state.workflowPhase, 'JOB_FAILED'); assert.equal(state.questions[0].answerText, 'Persist this answer before model work.'); assert.equal(state.questions[0].score, null);
      behavior = undefined;
      await command(id, 'retry', { jobId: state.pendingJobId }); await processInterviewBatch(10);
      state = (await snapshot(id)).body; assert.equal(state.questions[0].score, 7); assert.equal(state.questions.length, 2);
      await command(id, 'finish');
    } finally { behavior = undefined; }
  });

  await t.test('lease reclaim commits one question; a late worker result cannot overwrite the winner', async () => {
    const id = await ready(); await command(id, 'start'); const held = gate(); let calls = 0;
    try {
      behavior = async endpoint => { if (endpoint === '/interview/question' && ++calls === 1) await held.wait(); return false; };
      const late = processInterviewBatch(1); await held.reached;
      const state = (await snapshot(id)).body;
      const notReclaimed = await processInterviewBatch(1);
      assert.equal(notReclaimed.succeeded, 0); assert.equal(notReclaimed.failed, 0); assert.equal(notReclaimed.stale, 0);
      await prisma.interviewJob.update({ where: { id: state.pendingJobId }, data: { leaseExpiresAt: new Date(Date.now() - 1) } });
      await processInterviewBatch(1);
      const winner = (await snapshot(id)).body.questions[0]; assert.ok(winner);
      held.release(); await late;
      const saved = (await snapshot(id)).body; assert.equal(saved.questions.length, 1); assert.equal(saved.questions[0].id, winner.id);
      assert.equal(saved.currentPrimaryIndex, 1);
      await command(id, 'finish');
    } finally { held.release(); behavior = undefined; }
  });

  await t.test('exhausted crash leases fail closed without another provider call', async () => {
    const id = await create(); const prepared = await command(id, 'prepare', { experienceLevel: 'junior' });
    const jobId = prepared.body.operationId;
    await prisma.interviewJob.update({ where: { id: jobId }, data: { status: 'RUNNING', attempts: 3, leaseToken: crypto.randomUUID(), leaseExpiresAt: new Date(Date.now() - 1) } });
    const before = captures.length; await processInterviewBatch(1);
    const state = (await snapshot(id)).body; assert.equal(captures.length, before);
    assert.equal(state.workflowPhase, 'JOB_FAILED'); assert.equal(state.operation.errorCode, 'LEASE_EXHAUSTED');
    await command(id, 'cancel');
  });

  await t.test('all workflow reads/commands are owner scoped, authenticated, verified and CSRF protected', async () => {
    const id = await ready(); const state = (await snapshot(id)).body;
    const receipt = await prisma.interviewCommand.findFirstOrThrow({ where: { interviewId: id } });
    const job = await prisma.interviewJob.findFirstOrThrow({ where: { interviewId: id } });
    for (const route of [`/interviews/${id}`, `/interviews/${id}/events`, `/interviews/${id}/jobs/${job.id}`, `/interviews/${id}/report`]) {
      assert.equal((await request(route, { method: 'GET', client: foreign })).status, 404);
      assert.equal((await request(route, { method: 'GET', client: null })).status, 401);
    }
    assert.equal((await command(id, 'start', {}, { client: foreign, version: state.workflowVersion, key: receipt.key })).status, 404);
    assert.equal((await command(id, 'start', {}, { client: null, version: state.workflowVersion })).status, 401);
    assert.equal((await command(id, 'start', {}, { headers: { 'X-CSRF-Token': '' } })).status, 403);
    assert.equal((await command(id, 'start', { userId: owner.user.id })).status, 400);
    assert.equal((await request(`/interviews/${id}/events?after=-1`, { method: 'GET' })).status, 400);
    assert.equal((await request(`/interviews/${id}/events?after=2147483647`, { method: 'GET' })).status, 409);
    const other = await create();
    assert.equal((await request(`/interviews/${other}/jobs/${job.id}`, { method: 'GET' })).status, 404);
    assert.equal((await snapshot(id)).body.status, 'READY');
    const pending = await request('/auth/register', { client: null, body: { email: 'durable-pending@example.invalid', password: 'Synthetic durable passphrase 123!' } });
    assert.equal(pending.status, 201);
    const unverified = { ...pending.body, cookie: pending.headers.get('set-cookie').split(';')[0] };
    assert.equal((await snapshot(id, unverified)).status, 403);
    assert.equal((await command(id, 'start', {}, { client: unverified, version: state.workflowVersion })).status, 403);
    await command(id, 'cancel');
  });
});
