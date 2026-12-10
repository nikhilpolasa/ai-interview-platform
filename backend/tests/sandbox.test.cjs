'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
require('ts-node/register/transpile-only');
const {executionSuite,outputMatches,unavailableExecution}=require('../src/exercises/execution');
const {sourceHash}=require('../src/exercises/artifacts');
const {configuration,hostPrerequisites,imagePrerequisites,containerSpecification,limits}=require('../../sandbox/policy.cjs');
const {check}=require('../../sandbox/preflight.cjs');
const config=()=>({policyVersion:'isolated-runner-v1',dedicatedHost:true,images:{javascript:{digest:'registry.invalid/interview/node@sha256:'+'a'.repeat(64),version:'24.12.0'},python:{digest:'registry.invalid/interview/python@sha256:'+'b'.repeat(64),version:'3.13.9'}}});
const host=()=>({OSType:'linux',CgroupVersion:'2',Runtimes:{runsc:{}},MemoryLimit:true,SwapLimit:true,PidsLimit:true,CpuCfsQuota:true,SecurityOptions:['name=seccomp,profile=builtin']});
const image=pin=>({Os:'linux',RepoDigests:[pin.digest],Config:{User:'65532:65532',Env:['PATH=/usr/bin'],Labels:{'org.interview.runtime.version':pin.version}}});

test('suite snapshots are versioned, immutable copies and property-order independent',()=>{
 const a=executionSuite('pair-sum',1),b=executionSuite('pair-sum',1);assert.equal(a.suiteHash,b.suiteHash);assert.equal(a.cases.filter(c=>c.visibility==='HIDDEN').length,2);
 a.cases[0].input.values[0]=999;assert.deepEqual(executionSuite('pair-sum',1),b);
 assert.throws(()=>executionSuite('pair-sum',2));assert.throws(()=>executionSuite('../../host',1));
 assert.notEqual(executionSuite('longest-unique-window',1).suiteHash,b.suiteHash);
});
test('trusted comparator accepts alternative valid pairs but rejects malformed and fabricated values',()=>{
 const input={values:[2,7,2,7],target:9};
 for(const pair of [[0,1],[1,0],[2,3]])assert.equal(outputMatches('pair-sum',input,[0,1],pair),true);
 for(const pair of [null,[0,0],[0,4],[-1,1],[true,0],[0.5,1],['0',1],[0,1,2],{passed:true}])assert.equal(outputMatches('pair-sum',input,[0,1],pair),false);
 assert.equal(outputMatches('pair-sum',{values:[1,2],target:8},null,null),true);
 assert.equal(outputMatches('longest-unique-window',{text:'abba'},2,2),true);
 for(const v of ['2',true,2.5,NaN,Infinity,-1])assert.equal(outputMatches('longest-unique-window',{},2,v),false);
 assert.equal(outputMatches('unknown',{},null,null),false);
});
test('unavailable attempts pin integrity and fixture identity without revealing hidden cases or accepting verdicts',()=>{
 const data={language:'python',code:'while True: pass'},artifact={kind:'CODING',data,sourceHash:sourceHash(data),problem:{id:'pair-sum',version:1}};
 const value=unavailableExecution(artifact);assert.equal(value.status,'UNAVAILABLE');assert.equal(value.suiteHash,executionSuite('pair-sum',1).suiteHash);
 for(const key of ['testVerdict','cpuMs','wallMs','memoryBytes','output','exitCode'])assert.equal(value[key],null);
 for(const secret of ['hidden-duplicates','hidden-negative','expected','cases'])assert.ok(!JSON.stringify(value).includes(secret));
 assert.throws(()=>unavailableExecution({...artifact,data:{...data,code:'changed'}}));assert.throws(()=>unavailableExecution({...artifact,kind:'SYSTEM_DESIGN'}));
 const v2=unavailableExecution({...artifact,problem:{id:'pair-sum',version:2}});
 assert.equal(v2.status,'UNAVAILABLE');assert.equal(v2.problemVersion,2);assert.notEqual(v2.suiteHash,value.suiteHash);
 for(const key of ['testVerdict','cpuMs','wallMs','memoryBytes','output','exitCode'])assert.equal(v2[key],null);
 assert.throws(()=>executionSuite('pair-sum',2)); // Server runner admission remains v1 only.
 assert.throws(()=>unavailableExecution({...artifact,problem:{id:'pair-sum',version:3}}));
});
test('operator policy rejects mutable images, shell arguments, host sharing and configuration overrides',()=>{
 assert.doesNotThrow(()=>configuration(config()));
 for(const mutate of [c=>c.dedicatedHost=false,c=>c.images.javascript.digest='node:latest',c=>c.images.python.version='3',c=>c.network='host',c=>c.images.javascript.digest='--privileged',c=>c.images.python.env={TOKEN:'fake'}]){const c=config();mutate(c);assert.throws(()=>configuration(c));}
 const local=config();local.images.javascript.digest='sha256:'+'c'.repeat(64);assert.throws(()=>configuration(local));local.developmentOnly=true;assert.doesNotThrow(()=>configuration(local));assert.throws(()=>configuration({...local,developmentOnly:false}));
 const inspected=image(local.images.javascript);inspected.Id=local.images.javascript.digest;inspected.RepoDigests=[];assert.doesNotThrow(()=>imagePrerequisites(inspected,local.images.javascript));assert.throws(()=>imagePrerequisites({...inspected,Id:'sha256:'+'d'.repeat(64)},local.images.javascript));
 assert.throws(()=>containerSpecification(config(),'shell','a'.repeat(32)));assert.throws(()=>containerSpecification(config(),'python','../../host'));
});
test('preflight rejects missing cgroup, runtime, security controls, root images, mounts and image credentials',()=>{
 assert.doesNotThrow(()=>hostPrerequisites(host()));
 for(const mutate of [h=>h.OSType='windows',h=>h.CgroupVersion='1',h=>h.Runtimes={},h=>h.MemoryLimit=false,h=>h.SwapLimit=false,h=>h.PidsLimit=false,h=>h.CpuCfsQuota=false,h=>h.SecurityOptions=[]]){const h=host();mutate(h);assert.throws(()=>hostPrerequisites(h));}
 const pin=config().images.python;assert.doesNotThrow(()=>imagePrerequisites(image(pin),pin));
 for(const mutate of [i=>i.Config.User='0',i=>i.Config.Volumes={'/host':{}},i=>i.Config.Env.push('TOKEN=fake'),i=>i.RepoDigests=[],i=>i.Config.Labels={}]){const i=image(pin);mutate(i);assert.throws(()=>imagePrerequisites(i,pin));}
});
test('container specification has no host mounts, credentials, network or privilege and fixed resource ceilings',()=>{
 for(const language of ['javascript','python']){
  const s=containerSpecification(config(),language,'a'.repeat(32)),h=s.HostConfig;
  assert.equal(s.User,'65532:65532');assert.equal(h.Runtime,'runsc');assert.equal(h.NetworkMode,'none');assert.equal(h.ReadonlyRootfs,true);assert.equal(h.Privileged,false);assert.deepEqual(h.CapDrop,['ALL']);assert.deepEqual(h.CapAdd,[]);assert.deepEqual(h.SecurityOpt,['no-new-privileges:true']);
  assert.deepEqual(h.Binds,[]);assert.deepEqual(h.Mounts,[]);assert.deepEqual(h.Devices,[]);assert.deepEqual(h.DeviceRequests,[]);assert.deepEqual(h.PortBindings,{});assert.equal(h.PublishAllPorts,false);assert.equal(h.PidMode,'');assert.equal(h.IpcMode,'none');assert.equal(h.Memory,limits.memoryBytes);assert.equal(h.MemorySwap,h.Memory);assert.equal(h.PidsLimit,32);assert.equal(h.NanoCpus,1e9);assert.equal(h.LogConfig.Type,'none');assert.match(h.Tmpfs['/work'],/noexec,nosuid,nodev/);assert.equal(h.RestartPolicy.Name,'no');
  // Wall/output/concurrency need the future supervisor: specification alone cannot enforce them.
  assert.equal(limits.wallMs,3000);assert.equal(limits.outputBytes,65536);assert.equal(limits.concurrency,2);
 }
});
test('successful synthetic inspection remains unavailable and only read-only daemon calls are requested',()=>{
 const c=config(),calls=[];const value=check(c,args=>{calls.push(args);return args[0]==='info'?host():[image(Object.values(c.images).find(p=>p.digest===args[2]))];});
 assert.equal(value.configurationChecks,'PASS');assert.equal(value.executionAvailable,false);assert.equal(value.qualification,'PENDING_ADVERSARIAL_RUNTIME_TESTS');assert.equal(calls.length,3);assert.ok(calls.every(a=>['info','image'].includes(a[0])));
 assert.throws(()=>check(c,()=>host()));
});
test('operator CLI fails closed for invalid invocation without leaking arguments or inherited values',()=>{
 const {spawnSync}=require('node:child_process'),path=require('node:path');
 const canary='synthetic-sensitive-canary';
 const result=spawnSync(process.execPath,[path.resolve(__dirname,'../../sandbox/preflight.cjs'),'--enable',canary],{encoding:'utf8',timeout:5000,env:{...process.env,SYNTHETIC_SECRET:canary}});
 assert.equal(result.status,1);assert.equal(result.stdout,'');assert.match(result.stderr,/UNAVAILABLE/);assert.ok(!result.stderr.includes(canary));
});
