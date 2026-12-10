'use strict';
const assert=require('node:assert/strict');
const {mkdirSync,writeFileSync}=require('node:fs');
const {spawnSync}=require('node:child_process');
const path=require('node:path');

async function qualifyReport({base,prisma,worker,makeAccount,password}){
  const {chromium,expect}=require('../../frontend/node_modules/@playwright/test');
  const {default:AxeBuilder}=require('../../frontend/node_modules/@axe-core/playwright');
  const artifacts=path.resolve(__dirname,'../../frontend/test-results/report');
  mkdirSync(artifacts,{recursive:true});
  const browser=await chromium.launch();
  const context=await browser.newContext({viewport:{width:1440,height:960},reducedMotion:'reduce',acceptDownloads:true});
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===base||url.protocol==='blob:'?route.continue():route.abort();
  });
  const page=await context.newPage();
  const cases=[];
  const get=async(id,suffix='')=>await (await page.request.get(base+'/api/interviews/'+id+suffix)).json();
  const shot=name=>page.screenshot({path:path.join(artifacts,name+'.png'),animations:'disabled'});
  async function login(target,email){
    await target.goto(base+'/login');
    await target.getByLabel('Email address').fill(email);
    await target.getByLabel('Password',{exact:true}).fill(password);
    await target.getByRole('button',{name:'Sign in',exact:true}).click();
    await expect(target.getByRole('link',{name:'Start Interview',exact:true})).toBeVisible();
  }
  async function setup(role,goal,workspace=false,count=1){
    await page.goto(base+'/practice/new?mode=SQL_ONLY&goal='+goal);
    await page.getByRole('combobox',{name:'Target role'}).fill(role);
    await page.getByText('Customize Interview',{exact:true}).click();
    await page.getByLabel('Primary questions').selectOption(String(count));
    if(goal==='MOCK_INTERVIEW')await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
    if(workspace)await page.getByLabel('Interactive SQLite workspace').check();
    await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
    await page.getByRole('button',{name:'Start Interview',exact:true}).click({timeout:15000});
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    return new URL(page.url()).pathname.split('/').at(-1);
  }
  async function submit(text){
    await page.getByLabel('Your answer',{exact:true}).fill(text);
    await page.getByRole('button',{name:'Submit answer',exact:true}).click();
  }
  async function pdf(id,name,{button=true}={}){
    const view=await get(id,'/report/view');
    const before=await prisma.interview.findUniqueOrThrow({where:{id},select:{summary:true,workflowVersion:true,eventSequence:true}});
    const jobs=await prisma.interviewJob.count({where:{interviewId:id}});
    const url=base+'/api/interviews/'+id+'/report/pdf';
    const started=performance.now();
    let bytes;
    if(button){
      const download=page.waitForEvent('download',{timeout:25000});
      await page.getByRole('button',{name:view.presentation.partial?'Download partial PDF':'Download PDF',exact:true}).click();
      const file=await download;
      assert.match(file.suggestedFilename(),/^Aperture_[\w-]+\.pdf$/);
      await file.saveAs(path.join(artifacts,name+'.pdf'));
    }else{
      const response=await page.request.get(url);
      assert.equal(response.status(),200);
      bytes=await response.body();
      writeFileSync(path.join(artifacts,name+'.pdf'),bytes);
    }
    const repeated=await page.request.get(url);
    assert.equal(repeated.status(),200);
    assert.equal(repeated.headers()['content-type'],'application/pdf');
    assert.equal(repeated.headers()['cache-control'],'private, no-store');
    assert.equal(repeated.headers()['x-content-type-options'],'nosniff');
    assert.match(repeated.headers()['content-disposition'],/^attachment; filename="Aperture_[\w-]+\.pdf"$/);
    assert.equal((await repeated.body()).subarray(0,4).toString(),'%PDF');
    writeFileSync(path.join(artifacts,name+'-repeat.pdf'),await repeated.body());
    assert.deepEqual(await prisma.interview.findUniqueOrThrow({where:{id},select:{summary:true,workflowVersion:true,eventSequence:true}}),before);
    assert.equal(await prisma.interviewJob.count({where:{interviewId:id}}),jobs);
    cases.push({name,view,ms:Math.round(performance.now()-started),filename:repeated.headers()['content-disposition']});
  }

  try{
    await login(page,'practice@aperture.invalid');
    await expect(page.getByText('From your assessments',{exact:true})).toHaveCount(0);
    assert.equal(await page.locator('h1').evaluate(node=>getComputedStyle(node).fontWeight),'600');
    await page.getByRole('link',{name:'My Interviews',exact:true}).click();
    await expect(page.getByRole('heading',{name:'No saved interviews yet',exact:true})).toBeVisible();
    await shot('fresh-overview');
    await page.getByRole('link',{name:'Progress',exact:true}).click();
    await expect(page.getByRole('heading',{name:'No assessed answers yet',exact:true})).toBeVisible();
    const practice=await setup('Data Engineer','PRACTICE');
    await expect(page.getByText('SQL discussion — no query execution',{exact:true})).toBeVisible();
    const first=await get(practice);
    await page.getByRole('button',{name:'Clarify question',exact:true}).click();
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    await expect.poll(async()=>(await get(practice)).workflowPhase).toBe('AWAITING_ANSWER');
    const clarified=await get(practice);
    assert.equal(clarified.currentQuestionId,first.currentQuestionId);
    assert.equal(clarified.questions.length,1);
    assert.equal(clarified.questions[0].answerText,null);
    await submit('Clouds and bicycles.');
    await expect(page.getByRole('region',{name:'Practice feedback'})).toContainText('Insufficient relevant evidence',{timeout:15000});
    const frozen=await get(practice);
    const reviewStarted=performance.now();
    assert.equal(frozen.responseStartedAt,null);
    const time=await page.getByLabel('Response time remaining').textContent();
    await page.reload();
    await expect(page.getByRole('region',{name:'Practice feedback'})).toBeVisible();
    const secondTab=await context.newPage();
    await secondTab.goto(base+'/interview/'+practice);
    await expect(secondTab.getByLabel('Response time remaining')).toHaveText(time);
    assert.equal((await get(practice)).elapsedMs,frozen.elapsedMs);
    const reviewMs=Math.round(performance.now()-reviewStarted);
    await secondTab.close();
    await shot('practice-review');
    await page.getByRole('button',{name:'Retry this question',exact:true}).click();
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    assert.ok((await get(practice)).responseStartedAt);
    await submit('I use a LEFT JOIN from customers to orders and count the non-null order id. Customer 2 has no match, so the count is zero.');
    await expect(page.getByRole('region',{name:'Practice feedback'})).toContainText('boundary case',{timeout:15000});
    await page.getByRole('button',{name:'Continue interview',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});
    const savedPractice=await get(practice,'/report/view');
    assert.equal(savedPractice.presentation.clarifications,1);
    assert.equal(savedPractice.presentation.retries,1);
    assert.equal(savedPractice.presentation.followUps,0);
    assert.equal(savedPractice.summary.evaluated,2);
    assert.ok(savedPractice.presentation.rows.every(row=>row.questionTurnId));
    const scan=await new AxeBuilder({page}).analyze();
    assert.deepEqual(scan.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id),[]);
    for(const width of [1440,1024,390]){
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await shot('practice-report-'+width);
    }
    await pdf(practice,'practice-full');
    await require('./offline-setup.cjs').zoomSetup(chromium,base,password,artifacts,expect,'/interview/'+practice);
    await page.setViewportSize({width:1440,height:960});
    const mock=await setup('Backend Engineer','MOCK_INTERVIEW');
    await expect(page.getByRole('button',{name:'Request practice hint'})).toHaveCount(0);
    const marker='Aperture long answer ending Ω café. <img src=file:///sentinel-path>';
    const long='I compare conditional update and row locking. '.repeat(98)+marker;
    await submit(long);
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});
    assert.equal((await get(mock,'/report/view')).presentation.goal,'Mock Interview');
    await pdf(mock,'mock-long');
    const early=await setup('Backend Engineer','MOCK_INTERVIEW',false,2);
    const firstMockId=await page.locator('form[data-question-id]').getAttribute('data-question-id');
    await submit('I use a conditional update with a positive quantity predicate and simulate two concurrent transactions.');
    await expect.poll(async()=>(await get(early)).currentPrimaryIndex).toBe(2);
    await expect(page.locator('form[data-question-id]')).not.toHaveAttribute('data-question-id',firstMockId);
    await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Finish interview',exact:true}).click();
    await page.getByRole('button',{name:'Finish and view summary',exact:true}).click();
    await expect.poll(async()=>(await get(early)).status).toBe('COMPLETED');
    assert.equal((await get(early,'/report/view')).presentation.outcome,'Finished early');
    await expect(page.getByRole('heading',{name:'Finished early'})).toBeVisible();
    await pdf(early,'mock-early');
    assert.notEqual(cases.find(item=>item.name==='mock-early').filename,cases.find(item=>item.name==='mock-long').filename);
    const workspace=await setup('SQLite Evidence Engineer','MOCK_INTERVIEW',true);
    const query='SELECT c.id, COUNT(o.id) AS order_count FROM customers c LEFT JOIN orders o ON c.id=o.customer_id GROUP BY c.id';
    const longSql=query+' /* '+('synthetic-tabular-evidence-'.repeat(85))+' */';
    await page.getByLabel('SQL query',{exact:true}).fill(longSql);
    await page.getByRole('button',{name:'Run Query',exact:true}).click();
    await expect(page.getByRole('region',{name:'SQL results'})).toContainText('3/3 public cases matched',{timeout:15000});
    await page.getByLabel('Your answer',{exact:true}).fill('I use a LEFT JOIN and check that a customer with no orders produces zero.');
    await page.getByRole('button',{name:'Submit Solution',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});
    const sqlView=await get(workspace,'/report/view');
    assert.equal(sqlView.summary.detail.answers[0].sql.query,longSql);
    assert.equal(sqlView.summary.detail.answers[0].sql.attempts[0].result.authoritative,false);
    await pdf(workspace,'mock-sql-workspace');
    const partial=await setup('Data Engineer Partial','PRACTICE');
    await submit('I use a LEFT JOIN to retain every customer.');
    await expect(page.getByRole('region',{name:'Practice feedback'})).toBeVisible({timeout:15000});
    await page.getByRole('button',{name:'Cancel interview',exact:true}).click();
    await page.getByRole('button',{name:'Cancel practice',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Cancelled',exact:true})).toBeVisible({timeout:15000});
    await pdf(partial,'practice-partial');
    const empty=await setup('Data Engineer Cancelled','PRACTICE');
    await page.getByRole('button',{name:'Cancel interview',exact:true}).click();
    await page.getByRole('button',{name:'Cancel practice',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Cancelled',exact:true})).toBeVisible();
    assert.equal((await page.request.get(base+'/api/interviews/'+empty+'/report/pdf')).status(),409);
    await page.goto(base+'/my-interviews');
    await page.getByLabel('Show interviews').selectOption('cancelled');
    await expect(page.getByRole('link',{name:'View partial summary',exact:false})).toHaveCount(1);
    await expect(page.getByRole('link',{name:'View session details',exact:false})).toHaveCount(1);
    await shot('cancelled-history');
    const pending=await setup('Unassessed Practice Fixture','PRACTICE');
    await worker.stop();
    try{
      await submit('This accepted answer has no evaluation yet.');
      await expect(page.getByRole('region',{name:'Saved answer'})).toBeVisible();
      await page.getByRole('button',{name:'Cancel interview',exact:true}).click();
      await page.getByRole('button',{name:'Cancel practice',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Cancelled'})).toBeVisible();
      const pendingView=await get(pending,'/report/view');
      assert.equal(pendingView.summary.evaluated,0);
      assert.equal(pendingView.summary.answered,1);
      await pdf(pending,'practice-unassessed');
    }finally{worker.start();}
    await makeAccount('foreign@aperture.invalid','Foreign fixture');
    const foreign=await browser.newContext();
    const other=await foreign.newPage();
    await login(other,'foreign@aperture.invalid');
    for(const suffix of ['view','pdf'])assert.equal((await other.request.get(base+'/api/interviews/'+practice+'/report/'+suffix)).status(),404);
    assert.equal((await foreign.request.get(base+'/api/interviews/unknown/report/pdf')).status(),404);
    await foreign.close();
    const downloads=await Promise.all([1,2,3].map(()=>page.request.get(base+'/api/interviews/'+practice+'/report/pdf')));
    assert.deepEqual(downloads.map(response=>response.status()).sort(),[200,200,429]);
    const configuredModule=process.env.APERTURE_PDF_PLAYWRIGHT;
    try{
      process.env.APERTURE_PDF_PLAYWRIGHT=path.join(artifacts,'missing-renderer');
      assert.equal((await page.request.get(base+'/api/interviews/'+practice+'/report/pdf')).status(),503);
    }finally{
      if(configuredModule===undefined)delete process.env.APERTURE_PDF_PLAYWRIGHT;
      else process.env.APERTURE_PDF_PLAYWRIGHT=configuredModule;
    }
    assert.equal((await page.request.get(base+'/api/interviews/'+practice+'/report/pdf')).status(),200);
    const owner=await prisma.user.findUniqueOrThrow({where:{email:'practice@aperture.invalid'}});
    const removed=await prisma.interview.create({data:{userId:owner.id,jobTitle:'Disposable deletion fixture',resumeText:'Disposable synthetic context.'}});
    await prisma.interview.delete({where:{id:removed.id,userId:owner.id}});
    assert.equal((await page.request.get(base+'/api/interviews/'+removed.id+'/report/pdf')).status(),404);

    writeFileSync(path.join(artifacts,'offline-report-cases.json'),JSON.stringify(cases));
    const python=process.env.AI_SERVICE_PYTHON||path.resolve(__dirname,'../../ai-service/.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
    const audit=spawnSync(python,['-B',path.join(__dirname,'report-pdf-audit.py'),artifacts],{encoding:'utf8',timeout:30000});
    assert.equal(audit.status,0,audit.stderr);
    console.log(audit.stdout.trim());
    console.log('Offline Chromium report qualification passed. Review elapsed delta 0 ms over '+reviewMs+' ms. PDF paired download intervals (ms) '+JSON.stringify(cases.map(({name,ms})=>({name,ms}))));
  }finally{await browser.close();}
}
module.exports={qualifyReport};
