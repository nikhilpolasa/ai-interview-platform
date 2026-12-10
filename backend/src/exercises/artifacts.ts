import { createHash } from 'node:crypto';
import { WorkflowError } from '../interviews/contracts';
import { canonical } from '../interviews/contracts';
import { groundedEvaluation } from '../interviews/evidence';
export const artifactRubric='artifact-anchors-v1',artifactPrompt='artifact-evaluation-v1';
const invalid=()=>{throw new WorkflowError(400,'Invalid or oversized workspace artifact');};
export function validateArtifact(value:any,kind:string){
 if(!value||typeof value!=='object'||Array.isArray(value))invalid();
 if(kind==='CODING'){
  if(Object.keys(value).some(k=>!['language','code'].includes(k))||!['javascript','typescript','python','java','c','cpp'].includes(value.language)||typeof value.code!=='string'||!value.code.trim()||value.code.length>3500)invalid();
 }else{
  if(Object.keys(value).some(k=>!['nodes','edges','notes'].includes(k))||!Array.isArray(value.nodes)||value.nodes.length>12||!Array.isArray(value.edges)||value.edges.length>16||typeof value.notes!=='string'||value.notes.length>600)invalid();
  const ids=new Set<string>();for(const n of value.nodes){if(!n||Object.keys(n).some(k=>!['id','label','type','x','y'].includes(k))||typeof n.id!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(n.id)||ids.has(n.id)||typeof n.label!=='string'||!n.label.trim()||n.label.length>70||!['client','service','database','queue','cache','gateway'].includes(n.type)||!Number.isInteger(n.x)||n.x<0||n.x>800||!Number.isInteger(n.y)||n.y<0||n.y>450)invalid();ids.add(n.id);}
  const links=new Set<string>();for(const e of value.edges){const key=JSON.stringify(e);if(!e||Object.keys(e).some(k=>!['from','to','label'].includes(k))||!ids.has(e.from)||!ids.has(e.to)||e.from===e.to||typeof e.label!=='string'||e.label.length>70||links.has(key))invalid();links.add(key);}
  if(JSON.stringify(value).length>3500)invalid();
 }
 return value;
}
export const sourceHash=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
export function validateCodeObservation(value:any,problem:any,artifact:any){
 const fail=()=>{throw new WorkflowError(400,'Invalid browser execution observation');};
 const statuses=['PASSED','FAILED','SYNTAX_ERROR','RUNTIME_ERROR','TIMEOUT','OUTPUT_LIMIT','UNAVAILABLE'];
 const language=artifact?.payload?.data?.language;
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['status','durationMs','stdout','error','engine','cases'].includes(k))||!statuses.includes(value.status)||!Number.isFinite(value.durationMs)||value.durationMs<0||value.durationMs>10000||typeof value.stdout!=='string'||value.stdout.length>4000||typeof value.engine!=='string'||value.engine.length>80||!Array.isArray(value.cases)||value.cases.length>4)fail();
 const expectedEngine=language==='javascript'?'browser-js-worker-v1':language==='typescript'?'typescript-6-browser-transpile+js-worker-v1':null;
 if(!expectedEngine||value.engine!==expectedEngine||!['javascript','typescript'].includes(language)||!Array.isArray(problem?.publicTests))fail();
 if(value.error!==undefined&&(typeof value.error!=='string'||value.error.length>400))fail();
 const ids=new Set<string>();const cases=value.cases.map((c:any)=>{
   if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).some(k=>!['id','status','output','stdout','error'].includes(k))||typeof c.id!=='string'||ids.has(c.id)||!problem.publicTests.some((t:any)=>t.id===c.id)||!['PASS','FAIL','ERROR','TIMEOUT'].includes(c.status))fail();ids.add(c.id);
   if(c.stdout!==undefined&&(typeof c.stdout!=='string'||c.stdout.length>4000))fail();if(c.error!==undefined&&(typeof c.error!=='string'||c.error.length>400))fail();
   if(c.output!==undefined&&JSON.stringify(c.output).length>4000)fail();return c;
 });
 if(value.status==='PASSED'&&(cases.length!==problem.publicTests.length||cases.some((c:any)=>c.status!=='PASS')))fail();
 const sanitized={status:value.status,durationMs:Math.round(value.durationMs),stdout:value.stdout,...(value.error?{error:value.error}:{}),engine:value.engine,cases};
 if(JSON.stringify(sanitized).length>16000)fail();
 return{...sanitized,provenance:'BROWSER_REPORTED_UNTRUSTED',authoritative:false,problemId:problem.id,problemVersion:problem.version,artifactEventId:artifact.id,artifactSourceHash:artifact.payload.sourceHash};
}
export function artifactAnswer(payload:any,explanation:string){
 if(!explanation.trim()||explanation.length>800)throw new WorkflowError(400,'Explain the saved artifact in 1–800 characters');
 const content=payload.kind==='CODING'?`Language: ${payload.data.language}\nCode (not executed):\n${payload.data.code}`:`Architecture (candidate assumptions):\n${JSON.stringify(payload.data)}`;
 const requirements=(payload.problem.requirements??payload.problem.constraints??[]).join('; ');
 const answer=`Artifact revision ${payload.revision}; ${payload.problem.id}@${payload.problem.version}.\nProblem: ${payload.problem.title??payload.problem.id}. Requirements: ${requirements}\n${content}\nCandidate explanation:\n${explanation}`;
 if(answer.length>4900)invalid();return answer;
}
export function artifactEvaluation(value:any,answer:string,kind:string){
 const v=groundedEvaluation(value,answer),a=v.assessment;
 if(Object.keys(v).some(k=>!['scores','total_score','feedback','strengths','improvements','evidence','assessment'].includes(k))||a&&Object.keys(a).some(k=>!['round','rubric_version','prompt_version','uncertainty','uncertainty_code','execution_status'].includes(k)))throw new Error('Unexpected artifact assessment fields');
 if(!a||a.round!==kind||a.rubric_version!==artifactRubric||a.prompt_version!==artifactPrompt||!['LOW','MEDIUM','HIGH'].includes(a.uncertainty)||!['SUFFICIENT_DETAIL','LIMITED_DETAIL','AMBIGUOUS_SCOPE','CLAIM_NOT_VERIFIED'].includes(a.uncertainty_code))throw new Error('Invalid artifact assessment policy');
 if(kind==='CODING'&&(a.execution_status!=='UNAVAILABLE'||a.uncertainty_code!=='CLAIM_NOT_VERIFIED'))throw new Error('Execution cannot be claimed');
 if(kind==='CODING'&&/\b(tests? pass(?:ed)?|proven correct|guaranteed correct|executed successfully)\b/i.test([v.feedback,...v.strengths,...v.improvements].join(' ')))throw new Error('Unsupported execution claim');
 if(kind==='SYSTEM_DESIGN'&&a.execution_status!=='NOT_APPLICABLE')throw new Error('Invalid design assessment');
 return v;
}
