'use strict';

async function openCustomize(page) {
  const details = page.locator('.setup-customize');
  if (await details.getAttribute('open') === null) await details.locator('summary').click();
}

const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

async function qualifyBrowser({ base, prisma, worker, password }) {
  const { chromium, expect } = require('../../frontend/node_modules/@playwright/test');
  const { default: AxeBuilder } = require('../../frontend/node_modules/@axe-core/playwright');
  const browser = await chromium.launch();
  const artifacts = path.resolve(__dirname, '../../frontend/test-results');
  mkdirSync(artifacts, { recursive: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.name));
    await page.goto(base + '/login');
    await page.getByLabel('Email address').fill('practice@aperture.invalid');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Start Interview', exact: true })).toBeVisible();
    const read = async (id, suffix = '') => {
      const response = await page.request.get(base + '/api/interviews/' + id + suffix);
      assert.equal(response.status(), 200);
      return response.json();
    };
    const setup = async (mode, count) => {
      await page.goto(base + '/practice/new?goal=MOCK_INTERVIEW&mode=' + mode);await openCustomize(page);
      await expect(page.locator('input[name=mode][value='+(mode)+']')).toBeChecked();
      await page.getByLabel('Target role').fill('Backend Engineer');
      await page.getByLabel('Primary questions').selectOption(String(count));
      if(mode==='TECHNICAL_ONLY'){
        await page.getByRole('checkbox',{name:'fundamentals',exact:true}).check();
        await page.getByRole('checkbox',{name:'APIs',exact:true}).uncheck();
      }
      await page.getByLabel('Follow-ups per question').selectOption('1');
      await page.getByRole('checkbox', { name: 'Adaptive follow-ups', exact: true }).check();
      await page.getByRole('button', { name: 'Prepare Interview', exact: true }).click();
      const start = page.getByRole('button', { name: 'Start Interview', exact: true });
      await expect(start).toBeVisible({ timeout: 15000 });
      const id = new URL(page.url()).pathname.split('/').at(-1);
      const ready = await read(id);
      assert.equal(ready.blueprint.practice.mode, mode);
      assert.equal(ready.blueprint.total_questions, count);
      assert.equal(ready.maxFollowups, 1);
      assert.equal(ready.blueprint.assessmentSource, 'SIMULATED');
      assert.equal(ready.responseStartedAt, null);
      assert.deepEqual(ready.questions, []);
      assert.equal(await prisma.question.count({ where: { interviewId: id } }), 1);
      await start.click();
      await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
      await expect(page.getByRole('button', { name: /^(full screen|exit full screen)$/i })).toHaveCount(0);
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(0);
      return id;
    };
    const answer = async value => {
      await page.getByLabel('Your answer', { exact: true }).fill(value);
      await page.getByRole('button', { name: 'Submit answer', exact: true }).click();
    };
    const review = async id => {
      await expect(page.getByRole('heading', { name: 'Interview feedback', exact: true })).toBeVisible({ timeout: 15000 });
      await expect(page.getByText('Simulated test assessments', { exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
      const report = await read(id, '/report');
      assert.equal(report.assessmentSource, 'SIMULATED');
      const events = (await read(id, '/events')).events;
      for (const a of report.detail.answers) {
        const question = events.find(e => e.id === a.questionTurnId);
        const accepted = events.find(e => e.id === a.answerTurnId);
        const evaluation = events.find(e => e.id === a.evaluationTurnId);
        assert.equal(question.payload.content, a.question);
        assert.equal(accepted.payload.questionId, a.questionId);
        assert.equal(evaluation.payload.questionId, a.questionId);
        assert.equal(evaluation.payload.answerTurnId, accepted.id);
        assert.equal(evaluation.payload.assessmentInputHash, accepted.payload.assessmentInputHash);
        assert.equal(a.totalScore, Object.values(a.scores).reduce((sum, value) => sum + value, 0));
        for (const claim of report.detail.claims.filter(c => c.questionId === a.questionId)) {
          assert.equal(claim.questionTurnId, question.id);
          assert.equal(claim.answerTurnId, accepted.id);
          assert.equal(claim.evaluationTurnId, evaluation.id);
          assert.equal(a.answer.slice(claim.quoteStart, claim.quoteStart + claim.quote.length), claim.quote);
        }
      }
      return report;
    };

    const technical = await setup('TECHNICAL_ONLY', 1);
    await expect(page.getByLabel('Current question')).toContainText(/lease|worker/);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
    assert.ok((await read(technical)).responseStartedAt);
    await context.setOffline(true);
    await expect(page.getByRole('alert')).toContainText('Connection interrupted', { timeout: 10000 });
    await context.setOffline(false);
    await expect(page.getByRole('alert')).toHaveCount(0);
    assert.equal((await read(technical)).workflowPhase, 'AWAITING_ANSWER');
    await answer('I would check the worker lease before writing the result and compare its version to reject a stale result.');
    await expect(page.getByLabel('Current question')).toContainText('Follow-up to question 1 of 1');
    await expect(page.getByLabel('Current question')).toContainText('a worker that loses a lease');
    await answer('I would verify the lease token because another worker could acquire the job. A stale result would fail the version check.');
    const completed = await review(technical);
    assert.equal(completed.reason, 'PLAN_EXHAUSTED');
    assert.equal(completed.primaryAsked, 1);
    assert.equal(completed.followUpsAsked, 1);
    assert.equal(completed.evaluated, 2);
    assert.notEqual(completed.detail.answers[0].totalScore, completed.detail.answers[1].totalScore);
    assert.ok(completed.detail.answers.every(a => a.assessment.round === 'TECHNICAL'));
    await page.screenshot({ path: path.join(artifacts, 'quality-technical-report-1440.png'), fullPage: true });
    await expect(page.getByRole('heading', { name: 'Plan completed', exact: true })).toBeVisible();

    const behavioral = await setup('BEHAVIORAL_ONLY', 3);
    await expect(page.getByLabel('Current question')).toContainText('release deadline');
    const first = (await read(behavioral)).currentQuestionId;
    await worker.stop();
    await answer('Our team disagreed with another team about the release deadline. I asked the other team to explain its concerns. We agreed to reduce the scope.');
    await expect(page.getByRole('region', { name: 'Saved answer' })).toContainText('We agreed to reduce the scope');
    await expect(page.getByText('Waiting for processing to resume', { exact: true })).toBeVisible();
    assert.equal((await read(behavioral)).responseStartedAt, null);
    assert.equal((await read(behavioral)).operation.attempts, 0);
    assert.equal((await read(behavioral)).workflowPhase, 'EVALUATING');
    await page.screenshot({ path: path.join(artifacts, 'quality-saved-worker-unavailable.png'), fullPage: true });
    worker.start();
    await expect(page.getByLabel('Current question')).toContainText('Follow-up to question 1 of 3', { timeout: 15000 });
    await expect(page.getByLabel('Current question')).toContainText('release deadline');
    await page.getByRole('button', { name: 'Rephrase question', exact: true }).click();
    await expect(page.getByLabel('Current question')).toContainText('explain the steps in your own words', { timeout: 15000 });
    await answer('I shared the revised handoff with the team. We agreed on a smaller release and finished the remaining work the next day.');
    await expect(page.getByLabel('Current question')).toContainText('Question 2 of 3', { timeout: 15000 });
    const persisted = await prisma.interview.findUniqueOrThrow({ where: { id: behavioral }, include: { questions: { orderBy: { sequence: 'asc' } }, jobs: true } });
    assert.equal(persisted.questions[0].id, first);
    assert.equal(persisted.questions.length, 3);
    assert.ok(persisted.jobs.every(j => j.status === 'SUCCEEDED' && j.attempts === 1));
    assert.equal(persisted.jobs.filter(j => j.kind === 'EVALUATE').length, 2);
    await page.getByRole('button', { name: 'Finish interview', exact: true }).click();
    await page.getByRole('button', { name: 'Finish and view summary', exact: true }).click();
    const early = await review(behavioral);
    assert.equal(early.reason, 'USER_FINISH');
    assert.deepEqual([early.primaryAsked, early.plannedPrimaryQuestions, early.followUpsAsked, early.evaluated], [2, 3, 1, 2]);
    assert.ok(early.detail.answers.every(a => a.assessment.round === 'BEHAVIORAL'));
    assert.doesNotMatch(JSON.stringify(early.detail.claims), /indexed lookup|write overhead|maintaining an index/i);
    await expect(page.getByRole('heading', { name: 'Finished early', exact: true })).toBeVisible();
    await expect(page.locator('#report-strengths').getByText('Describes a personal action taken during the collaboration.', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('link', { name: 'Practice collaboration', exact: true })).toBeVisible();

    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Finished early', exact: true })).toBeVisible();
      assert.deepEqual(await read(behavioral, '/report'), early);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const axe = await new AxeBuilder({ page }).analyze();
      assert.deepEqual(axe.violations.filter(v => ['critical','serious'].includes(v.impact)).map(v => v.id), []);
      await page.screenshot({ path: path.join(artifacts, 'quality-behavioral-report-' + width + '.png'), fullPage: true });
    }
    await context.setOffline(true);
    await context.setOffline(false);
    assert.deepEqual(await read(behavioral, '/report'), early);
    assert.deepEqual(errors, []);
    console.log('Offline Chromium quality passed: distinct technical and behavioral plans, worker stop/recovery, assessment lineage, early finish, and three report widths.');
  } finally {
    await browser.close();
  }
}

module.exports = { qualifyBrowser };
