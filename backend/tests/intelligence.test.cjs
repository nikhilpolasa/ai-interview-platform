const{test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const{assertDatabase}=require('./db-safety.cjs'),fixture=require('./fixtures/workflow.json'),dialogue=require('./fixtures/dialogue.cjs'),artifact=require('./fixtures/artifact.cjs');
test('adaptive v2 preserves durable assessment and coaching boundaries',{timeout:120000},async t=>{
 const isolation=JSON.parse(process.env.INTERVIEW_TEST_ISOLATION||'null');assertDatabase(process.env.DATABASE_URL,isolation);assert.equal(fs.readFileSync(path.join(isolation.root,'owner'),'utf8'),isolation.token);require('ts-node/register/transpile-only');
 const{prisma}=require('../src/lib/prisma');const[identity]=await prisma.$queryRawUnsafe("SELECT current_setting('interview_test.token') AS token,current_setting('data_directory') AS dir");assert.equal(identity.token,isolation.token);assert.equal(path.resolve(identity.dir),path.resolve(isolation.dataDir));
 const{createApp}=require('../src/app'),{processInterviewBatch}=require('../src/interviews/worker'),{processMailBatch}=require('../src/mail/worker'),{MemoryDelivery}=require('../src/mail/delivery');let malformed=false,serial=0;const captures=[];
 const ai=http.createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);const b=JSON.parse(Buffer.concat(chunks));captures.push({path:req.url,body:b});let out;
  if(malformed==='unavailable'){res.statusCode=503;res.end('{}');return;}
  if(req.url==='/resume/analyze')out=fixture.profile;
  else if(req.url==='/interview/dialogue-turn'){
   out=dialogue.turn(b);const contexts=['requests repeat after a network reply is lost','an identifier is absent during a restart','a consumer cannot accept an incompatible change','multiple workers compete over one task','a record arrives after an operation completes','a retry meets an expired lease','two sources disagree about a required constraint','an owner changes while work is queued','a storage boundary fails before acknowledgement','an edge case crosses the expected input boundary','a slower consumer applies backpressure','an assumption needs confirmation with another team'];
   out.question.question=(b.intent==='PRIMARY'?`For ${b.role}, how would you approach ${b.section.topics[0]} when `:`Which assumption about ${b.current_question.topic} in your explanation matters when `)+contexts[serial++%contexts.length]+'?';
   if(malformed==='two_questions')out.question.question='What is the requirement? What is the answer?';
   if(malformed==='duplicate')out.question.question=b.previous_questions.at(-1)??out.question.question;
   if(malformed==='focus'&&b.intent!=='PRIMARY')out.focus_quote='invented focus';
   if(malformed==='category')out.question.section_name='Outside selected category';
  }else if(req.url==='/interview/evaluate-conversation'||req.url==='/interview/evaluate-artifact'){
   out=req.url.endsWith('artifact')?artifact.evaluation(b):dialogue.evaluation(b);
   if(b.answer.includes('STRONG'))out.scores={technical_accuracy:4,completeness:3,reasoning:2,clarity:1};
   if(b.answer.includes('INCORRECT'))out.scores={technical_accuracy:1,completeness:1,reasoning:0,clarity:1};
   if(b.answer.includes('UNCLEAR')){out.scores={technical_accuracy:1,completeness:1,reasoning:0,clarity:0};out.assessment.uncertainty='HIGH';out.assessment.uncertainty_code='AMBIGUOUS_SCOPE';}
   out.total_score=Object.values(out.scores).reduce((a,b)=>a+b,0);
   if(malformed==='evaluation')out.total_score=99;
  }else{res.statusCode=500;out={};}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(out));});
 const listen=async s=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));return`http://127.0.0.1:${s.address().port}`;};process.env.AI_SERVICE_URL=await listen(ai);const server=http.createServer(createApp(new (require('../src/voice/gateway').VoiceGateway)(new (require('./fixtures/voice.cjs').ControlledSpeechProvider)())));const base=await listen(server);const original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,o)=>{assert.ok([base,process.env.AI_SERVICE_URL].includes(new URL(url).origin));return original(url,o);});
 t.after(async()=>{server.closeAllConnections();ai.closeAllConnections();await Promise.all([new Promise(r=>server.close(r)),new Promise(r=>ai.close(r))]);await prisma.$disconnect();const file=path.join(isolation.root,'captures.json');fs.writeFileSync(file,JSON.stringify([...(fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):[]),...captures]));});
 let owner;async function request(route,{body={},client=owner,headers={},method='POST'}={}){const r=await fetch(base+'/api'+route,{method,headers:{Origin:'http://localhost:3000','Content-Type':'application/json',...(client?{Cookie:client.cookie,'X-CSRF-Token':client.csrfToken}:{}),...headers},...(method==='GET'?{}:{body:JSON.stringify(body)})});return{status:r.status,body:await r.json(),headers:r.headers};}
 async function account(email){const r=await request('/auth/register',{client:null,body:{email,password:'Synthetic interactive passphrase 123!'}});assert.equal(r.status,201);const c={...r.body,cookie:r.headers.get('set-cookie').split(';')[0]},mail=new MemoryDelivery();await processMailBatch(mail,100);const token=new URLSearchParams(new URL(mail.messages.findLast(m=>m.to===email).text.match(/http[^\s]+/)[0]).hash.slice(1)).get('token');assert.equal((await request('/auth/email-verification/confirm',{client:c,body:{token}})).status,200);return c;}
 owner=await account('adaptive-owner@example.invalid');const foreign=await account('adaptive-foreign@example.invalid');

 const state=async id=>(await request('/interviews/'+id,{method:'GET'})).body;
 async function command(id,type,payload={},options={}){return request(`/interviews/${id}/commands`,{client:options.client??owner,body:{type,payload},headers:{'Idempotency-Key':options.key??crypto.randomUUID(),'If-Match':`"${options.version??(await state(id)).workflowVersion}"`}});}
 async function create(body={}){const r=await request('/preparation/interviews',{body:{jobTitle:'Data Platform Engineer',generalPractice:true,...body},headers:{'Idempotency-Key':crypto.randomUUID()}});assert.equal(r.status,201);return r.body.interview.id;}
 const prepare={experienceLevel:'junior',dialogueMode:'professional',intelligenceMode:'adaptive-v2',difficulty:'medium',durationMinutes:10,answerMode:'TEXT',primaryQuestions:1,maxFollowups:1};
 async function ready(mode,extra={}){const id=await create();const r=await command(id,'prepare',{...prepare,mode,...extra});assert.equal(r.status,202);await processInterviewBatch(10);assert.equal((await state(id)).status,'READY');await command(id,'start');await processInterviewBatch(10);return id;}
 async function answer(id,text='PARTIAL I identify a constraint and compare alternatives, but need more reasoning.'){
  const s=await state(id),q=s.questions.at(-1);let artifactEventId;
  if(['Coding','System Design'].includes(q.sectionName)){
   let w=(await request('/interviews/'+id+'/workspace',{method:'GET'})).body;
   if(!w.latest){const artifact=q.sectionName==='Coding'?{language:'python',code:'def solve(values, target):\n    return None'}:{nodes:[{id:'api',label:'API',type:'service',x:20,y:20}],edges:[],notes:'State workload and failure assumptions.'};assert.equal((await command(id,'save_artifact',{questionId:q.id,baseRevision:0,artifact})).status,200);w=(await request('/interviews/'+id+'/workspace',{method:'GET'})).body;}artifactEventId=w.latest.eventId;
  }
  const r=await command(id,'answer',{questionId:q.id,answer:text,...(artifactEventId?{artifactEventId}:{})});assert.equal(r.status,202);await processInterviewBatch(20);return q;
 }

 await t.test('plain SQL clarification does not commit an answer and keyboard noise remains unassessed',async()=>{
  const sql=await ready('SQL_ONLY',{topics:{SQL:['joins']}}),sqlQuestion=(await state(sql)).currentQuestionId;
  assert.equal((await command(sql,'answer',{questionId:sqlQuestion,answer:'Where are rows?'})).status,422);
  assert.equal(await prisma.interviewJob.count({where:{interviewId:sql,kind:'EVALUATE'}}),0);
  assert.equal((await command(sql,'clarify',{questionId:sqlQuestion,request:'Where are the example rows?'})).status,202);
  await processInterviewBatch(10);assert.equal((await state(sql)).currentQuestionId,sqlQuestion);
  const technical=await ready('TECHNICAL_ONLY');
  const before=captures.filter(c=>c.path==='/interview/evaluate-conversation').length;
  const question=await answer(technical,'qzx qzx qzx');
  const saved=await prisma.question.findUniqueOrThrow({where:{id:question.id}});
  assert.equal(saved.score,null);assert.equal(saved.evaluation,null);
  assert.equal(captures.filter(c=>c.path==='/interview/evaluate-conversation').length,before);
  assert.equal((await state(technical)).status,'COMPLETED');
  assert.equal(await prisma.interviewEvent.count({where:{interviewId:technical,type:'evaluation.abstained'}}),1);
 });
 for(const [mode,extra,expected]of [
  ['FULL_MOCK',{primaryQuestions:6},['TECHNICAL','PROJECT','BEHAVIORAL','CODING','SYSTEM_DESIGN','SQL']],['TECHNICAL_ONLY',{},['TECHNICAL']],['BEHAVIORAL_ONLY',{},['BEHAVIORAL']],['CODING_ONLY',{},['CODING']],['SQL_ONLY',{topics:{SQL:['joins']}},['SQL']],['CUSTOM',{categories:['SQL','BEHAVIORAL'],primaryQuestions:2},['SQL','BEHAVIORAL']]
 ])await t.test(mode+' retains category, evidence and bounded probes through resumed turns',async()=>{
  const id=await ready(mode,extra);let count=0,s;
  while((s=await state(id)).status==='IN_PROGRESS'&&count<30){
   assert.equal(s.workflowPhase,'AWAITING_ANSWER');const frozen=structuredClone(s.blueprint),currentId=s.currentQuestionId;await command(id,'pause');assert.equal((await state(id)).currentQuestionId,currentId);await command(id,'resume');assert.deepEqual((await state(id)).blueprint,frozen);assert.ok(expected.includes(s.blueprint.sections[s.questions.at(-1).sectionIndex].category));
   const q=await answer(id);s=await state(id);count++;
   if(mode==='FULL_MOCK'){
    if(s.status==='IN_PROGRESS'){assert.ok(s.questions.every(q=>q.evaluation===null&&q.score===null&&q.feedback===null));assert.equal((await request('/interviews/'+id+'/report',{method:'GET'})).status,409);}
    const db=await prisma.question.findUnique({where:{id:q.id}});assert.equal(db.score,7);assert.equal(db.evaluation.interpretation.advisory,true);
    assert.equal((await command(id,'hint',{questionId:s.currentQuestionId})).status,409);
   }else{
    assert.equal(s.workflowPhase,'REVIEW');assert.equal(s.questions.at(-1).evaluation.interpretation.classification,'PARTIAL');
    await command(id,'pause');const frozen=(await state(id)).blueprint;await command(id,'resume');assert.deepEqual((await state(id)).blueprint,frozen);
    const before=await state(id),key=crypto.randomUUID(),payload={questionId:before.currentQuestionId};const pair=await Promise.all([command(id,'continue',payload,{key,version:before.workflowVersion}),command(id,'continue',payload,{key,version:before.workflowVersion})]);assert.ok(pair.every(r=>r.status===202));await processInterviewBatch(20);
   }
  }
  assert.equal(s.status,'COMPLETED');assert.equal(count,(extra.primaryQuestions??1)*2);const report=(await request('/interviews/'+id+'/report',{method:'GET'})).body;assert.equal(report.policyVersion,'adaptive-text-v2');assert.ok(report.detail.answers.every(a=>a.interpretation.advisory));assert.ok(!captures.some(c=>c.path==='/interview/next-action'));
 });
 await t.test('hints and explicit retries are owner-scoped, idempotent, assisted and bounded without overwriting scores',async()=>{
  const id=await ready('SQL_ONLY',{topics:{SQL:['joins']}});let s=await state(id),payload={questionId:s.currentQuestionId},key=crypto.randomUUID();
  assert.equal((await command(id,'hint',payload,{client:foreign,version:s.workflowVersion})).status,404);
  const pair=await Promise.all([command(id,'hint',payload,{key,version:s.workflowVersion}),command(id,'hint',payload,{key,version:s.workflowVersion})]);assert.ok(pair.every(r=>r.status===200));assert.equal((await command(id,'hint',payload)).status,409);
  const q=await answer(id,'PARTIAL I use a small example to check assumptions.');s=await state(id);assert.equal(s.questions[0].evaluation.interpretation.assisted,true);
  assert.equal(s.responseStartedAt,null);
  const frozen=s.elapsedMs;
  await new Promise(resolve=>setTimeout(resolve,180));
  assert.equal((await state(id)).elapsedMs,frozen);
  await command(id,'pause');await command(id,'resume');
  assert.equal((await state(id)).responseStartedAt,null);
  assert.equal((await state(id)).elapsedMs,frozen);
  assert.equal((await command(id,'retry_answer',{questionId:q.id})).status,202);await processInterviewBatch(10);s=await state(id);assert.equal(s.questions.length,2);assert.equal(s.questions[0].content,s.questions[1].content);assert.equal(s.questions[1].rootPrimaryId,q.id);
  await answer(id,'STRONG I now justify each constraint and compare alternatives.');s=await state(id);assert.equal(s.questions[1].score,10);assert.equal(s.questions[0].score,7);assert.equal(s.questions[1].evaluation.interpretation.assisted,true);
  assert.equal((await command(id,'retry_answer',{questionId:s.currentQuestionId})).status,409);await command(id,'continue',{questionId:s.currentQuestionId});await processInterviewBatch(20);assert.equal((await state(id)).status,'COMPLETED');
  const report=(await request('/interviews/'+id+'/report',{method:'GET'})).body;assert.equal(report.assistedAnswers,2);assert.match(report.scoringMethod,/assisted/);
 });
 await t.test('unassisted high support changes the next primary difficulty and rotates only selected topics',async()=>{
  const id=await ready('SQL_ONLY',{primaryQuestions:3,topics:{SQL:['joins','aggregation']},coachingEnabled:false});await answer(id,'STRONG I explain the query invariants and justify alternatives.');let s=await state(id);assert.equal(s.currentPrimaryIndex,2);assert.equal(s.questions.at(-1).difficulty,'hard');assert.equal(s.questions.at(-1).topic,'aggregation');
  await command(id,'pause');await command(id,'resume');await answer(id,'INCORRECT My reasoning has an unsupported premise.');s=await state(id);assert.equal(s.questions.at(-1).kind,'CLARIFICATION');assert.equal(s.questions.at(-1).difficulty,'hard');assert.equal(s.questions.at(-1).topic,'aggregation');await command(id,'cancel');
 });
 await t.test('unclear evidence produces a scored follow-up and explicit skip remains unscored UNANSWERED',async()=>{
  const id=await ready('TECHNICAL_ONLY',{primaryQuestions:2,coachingEnabled:false});await answer(id,'UNCLEAR I cannot state the scope or reasoning clearly.');let s=await state(id);assert.equal(s.questions.at(-1).kind,'CLARIFICATION');assert.equal(s.questions[0].evaluation.interpretation.classification,'UNCLEAR');
  const q=s.currentQuestionId;await command(id,'skip',{questionId:q});await processInterviewBatch(20);const skipped=await prisma.question.findUnique({where:{id:q}});assert.equal(skipped.score,null);assert.equal(skipped.decision.interpretation,'UNANSWERED');await command(id,'cancel');
 });
 await t.test('malformed and near-duplicate generation fail closed; manual retry budgets cannot reset indefinitely',async()=>{
  const id=await create();await command(id,'prepare',{...prepare,mode:'SQL_ONLY'});await processInterviewBatch(10);malformed='two_questions';await command(id,'start');await processInterviewBatch(10);let s=await state(id);assert.equal(s.workflowPhase,'JOB_FAILED');assert.equal(s.questions.length,0);
  for(let n=0;n<2;n++){assert.equal((await command(id,'retry',{jobId:s.pendingJobId})).status,202);await processInterviewBatch(10);s=await state(id);}
  assert.equal((await command(id,'retry',{jobId:s.pendingJobId})).status,409);malformed=false;await command(id,'cancel');
  const duplicate=await ready('SQL_ONLY',{primaryQuestions:2,coachingEnabled:false});malformed='duplicate';await answer(duplicate,'STRONG I justify the selected query approach.');s=await state(duplicate);assert.equal(s.workflowPhase,'JOB_FAILED');assert.equal(s.questions.length,1);malformed=false;await command(duplicate,'cancel');
 });
 await t.test('resumed adaptive probes reject cross-category language and fabricated focus without losing scores',async()=>{
  for(const corruption of ['category','focus']){
   const id=await ready('SQL_ONLY',{topics:{SQL:['joins']},coachingEnabled:false});await command(id,'pause');await command(id,'resume');malformed=corruption;
   await answer(id);let s=await state(id);assert.equal(s.workflowPhase,'JOB_FAILED');assert.equal(s.questions.length,1);assert.equal(s.questions[0].score,7);assert.equal(s.questions[0].evaluation.interpretation.classification,'PARTIAL');
   malformed=false;assert.equal((await command(id,'retry',{jobId:s.pendingJobId})).status,202);await processInterviewBatch(10);s=await state(id);assert.equal(s.workflowPhase,'AWAITING_ANSWER');assert.equal(s.questions.length,2);assert.ok(s.questions.every(q=>q.sectionName==='SQL'&&q.topic==='joins'));assert.equal(s.questions[0].score,7);await command(id,'cancel');
  }
 });
 await t.test('SQL workspace revisions, untrusted attempts and immutable reports share durable ownership and receipts',async()=>{
  const id=await ready('SQL_ONLY',{sqlWorkspace:true,topics:{SQL:['joins']}});let s=await state(id),q=s.currentQuestionId;
  const path='/interviews/'+id+'/sql-workspace';assert.equal((await request(path,{method:'GET',client:foreign})).status,404);let w=(await request(path,{method:'GET'})).body;assert.equal(w.problem.provenance,'BROWSER_REPORTED_UNTRUSTED');assert.equal(w.problem.fixtures.length,3);
  const query='SELECT c.id, COUNT(o.id) AS order_count FROM customers c LEFT JOIN orders o ON o.customer_id=c.id GROUP BY c.id';const payload={questionId:q,baseRevision:0,query},key=crypto.randomUUID();assert.equal((await command(id,'save_sql',payload,{client:foreign,version:s.workflowVersion})).status,404);
  const pair=await Promise.all([command(id,'save_sql',payload,{key,version:s.workflowVersion}),command(id,'save_sql',payload,{key,version:s.workflowVersion})]);assert.ok(pair.every(r=>r.status===200));assert.equal((await command(id,'save_sql',payload)).status,409);w=(await request(path,{method:'GET'})).body;assert.equal(w.latest.revision,1);
  const revision=w.latest.eventId;assert.equal((await command(id,'sql_attempt',{questionId:q,sqlRevisionId:revision,result:{status:'SUCCESS',durationMs:3,matched:3,total:3,engine:'sql.js-1.15.2',authoritative:true}})).status,400);
  assert.equal((await command(id,'sql_attempt',{questionId:q,sqlRevisionId:revision,result:{status:'SUCCESS',durationMs:3,matched:3,total:3,engine:'sql.js-1.15.2'}})).status,200);
  w=(await request(path,{method:'GET'})).body;assert.equal(w.attempts[0].result.authoritative,false);
  assert.equal((await command(id,'answer',{questionId:q,answer:'I count order identifiers so unmatched rows contribute zero.',sqlRevisionId:revision})).status,202);await processInterviewBatch(10);s=await state(id);assert.equal(s.workflowPhase,'REVIEW');assert.match(s.questions[0].answerText,/browser execution untrusted, not server verified/);assert.equal(s.questions[0].score,7);
  await command(id,'finish');const report=(await request('/interviews/'+id+'/report',{method:'GET'})).body;assert.equal(report.detail.answers[0].sql.query,query);assert.equal(report.detail.answers[0].sql.attempts[0].result.authoritative,false);const frozen=JSON.stringify(report);assert.equal((await command(id,'save_sql',{questionId:q,baseRevision:1,query:'SELECT 1'})).status,409);assert.equal(JSON.stringify((await request('/interviews/'+id+'/report',{method:'GET'})).body),frozen);
 });
 await t.test('SQL workspace cannot bypass mode, count, revision association or input contracts',async()=>{
  for(const extra of [{mode:'TECHNICAL_ONLY',sqlWorkspace:true},{mode:'FULL_MOCK',primaryQuestions:6,sqlWorkspace:true},{mode:'CUSTOM',categories:['TECHNICAL'],sqlWorkspace:true},{mode:'SQL_ONLY',primaryQuestions:2,sqlWorkspace:true}]){const id=await create();assert.equal((await command(id,'prepare',{...prepare,...extra})).status,400);assert.equal((await state(id)).status,'PENDING');}
  const first=await ready('CUSTOM',{sqlWorkspace:true,categories:['SQL'],topics:{SQL:['aggregation']}}),second=await ready('SQL_ONLY',{sqlWorkspace:true});let a=await state(first),b=await state(second);await command(first,'save_sql',{questionId:a.currentQuestionId,baseRevision:0,query:'SELECT 1'});const revision=(await request('/interviews/'+first+'/sql-workspace',{method:'GET'})).body.latest.eventId;
  assert.equal((await command(second,'answer',{questionId:b.currentQuestionId,sqlRevisionId:revision,answer:'I reason about rows.'})).status,409);assert.equal((await command(second,'save_sql',{questionId:b.currentQuestionId,baseRevision:0,query:'x'.repeat(3001)})).status,400);assert.equal((await state(second)).questions[0].answerText,null);await command(first,'cancel');await command(second,'cancel');
 });
 await t.test('provider outage, malformed evaluation and explicit review completion at the budget limit retain durable evidence',async()=>{
  const id=await ready('SQL_ONLY');malformed='evaluation';await answer(id);let s=await state(id);assert.equal(s.workflowPhase,'JOB_FAILED');assert.ok(s.questions[0].answerText);assert.equal(s.questions[0].score,null);malformed=false;await command(id,'retry',{jobId:s.pendingJobId});await processInterviewBatch(10);assert.equal((await state(id)).workflowPhase,'REVIEW');
  await prisma.interview.update({where:{id},data:{activeElapsedMs:600000}});await processInterviewBatch(10);
  s=await state(id);assert.equal(s.workflowPhase,'REVIEW');assert.equal(s.responseStartedAt,null);
  assert.equal((await command(id,'continue',{questionId:s.currentQuestionId})).status,200);assert.equal((await state(id)).status,'COMPLETED');
  assert.equal((await request('/interviews/'+id+'/report',{method:'GET'})).body.reason,'TIME_LIMIT');
  const failed=await create();await command(failed,'prepare',{...prepare,mode:'SQL_ONLY'});await processInterviewBatch(10);malformed='unavailable';await command(failed,'start');
  for(let n=0;n<3;n++){const a=await state(failed);await prisma.interviewJob.update({where:{id:a.pendingJobId},data:{availableAt:new Date(0)}});await processInterviewBatch(1);}
  s=await state(failed);assert.equal(s.workflowPhase,'JOB_FAILED');assert.equal(s.operation.attempts,3);assert.equal(s.questions.length,0);malformed=false;await command(failed,'cancel');
 });
});
