const{test}=require('node:test'),assert=require('node:assert/strict');require('ts-node/register/transpile-only');
const{validateArtifact,artifactAnswer,artifactEvaluation,sourceHash,validateCodeObservation}=require('../src/exercises/artifacts');const{problem}=require('../src/exercises/catalog');const fixture=require('./fixtures/artifact.cjs');const{parseCommand}=require('../src/interviews/contracts');
test('interactive contracts bound code and graphs and never accept hidden suites or execution settings',()=>{
 assert.equal(sourceHash({language:'python',code:'pass'}),sourceHash({code:'pass',language:'python'}));
 const code={language:'javascript',code:'while(true){}; require("fs").readFileSync("/etc/passwd");'};assert.equal(validateArtifact(code,'CODING'),code);
 for(const input of [{...code,network:true},{...code,hiddenTests:[]},{...code,code:'x'.repeat(3501)},{language:'shell',code:'id'}])assert.throws(()=>validateArtifact(input,'CODING'));
 const graph={nodes:[{id:'a',label:'API',type:'service',x:0,y:0}],edges:[],notes:'Assumptions are unverified.'};assert.equal(validateArtifact(graph,'SYSTEM_DESIGN'),graph);
 for(const input of [{...graph,edges:[{from:'a',to:'missing',label:'bad'}]},{...graph,nodes:[...graph.nodes,...graph.nodes]},{...graph,nodes:[{...graph.nodes[0],url:'javascript:alert(1)'}]},{...graph,notes:'x'.repeat(601)}])assert.throws(()=>validateArtifact(input,'SYSTEM_DESIGN'));
 assert.throws(()=>parseCommand({type:'prepare',payload:{experienceLevel:'junior',dialogueMode:'professional',rounds:['CODING','CODING']}}));assert.throws(()=>parseCommand({type:'prepare',payload:{experienceLevel:'junior',dialogueMode:'professional',rounds:['CODING'],primaryQuestions:10}}));
});
test('public problem snapshots have immutable versions, explicit per-language availability, and omit private tests',()=>{
 for(const difficulty of ['easy','medium','hard']){const p=problem('CODING','Backend Engineer',difficulty);assert.equal(p.version,2);assert.equal(p.execution.runtimes.javascript,'AVAILABLE_UNTRUSTED');assert.equal(p.execution.runtimes.typescript,'AVAILABLE_UNTRUSTED');for(const language of ['python','java','c','cpp'])assert.equal(p.execution.runtimes[language],'UNAVAILABLE');assert.equal(p.hiddenTests,undefined);assert.ok(!JSON.stringify(p).includes('hidden-negative'));assert.ok(p.publicTests.length);assert.deepEqual(Object.keys(p.starters).sort(),['c','cpp','java','javascript','python','typescript']);}
 assert.notEqual(problem('CODING','Engineer','medium').id,problem('CODING','Engineer','hard').id);
 assert.equal(problem('SYSTEM_DESIGN','Engineer','medium').execution.available,false);
});
test('browser runtime observations are bounded, tied to public cases and always server-labeled untrusted',()=>{
 const p=problem('CODING','Engineer','medium'),artifact={id:'artifact-1',payload:{sourceHash:'a'.repeat(64),data:{language:'javascript'}}};const raw={status:'PASSED',durationMs:12.4,stdout:'',engine:'browser-js-worker-v1',cases:[{id:'public-basic',status:'PASS',output:[0,1]},{id:'public-none',status:'PASS',output:null}]};const value=validateCodeObservation(raw,p,artifact);assert.equal(value.provenance,'BROWSER_REPORTED_UNTRUSTED');assert.equal(value.authoritative,false);assert.equal(value.problemVersion,2);assert.equal(value.artifactSourceHash,artifact.payload.sourceHash);
 for(const bad of [{...raw,authoritative:true},{...raw,cases:[...raw.cases,{id:'hidden-duplicates',status:'PASS'}]},{...raw,cases:[...raw.cases,{id:'public-basic',status:'PASS'}]},{...raw,engine:'server-runner'},{...raw,stdout:'x'.repeat(4001)},{...raw,durationMs:10001}])assert.throws(()=>validateCodeObservation(bad,p,artifact));assert.throws(()=>validateCodeObservation(raw,p,{...artifact,payload:{...artifact.payload,data:{language:'python'}}}));
 assert.throws(()=>parseCommand({type:'run_code',payload:{questionId:'q',artifactEventId:'e',observation:{status:'PASSED',durationMs:1,stdout:'',engine:'browser-js-worker-v1',cases:[],authoritative:true}}}));
});
test('artifact answers and assessments preserve real evidence and reject fabricated execution success',()=>{
 const answer=artifactAnswer({revision:1,kind:'CODING',problem:{id:'pair-sum',version:1},data:{language:'javascript',code:'return null;'}},'I would compare a map with a scan.');const request={answer,round:'CODING',rubric_version:'artifact-anchors-v1',prompt_version:'artifact-evaluation-v1'};
 assert.equal(artifactEvaluation(fixture.evaluation(request),answer,'CODING').total_score,7);
 for(const mutation of [v=>v.feedback='All tests passed with an optimal solution.',v=>v.assessment.execution_status='PASSED',v=>v.evidence[0].quote='invented transcript',v=>v.total_score=10]){const v=fixture.evaluation(request);mutation(v);assert.throws(()=>artifactEvaluation(v,answer,'CODING'));}
 assert.throws(()=>artifactAnswer({revision:1,kind:'CODING',problem:{id:'x',version:1},data:{language:'python',code:'pass'}},'x'.repeat(801)));
});
