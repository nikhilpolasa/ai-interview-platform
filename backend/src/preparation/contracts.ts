import { createHash } from 'node:crypto';
import { AIServiceError } from '../lib/ai-client';
import { canonical, ObjectValue, profileContract, WorkflowError } from '../interviews/contracts';

export const hash = (value: unknown) => createHash('sha256').update(Buffer.isBuffer(value) ? value : canonical(value)).digest('hex');
export const emptyProfile = () => ({ name:null,email:null,phone:null,location:null,summary:null,skills:[],education:[],experience:[],projects:[],achievements:[],certifications:[],links:[],volunteer_experience:[],participation:[] });
export function fields(body: any, allowed: string[]) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k=>!allowed.includes(k))) throw new WorkflowError(400,'Invalid request fields');
}
export function text(value: unknown, min=50, max=50000): string {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || value.includes('\0')) throw new WorkflowError(400,'Text is missing or exceeds the allowed length');
  return value.trim();
}
export function validProfile(value: unknown): ObjectValue {
  const p=profileContract(value);
  if (Object.keys(p).some(k=>!Object.hasOwn(emptyProfile(),k))) throw new AIServiceError(502,'Invalid profile contract');
  const nested:Record<string,string[]>={education:['institution','degree','field_of_study','start_date','end_date','grade'],experience:['organization','role','start_date','end_date','description'],projects:['name','description','technologies','concepts'],volunteer_experience:['name','organization','date','description']};
  for(const [field,allowed] of Object.entries(nested))if(p[field].some((item:any)=>Object.keys(item).some(k=>!allowed.includes(k))))throw new AIServiceError(502,'Invalid profile fields');
  if(Buffer.byteLength(JSON.stringify(p),'utf8')>262144||leaves(p).some(c=>!c.value.trim()||c.value.length>2000||c.value.includes('\0')))throw new AIServiceError(502,'Invalid profile bounds');
  return p;
}
export type Provenance = { path:string; value:string; origin:'EXTRACTED'|'USER_PROVIDED'|'INFERRED'; quote:string|null; start:number|null; end:number|null; confirmed:boolean };
export function leaves(value:any,path=''):Array<{path:string;value:string}> {
  if (typeof value === 'string') return [{path,value}];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key,v])=>leaves(v,`${path}/${key}`));
}
export function provenance(profile:ObjectValue,source:string,previous?:Provenance[]):Provenance[] {
  const list=leaves(profile); if (list.length>500) throw new AIServiceError(502,'Profile is too large');
  return list.map(({path,value})=>{
    const old=previous?.find(c=>c.path===path && c.value===value);
    if (old) return {...old};
    const start=source.toLowerCase().indexOf(value.toLowerCase());
    const extracted=value.length>0 && start>=0 && source.slice(start,start+value.length).toLowerCase()===value.toLowerCase();
    return {path,value,origin:previous?'USER_PROVIDED':extracted?'EXTRACTED':'INFERRED',quote:extracted&&!previous?source.slice(start,start+value.length):null,start:extracted&&!previous?start:null,end:extracted&&!previous?start+value.length:null,confirmed:false};
  });
}
const jdKeys=['title','seniority','responsibilities','required_skills','preferred_skills','technologies','expectations'];
export function jdContract(value:any,source:string):ObjectValue {
  if (!value || typeof value!=='object' || Object.keys(value).some(k=>!jdKeys.includes(k))) throw new AIServiceError(502,'Invalid job-description contract');
  for (const key of jdKeys) {
    const items=['title','seniority'].includes(key)?(value[key]===null?[]:[value[key]]):value[key];
    if (!Array.isArray(items)||items.length>30) throw new AIServiceError(502,'Invalid job-description contract');
    for (const item of items) if (!item || typeof item.text!=='string'||!item.text.trim()||item.text.length>500||typeof item.quote!=='string'||!item.quote||item.quote.length>1000||!source.includes(item.quote)||!item.quote.toLowerCase().includes(item.text.toLowerCase())||Object.keys(item).some(k=>!['text','quote'].includes(k))) throw new AIServiceError(502,'Unsupported job-description evidence');
  }
  return value;
}
export function compactGrounding(snapshot:any) {
  const claims:Provenance[]=snapshot.resume?.claims??[];
  const candidate_claims=claims.filter(c=>!/^\/(name|email|phone|location|links|summary)(\/|$)/.test(c.path)).slice(0,80).map(c=>({ref:`${snapshot.resume.versionId}${c.path}`,path:c.path,value:c.value.slice(0,1000),origin:c.origin,confirmed:c.confirmed}));
  const requirements=['required_skills','technologies','preferred_skills','responsibilities','expectations','title','seniority'].flatMap(kind=>{const v=snapshot.jd?.profile?.[kind];return (Array.isArray(v)?v:v?[v]:[]).slice(0,6).map((c:any,index:number)=>({ref:`${snapshot.jd.versionId}/${kind}/${index}`,kind,text:c.text,quote:c.quote}));});
  return {schema_version:1,candidate_claims,requirements};
}
export function compare(snapshot:any) {
  const candidate_claims:Provenance[]=snapshot.resume?.claims??[];
  const skillClaims=candidate_claims.filter(c=>/^\/skills\/|^\/projects\/\d+\/(technologies|concepts)\//.test(c.path));
  const requirements=['required_skills','preferred_skills','technologies'].flatMap(kind=>(snapshot.jd?.profile?.[kind]??[]).map((c:any,index:number)=>({text:c.text,quote:c.quote,ref:`${snapshot.jd.versionId}/${kind}/${index}`})));
  const normalize=(v:string)=>v.toLowerCase().replace(/\s+/g,' ').trim();
  return requirements.map(r=>({requirement:r.text,requirementRef:r.ref,quote:r.quote,status:skillClaims.some(c=>normalize(c.value)===normalize(r.text))?'RESUME_CLAIM_PRESENT':'NOT_EVIDENCED',claimRefs:skillClaims.filter(c=>normalize(c.value)===normalize(r.text)).map(c=>`${snapshot.resume.versionId}${c.path}`),uncertainty:'Literal skill/project-technology claim matching only; absence of evidence does not establish lack of skill. Resume claims are not demonstrated performance.'}));
}
