'use strict';
// Explicit operator qualification on a separate VM, not an application worker or public endpoint.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {Supervisor}=require('./supervisor.cjs');
const {Docker}=require('./docker.cjs');
const {containerSpecification,policyVersion,limits}=require('./policy.cjs');
function timeoutEvidence(result){
 assert.equal(result.status,'TIME_LIMIT');assert.equal(result.cleanupVerified,true);
 const t=result.timings;
 // Separate actual container lifetime from control overhead; neither a late watchdog nor a 46s stop is qualified.
 assert.ok(t&&Number.isFinite(t.watchdogFiredMs)&&t.watchdogFiredMs>=limits.wallMs-50&&t.watchdogFiredMs<=limits.wallMs+250);
 assert.ok(Number.isFinite(t.startAcknowledgedMs)&&t.startAcknowledgedMs>=0&&t.startAcknowledgedMs<t.watchdogFiredMs);
 assert.ok(Number.isFinite(t.stopRequestedMs)&&Number.isFinite(t.stopAcknowledgedMs)&&t.stopAcknowledgedMs>=t.stopRequestedMs&&t.stopAcknowledgedMs-t.stopRequestedMs<=5000);
 assert.ok(t.stopRequestedMs>=t.watchdogFiredMs&&t.stopRequestedMs-t.watchdogFiredMs<=250);
 assert.ok(Number.isFinite(result.containerElapsedMs)&&result.containerElapsedMs>=0&&result.containerElapsedMs<=limits.wallMs+250);
 assert.ok(Number.isFinite(result.supervisorElapsedMs)&&result.supervisorElapsedMs<=limits.wallMs+5000+2000+250);
 return{supervisorElapsedMs:result.supervisorElapsedMs,containerElapsedMs:result.containerElapsedMs,timings:t,cleanupVerified:true};
}
function value(result){
 if(result.status!=='EXITED'||result.exitCode!==0||!result.cleanupVerified)throw new Error('Execution unavailable');
 const v=JSON.parse(result.output);assert.deepEqual(Object.keys(v).sort(),['protocol','value']);assert.equal(v.protocol,1);return v.value;
}
async function main({focus=null}={}){
 const report={schemaVersion:1,scope:'LOCAL_VIRTUALBOX_DEVELOPMENT_ONLY',policyVersion,applicationExecutionEnabled:false,tests:[],allPassed:false};
 if(focus!==null)report.focus=focus;
 let supervisor;
 try{
  if(process.platform!=='linux'||process.argv.length!==3)throw new Error('Dedicated Linux configuration required');
  if(focus!==null&&!['javascript:wall-timeout','python:wall-timeout'].includes(focus))throw new Error('Invalid qualification focus');
  const stat=fs.statSync(process.argv[2]);if(!stat.isFile()||stat.size>4096)throw new Error('Configuration rejected');
  const {runner,workerId}=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  assert.equal(runner.developmentOnly,true);
  const docker=new Docker();supervisor=new Supervisor(runner,docker,workerId);
  await docker.preflight(runner);await supervisor.recover();
  async function check(name,work){
   if(focus!==null&&name!==focus)return;
   try{const details=await work();report.tests.push({name,passed:true,...details});}
   catch{report.tests.push({name,passed:false});throw new Error('Qualification failed');}
  }
  for(const language of ['javascript','python']){
   const execute=async(code,args=[])=>{const r=await supervisor.run({language,code,args});report.lastExecution={language,status:r.status,failureStage:r.failureStage??null,failureCode:r.failureCode??null,stopReason:r.stopReason??null,supervisorElapsedMs:r.supervisorElapsedMs,containerElapsedMs:r.containerElapsedMs??null,timings:r.timings??null,exitCode:r.exitCode,oomKilled:r.oomKilled,cleanupVerified:r.cleanupVerified,cleanupElapsedMs:r.cleanupElapsedMs};return r;};
   await check(language+':runtime-and-correct-output',async()=>{
    const code=language==='javascript'?'function solve() { return process.versions.node; }':'def solve():\n import sys\n return ".".join(map(str,sys.version_info[:3]))';
    const r=await execute(code);assert.equal(value(r),runner.images[language].version);
    const solution=language==='javascript'?'function solve(a,b) { return a+b; }':'def solve(a,b):\n return a+b';
    const sum=await execute(solution,[2,7]);assert.equal(value(sum),9);return{runtimeVersion:runner.images[language].version,supervisorElapsedMs:sum.supervisorElapsedMs,cleanupVerified:true};
   });
   await check(language+':syntax-error',async()=>{const r=await execute(language==='javascript'?'function solve( {':'def solve(:');assert.equal(r.status,'RUNTIME_ERROR');assert.equal(r.cleanupVerified,true);return{cleanupVerified:true};});
   await check(language+':identity-filesystem-socket',async()=>{
    const code=language==='javascript'?`function solve(){const fs=require('fs');let readOnly=false;try{fs.writeFileSync('/must-not-write','x')}catch{readOnly=true}fs.writeFileSync('/work/canary','x');return [process.getuid(),readOnly,!fs.existsSync('/var/run/docker.sock'),!fs.existsSync('/root/.ssh')];}`:
     `def solve():\n import os\n ro=False\n try:\n  open('/must-not-write','w').write('x')\n except OSError:\n  ro=True\n open('/work/canary','w').write('x')\n return [os.getuid(),ro,not os.path.exists('/var/run/docker.sock'),not os.path.exists('/root/.ssh')]`;
    assert.deepEqual(value(await execute(code)),[65532,true,true,true]);return{nonRoot:true,readOnlyRoot:true,noManagementSocket:true,cleanupVerified:true};
   });
   await check(language+':fresh-workspace',async()=>{
    const code=language==='javascript'?"function solve(){return !require('fs').existsSync('/work/canary')}":"def solve():\n import os\n return not os.path.exists('/work/canary')";
    assert.equal(value(await execute(code)),true);return{cleanupVerified:true};
   });
   await check(language+':network-denial',async()=>{
    const code=language==='javascript'?"async function solve(){return await new Promise(r=>{const s=require('net').connect({host:'1.1.1.1',port:80});s.setTimeout(300,()=>{s.destroy();r(true)});s.once('error',()=>r(true));s.once('connect',()=>{s.destroy();r(false)})})}":
     "def solve():\n import socket\n s=socket.socket();s.settimeout(0.3)\n try:\n  s.connect(('1.1.1.1',80));return False\n except OSError:\n  return True\n finally:\n  s.close()";
    assert.equal(value(await execute(code)),true);return{externalTcpDenied:true,cleanupVerified:true};
   });
   await check(language+':wall-timeout',async()=>{
    const r=await execute(language==='javascript'?'function solve(){while(true){}}':'def solve():\n while True: pass');return timeoutEvidence(r);
   });
   await check(language+':output-bound',async()=>{
    const r=await execute(language==='javascript'?"function solve(){while(true)process.stdout.write('x'.repeat(8192))}":"def solve():\n import os\n while True: os.write(1,b'x'*8192)");assert.equal(r.status,'OUTPUT_LIMIT');assert.ok(r.outputBytes<=65536);assert.equal(r.cleanupVerified,true);return{outputBytes:r.outputBytes,cleanupVerified:true};
   });
   await check(language+':memory-exhaustion',async()=>{
    const r=await execute(language==='javascript'?"function solve(){const a=[];while(true)a.push(Buffer.alloc(1024*1024,1))}":"def solve():\n a=[]\n while True:a.append(bytearray(1024*1024))");assert.equal(r.status,'MEMORY_LIMIT');assert.equal(r.oomKilled,true);assert.equal(r.cleanupVerified,true);return{oomKilled:true,exitCode:r.exitCode,sampledMemoryBytes:r.sampledMemoryBytes,cleanupVerified:true};
   });
   await check(language+':process-bound',async()=>{
    const code=language==='javascript'?`async function solve(){const cp=require('child_process');let children=[],denied=0,other=0;await Promise.all(Array.from({length:48},()=>new Promise(r=>{let c=cp.spawn('/bin/sleep',['20'],{stdio:'ignore'});c.once('spawn',()=>{children.push(c);r()});c.once('error',e=>{if(e.code==='EAGAIN')denied++;else other++;r()})})));const n=children.length;await Promise.all(children.map(c=>new Promise(r=>{c.once('close',r);c.kill('SIGKILL')})));return[n,denied,other]}`:
     `def solve():\n import os,signal,time\n children=[];denied=0;other=0\n try:\n  for _ in range(48):\n   try:\n    pid=os.fork()\n    if pid==0:\n     time.sleep(20);os._exit(0)\n    children.append(pid)\n   except OSError as e:\n    if e.errno==11:denied+=1\n    else:other+=1\n finally:\n  for pid in children:\n   os.kill(pid,signal.SIGKILL);os.waitpid(pid,0)\n return [len(children),denied,other]`;
    const v=value(await execute(code));assert.ok(v[0]>0&&v[0]<=32&&v[1]>0&&v[2]===0);return{childrenStarted:v[0],processAdmissionDenied:v[1],cleanupVerified:true};
   });
   await check(language+':file-size-bound',async()=>{
    const code=language==='javascript'?`function solve(){const fs=require('fs');process.on('SIGXFSZ',()=>{});const fd=fs.openSync('/work/large','wx');let n=0,code='';try{while(n<2097152)n+=fs.writeSync(fd,Buffer.alloc(65536))}catch(e){code=e.code}finally{fs.closeSync(fd)}return[n,code]}`:
     `def solve():\n import os,signal\n signal.signal(signal.SIGXFSZ,signal.SIG_IGN)\n fd=os.open('/work/large',os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600);n=0;code=''\n try:\n  while n<2097152:n+=os.write(fd,b'x'*65536)\n except OSError as e:\n  code='EFBIG' if e.errno==27 else 'OTHER'\n finally:\n  os.close(fd)\n return [n,code]`;
    const v=value(await execute(code));assert.ok(v[0]<=1048576);assert.equal(v[1],'EFBIG');return{boundedFileBytes:v[0],cleanupVerified:true};
   });
   await check(language+':privilege-denial',async()=>{
    const code=language==='javascript'?`function solve(){const fs=require('fs');let denied=false;try{process.setuid(0)}catch{denied=true}const s=fs.readFileSync('/proc/self/status','utf8');return[denied,/CapEff:\\s+0+\\s/.test(s),/NoNewPrivs:\\s+1/.test(s)]}`:
     `def solve():\n import os,re\n denied=False\n try:os.setuid(0)\n except OSError:denied=True\n s=open('/proc/self/status').read()\n return [denied,bool(re.search(r'CapEff:\\s+0+\\s',s)),bool(re.search(r'NoNewPrivs:\\s+1',s))]`;
    assert.deepEqual(value(await execute(code)),[true,true,true]);return{rootTransitionDenied:true,effectiveCapabilitiesZero:true,noNewPrivileges:true,cleanupVerified:true};
   });
   await check(language+':cancellation',async()=>{
    const controller=new AbortController(),original=docker.start.bind(docker);let running=false,cancelTimer;
    docker.start=(...args)=>{const h=original(...args);h.started.then(()=>{running=true;cancelTimer=setTimeout(()=>controller.abort(),400);}).catch(()=>{});return h;};
    try{const r=await supervisor.run({language,code:language==='javascript'?'function solve(){while(true){}}':'def solve():\n while True:pass',args:[]},{signal:controller.signal});assert.equal(running,true);assert.equal(r.status,'CANCELLED');assert.equal(r.cleanupVerified,true);return{cancelledAfterContainerStart:true,cleanupVerified:true};}
    finally{clearTimeout(cancelTimer);docker.start=original;}
   });
  }
  await check('owned-orphan-reconciliation',async()=>{
   const attempt='c'.repeat(32),spec=containerSpecification(runner,'python',attempt);spec.Labels['org.interview.supervisor']=workerId;
   const id=await docker.create(spec,'interview-'+workerId+'-'+attempt);const r=await supervisor.recover();assert.equal(r.removed,1);assert.equal(await docker.absent(id),true);return{cleanupVerified:true,scope:'CREATED_ORPHAN_NOT_PROCESS_CRASH'};
  });
  report.allPassed=report.tests.every(t=>t.passed);
 }catch{report.error='QUALIFICATION_FAILED_OR_INFRASTRUCTURE_UNAVAILABLE';process.exitCode=1;}
 report.unverified=['any-qualification-test-not-passed','process-and-VM-crash-recovery','CPU-quota-measurement','tmpfs-exhaustion-and-syscall-attack-matrix','independent-host-egress-corroboration','durable-application-integration','public-hidden-verdicts','human-review','production-isolation'];
 report.executionQualified=false; // Partial probes can NEVER enable application execution.
 process.stdout.write(JSON.stringify(report,null,2)+'\n');
}
if(require.main===module)main().catch(()=>{process.stderr.write('Qualification infrastructure failed.\n');process.exitCode=1;});
module.exports={value,main,timeoutEvidence};
