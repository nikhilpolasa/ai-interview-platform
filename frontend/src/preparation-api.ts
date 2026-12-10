import { z } from 'zod';
import { api } from './api';
const Version=z.object({id:z.string(),revision:z.number().int(),status:z.string(),confirmed:z.boolean(),errorCode:z.string().nullable(),createdAt:z.string()});
const Claim=z.object({path:z.string(),value:z.string(),origin:z.enum(['EXTRACTED','USER_PROVIDED','INFERRED']),quote:z.string().nullable(),start:z.number().nullable(),end:z.number().nullable(),confirmed:z.boolean()});
const ReviewVersion=Version.extend({sourceText:z.string().nullable(),profile:z.record(z.string(),z.unknown()).nullable(),claims:z.array(Claim).nullable()});
export const Document=z.object({id:z.string(),kind:z.enum(['RESUME','JD']),createdAt:z.string(),expiresAt:z.string().nullable(),versions:z.array(ReviewVersion)});
const Library=z.object({
  documents:z.array(Document.omit({versions:true}).extend({filename:z.string().nullable().optional(),versions:z.array(Version)})),
  defaultResumeVersionId:z.string().nullable().optional(),
  onboardingPending:z.boolean().optional(),
});
export type PreparationLibraryData=z.infer<typeof Library>;
const Comparison=z.array(z.object({requirement:z.string(),requirementRef:z.string(),quote:z.string(),status:z.enum(['RESUME_CLAIM_PRESENT','NOT_EVIDENCED']),claimRefs:z.array(z.string()),uncertainty:z.string()}));
export type DocumentData=z.infer<typeof Document>;export type Provenance=z.infer<typeof Claim>;
export const preparation={
  list:(signal?:AbortSignal)=>api.request('/preparation/documents',Library,{signal}),
  document:(id:string,signal?:AbortSignal)=>api.request('/preparation/documents/'+encodeURIComponent(id),z.object({document:Document,history:z.array(Version).optional()}),{signal}),
  version:(id:string,versionId:string,signal?:AbortSignal)=>api.request(`/preparation/documents/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,z.object({version:ReviewVersion}),{signal}),
  defaultResume:(versionId:string|null)=>api.request('/preparation/default-resume',Library.pick({defaultResumeVersionId:true}),{method:'PUT',body:{versionId}}),
  dismissOnboarding:()=>api.request('/preparation/resume-onboarding/dismiss',Library.pick({onboardingPending:true}),{method:'POST',body:{}}),
  upload:(file:File,key:string,signal?:AbortSignal)=>api.request('/preparation/resumes',z.object({documentId:z.string(),version:Version}),{method:'POST',rawBody:file,headers:{'Content-Type':'application/pdf','Idempotency-Key':key,'X-Document-Filename':encodeURIComponent(file.name)},signal}),
  create:(kind:'jds'|'resume-text',text:string,key:string,signal?:AbortSignal,filename?:string)=>api.request('/preparation/'+kind,z.object({documentId:z.string(),version:Version}),{method:'POST',body:{text},headers:{'Idempotency-Key':key,...(filename?{'X-Document-Filename':encodeURIComponent(filename)}:{})},signal}),
  save:(id:string,body:unknown,key:string,signal?:AbortSignal)=>api.request(`/preparation/documents/${encodeURIComponent(id)}/versions`,z.object({versionId:z.string()}),{method:'POST',body,headers:{'Idempotency-Key':key},signal}),
  retry:(id:string)=>api.request(`/preparation/documents/${encodeURIComponent(id)}/retry`,z.object({versionId:z.string()}),{method:'POST',body:{}}),
  remove:(id:string)=>api.request(`/preparation/documents/${encodeURIComponent(id)}`,z.object({message:z.string()}),{method:'DELETE',body:{}}),
  compare:(versions:{resumeVersionId?:string;jdVersionId?:string},signal?:AbortSignal)=>api.request('/preparation/compare',z.object({comparison:Comparison}),{method:'POST',body:versions,signal}),
  interview:(body:{jobTitle:string;resumeVersionId?:string;jdVersionId?:string;generalPractice?:true;resumeText?:string},key:string,signal?:AbortSignal)=>api.request('/preparation/interviews',z.object({interview:z.object({id:z.string()})}),{method:'POST',body,headers:{'Idempotency-Key':key},signal}),
};

export async function pdfDigest(file:File){
  if(file.size<20||file.size>5*1024*1024||!(/\.pdf$/i.test(file.name)||file.type==='application/pdf'))
    throw new Error('Choose a PDF up to 5 MiB. Scanned files may need pasted text instead.');
  const signature=new TextDecoder().decode(await file.slice(0,8).arrayBuffer());
  if(!/^%PDF-(?:1\.[0-9]|2\.0)/.test(signature))throw new Error('The file signature is not a PDF.');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
}
