

async function openCustomize(page) {
  const details = page.locator('.setup-customize');
  if (await details.getAttribute('open') === null) await details.locator('summary').click();
}
const { offlineAI } = require('./fixtures/offline-ai.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const fixture = require('./fixtures/workflow.json');
const grounded = require('./fixtures/preparation.cjs');
const { assertDatabase } = require('./db-safety.cjs');

test('real browser authenticated adaptive interview, recovery and ownership', { timeout: 300000 }, async t => {
  const isolation = JSON.parse(process.env.INTERVIEW_TEST_ISOLATION || 'null');
  assertDatabase(process.env.DATABASE_URL, isolation);
  const { chromium, expect } = require('../../frontend/node_modules/@playwright/test');
  const { default: AxeBuilder } = require('../../frontend/node_modules/@axe-core/playwright');
  assert.equal(fs.readFileSync(path.join(isolation.root, 'owner'), 'utf8'), isolation.token);
  assert.equal(process.env.NODE_ENV, 'test');
  require('ts-node/register/transpile-only');
  const { prisma } = require('../src/lib/prisma');
  const [identity] = await prisma.$queryRawUnsafe("SELECT current_database() AS db, current_setting('interview_test.token') AS token, current_setting('data_directory') AS dir");
  assert.equal(identity.db, 'interview_test'); assert.equal(identity.token, isolation.token); assert.equal(path.resolve(identity.dir), path.resolve(isolation.dataDir));
  const { processInterviewBatch } = require('../src/interviews/worker');
  const { LocalInterviewWorker, localWorkerConfiguration } = require('../src/interviews/local-worker');
  const { processPreparationBatch } = require('../src/preparation/worker');
  const { processMailBatch } = require('../src/mail/worker');
  const { MemoryDelivery } = require('../src/mail/delivery');
  const { createApp } = require('../src/app');
  const { VoiceGateway } = require('../src/voice/gateway');
  const { ControlledSpeechProvider } = require('./fixtures/voice.cjs');
  const speechProvider=new ControlledSpeechProvider();speechProvider.automatic=true;speechProvider.audible=true;
  const voiceGateway=new VoiceGateway(speechProvider);
  const mailbox = new MemoryDelivery(); const captures = []; let malformedEvaluation = false;
  let evaluationGate;
  const ai = offlineAI({ scripted: true, observe: (path, body) => captures.push({ path, body }), beforeEvaluation: () => evaluationGate,
    invalidEvaluation: () => { const invalid = malformedEvaluation; malformedEvaluation = false; return invalid; } });
  const listen = async server => { await new Promise(resolve => server.listen(0,'127.0.0.1',resolve)); return `http://127.0.0.1:${server.address().port}`; };
  const close = async server => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); };
  process.env.AI_SERVICE_URL = await listen(ai);
  const server = http.createServer(); const base = await listen(server);
  process.env.APP_ORIGINS = base; process.env.PUBLIC_APP_ORIGIN = base;
  const app = createApp(voiceGateway);
  server.on('request',app);voiceGateway.attach(server);
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis,'fetch',(url,options) => { assert.ok([base,process.env.AI_SERVICE_URL].includes(new URL(url).origin),'External network blocked'); return originalFetch(url,options); });
  let work = Promise.resolve(); let working = false; let interviewWorkEnabled=true;
  const timer = setInterval(() => { if (!working) { working = true; work = (async () => { await processMailBatch(mailbox,10); await processPreparationBatch(10); if(interviewWorkEnabled)await processInterviewBatch(10); })().finally(() => { working=false; }); } },100);
  let browser;
  t.after(async () => { clearInterval(timer); await work; if(browser) await browser.close(); await close(server); await close(ai); await prisma.$disconnect(); });
  browser = await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const context = await browser.newContext({ viewport:{ width:1440,height:1000 }, reducedMotion:'reduce' });
  await context.route('**/*',route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.addInitScript(()=>{
    window.__voiceMetrics=[];window.addEventListener('aperture:voice-metric',e=>window.__voiceMetrics.push(e.detail));
    window.__interviewMetrics=[];window.addEventListener('aperture:interview-render',e=>window.__interviewMetrics.push({...e.detail, observedAt:performance.now()}));
  });
  const artifacts = path.resolve(__dirname,'../../frontend/test-results'); fs.mkdirSync(artifacts,{recursive:true});
  t.after(async () => { if (!page.isClosed()) await page.screenshot({ path:path.join(artifacts,'last-state.png'),fullPage:true }).catch(()=>{}); });
  const captureLayout=async(name)=>{
    const original=page.viewportSize();
    const fullscreen=await page.evaluate(()=>!!document.fullscreenElement);
    const cdp=fullscreen ? await context.newCDPSession(page) : null;
    const resize=async size=>{
      if (cdp) await cdp.send('Emulation.setDeviceMetricsOverride',{...size,deviceScaleFactor:1,mobile:false});
      else await page.setViewportSize(size);
    };
    try {for(const width of [1440,1024,390]){
      await resize({width,height:1000});
      assert.equal(await page.evaluate(()=>innerWidth),width);
      assert.ok(await page.evaluate(()=>{
        const root = document.fullscreenElement ?? document.documentElement;
        return root.scrollWidth <= root.clientWidth;
      }),name+' page overflow at '+width);
      const file=path.join(artifacts,`${name}-${width}.png`);
      if (cdp) {
        assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true);
        const {cssContentSize}=await cdp.send('Page.getLayoutMetrics');
        const {data}=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
          clip:{x:0,y:0,width,height:Math.max(1000,Math.ceil(cssContentSize.height)),scale:1}});
        fs.writeFileSync(file,Buffer.from(data,'base64'));
      } else await page.screenshot({path:file,fullPage:true});
    }} finally {
      await resize(original);
      await cdp?.detach();
    }
  };
  const sqlOnly=process.env.INTERVIEW_SQL_JOURNEY_ONLY==='1';
  const codingOnly=process.env.INTERVIEW_CODING_JOURNEY_ONLY==='1';
  const codingJourneyName='Phase 3B authenticated JavaScript and TypeScript persistence, ownership and report evidence';
  const voiceJourneyName='fake microphone streaming, captions, interruption, refresh recovery and confirmed durable voice answers';
  const workflowOnly=process.env.INTERVIEW_WORKFLOW_JOURNEY_ONLY==='1';
  const workflowCases=['registration, email verification, session restoration and dashboard','supervised interview latency, recovery and responsive room','stopped worker and non-JSON proxy recovery preserve one optional-context interview','unavailable voice never captures microphone and text remains usable',voiceJourneyName,'denied microphone preserves keyboard text fallback without provider activity','adaptive Practice hints, review, pause recovery and explicit retry retain both scored attempts','adaptive Full Mock keeps coaching hidden and active evaluation private until finish','existing fixed-policy sessions still use their saved decision contract'];
  const journey=(name,fn)=>t.test(name,{skip:(workflowOnly&&!workflowCases.includes(name))||(sqlOnly&&!['registration, email verification, session restoration and dashboard','interactive SQLite executes real queries, resets, restores drafts and persists untrusted evidence'].includes(name))||(codingOnly&&!['registration, email verification, session restoration and dashboard',codingJourneyName].includes(name))},fn);
  const errors=[]; page.on('pageerror',e => errors.push(e.message));
  async function accessible() { const scan=await new AxeBuilder({page}).analyze(); assert.deepEqual(scan.violations.filter(v => ['critical','serious'].includes(v.impact)).map(v => ({ id:v.id,nodes:v.nodes.map(n=>n.target) })),[]); }
  async function conversational(selected=['TECHNICAL','PROJECT','BEHAVIORAL'],count='3',voice=false){
    await openCustomize(page);
    await page.getByRole('radio',{name:'Practice',exact:true}).check();
    await page.locator('input[name=mode][value=CUSTOM]').check();
    const group=page.getByRole('group',{name:'Practice categories',exact:true});
    for(const [id,label] of [['TECHNICAL','Technical'],['PROJECT','Project deep dive'],['BEHAVIORAL','Behavioral / HR'],['CODING','Coding / DSA'],['SQL','SQL'],['SYSTEM_DESIGN','System design']])await group.getByRole('checkbox',{name:label,exact:true}).setChecked(selected.includes(id));
    await page.getByLabel('Primary questions').selectOption(count);
    const coaching=page.getByLabel('Practice hints, retries and immediate feedback',{exact:true});
    if(await coaching.count())await coaching.uncheck();
    if(voice)await page.getByLabel('Answer method').selectOption('VOICE');
  }
  async function register(target,email) {
    await target.goto(base+'/register');
    await target.getByLabel('Your name').fill('Alex Morgan'); await target.getByLabel('Email address').fill(email); await target.getByLabel('Password',{exact:true}).fill('Synthetic browser passphrase 123!');
    await target.getByRole('button',{name:'Create account',exact:true}).click();
    await expect(target.getByRole('heading',{name:'Check your inbox.'})).toBeVisible();
    await expect.poll(() => mailbox.messages.some(m=>m.to===email),{timeout:15000}).toBe(true);
    const link=mailbox.messages.findLast(m=>m.to===email).text.match(/http[^\s]+/)[0];
    await target.goto(link); await target.getByRole('button',{name:'Confirm email',exact:true}).click();
    await expect(target.locator('#confirm')).toBeHidden();
    await target.getByRole('link',{name:'Back to interview practice'}).click();
    await expect(target.getByRole('heading',{name:'Welcome back, Alex.'})).toBeVisible();
  }
  await journey('registration, email verification, session restoration and dashboard',async()=>{
    await register(page,'browser-owner@example.invalid'); await accessible();
    await page.getByRole('button',{name:'Skip for now',exact:true}).click();
    await page.reload();
    await expect(page.getByRole('heading',{name:'Add your resume to personalize interviews.'})).toHaveCount(0);
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const start = page.getByRole('link', { name: 'Start Interview', exact: true });
    const shot = name => page.screenshot({path:path.join(artifacts,'ux-001-'+name+'.png')});
    await expect(nav.getByRole('link',{name:'Overview',exact:true})).toHaveAttribute('aria-current','page');
    await expect(start).toHaveCount(1);
    await expect(page.locator('.account, .dashboard-goals')).toHaveCount(0);
    await expect(page.getByRole('link',{name:/^(New practice|New interview|Start your first interview)$/i})).toHaveCount(0);
    await shot('desktop-expanded');
    const collapse = page.getByRole('button',{name:'Collapse sidebar'});
    await expect(collapse).toHaveAttribute('aria-expanded','true');
    await collapse.press('Space');
    const expand = page.getByRole('button',{name:'Expand sidebar'});
    await expect(expand).toHaveAttribute('aria-expanded','false');
    await expect(expand).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link',{name:'Overview',exact:true})).toBeFocused();
    await expect(page.locator('.nav-tooltip').filter({hasText:'Overview'})).toBeVisible();
    await shot('desktop-collapsed');
    await page.keyboard.press('Escape');
    await expect(page.locator('.nav-tooltip').filter({hasText:'Overview'})).toHaveCount(0);
    await nav.getByRole('link',{name:'My Interviews',exact:true}).click();
    await expect(page.getByRole('heading',{name:'My Interviews',exact:true})).toBeVisible();
    await page.reload();
    await expect(expand).toBeVisible();
    await expect(nav.getByRole('link',{name:'My Interviews',exact:true})).toHaveAttribute('aria-current','page');
    await expand.press('Enter');
    await expect(collapse).toBeVisible();
    const account = page.getByRole('button',{name:'Account menu',exact:true});
    await account.press('Enter');
    await expect(page.getByRole('link',{name:'Account',exact:true})).toBeFocused();
    await expect(page.getByText('browser-owner@example.invalid',{exact:true})).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button',{name:'Sign out',exact:true})).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('link',{name:'Account',exact:true})).toBeFocused();
    await shot('account');
    await page.keyboard.press('Escape');
    await expect(account).toBeFocused();
    await expect(account).toHaveAttribute('aria-expanded','false');
    await account.click();
    await page.getByRole('link',{name:'Account',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Account',exact:true})).toBeVisible();
    await start.click();
    await expect(page.locator('input[name=goal][value='+('MOCK_INTERVIEW')+']')).toBeChecked();
    await page.locator('input[name=goal][value='+('PRACTICE')+']').check();
    await expect(page.locator('input[name=goal][value='+('PRACTICE')+']')).toBeChecked();
    await nav.getByRole('link',{name:'Overview',exact:true}).click();
    await page.evaluate(()=>localStorage.removeItem('aperture.ui.sidebar'));
    await page.setViewportSize({width:1024,height:900});
    await page.reload();
    await expect(expand).toBeVisible();
    await accessible();
    await shot('tablet');
    await page.setViewportSize({width:390,height:844});
    const open = page.getByRole('button',{name:'Open navigation'});
    await expect(nav).toHaveCount(0);
    await expect(start).toBeVisible();
    await shot('mobile');
    await open.press('Space');
    const drawer = page.getByRole('dialog',{name:'Navigation'});
    await expect(drawer.getByRole('button',{name:'Close navigation'})).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    assert.ok(await drawer.evaluate(node=>node.contains(document.activeElement)));
    await accessible();
    await shot('mobile-drawer');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    await open.click();
    await page.mouse.click(380, 700);
    await expect(drawer).not.toBeVisible();
    await open.click();
    await drawer.getByRole('link',{name:'Progress',exact:true}).click();
    await expect(drawer).not.toBeVisible();
    await expect(page.getByRole('heading',{name:'Progress',exact:true})).toBeVisible();
    await expect(page.getByText(/Complete an interview to see saved assessment/)).toBeVisible();
    for (const width of [720,360]) {
      await page.setViewportSize({width,height:740});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(base+'/dashboard');
    await page.screenshot({path:path.join(artifacts,'dashboard-desktop.png'),fullPage:true});
    await page.reload(); await expect(page.getByRole('heading',{name:'Welcome back, Alex.'})).toBeVisible();
    for(const mode of ['FULL_MOCK','TECHNICAL_ONLY','BEHAVIORAL_ONLY','CODING_ONLY','SQL_ONLY','CUSTOM']){
      await page.locator(`a[href="/practice/new?mode=${mode}"]`).click();
      await expect(page.locator('input[name=mode][value='+(mode)+']')).toBeChecked();
      await page.screenshot({path:path.join(artifacts,`setup-${mode.toLowerCase()}.png`),fullPage:true});
      await page.goto(base+'/dashboard');
    }
    for(const width of [768,390]){await page.setViewportSize({width,height:1000});await accessible();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(artifacts,`dashboard-${width}.png`),fullPage:true});}
    await page.setViewportSize({width:1440,height:1000});
  });
  await journey('supervised interview latency, recovery and responsive room', async st => {
    interviewWorkEnabled = false;
    await work;
    const traces = [];
    const originalInfo = console.info;
    st.mock.method(console, 'info', line => {
      if (typeof line === 'string' && line.startsWith('{"event":"interview.lifecycle"')) traces.push(JSON.parse(line));
      else originalInfo(line);
    });
    const previousTrace = process.env.INTERVIEW_TRACE;
    process.env.INTERVIEW_TRACE = '1';
    let worker, competing, releaseEvaluation;
    try {
      const auth = await (await page.request.get(base + '/api/auth/me')).json();
      const headers = { Origin: base, 'X-CSRF-Token': auth.csrfToken };
      const created = await page.request.post(base + '/api/preparation/interviews', {
        headers: { ...headers, 'Idempotency-Key': crypto.randomUUID() }, data: { jobTitle: 'Out of scope fixture', generalPractice: true },
      });
      assert.equal(created.status(), 201);
      const unrelated = (await created.json()).interview.id;
      const queued = await page.request.post(base + '/api/interviews/' + unrelated + '/commands', {
        headers: { ...headers, 'Idempotency-Key': crypto.randomUUID(), 'If-Match': '"0"' },
        data: { type: 'prepare', payload: { experienceLevel: 'junior', dialogueMode: 'professional',
          mode: 'TECHNICAL_ONLY', durationMinutes: 30, primaryQuestions: 1, answerMode: 'TEXT' } },
      });
      assert.equal(queued.status(), 202);
      const unrelatedJob = (await queued.json()).operationId;
      const config = localWorkerConfiguration({ ...process.env, INTERVIEW_LOCAL_MODE: 'offline',
        INTERVIEW_LOCAL_OWNER_ID: auth.user.id, INTERVIEW_LOCAL_ADMIT_AFTER: new Date(Date.now() + 50).toISOString() });
      app.locals.interviewWorker = worker = new LocalInterviewWorker(config);
      worker.start();
      await expect.poll(() => worker.diagnostics().healthy).toBe(true);
      competing = new LocalInterviewWorker(config);
      competing.start();
      await expect.poll(() => competing.diagnostics().status).toBe('another_worker');
      await competing.stop();
      await page.goto(base + '/practice/new');await openCustomize(page);
      await page.getByLabel('Target role').fill('Backend Engineer');
      await page.getByRole('radio',{name:'Practice',exact:true}).check();await page.locator('input[name=mode][value=TECHNICAL_ONLY]').check();
      await page.getByLabel('Primary questions').selectOption('3');
      await page.getByRole('checkbox', { name: 'Adaptive follow-ups', exact: true }).check();
      await page.getByRole('checkbox', { name: 'Practice hints, retries and immediate feedback', exact: true }).uncheck();
      await page.getByRole('button', { name: 'Prepare Interview', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Start Interview' })).toBeVisible({ timeout: 10000 });
      const target = new URL(page.url()).pathname.split('/').at(-1);
      const snapshot = async () => {
        const response = await page.request.get(base + '/api/interviews/' + target);
        assert.equal(response.status(), 200);
        return response.json();
      };
      const renders = async () => page.evaluate(() => window.__interviewMetrics);
      const ready = await snapshot();
      const prepared = await prisma.question.findMany({where:{interviewId:target},select:{id:true,content:true}});
      const preparedJob = await prisma.interviewJob.findFirstOrThrow({where:{interviewId:target,kind:'GENERATE',status:'SUCCEEDED'}});
      assert.equal(prepared.length, 1);
      assert.equal(ready.firstQuestionPrepared, true);
      assert.equal(ready.startedAt, null);
      assert.equal(ready.responseStartedAt, null);
      assert.equal(ready.elapsedMs, 0);
      assert.deepEqual(ready.questions, []);
      assert.equal((await (await page.request.get(base+'/api/interviews/'+target+'/events')).json()).events.some(e=>e.type==='question.ready'),false);
      await expect(page.getByRole('heading',{name:'Ready to start'})).toBeVisible();
      await expect(page.getByText(prepared[0].content,{exact:true})).toHaveCount(0);
      await expect(page.locator('.sidebar, .interview-topbar, .topbar')).toHaveCount(0);
      await captureLayout('interview-ready');
      await accessible();
      await page.reload();
      await expect(page.getByRole('heading',{name:'Ready to start'})).toBeFocused();
      assert.equal((await snapshot()).responseStartedAt, null);
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Start Interview' })).toBeFocused();
      const requestCountBeforeStart = captures.length;
      const startAt = await page.evaluate(()=>performance.now());
      await page.keyboard.press('Enter');
      const editor = page.getByLabel('Your answer', { exact: true });
      await expect(editor).toBeVisible();
      await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===document.documentElement)).toBe(true);
      await expect(page.getByRole('heading',{name:'Current question'})).toBeFocused();
      await expect(page.locator('.sidebar, .interview-topbar, .topbar')).toHaveCount(0);
      const initial = await snapshot();
      assert.ok(initial.responseStartedAt);
      assert.equal(initial.currentQuestionId, prepared[0].id);
      assert.equal(captures.length, requestCountBeforeStart);
      assert.equal(await prisma.interviewJob.count({where:{interviewId:target,kind:'GENERATE'}}),1);
      await expect.poll(async () => (await renders()).length).toBeGreaterThanOrEqual(1);
      const startToRenderMs = (await renders())[0].observedAt - startAt;
      await captureLayout('interview-question');
      await accessible();
      await page.keyboard.press('Escape');
      await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);
      const exited = await snapshot();
      assert.equal(exited.status, 'IN_PROGRESS');
      assert.equal(exited.responseStartedAt, initial.responseStartedAt);
      assert.equal(exited.workflowVersion, initial.workflowVersion);
      await expect(page.getByRole('button',{name:/^(Full screen|Exit full screen)$/i})).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);
      await editor.fill('I compare index lookups with write costs and would measure both before changing the schema.');
      await captureLayout('interview-answering');
      const callsBefore = captures.length;
      evaluationGate = new Promise(resolve => { releaseEvaluation = resolve; });
      const answerAt = await page.evaluate(()=>performance.now());
      await editor.press('Control+Enter');
      const saved = page.getByRole('region', { name: 'Saved answer' });
      await expect(saved).toContainText('write costs');
      const answerToSavedMs = await page.evaluate(()=>performance.now()) - answerAt;
      await captureLayout('interview-answer-saved');
      const held = await snapshot();
      assert.equal(held.workflowPhase, 'EVALUATING');
      assert.equal(held.responseStartedAt, null);
      await expect.poll(async () => (await snapshot()).operation?.status).toBe('RUNNING');
      await expect(page.getByRole('region', { name: 'Interview processing status' })).toContainText('Evaluating your answer');
      await captureLayout('interview-evaluating');
      assert.equal((await snapshot()).elapsedMs, held.elapsedMs);
      assert.equal((await snapshot()).responseStartedAt, null);
      releaseEvaluation(); evaluationGate = undefined;
      await expect(page.getByLabel('Current question')).toContainText('Follow-up to question 1');
      await captureLayout('interview-follow-up');
      await expect.poll(async () => (await renders()).length).toBeGreaterThanOrEqual(2);
      const timingBeforeReload = await renders();
      assert.equal(captures.slice(callsBefore).filter(call => call.path === '/interview/evaluate-conversation').length, 1);
      assert.equal(captures.slice(callsBefore).filter(call => call.path === '/interview/dialogue-turn').length, 1);

      await page.getByRole('button', { name: 'Pause interview' }).click();
      await expect(page.getByRole('button', { name: 'Resume interview' })).toBeVisible();
      const paused = await snapshot();
      assert.equal(paused.responseStartedAt, null);
      await captureLayout('interview-paused');
      await page.reload();
      await expect(page.getByRole('button', { name: 'Resume interview' })).toBeVisible();
      assert.equal(await page.evaluate(()=>document.fullscreenElement===null),true);
      await expect(page.getByRole('navigation',{name:'Main navigation'})).toHaveCount(0);
      assert.equal((await snapshot()).elapsedMs, paused.elapsedMs);
      await page.getByRole('button', { name: 'Resume interview' }).click();
      await expect(editor).toBeVisible();
      assert.equal((await snapshot()).activeElapsedMs, paused.activeElapsedMs);
      await editor.fill('I would use query plans and a representative dataset to compare read latency and write overhead.');
      await page.getByRole('button', { name: 'Submit answer' }).click();
      await expect(page.getByLabel('Current question')).toContainText('Question 2 of 3');
      await expect(editor).toBeVisible();
      const progressed = await snapshot();
      assert.equal(progressed.questions.length, 3);
      assert.equal(progressed.questions.filter(q => q.answerText).length, 2);
      await page.getByText('Conversation history', { exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('list', { name: 'Conversation history' })).toContainText('write costs');
      await page.getByRole('button', { name: 'Finish interview' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Finish interview' })).toBeFocused();
      await expect.poll(async () => (await renders()).some(m => m.questionId === progressed.currentQuestionId)).toBe(true);
      const lastRender = (await renders()).find(m => m.questionId === progressed.currentQuestionId);
      await page.getByRole('button', { name: 'Finish interview' }).click();
      await page.getByRole('button', { name: 'Finish and view summary' }).click();
      await expect(page.getByRole('heading', { name: 'Interview feedback' })).toBeVisible();
      await expect(page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'My Interviews'}))
        .toHaveAttribute('aria-current','location');
      await captureLayout('interview-finished');
      await accessible();
      const final = await prisma.interview.findUniqueOrThrow({ where: { id: target } });
      assert.equal(final.status, 'COMPLETED');
      assert.equal(final.summary.evaluated, 2);
      assert.ok(final.summary.detail.claims.length);
      assert.equal(await prisma.interviewCommand.count({ where: { interviewId: target, type: 'answer' } }), 2);
      assert.equal((await prisma.interviewJob.findUniqueOrThrow({ where: { id: unrelatedJob } })).attempts, 0);
      const timeline = traces.filter(e => e.interviewId === target);
      const startup = timeline.find(e => e.stage === 'command.committed' && e.kind === 'prepare');
      const prep = timeline.find(e => e.stage === 'job.committed' && e.jobId === preparedJob.id);
      const prepareMs = Date.parse(prep.at) - Date.parse(startup.at);
      const pickups = timeline.filter(e => e.stage === 'job.claimed');
      const renderSamples = [...timingBeforeReload, lastRender].map(m => m.msAfterCommit);
      assert.ok(prepareMs >= 0 && prepareMs < 2000, 'healthy deterministic preparation target');
      assert.ok(pickups.length >= 5 && pickups.every(e => e.queueMs < 2000), 'healthy pickup target');
      assert.ok(renderSamples.length >= 3 && renderSamples.every(ms => ms !== null && ms < 1000), 'browser reconciliation target');
      fs.writeFileSync(path.join(artifacts, 'immersive-latency.json'), JSON.stringify({ prepareMs, startToRenderMs, answerToSavedMs,
        pickups: pickups.map(e => e.queueMs), renderSamples, timeline }, null, 2));
      const cancel = await page.request.post(base + '/api/interviews/' + unrelated + '/commands', {
        headers: { ...headers, 'Idempotency-Key': crypto.randomUUID(), 'If-Match': '"1"' },
        data: { type: 'cancel', payload: {} },
      });
      assert.equal(cancel.status(), 200);
      await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'My Interviews'}).click();
      await expect(page.locator('.history-row').filter({has:page.locator('a[href="/interview/'+target+'"]')})).toContainText('View partial summary');
      await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Progress'}).click();
      await expect(page.getByRole('complementary',{name:'Saved assessment progress'}).locator(`a[href="/interview/${target}"]`).first()).toBeVisible();
    } finally {
      releaseEvaluation?.();
      evaluationGate = undefined;
      await competing?.stop();
      await worker?.stop();
      delete app.locals.interviewWorker;
      if (previousTrace === undefined) delete process.env.INTERVIEW_TRACE;
      else process.env.INTERVIEW_TRACE = previousTrace;
      interviewWorkEnabled = true;
    }
  });
  await journey('stopped worker and non-JSON proxy recovery preserve one optional-context interview',async()=>{
    interviewWorkEnabled=false;await work;
    try{
      await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Queued Optional Context Engineer');await page.getByRole('radio',{name:'Practice',exact:true}).check();await page.locator('input[name=mode][value=TECHNICAL_ONLY]').check();await page.getByLabel('Primary questions').selectOption('1');await page.getByRole('checkbox',{name:'Adaptive follow-ups',exact:true}).check();await page.getByRole('checkbox',{name:'Practice hints, retries and immediate feedback',exact:true}).uncheck();
      await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.waitForURL(/\/interview\//);
      const queuedId=new URL(page.url()).pathname.split('/').at(-1),get=async()=>{const r=await page.request.get(base+'/api/interviews/'+queuedId);assert.equal(r.status(),200);return r.json();};
      const first=await get();assert.equal(first.status,'PREPARING');assert.equal(first.workflowVersion,1);assert.equal(first.requestedAnswerMode,'TEXT');assert.equal(first.operation.attempts,0);assert.equal(first.blueprint,null);
      // Synthetic age only in the identity-guarded disposable test database.
      await prisma.interviewJob.update({where:{id:first.pendingJobId},data:{availableAt:new Date(Date.now()-20000)}});
      await expect(page.getByRole('region',{name:'Interview processing status'})).toContainText('Waiting for processing to resume',{timeout:10000});await expect(page.getByRole('region',{name:'Voice interview controls'})).toHaveCount(0);await expect(page.getByText('Response budget')).toBeVisible();
      await expect(page.getByRole('button',{name:'Refresh status',exact:true})).toHaveCount(0);assert.equal((await get()).operation.attempts,0);assert.equal((await get()).workflowVersion,1);
      assert.equal(await prisma.interviewCommand.count({where:{interviewId:queuedId,type:'prepare'}}),1);assert.equal(await prisma.question.count({where:{interviewId:queuedId}}),0);
      const binding=await prisma.interviewPreparation.findUnique({where:{interviewId:queuedId}});assert.equal(binding.resumeVersionId,null);assert.equal(binding.jdVersionId,null);assert.equal(binding.snapshot.generalPractice,true);
      await page.screenshot({path:path.join(artifacts,'stopped-worker.png'),fullPage:true});
      await page.route('**/api/interviews/'+queuedId,route=>route.fulfill({status:503,contentType:'text/html',body:'gateway unavailable'}));
      await expect(page.getByRole('alert')).toContainText('interview is temporarily unavailable',{timeout:15000});await page.unroute('**/api/interviews/'+queuedId);await page.getByRole('button',{name:'Try again',exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);assert.equal((await get()).operation.attempts,0);
      interviewWorkEnabled=true;await expect(page.getByRole('button',{name:'Start Interview'})).toBeVisible({timeout:15000});
      await page.evaluate(()=>{
        document.documentElement.requestFullscreen=()=>Promise.reject(new DOMException('Denied','NotAllowedError'));
      });
      await page.getByRole('button',{name:'Start Interview'}).click();
      await expect(page.getByText('You can continue the interview in this window.')).toBeVisible();
      assert.equal(await page.evaluate(()=>document.fullscreenElement===null),true);
      await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
      await page.getByLabel('Your answer',{exact:true}).fill('I compare the trade-offs but need to explain concrete failure behavior and validate assumptions.');await page.getByRole('button',{name:'Submit answer',exact:true}).click();await expect.poll(async()=>((await get()).questions.length)).toBe(2);
      await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});let droppedPause=false;await page.route('**/api/interviews/'+queuedId+'/commands',async route=>{if(!droppedPause&&route.request().postDataJSON().type==='pause'){droppedPause=true;await route.fetch();await route.abort('failed');}else await route.continue();});
      await page.getByRole('button',{name:'Pause interview',exact:true}).click();await expect(page.getByRole('button',{name:'Confirm last request',exact:true})).toBeVisible();await page.reload();await page.getByRole('button',{name:'Confirm last request',exact:true}).click();await expect(page.getByRole('button',{name:'Resume interview',exact:true})).toBeEnabled();assert.equal(await prisma.interviewCommand.count({where:{interviewId:queuedId,type:'pause'}}),1);await page.unroute('**/api/interviews/'+queuedId+'/commands');await page.getByRole('button',{name:'Resume interview',exact:true}).click();
      await page.getByLabel('Your answer',{exact:true}).fill('I test failure cases, use bounded retries and verify the assumptions with representative examples.');await page.getByRole('button',{name:'Submit answer',exact:true}).click();await expect(page.getByRole('heading',{name:'Interview feedback',exact:true})).toBeVisible({timeout:15000});
      const saved=await prisma.interview.findUnique({where:{id:queuedId}});assert.equal(saved.status,'COMPLETED');assert.equal(saved.summary.evaluated,2);assert.ok(saved.summary.detail.claims.length);await page.reload();await expect(page.getByRole('heading',{name:'Interview feedback',exact:true})).toBeVisible();await accessible();
    }finally{interviewWorkEnabled=true;}
  });
  await journey('unavailable voice never captures microphone and text remains usable',async()=>{
    const provider=voiceGateway.provider;voiceGateway.provider=null;
    try{
      await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Voice Unavailable Engineer');await page.getByRole('radio',{name:'Practice',exact:true}).check();await page.locator('input[name=mode][value=TECHNICAL_ONLY]').check();await page.getByLabel('Primary questions').selectOption('1');await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();await expect(page.getByLabel('Answer method').locator('option[value=VOICE]')).toHaveAttribute('disabled','');await page.getByLabel('Practice hints, retries and immediate feedback',{exact:true}).uncheck();
      await page.evaluate(()=>{window.__mediaCalls=0;window.__savedMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=(...args)=>{window.__mediaCalls++;return window.__savedMedia(...args);};});
      await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
      await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});
      await expect(page.getByRole('button',{name:'Enable voice',exact:true})).toHaveCount(0);assert.equal(await page.evaluate(()=>window.__mediaCalls),0);
      await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});await page.getByLabel('Your answer',{exact:true}).fill('I can explain design reasoning using text without microphone access.');await page.getByRole('button',{name:'Submit answer',exact:true}).click();await expect(page.getByRole('heading',{name:'Interview feedback',exact:true})).toBeVisible({timeout:15000});assert.equal(await page.evaluate(()=>window.__mediaCalls),0);
      await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.__savedMedia;});await accessible();
    }finally{voiceGateway.provider=provider;}
  });
  let id;
  await journey('prepare, begin, persisted introduction and asynchronous rephrasing',async()=>{
    await page.goto(base+'/practice/new');
    await page.getByLabel('Target role').fill('Backend Engineer'); await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
    await expect(page.getByRole('button',{name:'Start Interview'})).toBeVisible({timeout:20000});
    id=new URL(page.url()).pathname.split('/').at(-1);
    await page.getByRole('button',{name:'Start Interview'}).click();
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    await page.getByText('Conversation history',{exact:true}).click(); await expect(page.getByText('This interview has',{exact:false})).toBeVisible();
    await page.getByRole('button',{name:'Rephrase question',exact:true}).click();
    await expect(page.getByLabel('Current question').getByText('How would you reason through the same',{exact:false})).toBeVisible({timeout:15000});
    const saved=await prisma.interview.findUnique({where:{id},include:{questions:true}});
    assert.equal(saved.questions.length,1); assert.match(saved.questions[0].content,/For the Backend Engineer role/);
    await expect(page.getByRole('region',{name:'Interview conversation'}).getByLabel('Current question')).toContainText('How would you reason');
    await accessible(); await page.screenshot({path:path.join(artifacts,'room-desktop.png'),fullPage:true});
    await captureLayout('immersive-rephrase');
  });
  await journey('lost answer acknowledgement, refresh and identical retry preserve one saved answer',async()=>{
    let dropped=false;
    await page.route('**/api/interviews/*/commands',async route=>{
      if (!dropped && route.request().postDataJSON().type==='answer') { dropped=true; await route.fetch(); await route.abort('failed'); } else await route.continue();
    });
    await page.getByLabel('Your answer',{exact:true}).fill('I compare index lookup latency with write amplification and validate the trade-offs using representative query plans.');
    await page.getByRole('button',{name:'Submit answer'}).click();
    await expect(page.getByRole('button',{name:'Confirm last request'})).toBeVisible();
    await page.reload(); await page.getByRole('button',{name:'Confirm last request'}).click();
    await expect(page.getByRole('button',{name:'Confirm last request'})).toHaveCount(0);
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    assert.equal(await prisma.question.count({where:{interviewId:id,answerText:{not:null}}}),1);
    const answers=await prisma.interviewCommand.findMany({where:{interviewId:id,type:'answer'}}); assert.equal(answers.length,1);
    await page.unroute('**/api/interviews/*/commands');
  });
  await journey('pause, reload, resume, keyboard dialog and adaptive section advance',async()=>{
    await page.getByRole('button',{name:'Pause interview',exact:true}).click();
    await expect(page.getByRole('button',{name:'Resume interview'})).toBeVisible(); await page.reload();
    await page.getByRole('button',{name:'Resume interview'}).click(); await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Finish interview',exact:true}).click(); await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.getByRole('button',{name:'Finish interview',exact:true})).toBeFocused();
    await page.getByLabel('Your answer',{exact:true}).fill('For a write-heavy service I measure added index maintenance against observed read benefits and revisit unnecessary indexes.');
    await page.getByRole('button',{name:'Submit answer'}).click();
    await expect(page.getByLabel('Current question').getByText('Project Deep Dive',{exact:true})).toBeVisible({timeout:15000});
  });
  await journey('malformed evaluation is recoverable without losing or duplicating an answer',async()=>{
    malformedEvaluation=true;
    await page.getByLabel('Your answer',{exact:true}).fill('I version the API contract and test consumer compatibility before introducing a breaking change.'); await page.getByRole('button',{name:'Submit answer'}).click();
    await expect(page.getByRole('button',{name:'Retry processing'})).toBeVisible({timeout:15000});
    assert.equal(await prisma.question.count({where:{interviewId:id,answerText:{not:null}}}),3);
    await page.reload(); await page.getByRole('button',{name:'Retry processing'}).click();
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    await context.setOffline(true); await expect(page.getByRole('alert').filter({hasText:'Connection interrupted'})).toBeVisible({timeout:15000});
    await context.setOffline(false);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('.interview-focus').evaluate(node => getComputedStyle(node).overflowY), 'visible');
    await accessible();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:path.join(artifacts,'room-mobile.png'),fullPage:true});
    const fourth=await page.locator('form[data-question-id]').getAttribute('data-question-id');
    await page.getByLabel('Your answer',{exact:true}).fill('I use additive changes, compatibility tests, a measured rollout and a deprecation window for API consumers.');
    await page.getByRole('button',{name:'Submit answer'}).click();
    await expect.poll(()=>page.locator('form[data-question-id]').evaluateAll(nodes=>nodes[0]?.getAttribute('data-question-id')??null)).not.toBe(fourth);
    for(let turn=0;turn<2;turn++){
      await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
      const old=await page.locator('form[data-question-id]').getAttribute('data-question-id');
      await page.getByLabel('Your answer',{exact:true}).fill('I describe my own actions, compare alternatives and reflect on outcomes with explicit limitations.');await page.getByRole('button',{name:'Submit answer'}).click();
      await expect.poll(()=>page.locator('form[data-question-id]').evaluateAll(nodes=>nodes[0]?.getAttribute('data-question-id')??null)).not.toBe(old);
    }
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});
    await expect(page.getByText('7.0',{exact:false}).first()).toBeVisible();
    await page.reload(); await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible(); await accessible();
    await page.screenshot({path:path.join(artifacts,'summary-mobile.png'),fullPage:true});
    const saved=await prisma.interview.findUnique({where:{id},include:{questions:true}});
    assert.equal(saved.status,'COMPLETED'); assert.equal(saved.questions.length,6); assert.ok(saved.questions.every(q=>q.score===7)); assert.equal(saved.summary.meanScore10,7);
  });
  await journey('repeat, skip, explicit finish and cancel retain accurate unscored summaries',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page); await page.getByLabel('Target role').fill('Platform Engineer'); await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational(); await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click(); await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    const skippedId=new URL(page.url()).pathname.split('/').at(-1);
    await page.getByRole('button',{name:'Repeat question',exact:true}).click();
    await page.getByText('Conversation history',{exact:true}).click();
    await expect(page.getByText('Could you repeat the original question?',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Skip question',exact:true}).click(); await expect(page.getByLabel('Current question').getByText('Project Deep Dive',{exact:true})).toBeVisible({timeout:15000});
    await page.getByRole('button',{name:'Finish interview',exact:true}).click(); await page.getByRole('button',{name:'Finish and view summary'}).click();
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible();
    const partial=await prisma.interview.findUnique({where:{id:skippedId}}); assert.equal(partial.summary.meanScore10,null); assert.equal(partial.summary.answered,0); assert.equal(partial.summary.unscored,2);
    await page.goto(base+'/practice/new');await openCustomize(page); await page.getByLabel('Target role').fill('Systems Engineer'); await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational(); await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
    await expect(page.getByRole('button',{name:'Start Interview'})).toBeVisible({timeout:15000});
    const cancelledId=new URL(page.url()).pathname.split('/').at(-1);
    await page.getByRole('button',{name:'Cancel interview',exact:true}).click(); await page.getByRole('button',{name:'Cancel practice',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Your practice has been saved.'})).toBeVisible(); assert.equal((await prisma.interview.findUnique({where:{id:cancelledId}})).status,'ABORTED');
    const noCsrf=await page.request.post(base+'/api/interviews/'+id+'/commands',{headers:{Origin:base,'Idempotency-Key':'forged-key','If-Match':'"0"'},data:{type:'cancel',payload:{}}}); assert.equal(noCsrf.status(),403);
    assert.equal((await page.request.get(base+'/api/unknown')).status(),404);
    assert.equal((await page.request.get(base+'/index.html',{maxRedirects:0})).status(),302);
  });
  await journey('PDF upload, corrected profile, JD review and grounded interview produce an immutable evidence report',async()=>{
    await page.goto(base+'/preparation');
    await page.getByLabel('Resume PDF').setInputFiles({name:'synthetic-resume.pdf',mimeType:'application/pdf',buffer:grounded.pdf()});
    await page.getByRole('button',{name:'Upload and extract',exact:true}).click();
    await expect(page.getByRole('button',{name:'Save reviewed version',exact:true})).toBeVisible({timeout:20000});
    const resumeDocumentId=new URL(page.url()).pathname.split('/').at(-1);
    await page.getByRole('textbox',{name:'Profile /projects/0/description',exact:true}).fill('Built an audited task API with Python and PostgreSQL.');
    await page.getByRole('checkbox',{name:/I reviewed this profile or JD/}).check();
    await page.getByRole('button',{name:'Save reviewed version',exact:true}).click();
    await expect(page.getByRole('link',{name:'Use for an interview',exact:true})).toBeVisible();
    await page.getByLabel('Document version').selectOption({index:1});
    await expect(page.getByText(/This historical version is read-only/)).toBeVisible();
    await expect(page.getByRole('heading',{name:'Your resume, reviewed.',exact:true})).toBeFocused();
    await expect(page.getByRole('textbox',{name:'Profile /name',exact:true})).toBeDisabled();
    await page.getByRole('link',{name:'Open the latest version to edit',exact:true}).click();
    await expect(page.getByRole('link',{name:'Use for an interview',exact:true})).toBeVisible();
    await accessible();
    await page.getByRole('link',{name:'Your library',exact:false}).click();
    await page.getByLabel('Job description text',{exact:true}).fill(grounded.jdText);
    await page.getByRole('button',{name:'Analyze job description',exact:true}).click();
    await expect(page.getByRole('button',{name:'Save reviewed version',exact:true})).toBeVisible({timeout:15000});
    await expect(page.getByText('Kubernetes',{exact:true}).first()).toBeVisible();
    await page.getByRole('checkbox',{name:/I reviewed this profile or JD/}).check();await page.getByRole('button',{name:'Save reviewed version',exact:true}).click();
    await page.getByRole('link',{name:'Use for an interview',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Configure your interview',exact:true})).toBeVisible();
    await page.screenshot({path:path.join(artifacts,'grounded-setup.png'),fullPage:true});
    await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByRole('combobox',{name:'Resume for this interview',exact:true}).selectOption({label:await page.getByRole('option',{name:/synthetic-resume\.pdf.*v2$/}).first().textContent()});
    await page.getByRole('combobox',{name:'Job description',exact:true}).selectOption({index:1});
    await page.getByText('Compare resume claims with job requirements',{exact:true}).click();
    await expect(page.getByText(/Kubernetes.*Not evidenced in resume/).first()).toBeVisible();
    await page.getByLabel('Target role').fill('Platform API Engineer');await conversational();await page.getByLabel('Primary questions').selectOption('3');
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
    await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});
    const groundedId=new URL(page.url()).pathname.split('/').at(-1);
    await expect(page.getByText(/^For the Platform API Engineer role/)).toBeVisible({timeout:15000});
    const clarificationTarget=await page.locator('form[data-question-id]').getAttribute('data-question-id');
    await page.getByRole('button',{name:'Clarify question',exact:true}).click();
    await expect(page.getByLabel('Current question').getByText(/^In other words/)).toBeVisible({timeout:15000});
    assert.equal(await page.locator('form[data-question-id]').getAttribute('data-question-id'),clarificationTarget);
    for(let index=0;index<6;index++){
      await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
      if(index===2)await expect(page.getByText(/Your reviewed profile mentions Atlas/).first()).toBeVisible();
      const currentId=await page.locator('form[data-question-id]').getAttribute('data-question-id');
      await page.getByLabel('Your answer',{exact:true}).fill(`I compare alternatives, explain the trade-offs and verify the result with representative tests. Evidence example ${index+1}.`);
      await page.getByRole('button',{name:'Submit answer'}).click();
      await expect.poll(()=>page.locator('form[data-question-id]').evaluateAll(nodes=>nodes[0]?.getAttribute('data-question-id')??null)).not.toBe(currentId);
    }
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});
    await expect(page.getByRole('heading',{name:'Section results',exact:true})).toBeVisible();
    await page.locator('.review-card>summary').first().click();
    await page.locator('.assessment details').first().locator('summary').first().click();
    await expect(page.locator('.assessment details[open] blockquote').first()).toHaveText(/I compare alternatives/);
    const persisted=(await prisma.interview.findUnique({where:{id:groundedId}})).summary;
    assert.equal(persisted.meanScore10,7);assert.equal(persisted.detail.answers.length,6);assert.ok(persisted.detail.claims.length>6);
    const binding=await prisma.interviewPreparation.findUnique({where:{interviewId:groundedId}});
    assert.equal(binding.snapshot.resume.profile.projects[0].description,'Built an audited task API with Python and PostgreSQL.');
    assert.ok(captures.some(c=>c.path==='/interview/dialogue-turn'&&c.body.context.sources.some(claim=>claim.text==='Atlas')));
    await accessible();await page.screenshot({path:path.join(artifacts,'grounded-report.png'),fullPage:true});
    await page.goto(base+'/preparation/'+resumeDocumentId);await page.getByRole('button',{name:'Remove from library',exact:true}).click();await page.getByRole('button',{name:'Remove document',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Resume & job descriptions',exact:true})).toBeVisible();
    await page.goto(base+'/interview/'+groundedId);await expect(page.getByRole('heading',{name:'Section results',exact:true})).toBeVisible();
    assert.deepEqual((await prisma.interview.findUnique({where:{id:groundedId}})).summary,persisted);
  });
  await journey(voiceJourneyName,async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Voice Backend Engineer');await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational(['TECHNICAL','BEHAVIORAL'],'2',true);await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    const voiceId=new URL(page.url()).pathname.split('/').at(-1);

    await expect(page.getByRole('button',{name:'Enable voice',exact:true})).toBeDisabled();
    await page.getByRole('checkbox',{name:/I consent to live microphone/}).check();await page.getByRole('button',{name:'Enable voice',exact:true}).click();
    await expect(page.getByRole('button',{name:'Switch to text'})).toBeVisible();
    await expect(page.getByLabel('Your answer',{exact:true})).toHaveValue(/representative cases/,{timeout:15000});
    await page.getByRole('button',{name:'Finish answer',exact:true}).click();
    await expect(page.getByText('Review transcript',{exact:true})).toBeVisible();
    const before=await prisma.interview.findUnique({where:{id:voiceId},include:{questions:true}});assert.equal(before.questions[0].answerText,null);
    await page.reload();await expect(page.getByLabel('Your answer',{exact:true})).toHaveValue(/I compare alternatives/);
    await page.getByRole('button',{name:'Submit answer'}).click();
    await expect.poll(async()=> (await prisma.interview.findUnique({where:{id:voiceId}})).currentPrimaryIndex,{timeout:15000}).toBe(2);
    await expect(page.getByLabel('Your answer',{exact:true})).toHaveValue('');
    await page.getByRole('checkbox',{name:/I consent to live microphone/}).check();await page.getByRole('button',{name:'Enable voice',exact:true}).click();
    await expect(page.getByLabel('Your answer',{exact:true})).toHaveValue(/representative cases/,{timeout:15000});
    await page.getByRole('button',{name:'Finish answer',exact:true}).click();
    await expect(page.getByText('Review transcript',{exact:true})).toBeVisible();
    assert.equal(await prisma.interviewJob.count({where:{interviewId:voiceId,kind:'EVALUATE'}}),1);
    await page.getByLabel('Your answer',{exact:true}).fill('I compare alternatives and test trade-offs with representative cases. This is my reviewed transcript.');
    await page.getByRole('button',{name:'Submit answer'}).click();
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:25000});
    const saved=await prisma.interview.findUnique({where:{id:voiceId},include:{questions:true}});assert.equal(saved.status,'COMPLETED');assert.equal(saved.questions.filter(q=>q.answerText).length,2);
    assert.equal(await prisma.interviewJob.count({where:{interviewId:voiceId,kind:'EVALUATE'}}),2);assert.ok(speechProvider.spoken.length>0);
    await expect(page.getByRole('region',{name:'Voice interview controls'})).toHaveCount(0);await accessible();
    console.log(JSON.stringify({measurement:'CHROMIUM_FAKE_MIC_CONTROLLED_PROVIDER_NOT_PRODUCTION',metrics:await page.evaluate(()=>window.__voiceMetrics)}));
  });
  await journey('denied microphone preserves keyboard text fallback without provider activity',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Denied Microphone Engineer');await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational(['TECHNICAL'],'1',true);await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    await page.evaluate(()=>{window.__originalGetUserMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError');};});
    const listeners=speechProvider.listeners.length;await page.getByRole('checkbox',{name:/I consent to live microphone/}).check();await page.getByRole('button',{name:'Enable voice',exact:true}).click();await expect(page.getByText(/Voice could not start/)).toBeVisible();assert.equal(speechProvider.listeners.length,listeners);
    await page.getByLabel('Your answer',{exact:true}).fill('I can continue through keyboard text without microphone access.');await expect(page.getByRole('button',{name:'Submit answer'})).toBeEnabled();
    await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.__originalGetUserMedia;});await page.getByRole('button',{name:'Cancel interview',exact:true}).click();await page.getByRole('button',{name:'Cancel practice',exact:true}).click();
  });
  await journey('coding workspace saves, runs an untrusted browser preview, refreshes and submits linked reasoning evidence',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Coding Candidate Engineer');await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational();await page.locator('input[name=mode][value='+('CODING_ONLY')+']').check();await page.getByLabel('Primary questions').selectOption('1');await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});
    await expect(page.getByLabel('Source code',{exact:true})).toBeVisible({timeout:15000});
    await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
    await captureLayout('immersive-coding');
    await page.screenshot({path:path.join(artifacts,'coding-workspace.png'),fullPage:true});const exerciseId=new URL(page.url()).pathname.split('/').at(-1);const code='function solve(values, target) { return null; }';await page.getByLabel('Source code',{exact:true}).fill(code);await page.getByRole('button',{name:'Save revision',exact:true}).click();await expect(page.getByText('Saved revision 1.',{exact:false})).toBeVisible({timeout:15000});
    await page.getByRole('button',{name:'Run Code',exact:true}).click();await expect(page.getByRole('region',{name:'Code execution output'})).toContainText('public-basic: FAIL',{timeout:15000});await expect(page.getByRole('status').filter({hasText:'browser-reported, untrusted'})).toBeVisible();await page.reload();await expect(page.getByLabel('Source code',{exact:true})).toHaveValue(code,{timeout:15000});await expect(page.getByRole('region',{name:'Code execution output'})).toContainText('public-basic: FAIL',{timeout:15000});
    await page.getByLabel('Your answer',{exact:true}).fill('I would replace the placeholder with a map, avoid reusing an index and state expected time and space assumptions.');await page.getByRole('button',{name:'Submit solution',exact:true}).click();await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});await page.locator('.review-card>summary').first().click();await expect(page.getByText('Browser code execution observations')).toBeVisible();await page.getByText('Submitted artifact revision 1',{exact:true}).click();await expect(page.locator('.artifact-snapshot')).toContainText('return null');const r=(await prisma.interview.findUnique({where:{id:exerciseId}})).summary;assert.equal(r.meanScore10,null);assert.ok(r.detail.answers[0].artifact.eventId);assert.equal(r.detail.answers[0].assessment.execution_status,'UNAVAILABLE');assert.equal(r.detail.answers[0].codeExecution[0].result.provenance,'BROWSER_REPORTED_UNTRUSTED');assert.equal(r.detail.answers[0].codeExecution[0].result.authoritative,false);await accessible();await page.screenshot({path:path.join(artifacts,'coding-report.png'),fullPage:true});
  });
  await journey('system-design canvas supports keyboard movement, connections, refresh and adaptive design discussion',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Design Candidate Engineer');await page.getByRole('button',{name:'Add resume',exact:true}).click();await page.getByLabel('Resume for this interview').selectOption('paste');await page.getByLabel('Resume context').fill(fixture.resumeText);await conversational();await conversational(['SYSTEM_DESIGN'],'1');await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByRole('button',{name:'Add component',exact:true})).toBeVisible({timeout:15000});
    await page.getByRole('button',{name:'Add component',exact:true}).click();await page.getByRole('button',{name:'Add component',exact:true}).click();const component=page.getByRole('button',{name:'Move component Service 1 service',exact:true});await component.focus();await component.press('ArrowRight');await expect(page.getByLabel('X position',{exact:true}).first()).toHaveValue('50');
    await page.getByLabel('From component',{exact:true}).selectOption({label:'Service 1'});await page.getByLabel('To component',{exact:true}).selectOption({label:'Service 2'});await page.getByLabel('Connection label',{exact:true}).fill('enqueue');await page.getByRole('button',{name:'Add connection',exact:true}).click();await page.getByLabel('Requirements, assumptions and trade-off notes').fill('Clarify throughput and latency goals. Use at-least-once delivery with tenant quotas, deduplication and bounded retry.');await page.getByRole('button',{name:'Save revision',exact:true}).click();await expect(page.getByText('Saved revision 1.',{exact:false})).toBeVisible({timeout:15000});await page.reload();await expect(page.getByRole('button',{name:'Move component Service 1 service',exact:true})).toBeVisible({timeout:15000});await expect(page.getByRole('button',{name:'Remove connection 1',exact:true})).toBeVisible();await accessible();await page.screenshot({path:path.join(artifacts,'system-design-room.png'),fullPage:true});
    for(let n=0;n<2;n++){const old=await page.locator('form[data-question-id]').getAttribute('data-question-id');await page.getByLabel('Your answer',{exact:true}).fill('I state workload assumptions, compare queue delivery semantics, isolate tenants and discuss recovery after worker failure.');await page.getByRole('button',{name:'Submit design',exact:true}).click();await expect.poll(()=>page.locator('form[data-question-id]').evaluateAll(nodes=>nodes[0]?.getAttribute('data-question-id')??null)).not.toBe(old);}
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});await page.locator('.review-card>summary').first().click();await expect(page.getByText('Submitted artifact revision 1',{exact:true}).first()).toBeVisible();
  });
  await journey('no-source SQL practice keeps selected topics across clarification, refresh, probes and evidence report',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.locator('input[name=mode][value='+('SQL_ONLY')+']').check();await page.getByLabel('Target role').fill('SQL Data Engineer');await page.getByRole('radio',{name:'Practice',exact:true}).check();await page.getByRole('combobox',{name:'Difficulty',exact:true}).selectOption('hard');await page.getByLabel('Primary questions').selectOption('1');
    await page.getByLabel('Practice hints, retries and immediate feedback',{exact:true}).uncheck();await page.getByLabel('Adjust difficulty within one level',{exact:true}).uncheck();
    for(const topic of ['aggregation','window functions','transactions','query optimization'])await page.getByRole('checkbox',{name:topic,exact:true}).uncheck();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    const practiceId=new URL(page.url()).pathname.split('/').at(-1);await expect(page.getByRole('button',{name:'Enable voice',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Clarify question',exact:true}).click();await expect(page.getByLabel('Current question').getByText('In other words,',{exact:false})).toBeVisible({timeout:15000});
    await page.getByRole('button',{name:'Pause interview',exact:true}).click();await page.reload();await expect(page.getByRole('button',{name:'Resume interview'})).toBeVisible();if(await page.getByRole('button',{name:'Confirm last request'}).isVisible())await page.getByRole('button',{name:'Confirm last request'}).click();await page.getByRole('button',{name:'Resume interview'}).click();
    for(let turn=0;turn<2;turn++){await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});const old=await page.locator('form[data-question-id]').getAttribute('data-question-id');await page.getByLabel('Your answer',{exact:true}).fill('A left join preserves unmatched left rows with NULL right values; I account for duplicate join keys.');await page.getByRole('button',{name:'Submit answer'}).click();await expect.poll(()=>page.locator('form[data-question-id]').evaluateAll(nodes=>nodes[0]?.getAttribute('data-question-id')??null)).not.toBe(old);}
    await expect(page.getByRole('heading',{name:'Section results',exact:true})).toBeVisible({timeout:15000});const saved=await prisma.interview.findUnique({where:{id:practiceId},include:{questions:true}});assert.equal(saved.status,'COMPLETED');assert.equal(saved.summary.practice.mode,'SQL_ONLY');assert.ok(saved.questions.every(q=>q.topic==='joins'&&q.sectionName==='SQL'&&q.difficulty==='hard'&&q.evaluation.assessment.round==='SQL'));assert.equal(saved.summary.detail.answers.length,2);await accessible();
  });
  await journey('interactive SQLite executes real queries, resets, restores drafts and persists untrusted evidence',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.locator('input[name=mode][value='+('SQL_ONLY')+']').check();await page.getByLabel('Target role').fill('SQLite Practice Engineer');await page.getByRole('radio',{name:'Practice',exact:true}).check();await page.getByRole('checkbox',{name:'Interactive SQLite workspace',exact:true}).check();await page.getByRole('checkbox',{name:'Adaptive follow-ups',exact:true}).check();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByRole('region',{name:'SQL workspace',exact:true})).toBeVisible({timeout:15000});
    await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);
    const sqlId=new URL(page.url()).pathname.split('/').at(-1);await captureLayout('immersive-sql');
    const query='SELECT c.id, COUNT(o.id) AS order_count FROM customers c LEFT JOIN orders o ON c.id=o.customer_id GROUP BY c.id';
    await page.getByLabel('SQL query',{exact:true}).fill('SELECT missing FROM customers');await page.getByRole('button',{name:'Run Query',exact:true}).click();await expect(page.getByRole('region',{name:'SQL results'})).toContainText('SQL_ERROR',{timeout:15000});
    await page.getByRole('button',{name:'Reset SQL workspace',exact:true}).click();await expect(page.getByLabel('SQL query',{exact:true})).toHaveValue('SELECT * FROM customers;');await page.getByLabel('SQL query',{exact:true}).fill(query);await page.getByRole('button',{name:'Run Query',exact:true}).click();await expect(page.getByRole('region',{name:'SQL results'})).toContainText('3/3 public cases matched',{timeout:15000});await expect(page.getByRole('table',{name:'Sample query results'})).toContainText('order_count');
    await page.getByRole('button',{name:'Pause interview',exact:true}).click();await expect(page.getByRole('button',{name:'Resume interview',exact:true})).toBeEnabled({timeout:15000});await page.reload();await expect(page.getByRole('button',{name:'Resume interview',exact:true})).toBeEnabled({timeout:15000});await page.getByRole('button',{name:'Resume interview',exact:true}).click();await expect(page.getByLabel('SQL query',{exact:true})).toHaveValue(query);await page.getByLabel('Your answer',{exact:true}).fill('I group by customer identifier and count the nullable-side order id to preserve unmatched customers.');await expect(page.getByRole('button',{name:'Submit Solution',exact:true})).toBeEnabled();await page.getByRole('button',{name:'Submit Solution',exact:true}).click();await expect(page.getByRole('region',{name:'Practice feedback',exact:true})).toBeVisible({timeout:15000});
    await page.getByRole('button',{name:'Continue interview',exact:true}).click();await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});await expect(page.getByLabel('SQL query',{exact:true})).toHaveValue(query);await page.getByLabel('Your answer',{exact:true}).fill('An index on customer_id may help matching, but I would inspect a plan and cardinalities before claiming optimization.');await page.getByRole('button',{name:'Submit Solution',exact:true}).click();await expect(page.getByRole('region',{name:'Practice feedback',exact:true})).toBeVisible({timeout:15000});await page.getByRole('button',{name:'Continue interview',exact:true}).click();await expect(page.getByRole('heading',{name:'Section results',exact:true})).toBeVisible({timeout:15000});
    await page.locator('.review-card>summary').first().click();
    await page.getByText('SQL query and browser execution evidence',{exact:true}).first().click();await expect(page.getByText('Browser results are unverified and excluded from scoring.',{exact:true}).first()).toBeVisible();const saved=await prisma.interview.findUnique({where:{id:sqlId}});assert.equal(saved.summary.detail.answers[0].sql.query,query);assert.ok(saved.summary.detail.answers[0].sql.attempts.every(a=>a.result.authoritative===false));assert.equal(saved.summary.evaluated,2);await accessible();
  });
  await journey('adaptive Practice hints, review, pause recovery and explicit retry retain both scored attempts',async()=>{
    await page.goto(base+'/practice/new');await openCustomize(page);await page.locator('input[name=mode][value='+('SQL_ONLY')+']').check();await page.getByLabel('Target role').fill('Adaptive SQL Engineer');await page.getByRole('radio',{name:'Practice',exact:true}).check();await page.getByLabel('Primary questions').selectOption('1');await page.getByRole('checkbox',{name:'Adaptive follow-ups',exact:true}).check();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});const adaptiveId=new URL(page.url()).pathname.split('/').at(-1);
    await page.getByRole('button',{name:'Request practice hint',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'Check the stated schema and a small edge case'})).toBeVisible();
    await page.getByLabel('Your answer',{exact:true}).fill('I use a left join and check the null row before counting matched order identifiers.');await page.getByRole('button',{name:'Submit answer',exact:true}).click();await expect(page.getByRole('region',{name:'Practice feedback',exact:true})).toBeVisible({timeout:15000});await expect(page.getByText('This is an AI-informed interpretation, not a verified fact.',{exact:false})).toBeVisible();
    await page.getByRole('button',{name:'Pause interview',exact:true}).click();await expect(page.getByRole('button',{name:'Resume interview',exact:true})).toBeEnabled();await page.reload();await page.getByRole('button',{name:'Resume interview',exact:true}).click();await expect(page.getByRole('region',{name:'Practice feedback',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Retry this question',exact:true}).click();await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});await page.getByLabel('Your answer',{exact:true}).fill('I compare COUNT of a nonnull order identifier with COUNT star and discuss unmatched users and duplicates.');await page.getByRole('button',{name:'Submit answer',exact:true}).click();await expect(page.getByRole('region',{name:'Practice feedback',exact:true})).toBeVisible({timeout:15000});await expect(page.getByRole('button',{name:'Retry this question',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Continue interview',exact:true}).click();await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});const saved=await prisma.interview.findUnique({where:{id:adaptiveId},include:{questions:true}});assert.equal(saved.questions.length,2);assert.ok(saved.questions.every(q=>q.score===7));assert.equal(saved.summary.assistedAnswers,2);await accessible();
    const target = saved.summary.detail.priorities[0].target;
    assert.equal(target.version, 'competency-map-v1');
    await page.getByRole('link', { name: 'Practice ' + target.topic, exact: true }).first().click();
    await expect(page.locator('input[name=goal][value='+('PRACTICE')+']')).toBeChecked();
    await expect(page.locator('input[name=mode][value='+('CUSTOM')+']')).toBeChecked();
    await openCustomize(page);
    await expect(page.getByLabel('Primary questions')).toHaveValue('1');
    await expect(page.getByRole('checkbox', { name: target.topic, exact: true })).toBeChecked();
    await page.getByLabel('Target role').fill('Data Engineer');
    await page.getByRole('button', { name: 'Prepare Interview', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Start Interview' })).toBeVisible({ timeout: 15000 });
    const nextId = new URL(page.url()).pathname.split('/').at(-1);
    const next = await prisma.interview.findUniqueOrThrow({ where: { id: nextId } });
    assert.deepEqual(next.blueprint.practice.topics, { [target.category]: [target.topic] });
  });
  await journey('adaptive Full Mock keeps coaching hidden and active evaluation private until finish',async()=>{
    await page.goto(base+'/practice/new?goal=MOCK_INTERVIEW');await openCustomize(page);await expect(page.locator('input[name=goal][value='+('MOCK_INTERVIEW')+']')).toBeChecked();await page.getByLabel('Target role').fill('Assessment Platform Engineer');await page.getByRole('checkbox',{name:'Adaptive follow-ups',exact:true}).check();await expect(page.getByText('Rehearse the interview and get feedback at the end.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});const mockId=new URL(page.url()).pathname.split('/').at(-1),old=await page.locator('form[data-question-id]').getAttribute('data-question-id');
    await expect(page.getByRole('button',{name:'Request practice hint',exact:true})).toHaveCount(0);await page.getByLabel('Your answer',{exact:true}).fill('I identify the relevant invariant and compare technical alternatives with explicit limitations.');await page.getByRole('button',{name:'Submit answer',exact:true}).click();await expect.poll(()=>page.locator('form[data-question-id]').evaluateAll(nodes=>nodes[0]?.getAttribute('data-question-id')??null)).not.toBe(old);
    await expect(page.locator('form[data-question-id]')).toBeVisible({timeout:15000});await expect(page.locator('form[data-question-id]')).not.toHaveAttribute('data-question-id',old);
    const active=await (await page.request.get(base+'/api/interviews/'+mockId)).json();assert.ok(active.questions.every(q=>q.score===null&&q.evaluation===null&&q.feedback===null));assert.equal((await prisma.question.findUnique({where:{id:old}})).score,7);await expect(page.getByRole('region',{name:'Practice feedback',exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Finish interview',exact:true}).click();await page.getByRole('button',{name:'Finish and view summary',exact:true}).click();await expect(page.getByRole('heading',{name:'Section results',exact:true})).toBeVisible({timeout:15000});assert.equal((await prisma.interview.findUnique({where:{id:mockId}})).summary.detail.answers[0].totalScore,7);
  });
  await journey(codingJourneyName,()=>require('./phase3b-journey.cjs')({page,browser,base,expect,prisma,register,conversational,accessible,captureLayout}));
  await journey('existing fixed-policy sessions still use their saved decision contract',async()=>{
    const auth=await (await page.request.get(base+'/auth/me')).json();
    const headers={Origin:base,'X-CSRF-Token':auth.csrfToken};
    const created=await page.request.post(base+'/api/preparation/interviews',{
      headers:{...headers,'Idempotency-Key':crypto.randomUUID()},data:{jobTitle:'Fixed Policy Engineer',generalPractice:true},
    });
    assert.equal(created.status(),201);
    const {interview}=await created.json();
    const prepared=await page.request.post(base+'/api/interviews/'+interview.id+'/commands',{
      headers:{...headers,'Idempotency-Key':crypto.randomUUID(),'If-Match':'"0"'},
      data:{type:'prepare',payload:{experienceLevel:'junior',dialogueMode:'professional',mode:'TECHNICAL_ONLY',
        prepareFirstQuestion:true,durationMinutes:15,primaryQuestions:1,maxFollowups:0}},
    });
    assert.equal(prepared.status(),202);
    await page.goto(base+'/interview/'+interview.id);
    await page.getByRole('button',{name:'Start Interview',exact:true}).click();
    await page.getByLabel('Your answer',{exact:true}).fill('I verify the service contract using representative traffic and a bounded retry.');
    await page.getByRole('button',{name:'Submit answer',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible();
    assert.ok(captures.some(capture=>capture.path==='/interview/next-action'));
  });
  await journey('cross-user history and room reject access; logout and expired sessions restore safely',async()=>{
    const other=await browser.newContext(); const foreignPage=await other.newPage();
    await register(foreignPage,'browser-foreign@example.invalid');
    const foreignHistory=await foreignPage.request.get(base+'/api/interviews'); assert.equal(foreignHistory.status(),200); assert.equal((await foreignHistory.json()).items.length,0);
    await foreignPage.goto(base+'/interview/'+id); await expect(foreignPage.getByRole('alert')).toHaveText(/Interview not found/);
    for(const suffix of ['', '/events','/report']) assert.equal((await foreignPage.request.get(base+'/api/interviews/'+id+suffix)).status(),404);
    await other.close();
    await page.getByRole('link',{name:'Back to overview',exact:true}).click();
    await page.getByRole('button',{name:'Account menu',exact:true}).click(); await page.getByRole('button',{name:'Sign out',exact:true}).click(); await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
    assert.equal((await page.request.get(base+'/api/interviews')).status(),401);
    await page.goto(base+'/preparation');await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
    await page.getByLabel('Email address').fill('browser-owner@example.invalid'); await page.getByLabel('Password',{exact:true}).fill('Synthetic browser passphrase 123!'); await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Welcome back, Alex.'})).toBeVisible();
    if(!await page.getByRole('navigation',{name:'Main navigation'}).isVisible())await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'My Interviews',exact:true}).click();
    const savedInterview = page.locator('a[href="/interview/'+id+'"]').first();
    await expect(savedInterview).toBeVisible();
    await prisma.authSession.updateMany({where:{user:{email:'browser-owner@example.invalid'}},data:{expiresAt:new Date(Date.now()-60000)}});
    await savedInterview.click(); await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
    await expect(page.getByText('Your session expired. Sign in to continue.')).toBeVisible();
    assert.deepEqual(errors,[]);
  });
  const captureFile=path.join(isolation.root,'web-captures.json'); fs.writeFileSync(captureFile,JSON.stringify(captures));
  const python=process.env.AI_SERVICE_PYTHON||path.resolve(__dirname,'../../ai-service/.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  assert.deepEqual(errors,[]);
  const contractMode=workflowOnly?'--workflow-web':sqlOnly?'--sql-web':codingOnly?'--coding-web':'--practice-web';
  const validated=spawnSync(python,['-B','tests/contract_reference.py',captureFile,contractMode],{cwd:path.resolve(__dirname,'../../ai-service'),encoding:'utf8',env:process.env});
  assert.equal(validated.status,0,validated.stderr); console.log(validated.stdout.trim());
});
