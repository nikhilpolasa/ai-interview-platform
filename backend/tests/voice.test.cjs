const{test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const WebSocket=require('ws');
const{assertDatabase}=require('./db-safety.cjs');const{ControlledSpeechProvider}=require('./fixtures/voice.cjs');const fixture=require('./fixtures/workflow.json');
test('authenticated streaming voice protocol and durable answer integration',{timeout:90000},async t=>{
 const isolation=JSON.parse(process.env.INTERVIEW_TEST_ISOLATION||'null');assertDatabase(process.env.DATABASE_URL,isolation);assert.equal(fs.readFileSync(path.join(isolation.root,'owner'),'utf8'),isolation.token);require('ts-node/register/transpile-only');
 const{prisma}=require('../src/lib/prisma');const[id]=await prisma.$queryRawUnsafe("SELECT current_setting('interview_test.token') AS token,current_setting('data_directory') AS dir");assert.equal(id.token,isolation.token);assert.equal(path.resolve(id.dir),path.resolve(isolation.dataDir));
 const{createApp}=require('../src/app');const{VoiceGateway}=require('../src/voice/gateway');const{processInterviewBatch}=require('../src/interviews/worker');const{processMailBatch}=require('../src/mail/worker');const{MemoryDelivery}=require('../src/mail/delivery');
 const provider=new ControlledSpeechProvider(),gateway=new VoiceGateway(provider);const server=http.createServer(createApp(gateway));gateway.attach(server);
 const listen=async s=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));return`http://127.0.0.1:${s.address().port}`;};const base=await listen(server);
 const ai=http.createServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);const b=JSON.parse(Buffer.concat(chunks).toString());let output;
  if(req.url==='/resume/analyze')output=fixture.profile;else if(req.url==='/interview/plan')output={...fixture.blueprint,target_role:b.target_role,total_questions:1,sections:[{...fixture.blueprint.sections[0],question_count:1}]};else if(req.url==='/interview/question')output={...fixture.question,section_name:b.blueprint.sections[0].name,difficulty:b.blueprint.sections[0].difficulty};else if(req.url==='/interview/evaluate')output=fixture.evaluation;else if(req.url==='/interview/next-action')output={action:'advance',reason:'Quota reached',focus_area:null};else throw new Error('Unexpected AI route');res.setHeader('Content-Type','application/json');res.end(JSON.stringify(output));});
 process.env.AI_SERVICE_URL=await listen(ai);const original=globalThis.fetch;t.mock.method(globalThis,'fetch',(url,opts)=>{assert.ok([base,process.env.AI_SERVICE_URL].includes(new URL(url).origin));return original(url,opts);});
 const sockets=[];t.after(async()=>{for(const s of sockets)s.terminate();server.closeAllConnections();ai.closeAllConnections();await Promise.all([new Promise(r=>server.close(r)),new Promise(r=>ai.close(r))]);await prisma.$disconnect();});
 let owner;async function request(route,{client=owner,body={},headers={},method='POST'}={}){const r=await fetch(base+'/api'+route,{method,headers:{Origin:'http://localhost:3000','Content-Type':'application/json',...(client?{Cookie:client.cookie,'X-CSRF-Token':client.csrfToken}:{}),...headers},...(method==='GET'?{}:{body:JSON.stringify(body)})});return{status:r.status,body:await r.json(),headers:r.headers};}
 async function account(email){const r=await request('/auth/register',{client:null,body:{email,password:'Synthetic voice passphrase 123!'}});assert.equal(r.status,201);const c={...r.body,cookie:r.headers.get('set-cookie').split(';')[0]};const mail=new MemoryDelivery();await processMailBatch(mail,100);const token=new URLSearchParams(new URL(mail.messages.findLast(m=>m.to===email).text.match(/http[^\s]+/)[0]).hash.slice(1)).get('token');assert.equal((await request('/auth/email-verification/confirm',{client:c,body:{token}})).status,200);return c;}
 owner=await account('voice-owner@example.invalid');const foreign=await account('voice-foreign@example.invalid');
 async function state(i){return(await request('/interviews/'+i,{method:'GET'})).body;}
 async function command(i,type,payload={},key=crypto.randomUUID(),version){return request(`/interviews/${i}/commands`,{body:{type,payload},headers:{'Idempotency-Key':key,'If-Match':`"${version??(await state(i)).workflowVersion}"`}});}
 async function active(){const r=await request('/interviews',{body:{jobTitle:'Backend Engineer',resumeText:fixture.resumeText}});const i=r.body.interview.id;await command(i,'prepare',{experienceLevel:'junior',maxFollowups:0});await processInterviewBatch(10);await command(i,'start');await processInterviewBatch(10);return i;}
 const interview=await active(),qid=(await state(interview)).currentQuestionId;
 const consent={consent:true,policyVersion:'microphone-processing-v1'};const admit=(client=owner,body=consent)=>request(`/interviews/${interview}/voice-sessions`,{client,body});
 async function socket(ticket,client=owner,origin='http://localhost:3000'){
  const ws=new WebSocket(base.replace('http:','ws:')+'/api/voice',{headers:{Origin:origin,...(client?{Cookie:client.cookie}:{})}});sockets.push(ws);const messages=[],audio=[];ws.on('message',(d,b)=>{if(b)audio.push(Buffer.from(d));else messages.push(JSON.parse(d));});
  await new Promise((resolve,reject)=>{ws.once('open',resolve);ws.once('error',reject);});const send=v=>ws.send(JSON.stringify(v));if(ticket)send({type:'hello',ticket});
  return{ws,messages,audio,send,wait:async(type,after=0)=>{const limit=Date.now()+6000;while(Date.now()<limit){const value=messages.slice(after).find(m=>m.type===type);if(value)return value;await new Promise(r=>setTimeout(r,15));}throw new Error('Missing voice message '+type);}};
 }
 let first,utterance=crypto.randomUUID(),final;
 await t.test('consent admission requires verified auth, CSRF and owner; handshake rejects foreign/missing Origin and cookies',async()=>{
  assert.equal((await admit(null)).status,401);assert.equal((await admit(foreign)).status,404);assert.equal((await admit(owner,{consent:false,policyVersion:consent.policyVersion})).status,400);
  assert.equal((await request(`/interviews/${interview}/voice-sessions`,{body:consent,headers:{'X-CSRF-Token':'wrong'}})).status,403);
  await assert.rejects(socket(null,null));await assert.rejects(socket(null,owner,'https://attacker.invalid'));
  const ticket=(await admit()).body.ticket;const wrong=await socket(ticket,foreign);assert.equal((await wrong.wait('ended')).code,'INVALID_MESSAGE');
 });
 await t.test('streamed PCM yields partial captions, one durable final and no evaluation before submission',async()=>{
  first=await socket((await admit()).body.ticket);await first.wait('ready');first.send({type:'listen',questionId:qid,utteranceId:utterance,rate:16000});await first.wait('listening');first.ws.send(Buffer.alloc(640));
  await new Promise(r=>setTimeout(r,30));assert.equal(provider.last.frames,1);
  provider.last.receive({text:'I compare',final:false,end:false,segment:'0'});assert.equal((await first.wait('transcript.partial')).text,'I compare');
  first.send({type:'finish'});assert.equal((await first.wait('error')).code,'NO_FINAL_SPEECH');const after=first.messages.length;first.send({type:'listen',questionId:qid,utteranceId:utterance,rate:16000});await first.wait('listening',after);
  const result={text:'I compare alternatives and test trade-offs.',final:true,end:true,segment:'0'};provider.last.receive(result);provider.last.receive(result);
  await first.wait('transcript.partial');assert.equal(provider.last.closed,false);assert.equal(first.messages.some(m=>m.type==='transcript.final'),false);
  first.send({type:'finish'});final=await first.wait('transcript.final');
  assert.equal(await prisma.interviewEvent.count({where:{interviewId:interview,type:'voice.transcript.final'}}),1);assert.equal(await prisma.interviewJob.count({where:{interviewId:interview,kind:'EVALUATE'}}),0);
 });
 await t.test('new connection fences old input; replayed utterance restores exact finalized evidence across reconnect',async()=>{
  const next=await socket((await admit()).body.ticket);await next.wait('ready');assert.equal((await first.wait('ended')).code,'REPLACED');next.send({type:'listen',questionId:qid,utteranceId:utterance,rate:16000});const replay=await next.wait('transcript.final');assert.equal(replay.eventId,final.eventId);assert.equal(replay.text,final.text);first=next;
 });
 await t.test('only current persisted dialogue can be synthesized; interruption fences late PCM with monotonic epochs',async()=>{
  const qevent=await prisma.interviewEvent.findFirst({where:{interviewId:interview,type:'question.ready'}});first.send({type:'speak',eventId:qevent.id});const start=await first.wait('speech.start');const metric=await first.wait('speech.first');
  const holding=await state(interview);assert.ok(Date.parse(holding.responseStartedAt)>Date.now());
  first.send({type:'delivery',eventId:qevent.id,epoch:start.epoch-1,playedMs:30,outcome:'completed'});
  first.send({type:'delivery',eventId:qevent.id,epoch:start.epoch,playedMs:40000,outcome:'interrupted'});
  await first.wait('delivery.closed');
  const closed=await prisma.interviewEvent.findFirstOrThrow({where:{interviewId:interview,type:'voice.delivery.closed'}});
  assert.equal(closed.payload.outcome,'interrupted');assert.ok(closed.payload.estimatedPlayedMs<=300);
  assert.ok(Date.parse((await state(interview)).responseStartedAt)<=Date.now());
  first.send({type:'interrupt'});await new Promise(r=>setTimeout(r,90));const stopped=first.messages.filter(m=>m.type==='speech.stopped').at(-1);assert.ok(stopped.epoch>start.epoch);const audioCount=first.audio.length;await new Promise(r=>setTimeout(r,80));assert.equal(first.audio.length,audioCount);assert.ok(provider.spoken[0].includes(fixture.question.question));assert.ok(first.audio.every(b=>b.readUInt32LE(0)===start.epoch));console.log(JSON.stringify({measurement:'LOCAL_CONTROLLED_PROVIDER_NOT_PRODUCTION',serverFirstPcmMs:metric.latencyMs}));
  const bad=await socket((await admit()).body.ticket);await bad.wait('ready');bad.send({type:'speak',eventId:'foreign-event'});assert.equal((await bad.wait('ended')).code,'INVALID_MESSAGE');
 });
 await t.test('concurrent final submissions commit one answer/evaluation with validated transcript and correction lineage',async()=>{
  const bad=await command(interview,'answer',{questionId:qid,answer:final.text,transcriptEventId:'foreign-event'});assert.equal(bad.status,400);
  const version=(await state(interview)).workflowVersion,key=crypto.randomUUID(),payload={questionId:qid,answer:final.text+' I validate representative cases.',transcriptEventId:final.eventId};const pair=await Promise.all([command(interview,'answer',payload,key,version),command(interview,'answer',payload,key,version)]);assert.ok(pair.every(r=>r.status===202));
  await processInterviewBatch(20);const s=await state(interview);assert.equal(s.status,'COMPLETED');assert.equal(s.questions[0].answerText,payload.answer);assert.equal(await prisma.interviewJob.count({where:{interviewId:interview,kind:'EVALUATE'}}),1);
  const accepted=await prisma.interviewEvent.findFirst({where:{interviewId:interview,type:'answer.accepted'}});assert.equal(accepted.payload.transcriptEventId,final.eventId);assert.equal(accepted.payload.candidateCorrected,true);assert.equal((await request(`/interviews/${interview}/voice-drafts/${final.eventId}`,{method:'DELETE'})).status,409);
 });
 await t.test('oversized/odd PCM and invalid controls terminate media without mutating interview state',async()=>{
  const i=await active(),q=(await state(i)).currentQuestionId;const admission=await request(`/interviews/${i}/voice-sessions`,{body:consent});const live=await socket(admission.body.ticket);await live.wait('ready');live.send({type:'listen',questionId:q,utteranceId:crypto.randomUUID(),rate:16000});await live.wait('listening');live.ws.send(Buffer.alloc(3));assert.equal((await live.wait('ended')).code,'AUDIO_LIMIT');assert.equal((await state(i)).workflowPhase,'AWAITING_ANSWER');
  const retry=await socket((await request(`/interviews/${i}/voice-sessions`,{body:consent})).body.ticket);await retry.wait('ready');retry.send({type:'speak',eventId:'missing',userId:foreign.user.id});assert.equal((await retry.wait('ended')).code,'INVALID_MESSAGE');
 });
 await t.test('revoked sessions cannot admit or continue using a valid media connection',async()=>{
  const i=await active();const admission=await request(`/interviews/${i}/voice-sessions`,{body:consent});const live=await socket(admission.body.ticket);await live.wait('ready');await request('/auth/logout');live.send({type:'listen',questionId:(await prisma.interview.findUnique({where:{id:i}})).currentQuestionId,utteranceId:crypto.randomUUID(),rate:16000});assert.equal((await live.wait('ended')).code,'AUTH_EXPIRED');assert.equal((await admit()).status,401);
 });
 owner=await account('voice-hardening-owner@example.invalid');
 const hardened=await active(),hqid=(await state(hardened)).currentQuestionId;
 const hgrant=()=>request(`/interviews/${hardened}/voice-sessions`,{body:consent});
 let current,voiceDraft;
 await t.test('replacement fences late provider callbacks and deletion authorization cannot disconnect another owner',async()=>{
  const old=await socket((await hgrant()).body.ticket);await old.wait('ready');old.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});await old.wait('listening');const previous=provider.last;
  current=await socket((await hgrant()).body.ticket);await current.wait('ready');previous.receive({text:'Stale replaced audio must not persist.',final:true,end:true,segment:'0'});await new Promise(r=>setTimeout(r,50));assert.equal(await prisma.interviewEvent.count({where:{interviewId:hardened,type:'voice.transcript.final'}}),0);
  const denied=await request(`/interviews/${hardened}/voice-drafts/missing`,{method:'DELETE',client:foreign});assert.equal(denied.status,404);assert.equal(current.ws.readyState,WebSocket.OPEN);
  current.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});await current.wait('listening');provider.last.receive({text:'A private unsubmitted voice draft.',final:true,end:true,segment:'0'});current.send({type:'finish'});voiceDraft=await current.wait('transcript.final');
 });
 await t.test('draft redaction is owner scoped, idempotent and cannot be replayed or submitted as evidence',async()=>{
  assert.equal((await request(`/interviews/${hardened}/voice-drafts/${voiceDraft.eventId}`,{method:'DELETE',client:foreign})).status,404);assert.equal(current.ws.readyState,WebSocket.OPEN);
  assert.equal((await request(`/interviews/${hardened}/voice-drafts/${voiceDraft.eventId}`,{method:'DELETE'})).status,200);assert.equal((await request(`/interviews/${hardened}/voice-drafts/${voiceDraft.eventId}`,{method:'DELETE'})).status,200);
  const saved=await prisma.interviewEvent.findUnique({where:{id:voiceDraft.eventId}});assert.equal(saved.payload.redacted,true);assert.equal(saved.payload.text,undefined);
  assert.equal((await command(hardened,'answer',{questionId:hqid,answer:'Edited content',transcriptEventId:voiceDraft.eventId})).status,400);
  const replay=await socket((await hgrant()).body.ticket);await replay.wait('ready');replay.send({type:'listen',questionId:hqid,utteranceId:voiceDraft.utteranceId,rate:16000});assert.equal((await replay.wait('ended')).code,'INVALID_MESSAGE');
 });
 await t.test('provider failure and malformed transcript events close input without changing interview state',async()=>{
  provider.failNext=true;const failed=await socket((await hgrant()).body.ticket);await failed.wait('ready');failed.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});assert.equal((await failed.wait('ended')).code,'PROVIDER_UNAVAILABLE');
  const invalid=await socket((await hgrant()).body.ticket);await invalid.wait('ready');invalid.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});await invalid.wait('listening');const input=provider.last;input.receive({text:'x'.repeat(5001),final:true,end:true,segment:'0'});assert.equal((await invalid.wait('ended')).code,'INVALID_TRANSCRIPT');assert.equal(input.closed,true);assert.equal((await state(hardened)).workflowPhase,'AWAITING_ANSWER');
 });
 await t.test('cancelled recognizer attempts consume a bounded resource budget',async()=>{
  const limited=await socket((await hgrant()).body.ticket);await limited.wait('ready');
  for(let n=0;n<64;n++){const after=limited.messages.length;limited.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});await limited.wait('listening',after);limited.send({type:'mute'});}
  limited.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});assert.equal((await limited.wait('ended')).code,'UTTERANCE_LIMIT');assert.equal((await state(hardened)).workflowPhase,'AWAITING_ANSWER');
 });
 await t.test('control queue overflow aborts a pending provider handshake and drains without late writes',async()=>{
  const limited=await socket((await hgrant()).body.ticket);await limited.wait('ready');let aborted=false;
  const mock=t.mock.method(provider,'listen',async(_rate,_receive,_fail,signal)=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>{aborted=true;reject(new Error('Controlled cancellation'));},{once:true})));
  limited.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});await new Promise(r=>setTimeout(r,40));for(let n=0;n<25;n++)limited.send({type:'finish'});assert.equal((await limited.wait('ended')).code,'QUEUE_LIMIT');assert.equal(aborted,true);mock.mock.restore();assert.equal((await state(hardened)).workflowPhase,'AWAITING_ANSWER');
 });

 await t.test('mute fences a final transcript already waiting for the interview row lock',async()=>{
  const live=await socket((await hgrant()).body.ticket);await live.wait('ready');live.send({type:'listen',questionId:hqid,utteranceId:crypto.randomUUID(),rate:16000});await live.wait('listening');
  let unlock,locked;const lockReady=new Promise(r=>{locked=r;}),gate=new Promise(r=>{unlock=r;});const held=prisma.$transaction(async tx=>{await tx.$queryRawUnsafe('SELECT id FROM "Interview" WHERE id=$1 FOR UPDATE',hardened);locked();await gate;});await lockReady;
  const before=await prisma.interviewEvent.count({where:{interviewId:hardened,type:'voice.transcript.final'}});provider.last.receive({text:'Stale pending input must be fenced.',final:true,end:true,segment:'0'});live.send({type:'finish'});await new Promise(r=>setTimeout(r,80));live.send({type:'mute'});await live.wait('muted');unlock();await held;await live.wait('ended');assert.equal(await prisma.interviewEvent.count({where:{interviewId:hardened,type:'voice.transcript.final'}}),before);
  assert.equal((await hgrant()).status,429);
 });

 await t.test('durable cost cap blocks second-tab uncertain dispatch, expires and preserves candidate text',async()=>{
  owner=await account('voice-budget-owner@example.invalid');
  const id=await active(),questionId=(await state(id)).currentQuestionId;
  const budget={id:'test-durable-cap',expiresAt:Date.now()+60000,owners:[owner.user.id],maxStreams:1,maxInputSeconds:60,maxOutputCharacters:300,maxMicroUsd:7700,sttMicroUsdPerMinute:7700,ttsMicroUsdPer1000:30000};
  provider.budget=budget;
  const admission=()=>request(`/interviews/${id}/voice-sessions`,{body:consent});
  const live=await socket((await admission()).body.ticket);await live.wait('ready');
  const baseline=provider.listeners.length;
  const listen={type:'listen',questionId,utteranceId:crypto.randomUUID(),rate:16000};
  live.send(listen);await live.wait('listening');
  const second=await socket((await admission()).body.ticket);await second.wait('ready');await live.wait('ended');
  second.send(listen);assert.equal((await second.wait('error')).code,'TRANSCRIPT_UNCERTAIN');
  // A new instance of the operator policy receives the same durable authorization ID.
  provider.budget={...budget};
  second.send({...listen,utteranceId:crypto.randomUUID()});assert.equal((await second.wait('ended')).code,'BUDGET_EXHAUSTED');
  assert.equal(provider.listeners.length,baseline+1);
  const reservation=await prisma.interviewEvent.findFirstOrThrow({where:{interviewId:id,type:'voice.operation.reserved'}});
  assert.equal(reservation.payload.microUsd,7700);assert.equal(reservation.payload.inputSeconds,60);
  const projected=await request(`/interviews/${id}/events`,{method:'GET'});
  assert.deepEqual(projected.body.events.find(e=>e.id===reservation.id).payload,{});
  provider.budget={...budget,expiresAt:Date.now()-1};
  assert.equal((await admission()).status,503);
  assert.equal((await state(id)).capabilities.voice.available,false);
  assert.equal((await command(id,'answer',{questionId,answer:'I can continue with a typed explanation.'})).status,202);
 });

 await t.test('the one-minute recognition lease preserves ordered stable fragments without another dispatch',async()=>{
  owner=await account('voice-lease-owner@example.invalid');
  const id=await active(),questionId=(await state(id)).currentQuestionId;
  provider.budget={id:'test-long-draft',expiresAt:Date.now()+60000,owners:[owner.user.id],maxStreams:8,maxInputSeconds:240,maxOutputCharacters:2000,maxMicroUsd:100000,sttMicroUsdPerMinute:7700,ttsMicroUsdPer1000:30000};
  const realTimer=global.setTimeout;let expire;
  const simulated=t.mock.method(global,'setTimeout',(callback,ms,...args)=>{
    if(ms===59000){expire=()=>callback(...args);return realTimer(()=>{},59000);}
    return realTimer(callback,ms,...args);
  });
  try{
    const admission=await request(`/interviews/${id}/voice-sessions`,{body:consent});
    const live=await socket(admission.body.ticket);await live.wait('ready');
    const baseline=provider.listeners.length;
    live.send({type:'listen',questionId,utteranceId:crypto.randomUUID(),rate:16000});await live.wait('listening');
    provider.last.receive({text:'Then I compare the failure paths.',final:true,end:true,segment:'30'});
    provider.last.receive({text:'First I explain the invariant.',final:true,end:true,segment:'0'});
    provider.last.receive({text:'I would verify the result.',final:true,end:true,segment:'57'});
    const index=live.messages.length;
    const partial=await live.wait('transcript.partial',index);assert.match(partial.text,/compare the failure paths/);
    while(!live.messages.some(value=>value.stable?.includes('verify the result')))await new Promise(resolve=>realTimer(resolve,10));
    assert.equal(provider.last.closed,false);assert.equal(live.messages.some(value=>value.type==='transcript.final'),false);
    assert.equal(typeof expire,'function');expire();
    const final=await live.wait('transcript.final');assert.equal(final.text,'First I explain the invariant. Then I compare the failure paths. I would verify the result.');
    assert.equal((await live.wait('error')).code,'INPUT_LIMIT');assert.equal(provider.listeners.length,baseline+1);
    assert.equal(await prisma.interviewJob.count({where:{interviewId:id,kind:'EVALUATE'}}),0);
  }finally{simulated.mock.restore();}
 });

});
