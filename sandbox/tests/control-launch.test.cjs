'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Execute only our fixed trusted bootstrap under mocks. No candidate source or container is executed.
const script=fs.readFileSync(path.join(__dirname,'../control-launch.sh'),'utf8');
const bootstrap=script.match(/node -e '([\s\S]*)'\s*$/)?.[1];
test('unreadable bind source yields an actionable failure before resolving the qualifier',()=>{
 const errors=[];let loaded=false;
 const context={require:name=>{
  if(name==='node:fs')return{constants:{R_OK:4,X_OK:1},accessSync:()=>{throw new Error('EACCES private diagnostic');}};
  loaded=true;throw new Error('Must not resolve qualifier');
 },console:{error:message=>errors.push(message)},process:{exit:code=>{assert.equal(code,2);throw new Error('EXIT');}}};
 assert.ok(bootstrap);assert.throws(()=>vm.runInNewContext(bootstrap,context),/EXIT/);assert.equal(loaded,false);
 assert.match(errors[0],/mount is unreadable by UID 65532/);assert.ok(!errors[0].includes('private diagnostic'));
});
test('readable bind source loads exactly the qualifier and its persisted config without rebuilding images',()=>{
 const checked=[];let called=false;const process={execPath:'/usr/local/bin/node',env:{}};
 const context={require:name=>{
  if(name==='node:fs')return{constants:{R_OK:4,X_OK:1},accessSync:(p,mode)=>checked.push([p,mode])};
  assert.equal(name,'/runner/qualify.cjs');return{main:()=>{called=true;return Promise.resolve();}};
 },console:{error:()=>assert.fail('Unexpected launch error')},process};
 vm.runInNewContext(bootstrap,context);assert.equal(called,true);assert.deepEqual(Array.from(process.argv),['/usr/local/bin/node','/runner/qualify.cjs','/runner/qualification-config.json']);
 assert.ok(checked.some(([p,mode])=>p==='/runner'&&mode===5));assert.ok(checked.some(([p])=>p==='/runner/qualification-config.json'));
});
test('report verification distinguishes complete partial-probe success from failure without enabling execution',()=>{
 const {verify,expected}=require('../verify-report.cjs');
 const report={schemaVersion:1,scope:'LOCAL_VIRTUALBOX_DEVELOPMENT_ONLY',policyVersion:'isolated-runner-v1',applicationExecutionEnabled:false,executionQualified:false,allPassed:true,unverified:['durable-integration'],tests:expected.map(name=>({name,passed:true,cleanupVerified:true,...(name.endsWith(':wall-timeout')?{supervisorElapsedMs:3200,containerElapsedMs:2300,timings:{startAcknowledgedMs:100,watchdogFiredMs:3000,stopRequestedMs:3001,stopAcknowledgedMs:3100}}:{})}))};
 assert.equal(verify(report).allPassed,true);assert.equal(verify(report).executionQualified,false);
 assert.equal(verify({...report,focus:'javascript:wall-timeout',tests:[report.tests.find(t=>t.name==='javascript:wall-timeout')]}).expected,1);
 assert.throws(()=>verify({...report,focus:'javascript:wall-timeout',tests:[{...report.tests.find(t=>t.name==='javascript:wall-timeout'),supervisorElapsedMs:46202}]}));
 assert.equal(verify({...report,allPassed:false,error:'QUALIFICATION_FAILED_OR_INFRASTRUCTURE_UNAVAILABLE',tests:[{name:expected[0],passed:false}]}).allPassed,false);
 for(const bad of [{...report,tests:report.tests.slice(0,1)},{...report,applicationExecutionEnabled:true},{...report,tests:report.tests.map(t=>({...t,cleanupVerified:false}))},{...report,allPassed:false},{...report,unexpected:'raw-output'}])assert.throws(()=>verify(bad));
});
test('empty and non-JSON failure artifacts never validate as a qualification report',()=>{
 const {spawnSync}=require('node:child_process'),os=require('node:os');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'runner-report-check-')),report=path.join(dir,'report.json');
 try{for(const text of ['',"Error: Cannot find module '/runner/qualify.cjs'",'{}']){
  fs.writeFileSync(report,text);const result=spawnSync(process.execPath,[path.resolve(__dirname,'../verify-report.cjs'),report],{encoding:'utf8',timeout:5000});assert.equal(result.status,2);assert.match(result.stderr,/INVALID_REPORT/);assert.equal(result.stdout,'');
 }}finally{fs.unlinkSync(report);fs.rmdirSync(dir);}
});
test('timeout qualification rejects a late TIME_LIMIT status, missing lifetime evidence and delayed watchdogs',()=>{
 const {timeoutEvidence}=require('../qualify.cjs');
 const r={status:'TIME_LIMIT',cleanupVerified:true,supervisorElapsedMs:3200,containerElapsedMs:2300,timings:{startAcknowledgedMs:100,watchdogFiredMs:3000,stopRequestedMs:3001,stopAcknowledgedMs:3100}};
 assert.equal(timeoutEvidence(r).cleanupVerified,true);
 for(const bad of [{...r,supervisorElapsedMs:46202},{...r,containerElapsedMs:null},{...r,containerElapsedMs:10000},{...r,timings:{...r.timings,startAcknowledgedMs:null}},{...r,timings:{...r.timings,watchdogFiredMs:46000}},{...r,timings:{...r.timings,stopAcknowledgedMs:46000}},{...r,status:'INFRASTRUCTURE_FAILED'},{...r,cleanupVerified:false}])assert.throws(()=>timeoutEvidence(bad));
});
