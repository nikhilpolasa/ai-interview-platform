'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {Supervisor,payloadContract}=require('../supervisor.cjs');
const {Docker}=require('../docker.cjs');
const config=()=>({policyVersion:'isolated-runner-v1',dedicatedHost:true,images:{javascript:{digest:'registry.invalid/node@sha256:'+'a'.repeat(64),version:'24.12.0'},python:{digest:'registry.invalid/python@sha256:'+'b'.repeat(64),version:'3.13.9'}}});
const input={language:'javascript',code:'function solve() { return 1; }',args:[]},worker='1'.repeat(32);
class Fake {
 constructor(plan={}){this.plan=plan;this.rows=new Map();this.removed=[];this.started=0;this.finishers=new Map();}
 async preflight(){if(this.plan.preflightFailure)throw new Error('synthetic provider payload');}
 async create(spec){const id=String(this.rows.size+1).padStart(64,'a');this.rows.set(id,{Config:structuredClone(spec),HostConfig:structuredClone(spec.HostConfig),Mounts:[],State:{Running:false,ExitCode:0,OOMKilled:false}});if(this.plan.lostCreate)throw new Error('lost acknowledgement');return id;}
 async inspect(id){const row=structuredClone(this.rows.get(id));if(this.plan.unsafe)row.HostConfig.NetworkMode='host';return row;}
 async stats(){return{memory_stats:{usage:1024},cpu_stats:{cpu_usage:{total_usage:1000000}}};}
 start(id,payload,emit){
  this.started++;const row=this.rows.get(id);row.State.Running=true;row.State.StartedAt=new Date().toISOString();
  let resolve,reject;const done=new Promise((r,j)=>{resolve=r;reject=j;});
  const finish=()=>{if(row.State.Running)row.State={Running:false,ExitCode:this.plan.exitCode??0,OOMKilled:!!this.plan.oom,StartedAt:row.State.StartedAt,FinishedAt:new Date().toISOString()};resolve();};this.finishers.set(id,finish);
  if(!this.plan.hold)setImmediate(()=>{if(this.plan.output)emit(Buffer.from(this.plan.output));finish();});
  return{done,close:()=>{if(row.State.Running)reject(new Error('closed'));}};
 }
 async kill(id){const row=this.rows.get(id);row.State={Running:false,ExitCode:137,OOMKilled:false,StartedAt:row.State.StartedAt,FinishedAt:new Date().toISOString()};this.finishers.get(id)?.();}
 async remove(id){if(this.plan.cleanupFailure)throw new Error('cleanup failed');this.removed.push(id);this.rows.delete(id);}
 async absent(id){return !this.rows.has(id);}
 async owned(){return[...this.rows].map(([Id,r])=>({Id,Labels:r.Config.Labels}));}
}
test('payload validation does not allow candidate-selected images, paths, options or unbounded input',()=>{
 assert.deepEqual(payloadContract(input),input);
 for(const body of [{...input,image:'host'},{...input,language:'shell'},{...input,code:'x'.repeat(3501)},{...input,args:['x'.repeat(32769)]},{...input,args:Array(5).fill(1)}])assert.throws(()=>payloadContract(body));
 if(process.platform!=='linux')assert.throws(()=>new Docker(),/Separate Linux/);
});
test('proposed execution verifies effective settings before starting and removes the owned container',async()=>{
 const adapter=new Fake({output:'{"protocol":1,"value":1}'}),s=new Supervisor(config(),adapter,worker),r=await s.run(input);
 assert.equal(r.status,'EXITED');assert.equal(r.cleanupVerified,true);assert.equal(r.exitCode,0);assert.equal(adapter.rows.size,0);assert.ok(r.supervisorElapsedMs>=0);assert.equal(r.sampledMemoryBytes,null);
 const unsafe=new Fake({unsafe:true}),r2=await new Supervisor(config(),unsafe,worker).run(input);assert.equal(r2.status,'INFRASTRUCTURE_FAILED');assert.equal(unsafe.started,0);assert.equal(r2.output,null);assert.equal(r2.cleanupVerified,true);
});
test('preflight errors never start a container or expose provider details',async()=>{
 const adapter=new Fake({preflightFailure:true}),r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'INFRASTRUCTURE_FAILED');assert.equal(adapter.started,0);assert.ok(!JSON.stringify(r).includes('synthetic provider payload'));assert.equal(r.cleanupVerified,true);
});

test('a stalled controller cannot accept a late successful result and fences subsequent work',async()=>{
 let clock=0;const adapter=new Fake(),inspect=adapter.inspect.bind(adapter);
 adapter.inspect=async id=>{const row=await inspect(id);if(!row.State.Running&&adapter.started)clock=149000;return row;};
 const s=new Supervisor(config(),adapter,worker,{now:()=>clock}),r=await s.run(input);
 assert.equal(r.status,'INFRASTRUCTURE_FAILED');assert.equal(r.failureCode,'EXECUTION_OVERRUN');assert.equal(r.output,null);assert.equal(r.cleanupVerified,true);await assert.rejects(s.run(input),/unavailable/);
});

test('slow cleanup is reported separately even when absence is eventually confirmed',async()=>{
 let clock=0;const adapter=new Fake(),remove=adapter.remove.bind(adapter);
 adapter.remove=async id=>{clock+=20000;await remove(id);};
 const s=new Supervisor(config(),adapter,worker,{now:()=>clock}),r=await s.run(input);
 assert.equal(r.status,'CLEANUP_FAILED');assert.equal(r.cleanupVerified,true);assert.equal(r.cleanupElapsedMs,20000);assert.equal(r.output,null);await assert.rejects(s.run(input),/unavailable/);
});

test('failed recovery poisons a previously healthy supervisor until verified reconciliation',async()=>{
 const adapter=new Fake(),s=new Supervisor(config(),adapter,worker);
 adapter.owned=async()=>{throw new Error('daemon unavailable');};await assert.rejects(s.recover());await assert.rejects(s.run(input),/unavailable/);
 adapter.owned=async()=>[];await s.recover();assert.equal((await s.run(input)).status,'EXITED');
});

test('missing timeout lifetime evidence fails closed even after a kill acknowledgement',async()=>{
 const adapter=new Fake({hold:true}),kill=adapter.kill.bind(adapter);
 adapter.kill=async id=>{await kill(id);delete adapter.rows.get(id).State.StartedAt;};
 const s=new Supervisor(config(),adapter,worker),r=await s.run(input);
 assert.equal(r.status,'INFRASTRUCTURE_FAILED');assert.equal(r.failureStage,'TIMING_VALIDATION');assert.equal(r.cleanupVerified,true);await assert.rejects(s.run(input),/unavailable/);
});

test('late Docker start acknowledgement never delivers input past the absolute execution deadline',async t=>{
 const http=require('node:http'),{EventEmitter}=require('node:events');let writes=0;
 t.mock.method(http,'request',()=>{const req=new EventEmitter(),socket=new EventEmitter();req.setTimeout=()=>{};req.destroy=()=>{};socket.destroy=()=>socket.emit('close');socket.end=()=>writes++;req.end=()=>queueMicrotask(()=>req.emit('upgrade',{statusCode:101},socket,Buffer.alloc(0)));return req;});
 const docker=Object.create(Docker.prototype);docker.request=async()=>({status:204});
 const h=docker.start('a'.repeat(64),{protocol:1,code:'inert',args:[]},()=>{},{deadlineAt:0});
 await assert.rejects(h.done,/attach failed/);assert.equal(writes,0);
});

test('Docker response arriving after a controller stall cannot beat the overdue request timer',async t=>{
 const http=require('node:http'),{EventEmitter}=require('node:events'),{performance}=require('node:perf_hooks');let now=0;
 t.mock.method(performance,'now',()=>now);
 t.mock.method(http,'request',(_options,onResponse)=>{
  const req=new EventEmitter();req.setTimeout=()=>{};req.destroy=()=>{};
  req.end=()=>queueMicrotask(()=>{const res=new EventEmitter();res.statusCode=204;onResponse(res);now=6000;res.emit('end');req.emit('close');});return req;
 });
 await assert.rejects(Object.create(Docker.prototype).request('POST','/inert'),{code:'DOCKER_DEADLINE'});
});

test('effective memory, PID, CPU, capability and mount limits cannot be weakened before start',async()=>{
 for(const mutate of [r=>r.HostConfig.Memory=0,r=>r.HostConfig.MemorySwap=-1,r=>r.HostConfig.PidsLimit=0,r=>r.HostConfig.NanoCpus=0,r=>r.HostConfig.Privileged=true,r=>r.HostConfig.CapAdd=['SYS_ADMIN'],r=>r.HostConfig.Binds=['/:/host'],r=>r.Config.User='0']){
  const adapter=new Fake(),inspect=adapter.inspect.bind(adapter);adapter.inspect=async id=>{const r=await inspect(id);mutate(r);return r;};
  const r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'INFRASTRUCTURE_FAILED');assert.equal(adapter.started,0);assert.equal(r.cleanupVerified,true);
 }
});
test('lost create acknowledgements reconcile only the owned attempt before reporting cleanup',async()=>{
 const adapter=new Fake({lostCreate:true}),r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'INFRASTRUCTURE_FAILED');assert.equal(r.cleanupVerified,true);assert.equal(adapter.rows.size,0);assert.equal(adapter.started,0);
});
test('an ambiguous create with no visible owned container poisons admission until reconciliation',async()=>{
 const adapter=new Fake({lostCreate:true});adapter.owned=async()=>[];
 const s=new Supervisor(config(),adapter,worker),r=await s.run(input);assert.equal(r.status,'CLEANUP_FAILED');assert.equal(r.cleanupVerified,false);await assert.rejects(s.run(input),/unavailable/);
});
test('bounded output and OOM metadata remain distinct from runtime exit',async()=>{
 const adapter=new Fake({output:'x'.repeat(70000)}),r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'OUTPUT_LIMIT');assert.ok(Buffer.byteLength(r.output)<=65536);assert.equal(r.cleanupVerified,true);
 const oom=await new Supervisor(config(),new Fake({oom:true,exitCode:137}),worker).run(input);assert.equal(oom.status,'MEMORY_LIMIT');assert.equal(oom.oomKilled,true);
 const killed=await new Supervisor(config(),new Fake({exitCode:137}),worker).run(input);assert.equal(killed.status,'RUNTIME_ERROR');assert.equal(killed.oomKilled,false);
});
test('wall timeout kills and cleans up instead of accepting late output',async()=>{
 const adapter=new Fake({hold:true}),r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'TIME_LIMIT');assert.equal(r.cleanupVerified,true);assert.equal(adapter.rows.size,0);
});
test('stop API failures retain a safe failure code and never count cleanup as successful limit enforcement',async()=>{
 const adapter=new Fake({output:'x'.repeat(70000)});adapter.kill=async()=>{const e=new Error('private daemon payload');e.code='DOCKER_HTTP_500';throw e;};
 const r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'INFRASTRUCTURE_FAILED');assert.equal(r.failureStage,'STOP_REQUEST');assert.equal(r.failureCode,'DOCKER_HTTP_500');assert.equal(r.stopReason,'OUTPUT_LIMIT');assert.equal(r.cleanupVerified,true);assert.ok(!JSON.stringify(r).includes('private daemon payload'));
});
test('deadline/output cutoff fences the attach channel before awaiting Docker kill',async()=>{
 const adapter=new Fake({output:'x'.repeat(70000)}),start=adapter.start.bind(adapter);let closed=false;
 adapter.start=(...args)=>{const handle=start(...args),close=handle.close;handle.close=()=>{closed=true;close();};return handle;};
 adapter.kill=async id=>{assert.equal(closed,true,'Must detach before remote stop can wait on stream cleanup');for(const row of adapter.rows.values())row.State={Running:false,ExitCode:137,OOMKilled:false,StartedAt:row.State.StartedAt,FinishedAt:new Date().toISOString()};};
 const r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'OUTPUT_LIMIT');assert.equal(r.cleanupVerified,true);
});
test('cancellation, admission capacity and failed cleanup fence later work',async()=>{
 const adapter=new Fake({hold:true}),s=new Supervisor(config(),adapter,worker),a=new AbortController(),b=new AbortController();
 const one=s.run(input,{signal:a.signal}),two=s.run(input,{signal:b.signal});await assert.rejects(s.run(input),/capacity/);
 await new Promise(r=>setImmediate(r));a.abort();b.abort();const results=await Promise.all([one,two]);assert.ok(results.every(r=>r.status==='CANCELLED'&&r.cleanupVerified));assert.equal(adapter.rows.size,0);
 const dirty=new Supervisor(config(),new Fake({cleanupFailure:true}),worker),r=await dirty.run(input);assert.equal(r.status,'CLEANUP_FAILED');assert.equal(r.cleanupVerified,false);await assert.rejects(dirty.run(input),/unavailable/);
 const failing=new Fake({output:'x'.repeat(70000),cleanupFailure:true});failing.kill=async()=>{const e=new Error('private');e.code='DOCKER_HTTP_500';throw e;};
 const retained=await new Supervisor(config(),failing,worker).run(input);assert.equal(retained.status,'CLEANUP_FAILED');assert.equal(retained.failureStage,'STOP_REQUEST');assert.equal(retained.failureCode,'DOCKER_HTTP_500');assert.equal(retained.stopReason,'OUTPUT_LIMIT');
});
test('restart recovery rejects foreign ownership and only removes same-worker leftovers',async()=>{
 const adapter=new Fake(),s=new Supervisor(config(),adapter,worker);await s.run(input);assert.deepEqual(await s.recover(),{removed:0});
 adapter.owned=async()=>[{Id:'a'.repeat(64),Labels:{'org.interview.supervisor':'foreign','org.interview.policy':'isolated-runner-v1'}}];await assert.rejects(s.recover(),/ownership/);
});
test('Docker attach protocol handles fragmented bounded frames without executing payload bytes',async t=>{
 const http=require('node:http'),{EventEmitter}=require('node:events'),chunks=[];let sent;
 const header=Buffer.alloc(8);header[0]=1;header.writeUInt32BE(3,4);const frame=Buffer.concat([header,Buffer.from('yes')]);
 t.mock.method(http,'request',()=>{
  const req=new EventEmitter(),socket=new EventEmitter();req.setTimeout=()=>{};req.destroy=()=>{};
  socket.destroy=()=>socket.emit('close');socket.end=payload=>{sent=JSON.parse(payload);socket.emit('data',frame.subarray(3,9));socket.emit('data',frame.subarray(9));socket.emit('end');};
  req.end=()=>queueMicrotask(()=>req.emit('upgrade',{statusCode:101},socket,frame.subarray(0,3)));return req;
 });
 const docker=Object.create(Docker.prototype);docker.request=async()=>({status:204});const handle=docker.start('a'.repeat(64),{protocol:1,code:'unexecuted synthetic bytes',args:[]},b=>chunks.push(b));await handle.done;await handle.started;
 assert.equal(Buffer.concat(chunks).toString(),'yes');assert.equal(sent.code,'unexecuted synthetic bytes');
});
test('Docker attach rejects malformed frame headers rather than accepting fake result metadata',async t=>{
 const http=require('node:http'),{EventEmitter}=require('node:events');
 t.mock.method(http,'request',()=>{const req=new EventEmitter(),socket=new EventEmitter();req.setTimeout=()=>{};req.destroy=()=>{};socket.destroy=()=>socket.emit('close');req.end=()=>queueMicrotask(()=>req.emit('upgrade',{statusCode:101},socket,Buffer.from([7,0,0,0,0,0,0,1])));return req;});
 const docker=Object.create(Docker.prototype);docker.request=async()=>assert.fail('Container started after malformed attach');const handle=docker.start('a'.repeat(64),{protocol:1,code:'inert',args:[]},()=>assert.fail('Malformed output delivered'));await assert.rejects(handle.done,/attach failed/);
});
test('closing an in-flight start synchronously fences late acknowledgements from writing candidate input',async t=>{
 const http=require('node:http'),{EventEmitter}=require('node:events');let acknowledge,writes=0;
 t.mock.method(http,'request',()=>{const req=new EventEmitter(),socket=new EventEmitter();req.setTimeout=()=>{};req.destroy=()=>{};socket.destroy=()=>socket.emit('close');socket.end=()=>writes++;req.end=()=>queueMicrotask(()=>req.emit('upgrade',{statusCode:101},socket,Buffer.alloc(0)));return req;});
 const docker=Object.create(Docker.prototype);docker.request=()=>new Promise(r=>acknowledge=r);
 const handle=docker.start('a'.repeat(64),{protocol:1,code:'inert',args:[]},()=>{});const failed=assert.rejects(handle.done,/attach failed/);
 await new Promise(r=>setImmediate(r));handle.close();acknowledge({status:204});await failed;await new Promise(r=>setImmediate(r));assert.equal(writes,0);
});
test('native HTTP attach EOF, watchdog, kill acknowledgement and final inspection retain TIME_LIMIT',async t=>{
 const http=require('node:http');
 const adapter=new Fake({hold:true});let attached,received=false,killed=false;
 const server=http.createServer((req,res)=>{
  if(req.url.endsWith('/start')){for(const row of adapter.rows.values()){row.State.Running=true;row.State.StartedAt=new Date().toISOString();}res.writeHead(204);res.end();return;}
  if(req.url.endsWith('/kill?signal=KILL')){killed=true;for(const row of adapter.rows.values())row.State={Running:false,ExitCode:137,OOMKilled:false,StartedAt:row.State.StartedAt,FinishedAt:new Date().toISOString()};res.writeHead(204);res.end();attached.end();return;}
  res.writeHead(404);res.end();
 });
 server.on('upgrade',(_req,socket)=>{
  attached=socket;socket.allowHalfOpen=true;socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n');
  const input=[];socket.on('error',()=>{});socket.on('data',b=>input.push(b));socket.on('end',()=>{const payload=JSON.parse(Buffer.concat(input));assert.equal(payload.protocol,1);received=true;/* Candidate bytes remain inert. */});
 });
 // Loopback TCP has half-close semantics on Windows too; Windows named pipes do not model Unix EOF.
 await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
 const original=http.request;t.mock.method(http,'request',(options,...args)=>{const rewritten={...options,host:'127.0.0.1',port:server.address().port};delete rewritten.socketPath;return original(rewritten,...args);});
 adapter.request=Docker.prototype.request;adapter.start=Docker.prototype.start;adapter.kill=Docker.prototype.kill;
 try{const r=await new Supervisor(config(),adapter,worker).run(input);assert.equal(r.status,'TIME_LIMIT',JSON.stringify(r));assert.equal(received,true);assert.equal(killed,true);assert.equal(r.cleanupVerified,true);assert.ok(r.timings.watchdogFiredMs>=2950);assert.ok(r.timings.stopAcknowledgedMs>=r.timings.stopRequestedMs);}
 finally{attached?.destroy();server.closeAllConnections();await new Promise(r=>server.close(r));}
});
