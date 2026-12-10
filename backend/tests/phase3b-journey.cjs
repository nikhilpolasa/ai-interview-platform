'use strict';

async function openCustomize(page) {
  const details = page.locator('.setup-customize');
  if (await details.getAttribute('open') === null) await details.locator('summary').click();
}

const assert=require('node:assert/strict');
const crypto=require('node:crypto');

// Called by the existing authenticated browser harness and its real disposable DB.
// AI/mail are deterministic substitutes; browser code execution is real.
module.exports=async function codingJourney({page,browser,base,expect,prisma,register,conversational,accessible,captureLayout}){
  const other=await browser.newContext();
  const anonymous=await browser.newContext();
  try{
    const foreign=await other.newPage();
    await register(foreign,'phase3b-foreign@example.invalid');
    const foreignSession=await (await foreign.request.get(base+'/api/auth/me')).json();
    const read=async(id,suffix='')=>{
      const response=await page.request.get(`${base}/api/interviews/${id}${suffix}`);
      assert.equal(response.status(),200);return response.json();
    };
    for(const [mode,language] of [['CODING_ONLY','javascript'],['CUSTOM','typescript']]){
      await page.goto(base+'/practice/new');await openCustomize(page);
      await page.getByLabel('Target role').fill(`Phase 3B ${language} Engineer`);
      if(mode==='CUSTOM')await conversational(['CODING'],'1');
      else {await page.locator('input[name=mode][value='+(mode)+']').check();await page.getByLabel('Primary questions').selectOption('1');}
      await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
      const coaching=page.getByLabel('Practice hints, retries and immediate feedback',{exact:true});if(await coaching.count())await coaching.uncheck();
      await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();
      await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});
      await expect(page.getByLabel('Source code',{exact:true})).toBeVisible({timeout:15000});
      if(captureLayout)await captureLayout('coding-'+language);
      const id=new URL(page.url()).pathname.split('/').at(-1);
      const initial=await read(id);assert.equal(initial.blueprint.practice.mode,mode);
      assert.deepEqual(initial.blueprint.practice.categories,['CODING']);
      // Both sessions deliberately omit resume and JD personalization.
      const denied=await anonymous.request.get(`${base}/api/interviews/${id}/workspace`);
      assert.equal(denied.status(),401);
      for(const suffix of ['', '/workspace','/report'])assert.equal((await foreign.request.get(`${base}/api/interviews/${id}${suffix}`)).status(),404);
      const forged=await foreign.request.post(`${base}/api/interviews/${id}/commands`,{
        headers:{Origin:base,'X-CSRF-Token':foreignSession.csrfToken,'Idempotency-Key':crypto.randomUUID(),'If-Match':`"${initial.workflowVersion}"`},
        data:{type:'save_artifact',payload:{questionId:initial.currentQuestionId,baseRevision:0,artifact:{language:'javascript',code:'function solve(){return null;}'}}}
      });assert.equal(forged.status(),404);
      const source=language==='javascript'?'function solve(values,target){return null;}':'function solve(values: number[],target: number): number[] | null {const seen=new Map<number,number>();for(let i=0;i<values.length;i++){const j=seen.get(target-values[i]);if(j!==undefined)return [j,i];seen.set(values[i],i);}return null;}';
      await page.getByLabel('Programming language').selectOption(language);
      await page.getByLabel('Source code',{exact:true}).fill(source);
      await page.getByRole('button',{name:'Save revision',exact:true}).click();
      await expect(page.getByText('Saved revision 1.',{exact:false})).toBeVisible({timeout:15000});
      await expect(page.getByRole('button',{name:'Run Code',exact:true})).toBeEnabled();
      await page.getByRole('button',{name:'Run Code',exact:true}).click();
      const output=page.getByRole('region',{name:'Code execution output'});
      await expect(output).toContainText(`public-basic: ${language==='javascript'?'FAIL':'PASS'}`,{timeout:15000});
      await expect(output).toContainText('Saved as an untrusted browser observation',{timeout:15000});
      const saved=await read(id,'/workspace');const artifact=saved.latest;
      assert.equal(artifact.data.code,source);assert.equal(artifact.data.language,language);
      const attempts=saved.attempts.filter(a=>a.provenance==='BROWSER_REPORTED_UNTRUSTED');assert.equal(attempts.length,1);
      const attempt=attempts[0];assert.equal(attempt.authoritative,false);assert.equal(attempt.artifactEventId,artifact.eventId);assert.equal(attempt.artifactSourceHash,artifact.sourceHash);assert.equal(attempt.problemId,saved.problem.id);assert.equal(attempt.problemVersion,saved.problem.version);
      assert.equal(attempt.status,language==='javascript'?'FAILED':'PASSED');
      const before=await read(id);assert.equal(before.questions[0].score,null);assert.equal(before.questions[0].evaluation,null);assert.equal(before.workflowPhase,'AWAITING_ANSWER');
      await page.reload();await expect(page.getByLabel('Source code',{exact:true})).toHaveValue(source,{timeout:15000});await expect(output).toContainText(`public-basic: ${language==='javascript'?'FAIL':'PASS'}`);
      await page.getByRole('button',{name:'Pause interview',exact:true}).click();
      await expect.poll(async()=>(await read(id)).status).toBe('PAUSED');
      await page.reload();
      await page.getByRole('button',{name:'Resume interview',exact:true}).click();
      await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
      await expect(output).toContainText(`public-basic: ${language==='javascript'?'FAIL':'PASS'}`);
      await page.getByLabel('Your answer',{exact:true}).fill('I compare a map with a nested scan, avoid reusing an index, account for duplicates and discuss expected time and space complexity.');
      await page.getByRole('button',{name:'Submit solution',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:15000});
      await page.locator('.review-card>summary').first().click();
      await page.getByText('Browser code execution observations',{exact:true}).click();
      await expect(page.getByText('Candidate-controlled browser results; not server-verified and not used as scoring evidence.',{exact:true})).toBeVisible();
      const report=await read(id,'/report');const answer=report.detail.answers[0];
      assert.equal(report.meanScore10,null);assert.equal(answer.totalScore,7); // Deterministic reasoning fixture: independent of PASS/FAIL.
      assert.equal(answer.assessment.execution_status,'UNAVAILABLE');assert.equal(answer.artifact.eventId,artifact.eventId);assert.equal(answer.artifact.data.code,source);
      assert.equal(answer.codeExecution.length,1);assert.equal(answer.codeExecution[0].eventId,attempt.eventId);assert.equal(answer.codeExecution[0].result.authoritative,false);assert.equal(answer.codeExecution[0].result.provenance,'BROWSER_REPORTED_UNTRUSTED');assert.equal(answer.codeExecution[0].result.artifactSourceHash,artifact.sourceHash);
      const persisted=await prisma.interview.findUniqueOrThrow({where:{id}});assert.deepEqual(persisted.summary,report);
      const refreshed=await read(id,'/report');assert.deepEqual(refreshed,report);
      await accessible();
    }
    // A technical-only custom session must not offer a coding workspace or accept coding commands.
    await page.goto(base+'/practice/new');await openCustomize(page);await page.getByLabel('Target role').fill('Phase 3B mode restriction Engineer');await conversational(['TECHNICAL'],'1');await page.getByLabel('Adaptive follow-ups',{exact:true}).uncheck();
      const coaching=page.getByLabel('Practice hints, retries and immediate feedback',{exact:true});if(await coaching.count())await coaching.uncheck();await page.getByRole('button',{name:'Prepare Interview',exact:true}).click();await page.getByRole('button',{name:'Start Interview'}).click({timeout:15000});await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:15000});
    const id=new URL(page.url()).pathname.split('/').at(-1),state=await read(id),me=await (await page.request.get(base+'/api/auth/me')).json();
    assert.equal((await read(id,'/workspace')).kind,null);await expect(page.getByLabel('Source code',{exact:true})).toHaveCount(0);
    const crossMode=await page.request.post(`${base}/api/interviews/${id}/commands`,{headers:{Origin:base,'X-CSRF-Token':me.csrfToken,'Idempotency-Key':crypto.randomUUID(),'If-Match':`"${state.workflowVersion}"`},data:{type:'run_code',payload:{questionId:state.currentQuestionId,artifactEventId:'forged-artifact'}}});assert.equal(crossMode.status(),409);
    await page.getByRole('button',{name:'Cancel interview',exact:true}).click();await page.getByRole('button',{name:'Cancel practice',exact:true}).click();
  }finally{await other.close();await anonymous.close();}
};
