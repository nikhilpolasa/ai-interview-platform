'use strict';
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { waitUntil } = require('./offline-dev.cjs');

async function runLoad(base, makeAccount, password) {
  const concurrency = 6;
  const batches = 5;
  const measurements = [];
  const clients = [];
  async function request(client, route, status, body, headers = {}) {
    const response = await fetch(base + '/api' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', ...client, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, status, route.replace(/[0-9a-f-]{36}/g, '(interview)'));
    return { value: await response.json(), headers: response.headers };
  }
  for (let index = 0; index < concurrency; index++) {
    const email = `load-${index}@aperture.invalid`;
    await makeAccount(email, 'Load Candidate');
    const login = await request({}, '/auth/login', 200, { email, password });
    clients.push({ Cookie: login.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': login.value.csrfToken });
  }
  async function interview(client, other) {
    const start = performance.now();
    const created = await request(client, '/preparation/interviews', 201,
      { jobTitle: 'Platform Engineer', generalPractice: true }, { 'Idempotency-Key': randomUUID() });
    const route = '/interviews/' + created.value.interview.id;
    await request(other, route, 404);
    const state = async () => (await request(client, route, 200)).value;
    const command = async (type, version, status, payload = {}, key = randomUUID()) =>
      request(client, route + '/commands', status, { type, payload },
        { 'Idempotency-Key': key, 'If-Match': '"' + version + '"' });
    const waitFor = predicate => waitUntil(async () => {
      const snapshot = await state();
      assert.notEqual(snapshot.workflowPhase, 'JOB_FAILED', 'Offline workflow failed');
      return predicate(snapshot) && snapshot;
    }, 'interview state');
    const prepared = await command('prepare', 0, 202, {
      mode: 'TECHNICAL_ONLY', prepareFirstQuestion: true, dialogueMode: 'professional', experienceLevel: 'junior',
      difficulty: 'medium', durationMinutes: 10, primaryQuestions: 2, maxFollowups: 1, answerMode: 'TEXT',
    });
    const prepareReceipt = performance.now();
    const ready = await waitFor(s => s.workflowPhase === 'READY');
    const readyObserved = performance.now();
    assert.equal(ready.firstQuestionPrepared, true);
    assert.equal(ready.responseStartedAt, null);
    assert.deepEqual(ready.questions, []);
    const startSent = performance.now();
    const started = await command('start', ready.workflowVersion, 200);
    const first = await state();
    const questionObserved = performance.now();
    assert.equal(started.value.operationId, null);
    assert.equal(first.workflowPhase, 'AWAITING_ANSWER');
    assert.ok(first.responseStartedAt);
    const answer = { questionId: first.currentQuestionId,
      answer: 'I would limit retries to avoid overload and compare latency and errors before and after the change.' };
    const key = randomUUID();
    const accepted = await command('answer', first.workflowVersion, 202, answer, key);
    const answerReceipt = performance.now();
    const replay = await command('answer', first.workflowVersion, 202, answer, key);
    assert.deepEqual(replay.value, accepted.value);
    const followup = await waitFor(s => s.workflowPhase === 'AWAITING_ANSWER' && s.currentQuestionId !== first.currentQuestionId);
    const followupObserved = performance.now();
    assert.equal(followup.questions.at(-1).kind, 'FOLLOW_UP');
    await command('answer', followup.workflowVersion, 202, { ...answer, questionId: followup.currentQuestionId });
    const next = await waitFor(s => s.workflowPhase === 'AWAITING_ANSWER' && s.currentQuestionId !== followup.currentQuestionId);
    assert.equal(next.questions.at(-1).kind, 'PRIMARY');
    await command('finish', next.workflowVersion, 200);
    await request(client, route + '/report', 200);
    await request(other, route + '/report', 404);
    assert.ok(prepared.value.operationId);
    measurements.push({ prepareToReady: readyObserved - prepareReceipt, startToQuestion: questionObserved - startSent,
      answerToFollowup: followupObserved - answerReceipt, journey: performance.now() - start });
  }
  for (let batch = 0; batch < batches; batch++) {
    await Promise.all(clients.map((client, index) => interview(client, clients[(index + 1) % clients.length])));
  }
  const latencyMs = {};
  for (const metric of Object.keys(measurements[0])) {
    const ordered = measurements.map(row => row[metric]).sort((a, b) => a - b);
    const percentile = p => Math.round(ordered[Math.ceil(p * ordered.length) - 1]);
    latencyMs[metric] = { p50: percentile(0.5), p95: percentile(0.95), max: percentile(1) };
  }
  console.log(JSON.stringify({ suite: 'offline-api-load', sessions: measurements.length, concurrency, latencyMs,
    observationIntervalMs: 50, provider: 'deterministic', externalProviderRequests: 0 }));
}

module.exports = { runLoad };
