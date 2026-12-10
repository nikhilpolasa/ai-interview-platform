import express, { Router, Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authContext } from '../auth/security';
import { AIServiceError } from '../lib/ai-client';
import { WorkflowError } from '../interviews/contracts';
import { json } from '../interviews/service';
import { compare, emptyProfile, fields, hash, provenance, text, validProfile, type Provenance } from './contracts';

export const preparationRouter=Router();
const route=(fn:(req:Request,res:Response)=>Promise<void>)=>async(req:Request,res:Response,next:NextFunction)=>{try{await fn(req,res);}catch(e){if(e instanceof WorkflowError)res.status(e.status).json({message:e.message});else if(e instanceof AIServiceError)res.status(400).json({message:'Invalid structured profile'});else next(e);}};
const key=(req:Request)=>{const k=req.get('Idempotency-Key')??'';if(!/^[A-Za-z0-9._:-]{8,128}$/.test(k))throw new WorkflowError(400,'A stable Idempotency-Key is required');return k;};
async function lockDocument(tx:Prisma.TransactionClient,id:string,ownerId:string){
  await tx.$queryRaw`SELECT id FROM "PreparationDocument" WHERE id=${id} AND "ownerId"=${ownerId} FOR UPDATE`;
  const document=await tx.preparationDocument.findUnique({where:{id,ownerId},include:{versions:{orderBy:{revision:'desc'}}}});
  if(!document||document.deletedAt)throw new WorkflowError(404,'Document not found'); return document;
}
const versionSelect={id:true,revision:true,status:true,confirmed:true,errorCode:true,createdAt:true} as const;
function filename(req:Request){
  const value=req.get('X-Document-Filename');
  if(!value)return null;
  try{return decodeURIComponent(value).split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,180)||null;}
  catch{throw new WorkflowError(400,'Invalid document filename');}
}
preparationRouter.get('/documents',route(async(_req,res)=>{
  const ownerId=authContext(res).userId;
  const [documents,names,preferences]=await Promise.all([
    prisma.preparationDocument.findMany({where:{ownerId,deletedAt:null},orderBy:{createdAt:'desc'},take:100,select:{id:true,kind:true,createdAt:true,expiresAt:true,versions:{orderBy:{revision:'desc'},take:30,select:versionSelect}}}),
    prisma.$queryRaw<{id:string;filename:string|null}[]>`SELECT id, filename FROM "PreparationDocument" WHERE "ownerId"=${ownerId} AND "deletedAt" IS NULL`,
    prisma.$queryRaw<{resumeVersionId:string|null;onboardingPending:boolean}[]>`SELECT "resumeVersionId", "onboardingPending" FROM "PreparationPreference" WHERE "ownerId"=${ownerId}`,
  ]);
  const preference=preferences[0];
  const defaultResumeVersionId=documents.some(d=>d.kind==='RESUME'&&d.versions.some(v=>v.id===preference?.resumeVersionId&&v.status==='READY'&&v.confirmed))
    ?preference!.resumeVersionId:null;
  const filenames=new Map(names.map(row=>[row.id,row.filename]));
  res.json({documents:documents.map(d=>({...d,filename:filenames.get(d.id)??null})),defaultResumeVersionId,onboardingPending:preference?.onboardingPending??false});
}));
preparationRouter.put('/default-resume',route(async(req,res)=>{
  fields(req.body,['versionId']);
  const ownerId=authContext(res).userId,versionId=req.body.versionId;
  if(versionId!==null&&(typeof versionId!=='string'||!versionId||versionId.length>128))throw new WorkflowError(400,'Invalid resume version');
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${ownerId} FOR UPDATE`;
    if(versionId!==null){
      const version=await tx.preparationVersion.findFirst({where:{id:versionId,ownerId},select:{documentId:true}});
      if(!version)throw new WorkflowError(404,'Reviewed resume version not found');
      const document=await lockDocument(tx,version.documentId,ownerId);
      if(document.kind!=='RESUME'||!document.versions.some(v=>v.id===versionId&&v.status==='READY'&&v.confirmed))
        throw new WorkflowError(404,'Reviewed resume version not found');
    }
    await tx.$executeRaw`INSERT INTO "PreparationPreference" ("ownerId","resumeVersionId") VALUES (${ownerId},${versionId})
      ON CONFLICT ("ownerId") DO UPDATE SET "resumeVersionId"=EXCLUDED."resumeVersionId"`;
  });
  res.json({defaultResumeVersionId:versionId});
}));
preparationRouter.post('/resume-onboarding/dismiss',route(async(req,res)=>{
  fields(req.body,[]);
  await prisma.$executeRaw`UPDATE "PreparationPreference" SET "onboardingPending"=false WHERE "ownerId"=${authContext(res).userId}`;
  res.json({onboardingPending:false});
}));
preparationRouter.get('/documents/:id',route(async(req,res)=>{
  const document=await prisma.preparationDocument.findUnique({where:{id:String(req.params.id),ownerId:authContext(res).userId,deletedAt:null},select:{id:true,kind:true,expiresAt:true,createdAt:true,versions:{orderBy:{revision:'desc'},take:1,select:{...versionSelect,sourceText:true,profile:true,claims:true}}}});
  if(!document)throw new WorkflowError(404,'Document not found');
  const history=await prisma.preparationVersion.findMany({where:{documentId:document.id,ownerId:authContext(res).userId},orderBy:{revision:'desc'},take:30,select:versionSelect});res.json({document,history});
}));
preparationRouter.get('/documents/:id/versions/:versionId',route(async(req,res)=>{
  const version=await prisma.preparationVersion.findFirst({where:{id:String(req.params.versionId),documentId:String(req.params.id),ownerId:authContext(res).userId,document:{deletedAt:null}},select:{...versionSelect,sourceText:true,profile:true,claims:true}});
  if(!version)throw new WorkflowError(404,'Document version not found');res.json({version});
}));
preparationRouter.post('/compare',route(async(req,res)=>{
  fields(req.body,['resumeVersionId','jdVersionId']);const snapshot:any={resume:null,jd:null};
  for(const [field,kind] of [['resumeVersionId','RESUME'],['jdVersionId','JD']] as const){if(!req.body[field])continue;if(typeof req.body[field]!=='string'||req.body[field].length>128)throw new WorkflowError(400,'Invalid version');const v=await prisma.preparationVersion.findFirst({where:{id:req.body[field],ownerId:authContext(res).userId,status:'READY',confirmed:true,document:{deletedAt:null,kind}}});if(!v)throw new WorkflowError(404,'Reviewed input version not found');snapshot[kind==='RESUME'?'resume':'jd']={versionId:v.id,profile:v.profile,claims:v.claims};}
  res.json({comparison:compare(snapshot)});
}));
preparationRouter.get('/documents/:id/file',route(async(req,res)=>{
  const document=await prisma.preparationDocument.findUnique({where:{id:String(req.params.id),ownerId:authContext(res).userId,deletedAt:null,expiresAt:{gt:new Date()}},select:{bytes:true}});
  if(!document?.bytes)throw new WorkflowError(404,'Original file is unavailable or expired');
  res.set({'Content-Disposition':'attachment; filename="resume.pdf"','Content-Security-Policy':"sandbox; default-src 'none'"}).type('application/pdf').send(Buffer.from(document.bytes));
}));
async function create(req:Request,res:Response,kind:'RESUME'|'JD',bytes:Buffer|null,sourceText:string|null){
  const ownerId=authContext(res).userId, uploadKey=key(req), inputHash=hash(bytes??{kind,sourceText});
  const name=filename(req);
  const document=await prisma.$transaction(async tx=>{
    // Serialize owner admission and same-key creation without trusting client identity.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${ownerId} FOR UPDATE`;
    const existing=await tx.preparationDocument.findUnique({where:{ownerId_uploadKey:{ownerId,uploadKey}},include:{versions:{orderBy:{revision:'desc'},take:1,select:versionSelect}}});
    if(existing){if(existing.inputHash!==inputHash||existing.kind!==kind)throw new WorkflowError(409,'Key already used for different input');if(existing.deletedAt)throw new WorkflowError(410,'This upload was deleted; choose a new request');return existing;}
    if(await tx.preparationDocument.count({where:{ownerId,deletedAt:null}})>=20||await tx.preparationDocument.count({where:{ownerId,createdAt:{gt:new Date(Date.now()-86400000)}}})>=40)throw new WorkflowError(429,'Document library or daily upload limit reached');
    const created=await tx.preparationDocument.create({data:{ownerId,kind,uploadKey,inputHash,bytes:bytes?new Uint8Array(bytes):undefined,expiresAt:bytes?new Date(Date.now()+30*86400000):null}});
    if(name)await tx.$executeRaw`UPDATE "PreparationDocument" SET filename=${name} WHERE id=${created.id} AND "ownerId"=${ownerId}`;
    const version=await tx.preparationVersion.create({data:{documentId:created.id,ownerId,revision:1,editKey:uploadKey,inputHash,sourceText},select:versionSelect});
    return {...created,versions:[version]};
  });
  res.status(202).json({documentId:document.id,version:document.versions[0]});
}
preparationRouter.post('/resumes',express.raw({type:'application/pdf',limit:'5mb'}),route(async(req,res)=>{
  const bytes=req.body;
  if(!req.is('application/pdf')||!Buffer.isBuffer(bytes)||bytes.length<20||!/^%PDF-(?:1\.[0-9]|2\.0)/.test(bytes.subarray(0,8).toString('ascii'))||!bytes.subarray(-1024).includes(Buffer.from('%%EOF')))throw new WorkflowError(400,'A valid PDF file up to 5 MiB is required');
  await create(req,res,'RESUME',bytes,null);
}));
preparationRouter.post('/resume-text',route(async(req,res)=>{fields(req.body,['text']);await create(req,res,'RESUME',null,text(req.body.text));}));
preparationRouter.post('/jds',route(async(req,res)=>{fields(req.body,['text']);await create(req,res,'JD',null,text(req.body.text,50,20000));}));
preparationRouter.post('/documents/:id/retry',route(async(req,res)=>{
  fields(req.body,[]);const ownerId=authContext(res).userId;
  const version=await prisma.$transaction(async tx=>{const document=await lockDocument(tx,String(req.params.id),ownerId);const latest=document.versions[0]!;
    if(['PENDING','RUNNING'].includes(latest.status))return latest;
    if(latest.status!=='FAILED')throw new WorkflowError(409,'No failed analysis to retry');
    if(latest.retryCount>=3)throw new WorkflowError(429,'Analysis retry limit reached; revise or replace this input');
    return tx.preparationVersion.update({where:{id:latest.id,ownerId},data:{status:'PENDING',attempts:0,retryCount:{increment:1},availableAt:new Date(),errorCode:null,leaseToken:null,leaseExpiresAt:null}});
  });res.status(202).json({versionId:version.id});
}));
preparationRouter.post('/documents/:id/versions',route(async(req,res)=>{
  fields(req.body,['baseVersionId','profile','text','confirmed','acceptedInferences']);const editKey=key(req),ownerId=authContext(res).userId,inputHash=hash(req.body);
  const version=await prisma.$transaction(async tx=>{
    const document=await lockDocument(tx,String(req.params.id),ownerId);
    const replay=document.versions.find(v=>v.editKey===editKey);if(replay){if(replay.inputHash!==inputHash)throw new WorkflowError(409,'Key already used for a different correction');return replay;}
    const base=document.versions[0]!;
    if(base.id!==req.body.baseVersionId)throw new WorkflowError(412,'Profile changed; reload before editing');
    if(base.status!=='READY')throw new WorkflowError(409,'Analysis must finish before review');
    if(document.versions.length>=30)throw new WorkflowError(429,'Version limit reached');
    const changedText=document.kind==='JD'&&req.body.text!==undefined&&text(req.body.text,50,20000)!==base.sourceText;
    let profile:any=base.profile,claims=(base.claims??[]) as unknown as Provenance[];
    if(document.kind==='RESUME'){
      if(req.body.text!==undefined)throw new WorkflowError(400,'Use a new upload to replace resume source');
      profile=json(validProfile(req.body.profile));claims=provenance(profile as any,base.sourceText??'',claims);
    }else if(req.body.profile!==undefined)throw new WorkflowError(400,'Edit JD source text rather than inventing extracted requirements');
    if(req.body.confirmed!==true&&!changedText)throw new WorkflowError(400,'Explicit review confirmation is required');
    if(!changedText){const accepted=req.body.acceptedInferences??[];if(!Array.isArray(accepted)||accepted.some((p:any)=>typeof p!=='string')||claims.some(c=>c.origin==='INFERRED'&&!c.confirmed&&!accepted.includes(c.path)))throw new WorkflowError(400,'Explicitly confirm or correct every inferred field');claims=claims.map(c=>({...c,confirmed:true}));}
    return tx.preparationVersion.create({data:{documentId:document.id,ownerId,revision:base.revision+1,editKey,inputHash,sourceText:changedText?text(req.body.text,50,20000):base.sourceText,profile:changedText?Prisma.DbNull:profile??Prisma.DbNull,claims:changedText?Prisma.DbNull:json(claims),confirmed:!changedText,status:changedText?'PENDING':'READY'}});
  });res.status(201).json({versionId:version.id});
}));
preparationRouter.delete('/documents/:id',route(async(req,res)=>{
  fields(req.body,[]);const ownerId=authContext(res).userId;
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${ownerId} FOR UPDATE`;
    const d=await lockDocument(tx,String(req.params.id),ownerId);
    await tx.$executeRaw`UPDATE "PreparationPreference" SET "resumeVersionId"=NULL WHERE "ownerId"=${ownerId}
      AND "resumeVersionId" IN (SELECT id FROM "PreparationVersion" WHERE "documentId"=${d.id} AND "ownerId"=${ownerId})`;
    await tx.$executeRaw`UPDATE "PreparationDocument" SET filename=NULL WHERE id=${d.id} AND "ownerId"=${ownerId}`;
    await tx.preparationDocument.update({where:{id:d.id,ownerId},data:{deletedAt:new Date(),bytes:null}});
    await tx.preparationVersion.updateMany({where:{documentId:d.id,ownerId},data:{sourceText:null,profile:Prisma.DbNull,claims:Prisma.DbNull,status:'DELETED',confirmed:false,leaseToken:null,leaseExpiresAt:null}});
  });
  res.json({message:'Library document removed. Interview snapshots and reports are retained.'});
}));
preparationRouter.post('/interviews',route(async(req,res)=>{
  const started = performance.now();
  fields(req.body,['jobTitle','resumeVersionId','jdVersionId','generalPractice','resumeText']);const ownerId=authContext(res).userId,creationKey=key(req),inputHash=hash(req.body);const jobTitle=text(req.body.jobTitle,3,120);
  if(req.body.generalPractice!==undefined&&req.body.generalPractice!==true)throw new WorkflowError(400,'Invalid practice request');
  const pasted=req.body.resumeText===undefined?undefined:text(req.body.resumeText);
  if(pasted&&req.body.resumeVersionId)throw new WorkflowError(400,'Select one resume source');
  const ids=[req.body.resumeVersionId,req.body.jdVersionId].filter(v=>v!==undefined&&v!==null);
  if((!ids.length&&req.body.generalPractice!==true)||ids.some(v=>typeof v!=='string'||!v||v.length>128))throw new WorkflowError(400,'Select a reviewed input or general practice');
  const binding=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${ownerId} FOR UPDATE`;
    const replay=await tx.interviewPreparation.findUnique({where:{ownerId_creationKey:{ownerId,creationKey}}});if(replay){if(replay.inputHash!==inputHash)throw new WorkflowError(409,'Key already used for different configuration');return replay;}
    const versions=await tx.preparationVersion.findMany({where:{id:{in:ids},ownerId},include:{document:true}});
    for(const documentId of [...new Set(versions.map(v=>v.documentId))].sort())await lockDocument(tx,documentId,ownerId);
    const snapshot:any={schemaVersion:1,resume:null,jd:null,...(req.body.generalPractice===true?{generalPractice:true}:{})};
    for(const [field,kind] of [['resumeVersionId','RESUME'],['jdVersionId','JD']] as const){if(!req.body[field])continue;const v=await tx.preparationVersion.findFirst({where:{id:req.body[field],ownerId,status:'READY',confirmed:true,document:{deletedAt:null,kind}}});if(!v)throw new WorkflowError(404,'Reviewed input version not found');snapshot[kind==='RESUME'?'resume':'jd']={versionId:v.id,documentId:v.documentId,revision:v.revision,profile:v.profile,claims:v.claims,sourceText:v.sourceText};}
    snapshot.comparison=compare(snapshot);
    if(pasted)snapshot.pastedResume=true;
    const interview=await tx.interview.create({data:{userId:ownerId,jobTitle,resumeText:snapshot.resume?.sourceText??pasted??'No resume was supplied. Ask hypothetical questions; do not assume personal experience.'}});
    return tx.interviewPreparation.create({data:{interviewId:interview.id,ownerId,creationKey,inputHash,resumeVersionId:req.body.resumeVersionId??null,jdVersionId:req.body.jdVersionId??null,snapshot:json(snapshot)}});
  });
  interviewTrace('creation.resolved', { interviewId: binding.interviewId, ms: performance.now() - started });
  res.status(201).json({interview:{id:binding.interviewId}});
}));
import { interviewTrace } from '../interviews/telemetry';
