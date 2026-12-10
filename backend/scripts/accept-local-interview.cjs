'use strict';
// One explicitly authorized real-provider acceptance run. Uses the actual app,
// existing workers and private AI service; never installs a fake AI provider.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
async function main(){
 const args=process.argv.slice(2),resume=args.length===3&&args[0]==='--live-authorized'&&args[1]==='--resume';
 if(!resume&&args.join(' ')!=='--live-authorized')throw Error('LIVE_AUTHORIZATION_REQUIRED');
 // The operator stopped further paid operations after the original six-operation
 // allowance. An environment override must never expand that allowance.
 const operationLimit=6;if(process.env.LOCAL_ACCEPTANCE_AI_OPERATION_LIMIT&&process.env.LOCAL_ACCEPTANCE_AI_OPERATION_LIMIT!=='6')throw Error('OPERATOR_BUDGET_EXCEEDED');
 require('dotenv').config({quiet:true});if(process.env.NODE_ENV==='production')throw Error('DEVELOPMENT_ONLY');
 const target=new URL(process.env.AI_SERVICE_URL||'http://127.0.0.1:8000');if(!['localhost','127.0.0.1'].includes(target.hostname)||target.protocol!=='http:')throw Error('AI_MUST_BE_PRIVATE_LOOPBACK');
 const dir=resume?path.resolve(args[2]):fs.mkdtempSync(path.resolve(__dirname,'../../.local/acceptance-'));if(path.dirname(dir)!==path.resolve(__dirname,'../../.local')||!path.basename(dir).startsWith('acceptance-'))throw Error('PRIVATE_ACCEPTANCE_DIRECTORY_REQUIRED');const mail=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../.local/mail-capture/config.json'),'utf8'));
 const account=resume?JSON.parse(fs.readFileSync(path.join(dir,'account.json'),'utf8')):{email:'local-acceptance-'+crypto.randomBytes(6).toString('hex')+'@example.invalid',password:'Local!'+crypto.randomBytes(24).toString('base64url')};const{email,password}=account;
 if(!resume)fs.writeFileSync(path.join(dir,'account.json'),JSON.stringify(account,null,2),{mode:0o600,flag:'wx'});
 const report=resume?JSON.parse(fs.readFileSync(path.join(dir,'report.json'),'utf8')):{provider:'REAL_GEMINI_VIA_EXISTING_FASTAPI',externalEmail:false,mailMode:'LOCAL_CAPTURE_ONLY',stages:{},aiOperations:[],realProviderVerified:false,success:false};
 if(resume&&(report.success||report.aiOperations.length>=operationLimit))throw Error('RESUME_REQUIRES_UNFINISHED_INTERVIEW_AND_REMAINING_APPROVAL_BUDGET');delete report.failedStage;delete report.failureCode;delete report.awaitingBudgetApproval;report.approvedOperationLimit=operationLimit;
 const record=()=>fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2),{mode:0o600});let stage='startup',browser,prisma,workerTimer,working=Promise.resolve(),busy=false,stopped=false,failed=false,interviewId=report.interviewId;
 const upstreamControllers=new Set();
 const proxy=http.createServer(async(req,res)=>{
  if(req.method!=='POST'||!['/interview/dialogue-turn','/interview/evaluate-conversation','/interview/next-action'].includes(req.url)||report.aiOperations.length>=operationLimit||failed||stopped){res.writeHead(503).end('{}');return;}
  const operation={path:req.url,status:null};report.aiOperations.push(operation);record();
  try{const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>128000)throw Error('REQUEST_BOUND');chunks.push(c);}const controller=new AbortController();upstreamControllers.add(controller);const alarm=setTimeout(()=>controller.abort(),32000);
   try{const response=await fetch(new URL(req.url,target),{method:'POST',headers:{'Content-Type':'application/json'},body:Buffer.concat(chunks),signal:controller.signal});operation.status=response.status;const failure=response.headers.get('x-ai-failure-code');if(failure&&/^[A-Z_0-9]{1,80}$/.test(failure))operation.failureCode=failure;const body=Buffer.from(await response.arrayBuffer());if(body.length>2*1024*1024)throw Error('RESPONSE_BOUND');if(!response.ok)failed=true;res.writeHead(response.status,{'Content-Type':'application/json'}).end(body);}
   finally{clearTimeout(alarm);upstreamControllers.delete(controller);}
  }catch{failed=true;operation.status='NETWORK_FAILED';if(!res.headersSent)res.writeHead(503);res.end('{}');}record();
 });
 await new Promise(r=>proxy.listen(0,'127.0.0.1',r));process.env.AI_SERVICE_URL='http://127.0.0.1:'+proxy.address().port;
 require('ts-node/register/transpile-only');({prisma}=require('../src/lib/prisma'));const{processInterviewBatch}=require('../src/interviews/worker');
 const{chromium,expect}=require('../../frontend/node_modules/@playwright/test');
 const base='http://localhost:3000';const inbox=new URL(mail.EMAIL_HTTP_URL);if(inbox.hostname!=='127.0.0.1'||inbox.protocol!=='http:')throw Error('CAPTURE_MUST_BE_LOOPBACK');
 try{
  const migrations=await prisma.$queryRawUnsafe('SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL');if(migrations[0].count!==8)throw Error('SCHEMA_NOT_READY');
  browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1360,height:960}});page.setDefaultTimeout(20000);
  const snapshot=async()=>{const r=await page.request.get(`${base}/api/interviews/${interviewId}`);if(r.status()!==200)throw Error('SNAPSHOT_UNAVAILABLE');return r.json();};
  const mark=name=>{report.stages[name]=true;record();};
  if(!report.stages.accountVerified){stage='registration';await page.goto(base+'/register');await page.getByLabel('Your name').fill('Local Acceptance Candidate');await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Create account',exact:true}).click();await expect(page.getByRole('heading',{name:'Check your inbox.'})).toBeVisible();mark('accountCreated');
  stage='verification_mail';let message;
  await expect.poll(async()=>{const r=await fetch(inbox,{headers:{Authorization:'Bearer '+mail.EMAIL_HTTP_TOKEN},signal:AbortSignal.timeout(3000)});if(!r.ok)return false;const body=await r.json();message=body.messages.findLast(m=>m.to===email);return !!message;},{timeout:20000}).toBe(true);mark('verificationMailCaptured');
  const link=new URL(message.text.match(/http[^\s]+/)[0]);if(link.origin!==base||link.pathname!=='/verify-email')throw Error('BAD_VERIFICATION_LINK');
  stage='verification';await page.goto(link.href);await page.getByRole('button',{name:'Confirm email',exact:true}).click();await expect(page.locator('#confirm')).toBeHidden();mark('accountVerified');
  await page.getByRole('link',{name:'Back to interview practice'}).click();await page.getByRole('button',{name:'Sign out',exact:true}).click();}
  else await page.goto(base+'/login');
  stage='login';await page.getByLabel('Email address').fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('heading',{name:'Welcome back, Local.'})).toBeVisible();mark('signedIn');mark('dashboard');
  if(!interviewId){stage='setup';await page.goto(base+'/practice/new');await page.getByLabel('Target role').fill('Backend Engineer');await page.getByLabel('Interview mode').selectOption('TECHNICAL_ONLY');await page.getByLabel('Difficulty').selectOption('medium');await page.getByLabel('Primary questions').selectOption('1');await page.getByLabel('Follow-ups per question').selectOption('1');
  await page.getByLabel('Adaptive follow-ups',{exact:true}).check();await page.getByLabel('Enable Practice hints, answer retries and immediate feedback',{exact:true}).uncheck();
  const topics=page.getByRole('group',{name:'Technical',exact:true}).getByRole('checkbox');for(let i=0;i<await topics.count();i++){const label=await topics.nth(i).locator('..').innerText();await topics.nth(i).setChecked(label.trim()==='APIs');}
  await page.getByRole('button',{name:'Prepare interview',exact:true}).click();await page.waitForURL(/\/interview\//);interviewId=new URL(page.url()).pathname.split('/').at(-1);report.interviewId=interviewId;record();}else await page.goto(base+'/interview/'+interviewId);
  const pendingOther=await prisma.interviewJob.count({where:{interviewId:{not:interviewId},status:{in:['PENDING','RUNNING']}}});if(pendingOther)throw Error('OTHER_PENDING_JOBS_REQUIRE_OPERATOR_REVIEW');
  const tick=async()=>{if(busy||stopped||failed)return;busy=true;try{const state=await snapshot();if(state.workflowPhase==='JOB_FAILED'){failed=true;return;}await processInterviewBatch(1);const fresh=await snapshot();if(fresh.questions.some(q=>q.evaluation))report.stages.realEvaluationPersisted=true;if(report.aiOperations.length>=operationLimit){stopped=true;clearInterval(workerTimer);report.awaitingBudgetApproval=true;}record();}finally{busy=false;}};
  workerTimer=setInterval(()=>{working=tick().catch(()=>{failed=true;});},300);
  if((await snapshot()).status!=='IN_PROGRESS'){await expect(page.getByRole('button',{name:'Start Interview',exact:true})).toBeVisible({timeout:25000});mark('prepared');await page.getByRole('button',{name:'Start Interview',exact:true}).click();}
  if(!report.stages.answerSubmitted){stage='first_question';await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible({timeout:45000});mark('realQuestionReceived');
  stage='pause_resume';await page.getByRole('button',{name:'Pause interview',exact:true}).click();await expect(page.getByRole('button',{name:'Resume interview',exact:true})).toBeVisible();mark('paused');await page.reload();await page.getByRole('button',{name:'Resume interview',exact:true}).click();await expect(page.getByLabel('Your answer',{exact:true})).toBeVisible();mark('resumed');
  stage='answer';report.originalQuestionId=(await snapshot()).currentQuestionId;record();await page.getByLabel('Your answer',{exact:true}).fill('I would use a cache to make requests faster, but I am not sure how to handle stale data or concurrent updates. I have not yet reasoned through failure behavior.');await page.getByRole('button',{name:'Send answer',exact:true}).click();mark('answerSubmitted');}
  const original=report.originalQuestionId||(await snapshot()).questions.find(q=>q.kind==='PRIMARY').id;
  stage='adaptive_followup';await expect.poll(async()=>{const s=await snapshot();if(failed||s.workflowPhase==='JOB_FAILED')throw Error('REAL_AI_OPERATION_FAILED');if(report.awaitingBudgetApproval)throw Error('APPROVED_BUDGET_EXHAUSTED');return s.currentQuestionId!==original&&s.status==='IN_PROGRESS';},{timeout:65000}).toBe(true);
  let s=await snapshot();const child=s.questions.find(q=>q.id===s.currentQuestionId);if(!child||!['FOLLOW_UP','CLARIFICATION'].includes(child.kind))throw Error('NO_ADAPTIVE_CHILD');mark('adaptiveFollowupReceived');
  // The authorized minimal journey requires receiving a genuine adaptive child,
  // not another answer/evaluation. Finish explicitly and retain it as unscored.
  stage='finish';await page.getByRole('button',{name:'Finish interview',exact:true}).click();await page.getByRole('button',{name:'Finish and view summary',exact:true}).click();report.followupLeftUnanswered=true;
  stage='completion';await expect(page.getByRole('heading',{name:'Interview feedback'})).toBeVisible({timeout:65000});mark('completed');
  const r=await page.request.get(`${base}/api/interviews/${interviewId}/report`);if(r.status()!==200)throw Error('REPORT_UNAVAILABLE');const result=await r.json();if(result.evaluated!==1||result.detail.answers.some(a=>a.totalScore===null)||!result.detail.claims.length||result.unscored!==1)throw Error('REPORT_EVIDENCE_MISSING');const saved=await prisma.interview.findUniqueOrThrow({where:{id:interviewId}});if(JSON.stringify(saved.summary)!==JSON.stringify(result))throw Error('REPORT_NOT_PERSISTED');
  mark('savedFeedbackReport');await page.screenshot({path:path.join(dir,'report.png'),fullPage:true});report.realProviderVerified=report.aiOperations.some(o=>o.path==='/interview/evaluate-conversation'&&o.status===200);report.success=true;
 }catch(e){report.failedStage=stage;report.failureCode=/^[A-Z_]+$/.test(e.message||'')?e.message:'APPLICATION_ACCEPTANCE_FAILED';}
 finally{stopped=true;clearInterval(workerTimer);for(const c of upstreamControllers)c.abort();await working.catch(()=>{});await browser?.close();proxy.closeAllConnections();await new Promise(r=>proxy.close(r));await prisma?.$disconnect();record();}
 console.log('Private acceptance report: '+path.join(dir,'report.json'));console.log('Completed stages: '+Object.keys(report.stages).join(', '));console.log('Real AI application operations: '+report.aiOperations.map(o=>o.path+':'+o.status).join(', '));console.log('Real acceptance success: '+report.success);if(!report.success){console.log('Stopped at: '+report.failedStage+'; '+report.failureCode);process.exitCode=1;}
}
main().catch(()=>{console.error('Local acceptance refused startup or failed before its private report was established.');process.exitCode=1;});
