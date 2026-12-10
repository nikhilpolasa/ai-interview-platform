'use strict';

const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const frontend = 'http://localhost:3000';
const aiRoot = path.resolve(__dirname, '../../ai-service');
const python = path.join(aiRoot, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const report = (stage, fields) => console.log(JSON.stringify({ stage, ...fields }));
let geminiDispatches = 0;
let stage = 'preflight';

function firstDialogue(input) {
  const { AIServiceError } = require('../src/lib/ai-client');
  const payload = JSON.stringify(input);
  if (geminiDispatches || Buffer.byteLength(payload) > 128000) throw new Error('Provider dispatch refused');
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(SystemRoot|Windir|Path|TEMP|TMP|SSL_CERT_FILE|SSL_CERT_DIR)$/i.test(name)));
  const result = spawnSync(python, ['-B', '-m', 'app.scoped_first_question'], {
    cwd: aiRoot, env, input: payload, encoding: 'utf8', windowsHide: true,
    timeout: 40000, maxBuffer: 256000,
  });
  geminiDispatches = (result.stderr ?? '').split(/\r?\n/).filter(line => line === 'GEMINI_DISPATCH').length;
  let response;
  try { response = JSON.parse(result.stdout); } catch { /* Only sanitized metadata is reported. */ }
  report('provider', {
    geminiDispatches, exitStatus: result.status,
    ...(result.error?.code === 'ETIMEDOUT' ? { timedOut: true } : {}),
    ...(Number.isInteger(response?.httpStatus) ? { httpStatus: response.httpStatus } : {}),
    ...(typeof response?.failure === 'string' && /^[a-zA-Z_]{1,40}$/.test(response.failure)
      ? { failure: response.failure } : {}),
  });
  if (result.status !== 0 || geminiDispatches !== 1 || !response || response.failure) {
    throw new AIServiceError(502, 'Scoped first question failed');
  }
  return response;
}

async function main() {
  const [flag, interviewId, prepareJob, fixtureName] = process.argv.slice(2);
  if (process.argv.length !== 6 || flag !== '--one-gemini-request-authorized' ||
      !uuid.test(interviewId) || !uuid.test(prepareJob) || !/^acceptance-[a-z0-9]+$/i.test(fixtureName)) {
    throw new Error('Explicit scoped authorization required');
  }
  require('dotenv').config({ quiet: true });
  const target = new URL(process.env.DATABASE_URL || '');
  if (process.env.NODE_ENV === 'production' || !['postgresql:', 'postgres:'].includes(target.protocol) ||
      !['localhost', '127.0.0.1'].includes(target.hostname)) throw new Error('Local development database required');
  const health = await fetch('http://127.0.0.1:5000/health/interview-worker', { redirect: 'error', signal: AbortSignal.timeout(3000) });
  if (!health.ok || (await health.json()).mode !== 'maintenance') throw new Error('The supervised worker must be disabled');
  fs.accessSync(python);
  const account = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../.local', fixtureName, 'account.json'), 'utf8'));
  if (typeof account.email !== 'string' || typeof account.password !== 'string') throw new Error('Invalid account fixture');
  require('ts-node/register/transpile-only');
  const { prisma } = require('../src/lib/prisma');
  const { processScopedInterviewJob } = require('../src/interviews/worker');
  const { chromium, expect } = require('../../frontend/node_modules/@playwright/test');
  const api = frontend + '/api';
  const interviewUrl = api + '/interviews/' + interviewId;
  const room = frontend + '/interview/' + interviewId;
  const requestOptions = { timeout: 8000, maxRedirects: 0 };
  let browser;
  try {
    stage = 'authentication';
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const requested = new URL(route.request().url());
      return requested.origin === frontend && !/\/voice-(sessions|drafts)\b/.test(requested.pathname)
        ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    const login = await page.request.post(api + '/auth/login', {
      ...requestOptions, headers: { Origin: frontend }, data: { email: account.email, password: account.password },
    });
    if (login.status() !== 200) throw new Error('Authentication failed');
    const self = await page.request.get(api + '/auth/me', requestOptions);
    if (self.status() !== 200) throw new Error('Session verification failed');
    const { user, csrfToken } = await self.json();
    if (!uuid.test(user?.id) || typeof csrfToken !== 'string' ||
        user.email.toLowerCase() !== account.email.trim().toLowerCase()) throw new Error('Unexpected session owner');

    async function read(url = interviewUrl) {
      const response = await page.request.get(url, requestOptions);
      if (response.status() !== 200) throw new Error('Owner-scoped read failed');
      return response.json();
    }
    const baseScope = { interviewId, ownerId: user.id, epoch: 0 };
    stage = 'prepare';
    const initial = await read();
    if (initial.id !== interviewId || initial.workflowVersion !== 1 || initial.status !== 'PREPARING' ||
        initial.workflowPhase !== 'PREPARING' || initial.pendingJobId !== prepareJob ||
        initial.operation?.id !== prepareJob || initial.operation?.kind !== 'PREPARE' ||
        initial.operation?.status !== 'PENDING' || initial.operation?.attempts !== 0 ||
        initial.requestedAnswerMode !== 'TEXT' || initial.questions.length !== 0 || initial.responseStartedAt !== null) {
      throw new Error('Unexpected initial workflow state');
    }
    const prepared = await processScopedInterviewJob({ ...baseScope, jobId: prepareJob, kind: 'PREPARE', version: 1 });
    const prepareState = await read(interviewUrl + '/jobs/' + prepareJob);
    const ready = await read();
    report(stage, { jobId: prepareJob, result: prepared, jobStatus: prepareState.status,
      attempts: prepareState.attempts, phase: ready.workflowPhase, version: ready.workflowVersion, geminiDispatches });
    if (prepared !== 'SUCCEEDED' || prepareState.status !== 'SUCCEEDED' || prepareState.attempts !== 1 ||
        ready.workflowVersion !== 2 || ready.status !== 'READY' || ready.workflowPhase !== 'READY' ||
        ready.pendingJobId || ready.responseStartedAt || ready.questions.length !== 0) throw new Error('Preparation did not commit');

    stage = 'begin';
    const start = await page.request.post(interviewUrl + '/commands', {
      ...requestOptions,
      headers: { Origin: frontend, 'X-CSRF-Token': csrfToken, 'If-Match': '"2"', 'Idempotency-Key': randomUUID() },
      data: { type: 'start', payload: {} },
    });
    if (start.status() !== 202) throw new Error('Begin command was not acknowledged');
    const { interviewId: begunId, operationId: generateJob, version } = await start.json();
    const generating = await read();
    if (begunId !== interviewId || !uuid.test(generateJob) || version !== 3 || generating.workflowVersion !== version ||
        generating.status !== 'IN_PROGRESS' || generating.workflowPhase !== 'GENERATING' ||
        generating.pendingJobId !== generateJob || generating.operation?.id !== generateJob ||
        generating.operation?.kind !== 'GENERATE' || generating.operation?.status !== 'PENDING' ||
        generating.operation?.attempts !== 0 || generating.responseStartedAt || generating.questions.length !== 0) {
      throw new Error('Unexpected first-question job');
    }
    report(stage, { jobId: generateJob, phase: generating.workflowPhase, version });

    stage = 'generate';
    const outcome = await processScopedInterviewJob({ ...baseScope, jobId: generateJob, kind: 'GENERATE', version }, async input => firstDialogue(input));
    const savedJob = await read(interviewUrl + '/jobs/' + generateJob);
    const saved = await read();
    report(stage, { jobId: generateJob, result: outcome, jobStatus: savedJob.status, attempts: savedJob.attempts,
      errorCode: savedJob.errorCode, phase: saved.workflowPhase, version: saved.workflowVersion,
      questionCount: saved.questions.length, questionId: saved.currentQuestionId, timerStarted: !!saved.responseStartedAt });
    const [question] = saved.questions;
    if (outcome !== 'SUCCEEDED' || savedJob.status !== 'SUCCEEDED' || savedJob.attempts !== 1 ||
        geminiDispatches !== 1 || saved.workflowPhase !== 'AWAITING_ANSWER' || saved.workflowVersion !== 4 ||
        saved.pendingJobId || !saved.responseStartedAt || saved.questions.length !== 1 ||
        question.id !== saved.currentQuestionId || question.kind !== 'PRIMARY' || question.workflowPrimaryIndex !== 1) {
      throw new Error('First question did not commit');
    }
    stage = 'display';
    await page.goto(room, { waitUntil: 'domcontentloaded', timeout: 10000 });
    const current = page.locator('[aria-label="Current question"]');
    await expect(current.locator('p')).toHaveText(question.content, { timeout: 12000 });
    await expect(page.getByLabel('Your answer', { exact: true })).toBeVisible();
    report(stage, { verified: true, interviewId, questionId: question.id, geminiDispatches, deepgramDispatches: 0 });
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
}

main().catch(() => {
  report(stage, { stopped: true, geminiDispatches });
  process.exitCode = 1;
});
