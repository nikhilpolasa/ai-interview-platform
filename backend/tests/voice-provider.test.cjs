const{test}=require('node:test');const assert=require('node:assert/strict');const{EventEmitter}=require('node:events');
require('ts-node/register/transpile-only');const{DeepgramProvider,configuredProvider}=require('../src/voice/provider');
class Socket extends EventEmitter {readyState=1;bufferedAmount=0;sent=[];send(v){this.sent.push(v);}close(){this.readyState=3;this.emit('close');}terminate(){this.close();}}
test('production adapter uses fixed opt-out streaming contracts without making a provider request',async()=>{
 const wires=[],sockets=[];const provider=new DeepgramProvider('synthetic-not-a-credential',async(url,key)=>{wires.push({url,key});const s=new Socket();sockets.push(s);return s;});
 const results=[],failures=[];const stt=await provider.listen(16000,v=>results.push(v),()=>failures.push(true));
 const url=new URL(wires[0].url);assert.equal(url.host,'api.deepgram.com');assert.equal(url.searchParams.get('mip_opt_out'),'true');assert.equal(url.searchParams.get('interim_results'),'true');assert.equal(url.searchParams.get('sample_rate'),'16000');
 stt.write(Buffer.alloc(640));stt.finish();assert.ok(sockets[0].sent.includes('{"type":"Finalize"}'));
 sockets[0].emit('message',Buffer.from(JSON.stringify({type:'Results',start:0,duration:1,is_final:false,speech_final:false,channel:{alternatives:[{transcript:'partial speech'}]}})),false);
 sockets[0].emit('message',Buffer.from(JSON.stringify({type:'Results',start:0,duration:1,is_final:true,speech_final:true,channel:{alternatives:[{transcript:'final speech'}]}})),false);
 assert.equal(results[0].final,false);assert.equal(results[1].end,true);assert.equal(results[1].text,'final speech');stt.close();assert.equal(failures.length,0);
 const audio=[],abort=new AbortController();const promise=provider.speak('Persisted interviewer text.',b=>audio.push(b),abort.signal);await new Promise(r=>setImmediate(r));const tts=sockets[1];assert.equal(new URL(wires[1].url).searchParams.get('sample_rate'),'24000');assert.equal(JSON.parse(tts.sent[0]).type,'Speak');assert.equal(JSON.parse(tts.sent[1]).type,'Flush');tts.emit('message',Buffer.alloc(640),true);tts.emit('message',Buffer.from('{"type":"Flushed","sequence_id":0}'),false);await promise;assert.equal(audio.length,1);
});
test('adapter cancels synthesis and rejects malformed/buffered upstream data without leaking payloads',async()=>{
 const sockets=[];const p=new DeepgramProvider('synthetic',async()=>{const s=new Socket();sockets.push(s);return s;});const abort=new AbortController();const done=p.speak('Saved question',()=>assert.fail('No stale audio'),abort.signal);await new Promise(r=>setImmediate(r));abort.abort();await done;assert.ok(sockets[0].sent.includes('{"type":"Clear"}'));
 let failures=0;const stt=await p.listen(16000,()=>assert.fail('Invalid transcript'),()=>failures++);sockets[1].emit('message',Buffer.from('{"type":"Results","channel":{}}'),false);assert.equal(failures,1);sockets[1].bufferedAmount=65000;stt.write(Buffer.alloc(640));assert.equal(failures,2);stt.close();
});
test('voice is disabled unless explicitly configured and fails closed without credentials',()=>{
 const before={enabled:process.env.VOICE_ENABLED,key:process.env.DEEPGRAM_API_KEY};try{delete process.env.VOICE_ENABLED;assert.equal(configuredProvider(),null);process.env.VOICE_ENABLED='true';delete process.env.DEEPGRAM_API_KEY;assert.throws(()=>configuredProvider(),/requires/);}finally{if(before.enabled===undefined)delete process.env.VOICE_ENABLED;else process.env.VOICE_ENABLED=before.enabled;if(before.key===undefined)delete process.env.DEEPGRAM_API_KEY;else process.env.DEEPGRAM_API_KEY=before.key;}
});
test('silent upstream synthesis times out and closes without an audio result',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const socket=new Socket();const provider=new DeepgramProvider('synthetic',async()=>socket);
 const output=provider.speak('Persisted question',()=>assert.fail('No fabricated speech'),new AbortController().signal);
 await new Promise(r=>setImmediate(r));const rejected=assert.rejects(output,/timeout/);t.mock.timers.tick(20001);await rejected;assert.equal(socket.readyState,3);
});
test('recognizer cancellation closes input and suppresses late upstream transcript events',async()=>{
 const socket=new Socket(),controller=new AbortController();let received=0;let passed;
 const p=new DeepgramProvider('synthetic',async(_url,_key,signal)=>{passed=signal;return socket;});const input=await p.listen(16000,()=>received++,()=>assert.fail('Cancelled input is not a provider fault'),controller.signal);
 controller.abort();input.write(Buffer.alloc(640));socket.emit('message',Buffer.from(JSON.stringify({type:'Results',start:0,duration:1,is_final:true,speech_final:true,channel:{alternatives:[{transcript:'late speech'}]}})),false);assert.equal(received,0);assert.equal(passed,controller.signal);assert.equal(socket.readyState,3);
});
test('empty, odd and excessive upstream audio fail closed instead of reporting synthesis success',async()=>{
 for(const kind of ['empty','odd','excessive']){
  const socket=new Socket();const p=new DeepgramProvider('synthetic',async()=>socket);const output=p.speak('Saved text',()=>{},new AbortController().signal);await new Promise(r=>setImmediate(r));const rejection=assert.rejects(output,/Invalid speech/);
  if(kind==='empty')socket.emit('message',Buffer.from('{"type":"Flushed"}'),false);
  else if(kind==='odd')socket.emit('message',Buffer.alloc(3),true);
  else for(let n=0;n<10;n++)socket.emit('message',Buffer.alloc(256000),true);
  await rejection;assert.equal(socket.readyState,3);
 }
});
test('production voice explicitly rejects unsupported multi-process topology',()=>{
 const names=['NODE_ENV','VOICE_ENABLED','DEEPGRAM_API_KEY','VOICE_TOPOLOGY','WEB_CONCURRENCY','NODE_APP_INSTANCE','APERTURE_VOICE_AUTHORIZATION'];const before=Object.fromEntries(names.map(n=>[n,process.env[n]]));
 try{process.env.NODE_ENV='production';process.env.VOICE_ENABLED='true';process.env.DEEPGRAM_API_KEY='synthetic';delete process.env.VOICE_TOPOLOGY;assert.throws(()=>configuredProvider(),/single-process/);process.env.VOICE_TOPOLOGY='single-process';process.env.WEB_CONCURRENCY='2';assert.throws(()=>configuredProvider(),/single-process/);process.env.WEB_CONCURRENCY='1';delete process.env.NODE_APP_INSTANCE;delete process.env.APERTURE_VOICE_AUTHORIZATION;assert.throws(()=>configuredProvider(),/authorization/);process.env.APERTURE_VOICE_AUTHORIZATION=JSON.stringify({id:'test-pilot',expiresAt:Date.now()+60000,owners:['fixture-owner'],maxStreams:2,maxInputSeconds:60,maxOutputCharacters:500,maxMicroUsd:25000,sttMicroUsdPerMinute:7700,ttsMicroUsdPer1000:30000});assert.ok(configuredProvider());}finally{for(const n of names){if(before[n]===undefined)delete process.env[n];else process.env[n]=before[n];}}
});
test('patched HTTP parser rejects compressed trailing garbage and bounded JSON without trusting forwarded IPs',async()=>{
 const http=require('node:http'),zlib=require('node:zlib');const{createApp}=require('../src/app');const{VoiceGateway}=require('../src/voice/gateway');const app=createApp(new VoiceGateway(null));assert.equal(app.get('trust proxy'),false);const server=http.createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const request=(body,headers={})=>new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/interviews',method:'POST',headers:{Origin:'http://localhost:3000','Content-Type':'application/json','X-Forwarded-For':'127.0.0.1',...headers}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end(body);});
 try{assert.equal(await request(Buffer.concat([zlib.gzipSync('{}'),Buffer.from('malformed trailing bytes')]),{'Content-Encoding':'gzip'}),400);assert.equal(await request(JSON.stringify({input:'x'.repeat(140000)})),413);assert.equal(await request('{}'),401);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
