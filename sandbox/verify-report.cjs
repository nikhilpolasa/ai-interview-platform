'use strict';
const fs=require('node:fs');
const suffixes=['runtime-and-correct-output','syntax-error','identity-filesystem-socket','fresh-workspace','network-denial','wall-timeout','output-bound','memory-exhaustion','process-bound','file-size-bound','privilege-denial','cancellation'];
const expected=[...['javascript','python'].flatMap(l=>suffixes.map(s=>l+':'+s)),'owned-orphan-reconciliation'];
function verify(report){
 const invalid=()=>{throw new Error('Invalid or incomplete qualification report');};
 const sequence=report?.focus===undefined?expected:['javascript:wall-timeout','python:wall-timeout'].includes(report.focus)?[report.focus]:[];
 if(!sequence.length)invalid();
 if(!report||report.schemaVersion!==1||report.scope!=='LOCAL_VIRTUALBOX_DEVELOPMENT_ONLY'||report.policyVersion!=='isolated-runner-v1'||report.applicationExecutionEnabled!==false||report.executionQualified!==false||typeof report.allPassed!=='boolean'||!Array.isArray(report.tests)||report.tests.length>expected.length||!Array.isArray(report.unverified)||!report.unverified.length)invalid();
 if(Object.keys(report).some(k=>!['schemaVersion','scope','policyVersion','applicationExecutionEnabled','tests','allPassed','lastExecution','error','unverified','executionQualified','focus'].includes(k)))invalid();
 if(report.unverified.some(v=>typeof v!=='string'||v.length>120))invalid();
 for(let i=0;i<report.tests.length;i++){
  const test=report.tests[i];if(!test||test.name!==sequence[i]||typeof test.passed!=='boolean')invalid();
  if(test.passed&&test.cleanupVerified!==true)invalid();
  if(test.passed&&test.name.endsWith(':wall-timeout')){
   try{require('./qualify.cjs').timeoutEvidence({...test,status:'TIME_LIMIT'});}catch{invalid();}
  }
  if(!test.passed&&i!==report.tests.length-1)invalid();
 }
 if(report.allPassed){if(report.error||report.tests.length!==sequence.length||report.tests.some(t=>!t.passed))invalid();}
 else if(report.error!=='QUALIFICATION_FAILED_OR_INFRASTRUCTURE_UNAVAILABLE')invalid();
 return{valid:true,passed:report.tests.filter(t=>t.passed).length,recorded:report.tests.length,expected:sequence.length,allPassed:report.allPassed,executionQualified:false};
}
function main(){
 try{
  if(process.argv.length!==3)throw new Error('Report path required');
  const stat=fs.statSync(process.argv[2]);if(!stat.isFile()||stat.size===0||stat.size>65536)throw new Error('Report size rejected');
  const result=verify(JSON.parse(fs.readFileSync(process.argv[2],'utf8')));
  process.stdout.write(JSON.stringify(result)+'\n');process.exitCode=result.allPassed?0:1;
 }catch{process.stderr.write('INVALID_REPORT: absent, empty, malformed or inconsistent qualification JSON.\n');process.exitCode=2;}
}
if(require.main===module)main();
module.exports={verify,expected};
