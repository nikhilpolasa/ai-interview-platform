'use strict';

async function openCustomize(page) {
  const details = page.locator('.setup-customize');
  if (await details.getAttribute('open') === null) await details.locator('summary').click();
}

const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const path = require('node:path');
const { assertDatabase } = require('./db-safety.cjs');
const { offlineAI } = require('./fixtures/offline-ai.cjs');

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + server.address().port;
}

function close(server) {
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

const fixturePassword = 'Offline fixture only 123!';
async function serve({ load, browserSmoke, browserQuality, browserSetup, browserReport, browserVoice }) {
  const isolation = JSON.parse(process.env.INTERVIEW_TEST_ISOLATION || 'null');
  assertDatabase(process.env.DATABASE_URL, isolation);
  assert.equal(readFileSync(path.join(isolation.root, 'owner'), 'utf8'), isolation.token);
  if (!load && !existsSync(path.resolve(__dirname, '../../frontend/dist/index.html')))
    throw new Error('Build the frontend using npm run dev:offline');
  require('ts-node').register({project:path.resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
  const { prisma } = require('../src/lib/prisma');
  const ai = offlineAI();
  const server = createServer();
  const previousFetch = globalThis.fetch;
  let worker,closeVoice;
  let background = Promise.resolve();
  let timer;
  let interrupted = false;
  let stop;
  const untilStopped = new Promise(resolve => { stop = () => { interrupted = true; resolve(); }; });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const [identity] = await prisma.$queryRaw`SELECT current_database() AS db, current_setting('interview_test.token') AS token, current_setting('data_directory') AS dir`;
    assert.equal(identity.db, 'interview_test');
    assert.equal(identity.token, isolation.token);
    assert.equal(path.resolve(identity.dir), path.resolve(isolation.dataDir));
    const aiOrigin = await listen(ai);
    const base = await listen(server);
    Object.assign(process.env, { AI_SERVICE_URL: aiOrigin, APP_ORIGINS: base, PUBLIC_APP_ORIGIN: base });
    globalThis.fetch = (url, options) => {
      if (![aiOrigin, base].includes(new URL(url).origin)) throw new Error('External network is disabled in offline development');
      return previousFetch(url, { ...options, redirect: 'error' });
    };
    const { createApp } = require('../src/app');
    const { LocalInterviewWorker, localWorkerConfiguration } = require('../src/interviews/local-worker');
    const { processPreparationBatch } = require('../src/preparation/worker');
    const { processMailBatch } = require('../src/mail/worker');
    const { MemoryDelivery } = require('../src/mail/delivery');
    const { hashPassword } = require('../src/auth/passwords');
    const passwordHash = await hashPassword(fixturePassword);
    const makeAccount = async (email, name) => prisma.user.create({
      data: { email, normalizedEmail: email, passwordHash, name, emailVerifiedAt: new Date() },
    });
    const fixtureProvider=browserVoice?new (require('./fixtures/voice.cjs').ControlledSpeechProvider)():null;
    if(fixtureProvider){fixtureProvider.automatic=true;fixtureProvider.audible=true;}
    const {VoiceGateway}=require('../src/voice/gateway');
    const app = createApp(new VoiceGateway(fixtureProvider));
    worker = new LocalInterviewWorker(localWorkerConfiguration({
      NODE_ENV: 'test', INTERVIEW_LOCAL_MODE: 'offline', INTERVIEW_TEST_ADMIT_ALL: '1',
      DATABASE_URL: process.env.DATABASE_URL, AI_SERVICE_URL: aiOrigin,
      INTERVIEW_TEST_ISOLATION: process.env.INTERVIEW_TEST_ISOLATION,
      INTERVIEW_LOCAL_ADMIT_AFTER: new Date().toISOString(),
    }));
    app.locals.interviewWorker = worker;
    server.on('request', app);
    closeVoice=app.locals.voice.attach(server);
    worker.start();
    const mailbox = new MemoryDelivery();
    let working = false;
    timer = setInterval(() => {
      if (working) return;
      working = true;
      background = (async () => {
        await processMailBatch(mailbox, 10);
        mailbox.messages.length = 0;
        await processPreparationBatch(5);
      })().catch(() => console.error('Offline document or mail processing failed')).finally(() => { working = false; });
    }, 250);
    await waitUntil(async () => worker.diagnostics().healthy, 'offline worker readiness');
    if (load) await require('./offline-load.cjs').runLoad(base, makeAccount, fixturePassword);
    else if (!interrupted) {
      const candidate=await makeAccount('practice@aperture.invalid', 'Practice Candidate');
      if(fixtureProvider)fixtureProvider.budget={id:'offline-browser',expiresAt:Date.now()+600000,owners:[candidate.id],maxStreams:48,maxInputSeconds:1800,maxOutputCharacters:15000,maxMicroUsd:500000,sttMicroUsdPerMinute:7700,ttsMicroUsdPer1000:30000};
      console.log('Offline Aperture ready at ' + base + '/login. Use the documented disposable fixture login.');
      if (browserVoice) await require('./offline-voice.cjs').qualifyVoice({base,prisma,password:fixturePassword,provider:fixtureProvider});
      else if (browserReport) await require('./offline-report.cjs').qualifyReport({base,prisma,worker,makeAccount,password:fixturePassword});
      else if (browserSetup) await require('./offline-setup.cjs').qualifySetup({base, prisma, password:fixturePassword});
      else if (browserQuality) await require('./offline-quality.cjs').qualifyBrowser({ base, prisma, worker, password: fixturePassword });
      else if (browserSmoke) await smokeBrowser(base);
      else await untilStopped;
    }
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    clearInterval(timer);
    await background;
    await worker?.stop();
    closeVoice?.();
    await Promise.all([close(server), close(ai)]);
    globalThis.fetch = previousFetch;
    await prisma.$disconnect();
  }
}

async function smokeBrowser(base) {
  const { chromium, expect } = require('../../frontend/node_modules/@playwright/test');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(base + '/login');
    await page.getByLabel('Email address').fill('practice@aperture.invalid');
    await page.getByLabel('Password', { exact: true }).fill(fixturePassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('link', { name: 'Start Interview', exact: true }).click();
    await page.locator('input[name=goal][value='+('MOCK_INTERVIEW')+']').check();
    await page.locator('input[name=mode][value='+('TECHNICAL_ONLY')+']').check();
    await page.getByLabel('Target role').fill('Platform Engineer');
    await openCustomize(page);
    await page.getByLabel('Primary questions').selectOption('1');
    await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
    await page.getByRole('button', { name: 'Prepare Interview', exact: true }).click();
    const start = page.getByRole('button', { name: 'Start Interview', exact: true });
    await expect(start).toBeVisible({ timeout: 15000 });
    await start.click();
    const answer = page.getByLabel('Your answer', { exact: true });
    await expect(answer).toBeVisible({ timeout: 15000 });
    await answer.fill('I compare throughput and latency, then test retries and failure recovery in a controlled environment.');
    await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Interview feedback', exact: true })).toBeVisible({ timeout: 15000 });
    console.log('Offline startup Chromium smoke passed through sign-in, Ready, Start, Answer and Report.');
  } finally {
    await browser.close();
  }
}

async function waitUntil(check, label) {
  const end = performance.now() + 30000;
  do {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 50));
  } while (performance.now() < end);
  throw new Error('Timed out awaiting ' + label);
}

module.exports = { serve, waitUntil };
