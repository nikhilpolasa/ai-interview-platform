'use strict';
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const fixture = require('./fixtures/preparation.cjs');

async function zoomSetup(chromium,base,password,artifacts,expect,route,verify=page=>expect(page.getByRole('button',{name:'Open navigation'})).toBeVisible()){
  const root=JSON.parse(process.env.INTERVIEW_TEST_ISOLATION).root;
  const extension=path.join(root,'setup-zoom');
  mkdirSync(extension);
  writeFileSync(path.join(extension,'manifest.json'),JSON.stringify({
    name:'Offline setup zoom check',version:'1.0',manifest_version:3,
    background:{service_worker:'zoom.js'},permissions:['tabs'],
  }));
  writeFileSync(path.join(extension,'zoom.js'),'chrome.runtime.onInstalled.addListener(() => {});');
  const profile=await chromium.launchPersistentContext(path.join(root,'zoom-profile'),{
    channel:'chromium',viewport:{width:1440,height:1000},
    ignoreDefaultArgs:['--disable-extensions'],
    args:['--disable-extensions-except='+extension,'--load-extension='+extension],
  });
  try{
    await profile.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    const page=profile.pages()[0];
    await page.goto(base+'/login');
    await page.getByLabel('Email address').fill('practice@aperture.invalid');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('link',{name:'Start Interview',exact:true}).waitFor();
    if(route)await page.goto(base+route);
    else await page.getByRole('link',{name:'Start Interview',exact:true}).click();
    const worker=profile.serviceWorkers()[0]??await profile.waitForEvent('serviceworker',{timeout:10000});
    const scale=await page.evaluate(()=>devicePixelRatio);
    for(const factor of [2,4]){
      const zoom=await worker.evaluate(async ({url,factor})=>{
        const tab=(await chrome.tabs.query({})).find(tab=>tab.url===url);
        await chrome.tabs.setZoom(tab.id,factor);
        return chrome.tabs.getZoom(tab.id);
      },{url:page.url(),factor});
      assert.ok(Math.abs(zoom-factor)<0.001);
      await expect.poll(()=>page.evaluate(()=>devicePixelRatio)).toBeCloseTo(scale*factor,1);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await verify(page);
      await page.screenshot({path:path.join(artifacts,'chromium-zoom-'+(factor*100)+'.png')});
    }
  }finally{await profile.close();}
}

async function qualifySetup({base,prisma,password}) {
  const { chromium, expect } = require('../../frontend/node_modules/@playwright/test');
  const { default: AxeBuilder } = require('../../frontend/node_modules/@axe-core/playwright');
  const browser = await chromium.launch();
  const artifacts = path.resolve(__dirname,'../../frontend/test-results/setup');
  mkdirSync(artifacts,{recursive:true});
  const context=await browser.newContext({viewport:{width:1440,height:960},reducedMotion:'reduce',hasTouch:true});
  await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const page=await context.newPage();
  const capture=name=>page.screenshot({path:path.join(artifacts,name+'.png'),animations:'disabled'});
  const summary=page.getByRole('complementary',{name:'Session summary'});
  const customize=()=>page.locator('.setup-customize summary').click();
  const prepare=page.getByRole('button',{name:'Prepare Interview',exact:true});
  const role=page.getByRole('combobox',{name:'Target role',exact:true});
  async function setScroll(y){await page.evaluate(y=>window.scrollTo(0,y),y);}
  async function review(scope) {
    try {
      const save=scope.getByRole('button',{name:'Save reviewed version',exact:true});
      await expect(save).toBeVisible({timeout:15000});
      for(const checkbox of await scope.getByRole('checkbox',{name:/I attest/}).all())await checkbox.check();
      await scope.getByRole('checkbox',{name:/I reviewed this profile or JD/}).check();
      await save.click();
    } catch (error) {
      throw new Error('Disposable document review did not reach confirmation', {cause:error});
    }
  }
  async function openSetup(search=''){
    await page.goto(base+'/practice/new'+search);
    await expect(prepare).toBeEnabled();
  }
  try {
    await page.goto(base+'/login');
    await page.getByLabel('Email address').fill('practice@aperture.invalid');
    await page.getByLabel('Password',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.getByRole('link',{name:/Technical Only/}).click();
    await expect(page.getByRole('radio',{name:'Technical Only',exact:true})).toBeChecked();
    await expect(page.getByRole('radio',{name:'Practice',exact:true})).toBeChecked();
    await expect(page.locator('input[name=mode]')).toHaveCount(6);
    await expect(prepare).toBeEnabled();
    await expect(page.getByLabel('Answer method').locator('option[value=VOICE]')).toHaveAttribute('disabled','');
    await expect(summary).toContainText('None');
    await capture('1440-expanded-top');
    await role.fill('data');
    await role.press('ArrowDown');
    await expect(role).toHaveAttribute('aria-activedescendant',/.+/);
    await capture('1440-role-popup');
    const scan=await new AxeBuilder({page}).analyze();
    assert.deepEqual(scan.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id),[]);
    await role.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await role.press('ArrowDown');
    await role.press('Enter');
    await expect(role).toHaveValue('Data Analyst');
    await role.fill('Specialist Platform Engineer');
    await role.press('Tab');
    await expect(page.getByLabel('Experience level')).toBeFocused();
    await expect(summary).toContainText('Specialist Platform Engineer');
    await customize();
    for(const [name,minutes,questions] of [['Quick',15,2],['In-depth',60,6],['Standard',30,4]]){
      await page.getByRole('radio',{name,exact:true}).check();
      await expect(summary).toContainText(minutes+' min');
      await expect(page.getByLabel('Primary questions')).toHaveValue(String(questions));
    }
    await page.getByLabel('Primary questions').selectOption('3');
    await expect(page.getByText('Custom settings',{exact:true})).toBeVisible();
    await page.getByRole('radio',{name:'Quick',exact:true}).check();
    await expect(role).toHaveValue('Specialist Platform Engineer');
    await expect(page.getByLabel('Primary questions')).toHaveValue('2');
    await expect(page.getByLabel('Follow-ups per question')).toHaveValue('1');
    await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
    await expect(page.getByLabel('Follow-ups per question')).toHaveValue('0');
    await expect(summary).toContainText('Off');
    await setScroll(0);
    await page.locator('[data-page-title]').focus();
    await page.keyboard.press('PageDown');
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    await page.keyboard.press('PageUp');
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
    await page.mouse.move(600,500);
    await page.mouse.wheel(0,450);
    await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
    await setScroll(580);
    assert.equal(await page.locator('.candidate-header').evaluate(el=>Math.round(el.getBoundingClientRect().top)),0);
    assert.equal(await page.locator('.candidate-sidebar').evaluate(el=>Math.round(el.getBoundingClientRect().top)),0);
    await capture('1440-expanded-middle');
    await page.getByRole('button',{name:/collapse sidebar/i}).click();
    await setScroll(580);
    assert.equal(await page.locator('.candidate-sidebar').evaluate(el=>Math.round(el.getBoundingClientRect().top)),0);
    await capture('1440-collapsed');
    await page.reload();
    await expect(page.locator('.candidate-shell')).toHaveAttribute('data-expanded','false');
    await page.setViewportSize({width:1024,height:900});
    await setScroll(0);
    await capture('1024-top');
    await page.setViewportSize({width:390,height:844});
    await expect(page.locator('.candidate-sidebar')).toBeHidden();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    await capture('390-top');
    await role.fill('Eng');
    await page.getByRole('option',{name:'Backend Engineer',exact:true}).tap();
    await expect(role).toHaveValue('Backend Engineer');
    await role.fill('   ');
    await prepare.click();
    await expect(page.getByRole('alert')).toContainText('at least three characters');
    await capture('390-validation-bottom');
    await role.fill('Platform Engineer');
    await summary.scrollIntoViewIfNeeded();
    await capture('390-summary-bottom');
    await page.setViewportSize({width:1440,height:960});
    await page.goto(base+'/preparation');
    await page.getByLabel('Resume PDF',{exact:true}).setInputFiles({name:'synthetic-default.pdf',mimeType:'application/pdf',buffer:fixture.pdf()});
    await page.getByRole('button',{name:'Upload and extract',exact:true}).click();
    await review(page);
    await page.getByRole('button',{name:'Set as default resume',exact:true}).click();
    await expect(page.getByText('Default resume updated.',{exact:true})).toBeVisible();
    await openSetup('?mode=TECHNICAL_ONLY');
    await expect(summary).toContainText('synthetic-default.pdf');
    await capture('1440-default-resume');
    await page.getByRole('button',{name:'Change',exact:true}).click();
    await page.getByRole('button',{name:'Upload for this interview only',exact:true}).click();
    const resumeDialog=page.getByRole('dialog',{name:'Resume for this interview'});
    await resumeDialog.getByLabel('Resume PDF',{exact:true}).setInputFiles({name:'synthetic-session.pdf',mimeType:'application/pdf',buffer:fixture.pdf()});
    await resumeDialog.getByRole('button',{name:'Upload and review',exact:true}).click();
    await expect(resumeDialog.getByRole('heading',{name:/Your resume, reviewed/})).toBeVisible({timeout:15000});
    await resumeDialog.getByRole('button',{name:'Close',exact:true}).click();
    await page.reload();
    await expect(prepare).toBeDisabled();
    await page.getByRole('button',{name:'Continue review',exact:true}).click();
    await review(resumeDialog);
    await resumeDialog.getByRole('button',{name:'Use for this interview',exact:true}).click();
    await expect(summary).toContainText('synthetic-session.pdf');
    await page.getByRole('button',{name:'Paste or upload JD',exact:true}).click();
    const jdDialog=page.getByRole('dialog',{name:'Job description for this interview'});
    await jdDialog.getByLabel('Paste job description',{exact:true}).fill(fixture.jdText);
    await jdDialog.getByRole('button',{name:'Upload and review',exact:true}).click();
    await review(jdDialog);
    await jdDialog.getByRole('button',{name:'Use for this interview',exact:true}).click();
    await expect(summary).toContainText('Job description');
    await role.fill('Data Engineer');
    await page.getByRole('radio',{name:'Mock Interview',exact:true}).check();
    await customize();
    await page.getByLabel('Primary questions').selectOption('1');
    await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
    const started=performance.now();
    await prepare.click();
    const start=page.getByRole('button',{name:'Start Interview',exact:true});
    await expect(start).toBeVisible({timeout:15000});
    const ready=Math.round(performance.now()-started);
    await expect(page.locator('.candidate-header')).toHaveCount(0);
    const id=new URL(page.url()).pathname.split('/').at(-1);
    const interview=await prisma.interview.findUniqueOrThrow({where:{id}});
    assert.equal(interview.blueprint.practice.goal,'MOCK_INTERVIEW');
    assert.equal(interview.blueprint.practice.primaryQuestions,1);
    assert.equal(interview.blueprint.intelligence.coaching,false);
    assert.equal(interview.durationSeconds,30*60);
    assert.equal(interview.maxFollowups,0);
    const binding=await prisma.interviewPreparation.findUniqueOrThrow({where:{interviewId:id}});
    assert.ok(binding.snapshot.resume.versionId===binding.resumeVersionId&&binding.snapshot.jd.versionId===binding.jdVersionId);
    const startedRoom=performance.now();
    await start.click();
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    const question=Math.round(performance.now()-startedRoom);
    await expect(page.locator('.candidate-header')).toHaveCount(0);
    assert.equal(await page.evaluate(()=>Boolean(document.fullscreenElement)),true);
    await page.getByLabel('Your answer',{exact:true}).fill('I isolate the expected behavior and compare performance under representative workloads.');
    const submitted=performance.now();
    await page.getByRole('button',{name:'Submit answer',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Interview feedback',exact:true})).toBeVisible({timeout:15000});
    const report=Math.round(performance.now()-submitted);
    await openSetup('?mode=TECHNICAL_ONLY');
    await expect(summary).toContainText('synthetic-default.pdf');
    await expect(page.getByLabel('Job description',{exact:true})).toHaveValue('none');
    await page.goto(base+'/preparation');
    await page.getByRole('link',{name:/synthetic-session\.pdf/}).click();
    await page.getByRole('button',{name:'Set as default resume',exact:true}).click();
    await expect(page.getByText('Default resume updated.',{exact:true})).toBeVisible();
    await openSetup('?mode=TECHNICAL_ONLY');
    await expect(summary).toContainText('synthetic-session.pdf');
    const unchanged=await prisma.interviewPreparation.findUniqueOrThrow({where:{interviewId:id}});
    assert.deepEqual(unchanged.snapshot,binding.snapshot);
    await zoomSetup(chromium,base,password,artifacts,expect);
    console.log('Offline Chromium setup qualification passed. Timings in ms '+JSON.stringify({ready,question,report}));
  } finally {
    await browser.close();
  }
}
module.exports={qualifySetup,zoomSetup};
