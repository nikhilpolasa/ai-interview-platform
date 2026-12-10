import { randomUUID } from 'node:crypto';
import { PreparationVersion, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AIServiceError, callAIService } from '../lib/ai-client';
import { json } from '../interviews/service';
import { jdContract, provenance, validProfile } from './contracts';

async function claim() {
  return prisma.$transaction(async tx=>{
    const rows=await tx.$queryRaw<Array<{id:string}>>`SELECT v.id FROM "PreparationVersion" v JOIN "PreparationDocument" d ON d.id=v."documentId" WHERE d."deletedAt" IS NULL AND ((v.status='PENDING' AND v."availableAt"<=timezone('UTC',NOW())) OR (v.status='RUNNING' AND v."leaseExpiresAt"<timezone('UTC',NOW()))) ORDER BY v."availableAt",v.id LIMIT 1 FOR UPDATE OF v SKIP LOCKED`;
    if(!rows[0])return null;
    const v=await tx.preparationVersion.findUniqueOrThrow({where:{id:rows[0].id}});
    if(v.attempts>=3){await tx.preparationVersion.update({where:{id:v.id},data:{status:'FAILED',errorCode:'LEASE_EXHAUSTED',leaseToken:null,leaseExpiresAt:null}});return null;}
    return tx.preparationVersion.update({where:{id:v.id},data:{status:'RUNNING',attempts:{increment:1},leaseToken:randomUUID(),leaseExpiresAt:new Date(Date.now()+120000)}});
  });
}
const fence=(v:PreparationVersion)=>({id:v.id,ownerId:v.ownerId,status:'RUNNING',leaseToken:v.leaseToken,leaseExpiresAt:{gt:new Date()},document:{deletedAt:null}});
export async function processPreparationBatch(limit=5){
  // Original PDFs expire independently of the retained reviewed profile/history.
  await prisma.preparationDocument.updateMany({where:{expiresAt:{lte:new Date()},bytes:{not:null}},data:{bytes:null}});
  const totals={succeeded:0,failed:0,stale:0};
  for(let i=0;i<limit;i++){
    const v=await claim();if(!v)break;
    try{
      const d=await prisma.preparationDocument.findUniqueOrThrow({where:{id:v.documentId,ownerId:v.ownerId}});let source=v.sourceText;
      if(d.deletedAt){totals.stale++;continue;}
      if(d.kind==='RESUME'&&!source){
        if(!d.bytes)throw new Error('File unavailable');
        const form=new FormData();form.set('file',new Blob([new Uint8Array(d.bytes)],{type:'application/pdf'}),'resume.pdf');
        const parsed=await callAIService<any>('/resume/extract',form,{timeoutMs:15000});
        if(!Number.isInteger(parsed.pages)||parsed.pages<1||parsed.pages>15||typeof parsed.text!=='string'||parsed.text.trim().length<50||parsed.text.length>50000)throw new AIServiceError(502,'Unsupported PDF text');
        source=parsed.text.trim();
        if((await prisma.preparationVersion.updateMany({where:fence(v),data:{sourceText:source}})).count!==1){totals.stale++;continue;}
      }
      if(!source)throw new Error('Missing source');
      if(!await prisma.preparationVersion.findFirst({where:fence(v),select:{id:true}})){totals.stale++;continue;}
      const profile=d.kind==='RESUME'?validProfile(await callAIService('/resume/analyze',{text:source},{timeoutMs:30000})):jdContract(await callAIService('/interview/jd',{text:source},{timeoutMs:30000}),source);
      const claims=d.kind==='RESUME'?provenance(profile,source):Object.entries(profile).flatMap(([kind,value]:any)=>(Array.isArray(value)?value:value?[value]:[]).map((item:any,index:number)=>{const start=source!.indexOf(item.quote);return{path:`/${kind}/${index}`,value:item.text,origin:'EXTRACTED',quote:item.quote,start,end:start+item.quote.length,confirmed:false};}));
      const saved=await prisma.preparationVersion.updateMany({where:fence(v),data:{status:'READY',profile:json(profile),claims:json(claims),leaseToken:null,leaseExpiresAt:null,errorCode:null}});saved.count?totals.succeeded++:totals.stale++;
    }catch(error){
      const transient=error instanceof AIServiceError&&(error.retryable||error.statusCode===503)&&v.attempts<3;
      const code=error instanceof AIServiceError?'ANALYSIS_UNAVAILABLE_OR_INVALID':'DOCUMENT_PROCESSING_FAILED';
      await prisma.preparationVersion.updateMany({where:fence(v),data:{status:transient?'PENDING':'FAILED',availableAt:new Date(Date.now()+Math.min(15000,1000*2**v.attempts)),errorCode:code,leaseToken:null,leaseExpiresAt:null}});totals.failed++;
    }
  }
  return totals;
}
