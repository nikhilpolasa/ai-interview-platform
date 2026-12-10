'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes,randomUUID}=require('node:crypto');
const {createServer}=require('node:http');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {parse}=require('dotenv');
const {withIsolatedPilot}=require('../tests/run-integration.cjs');
const {assertDatabase}=require('../tests/db-safety.cjs');
const {waitUntil}=require('../tests/offline-dev.cjs');

const root=path.resolve(__dirname,'../..');
const aiRoot=path.join(root,'ai-service');
const python=path.join(aiRoot,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
const email='voice-pilot@aperture.invalid';
const approval='AUTHORIZE ONE APERTURE VOICE PILOT';
const model='gemini-3.5-flash-lite';
function runtimeEnvironment(){
  return Object.fromEntries(['SystemRoot','WINDIR','PATH','TEMP','TMP','LANG','USERPROFILE','LOCALAPPDATA','APPDATA']
    .filter(key=>process.env[key]).map(key=>[key,process.env[key]]));
}
const value=(directory,key)=>{
  const file=path.join(root,directory,'.env');
  return fs.existsSync(file)?parse(fs.readFileSync(file))[key]?.trim():undefined;
};

const listen=async server=>{
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return 'http://127.0.0.1:'+server.address().port;
};
async function stopServer(server){
  const closed=new Promise(resolve=>server.close(resolve));server.closeAllConnections();await closed;
}

function startPrivateService({live,gemini,token,expiresAt}){
  // Python sees only its own provider credential and the private token. In particular it has no DB URL.
  const env=runtimeEnvironment();
  Object.assign(env,{GEMINI_API_KEY:gemini,INTERVIEW_PROVIDER_TOKEN:token,INTERVIEW_PROVIDER_MODE:'provider',
    INTERVIEW_PROVIDER_MODEL:model,APERTURE_PILOT_DEADLINE:String(expiresAt/1000),PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1'});
  const child=spawn(python,['-m','app.local_voice_pilot',live?'authorized':'check'],{cwd:aiRoot,env,stdio:['pipe','pipe','ignore'],windowsHide:true});
  child.stdin.on('error',()=>{});
  let output='',origin='',dispatches=0;
  child.stdout.setEncoding('utf8').on('data',chunk=>{
    output+=chunk;if(output.length>4096)output='';
    for(let index;(index=output.indexOf('\n'))>=0;){
      const line=output.slice(0,index).trim();output=output.slice(index+1);
      if(/^PORT [1-9]\d{0,4}$/.test(line)&&Number(line.slice(5))<=65535)origin='http://127.0.0.1:'+line.slice(5);
      if(line==='DISPATCH')dispatches++;
    }
  });
  let closed=false;const done=new Promise(resolve=>child.once('close',()=>{closed=true;resolve();}));
  child.on('error',()=>{});
  return {origin:()=>origin,dispatches:()=>dispatches,closed:()=>closed,async stop(){
    child.stdin.end();const timeout=setTimeout(()=>{if(!closed)child.kill();},5000);await done;clearTimeout(timeout);
  }};
}

async function provision({env,isolation,password},{live,gemini,deepgram}){
  assertDatabase(env.DATABASE_URL,isolation,password);
  assert.equal(fs.readFileSync(path.join(isolation.root,'owner'),'utf8'),isolation.token);
  Object.assign(process.env,{DATABASE_URL:env.DATABASE_URL,NODE_ENV:'test',EMAIL_DELIVERY:'',INTERVIEW_TRACE:'0'});
  require('ts-node').register({project:path.join(root,'backend','tsconfig.json'),transpileOnly:true});
  const {prisma}=require('../src/lib/prisma');
  const server=createServer();const token=randomBytes(32).toString('hex'),bootstrap=randomBytes(32).toString('hex');
  let stop,worker,detach,browser,service,offline,timer,session,interviewId,candidate,voiceStarted;
  let stage='database identity';
  const expiresAt=Date.now()+20*60*1000;
  const stopped=new Promise(resolve=>{stop=resolve;});
  const nativeFetch=globalThis.fetch;
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    const [identity]=await prisma.$queryRaw`SELECT current_database() AS db, current_setting('interview_test.token') AS token, current_setting('data_directory') AS dir`;
    if(identity.db!=='interview_test'||identity.token!==isolation.token||path.resolve(identity.dir)!==path.resolve(isolation.dataDir))throw new Error('Pilot database identity mismatch');
    stage='private FastAPI readiness';service=startPrivateService({live,gemini,token,expiresAt});
    await waitUntil(async()=>{
      if(service.closed())throw new Error('Private FastAPI process exited during initialization');
      if(!service.origin())return false;
      const response=await fetch(service.origin()+'/health/interview-provider',{headers:{'X-Aperture-Interview-Token':token},redirect:'error',signal:AbortSignal.timeout(1000)}).catch(()=>null);
      await response?.body?.cancel();return response?.ok;
    },'private FastAPI readiness');
    stage='local application setup';const base=await listen(server);
    Object.assign(process.env,{APP_ORIGINS:base,PUBLIC_APP_ORIGIN:base});
    let aiOrigin=service.origin();
    if(!live){
      const {offlineAI}=require('../tests/fixtures/offline-ai.cjs');
      offline=offlineAI();offline.prependListener('request',(req,res)=>{
        if(req.url==='/health/interview-provider')req.url='/health';
      });
      aiOrigin=await listen(offline);
    }
    globalThis.fetch=(input,options)=>{
      if(![aiOrigin,base].includes(new URL(input).origin))throw new Error('Pilot backend external HTTP blocked');
      return nativeFetch(input,{...options,redirect:'error'});
    };
    const {hashPassword}=require('../src/auth/passwords');
    const candidatePassword=randomBytes(24).toString('base64url');
    candidate=await prisma.user.create({data:{email,normalizedEmail:email,name:'Synthetic Voice Candidate',
      passwordHash:await hashPassword(candidatePassword),emailVerifiedAt:new Date()}});
    const {configuredProvider}=require('../src/voice/provider');
    const policy={id:'pilot-'+randomUUID(),expiresAt,owners:[candidate.id],maxStreams:8,maxInputSeconds:240,
      maxOutputCharacters:2000,maxMicroUsd:100000,sttMicroUsdPerMinute:7700,ttsMicroUsdPer1000:30000};
    const speech=configuredProvider({VOICE_ENABLED:'true',VOICE_TOPOLOGY:'single-process',WEB_CONCURRENCY:'1',
      DEEPGRAM_API_KEY:deepgram,APERTURE_VOICE_AUTHORIZATION:JSON.stringify(policy)});
    assert.ok(speech?.budget);
    const {ControlledSpeechProvider}=require('../tests/fixtures/voice.cjs');
    const mock=new ControlledSpeechProvider();mock.budget=speech.budget;
    const {VoiceGateway}=require('../src/voice/gateway');
    const {createApp}=require('../src/app');
    const gateway=new VoiceGateway(live?speech:mock);
    const app=createApp(gateway);
    let createUsed=false;
    const commandPath=()=>`/api/interviews/${interviewId}/commands`;
    server.on('request',(req,res)=>{
      const url=new URL(req.url,base),route=url.pathname;
      const bootstrapCreate=route==='/api/preparation/interviews'&&!createUsed&&req.headers['x-aperture-pilot-setup']===bootstrap;
      const methods=['GET','HEAD'];
      const post=req.method==='POST'&&(bootstrapCreate||route==='/api/auth/login'||route==='/api/auth/logout'||(interviewId&&
        (route===commandPath()||route===`/api/interviews/${interviewId}/voice-sessions`)));
      if(Date.now()>=expiresAt||(!methods.includes(req.method)&&!post)){res.writeHead(403).end();return;}
      if(bootstrapCreate&&req.method==='POST')createUsed=true;
      app(req,res);
    });
    detach=gateway.attach(server);
    const {chromium}=require('../../frontend/node_modules/@playwright/test');
    browser=await chromium.launch({headless:!live,env:runtimeEnvironment()});
    const context=await browser.newContext();
    await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    await context.routeWebSocket('**/*',socket=>socket.url()===base.replace('http:','ws:')+'/api/voice'?socket.connectToServer():socket.close());
    const page=await context.newPage();
    stage='candidate login';const login=await context.request.post(base+'/api/auth/login',{headers:{Origin:base},data:{email,password:candidatePassword}});
    if(!login.ok())throw new Error('Synthetic account login failed');
    const me=await context.request.get(base+'/api/auth/me');
    assert.equal(me.status(),200);session=await me.json();assert.equal(session.user.id,candidate.id);
    const common={Origin:base,'X-CSRF-Token':session.csrfToken};
    stage='exact interview bootstrap';const created=await context.request.post(base+'/api/preparation/interviews',{headers:{...common,
      'Idempotency-Key':randomUUID(),'X-Aperture-Pilot-Setup':bootstrap},data:{jobTitle:'Backend Engineer',generalPractice:true}});
    assert.equal(created.status(),201);interviewId=(await created.json()).interview.id;
    assert.equal(await prisma.interview.count({where:{userId:session.user.id}}),1);
    stage='scoped worker configuration';const {localWorkerConfiguration,LocalInterviewWorker}=require('../src/interviews/local-worker');
    worker=new LocalInterviewWorker(localWorkerConfiguration({NODE_ENV:'test',DATABASE_URL:env.DATABASE_URL,
      AI_SERVICE_URL:aiOrigin,INTERVIEW_LOCAL_MODE:live?'provider':'offline',INTERVIEW_TEST_ISOLATION:env.INTERVIEW_TEST_ISOLATION,INTERVIEW_LOCAL_OWNER_ID:session.user.id,
      INTERVIEW_LOCAL_INTERVIEW_IDS:interviewId,INTERVIEW_PROVIDER_TOKEN:token,INTERVIEW_LOCAL_MAX_OPERATIONS:'6',
      INTERVIEW_LOCAL_MAX_REQUESTS:'6',INTERVIEW_LOCAL_ACCOUNT_MAX_REQUESTS:'6',INTERVIEW_LOCAL_GLOBAL_MAX_REQUESTS:'6',
      INTERVIEW_LOCAL_POLICY_EXPIRES_AT:new Date(expiresAt).toISOString()}));
    app.locals.interviewWorker=worker;
    stage='authenticated Prepare';const request=await context.request.post(base+commandPath(),{headers:{...common,'Idempotency-Key':randomUUID(),'If-Match':'"0"'},
      data:{type:'prepare',payload:{goal:'MOCK_INTERVIEW',mode:'TECHNICAL_ONLY',experienceLevel:'junior',durationMinutes:10,
        difficulty:'medium',primaryQuestions:1,maxFollowups:1,answerMode:'VOICE',dialogueMode:'professional',
        prepareFirstQuestion:true,intelligenceMode:'adaptive-v2'}}});
    assert.equal(request.status(),202);
    timer=setTimeout(stop,Math.max(0,expiresAt-Date.now()));
    browser.once('disconnected',stop);page.once('close',stop);
    const identityGuard=setInterval(async()=>{
      if(service.closed())stop();
      try{if(await prisma.interviewJob.count({where:{interviewId,ownerId:candidate.id,status:'FAILED'}}))stop();}catch{stop();}
    },1000);
    try{
      stage='Chromium workflow';worker.start();voiceStarted=true;
      await page.goto(base+'/interview/'+interviewId);
      if(live){console.log('Authorized isolated pilot browser opened. Close its tab to stop.');await stopped;}
      else{
        stage='Chromium READY';
        await page.getByRole('button',{name:'Start Interview',exact:true}).waitFor({timeout:15000});
        assert.equal((await context.request.post(base+'/api/preparation/interviews',{headers:common,data:{}})).status(),403);
        assert.equal((await context.request.post(base+'/api/auth/register',{headers:common,data:{}})).status(),403);
        const snapshot=await prisma.interview.findUniqueOrThrow({where:{id:interviewId}});
        assert.equal(snapshot.status,'READY');assert.equal(snapshot.responseStartedAt,null);
        stage='Chromium Start and answer';await page.getByRole('button',{name:'Start Interview',exact:true}).click();
        const current=()=>prisma.interview.findUniqueOrThrow({where:{id:interviewId},select:{status:true,currentQuestionId:true,workflowPhase:true}});
        await waitUntil(async()=>(await current()).workflowPhase==='AWAITING_ANSWER','first answer phase');
        const first=await current();
        await page.getByLabel('Your answer',{exact:true}).fill('I would use an idempotency key and verify the outcome of a lost response.');
        await page.getByRole('button',{name:'Submit answer',exact:true}).click();
        stage='adaptive follow-up or report';
        await waitUntil(async()=>{const s=await current();return s.status==='COMPLETED'||s.workflowPhase==='AWAITING_ANSWER'&&s.currentQuestionId!==first.currentQuestionId;},'follow-up or completion');
        if((await current()).status!=='COMPLETED'){
          await page.getByLabel('Your answer',{exact:true}).fill('I would test simultaneous retries, conflicting request bodies, and the response after a committed write.');
          await page.getByRole('button',{name:'Submit answer',exact:true}).click();
        }
        stage='saved Chromium report';
        await page.getByRole('heading',{name:'Interview feedback',exact:true}).waitFor({timeout:15000});
        await page.getByText('Simulated test assessments',{exact:true}).waitFor();
        assert.equal(service.dispatches(),0);
        assert.equal(await prisma.interview.count({where:{userId:candidate.id}}),1);
        assert.equal(mock.spoken.length,0);
        console.log('Pilot rehearsal passed. Isolated login, exact job scope, READY, browser Start, submitted answer and report. Outbound provider dispatches: 0.');
      }
    }finally{clearInterval(identityGuard);}
  }catch{
    console.error('Pilot failed at '+stage+'.');throw new Error('Pilot checks failed');
  }finally{
    clearTimeout(timer);process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);
    detach?.();await browser?.close().catch(()=>{});await service?.stop();await worker?.stop();
    await Promise.all([stopServer(server),...(offline?[stopServer(offline)]:[])]);
    if(live&&voiceStarted&&interviewId){
      const reservations=await prisma.interviewEvent.findMany({where:{interviewId,type:'voice.operation.reserved'},select:{createdAt:true,payload:true}});
      const delivery=await prisma.interviewEvent.findMany({where:{interviewId,type:{in:['voice.delivery.started','voice.delivery.closed']}},orderBy:{sequence:'asc'},select:{createdAt:true,type:true,payload:true}});
      const report={finishedAt:new Date().toISOString(),geminiDispatches:service.dispatches(),speechReservations:reservations.map(({createdAt,payload})=>({createdAt,kind:payload.kind,inputSeconds:payload.inputSeconds,characters:payload.characters,microUsd:payload.microUsd})),
        delivery:delivery.map(({createdAt,type,payload})=>({createdAt,type,epoch:payload.epoch,bytesSent:payload.bytesSent,outcome:payload.outcome,estimatedPlayedMs:payload.estimatedPlayedMs}))};
      const folder=path.join(root,'frontend','test-results','voice-pilot');fs.mkdirSync(folder,{recursive:true});
      fs.writeFileSync(path.join(folder,randomUUID()+'.json'),JSON.stringify(report,null,2),{flag:'wx'});
    }
    globalThis.fetch=nativeFetch;await prisma.$disconnect();
  }
}

async function main(args){
  if(args.length!==1||!['--check','--rehearse','--live'].includes(args[0]))throw new Error('Select --check, --rehearse or --live');
  const mode=args[0];
  if(mode==='--rehearse'){
    if(!fs.existsSync(python)||!fs.existsSync(path.join(root,'frontend/dist/index.html')))throw new Error('Pilot dependencies are unavailable');
    await withIsolatedPilot(context=>provision(context,{live:false,gemini:'synthetic-rehearsal',deepgram:'synthetic-rehearsal'}));return;
  }
  const gemini=process.env.GEMINI_API_KEY?.trim()||value('ai-service','GEMINI_API_KEY')||value('backend','GEMINI_API_KEY');
  const deepgram=process.env.APERTURE_PILOT_DEEPGRAM_INPUT?.trim()||process.env.DEEPGRAM_API_KEY?.trim()||value('backend','DEEPGRAM_API_KEY');
  delete process.env.APERTURE_PILOT_DEEPGRAM_INPUT;
  if(mode==='--check'){
    console.log(JSON.stringify({model,geminiPresent:!!gemini,deepgramPresent:!!deepgram,pythonPresent:fs.existsSync(python),
      frontendBuilt:fs.existsSync(path.join(root,'frontend/dist/index.html')),outboundProviderRequests:0}));return;
  }
  if(process.env.APERTURE_PILOT_APPROVAL!==approval||!gemini||!deepgram)throw new Error('Live launch requires private credentials and explicit pilot approval');
  delete process.env.APERTURE_PILOT_APPROVAL;
  if(!fs.existsSync(python)||!fs.existsSync(path.join(root,'frontend/dist/index.html')))throw new Error('Build the frontend and provision the existing Python environment first');
  const folder=path.join(root,'.local');fs.mkdirSync(folder,{recursive:true});
  const lock=path.join(folder,'voice-pilot.lock');
  const handle=fs.openSync(lock,'wx',0o600);
  try{
    fs.writeFileSync(handle,String(process.pid));
    await withIsolatedPilot(context=>provision(context,{live:true,gemini,deepgram}));
  }finally{fs.closeSync(handle);fs.unlinkSync(lock);}
}

if(require.main===module)main(process.argv.slice(2)).catch(()=>{console.error('Pilot stopped because a startup, isolation or workflow check failed. See the local readiness runbook.');process.exitCode=1;});
