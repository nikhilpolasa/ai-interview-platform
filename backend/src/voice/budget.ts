import { prisma } from '../lib/prisma';
import { events,lockInterview } from '../interviews/service';
import { WorkflowError } from '../interviews/contracts';

export type VoiceBudget={
  id:string;expiresAt:number;owners:readonly string[]; maxStreams:number;maxInputSeconds:number;
  maxOutputCharacters:number;maxMicroUsd:number;sttMicroUsdPerMinute:number;ttsMicroUsdPer1000:number;
};
export const inputLeaseSeconds=60;
export function voiceBudget(raw:string|undefined):VoiceBudget{
  let value:VoiceBudget;
  try{value=JSON.parse(raw??'null');}catch{throw new Error('Voice requires a valid operator authorization');}
  const limits=value&&[value.maxStreams,value.maxInputSeconds,value.maxOutputCharacters,value.maxMicroUsd,
    value.sttMicroUsdPerMinute,value.ttsMicroUsdPer1000];
  if(!value||typeof value.id!=='string'||!/^[-a-zA-Z0-9_]{8,64}$/.test(value.id)||!Number.isSafeInteger(value.expiresAt)||
    value.expiresAt<=Date.now()||value.expiresAt>Date.now()+86400000||!Array.isArray(value.owners)||
    !value.owners.length||value.owners.length>32||value.owners.some(id=>typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,128}$/.test(id))||
    !limits||limits.some(n=>!Number.isSafeInteger(n)||n<=0||n>10000000)||
    value.sttMicroUsdPerMinute<7700||value.ttsMicroUsdPer1000<30000)
    throw new Error('Voice requires a valid operator authorization with conservative speech rates');
  return value;
}

export const budgetAllows=(budget:VoiceBudget,owner:string)=>Date.now()<budget.expiresAt&&budget.owners.includes(owner);

export async function reserveSpeech(budget:VoiceBudget,owner:string,id:string,mediaId:string,operation:{
  kind:'STT'|'TTS';key:string;characters:number;questionId:string;repeat?:boolean;
}){
  const inputSeconds=operation.kind==='STT'?inputLeaseSeconds:0;
  const characters=operation.characters;
  const microUsd=Math.ceil(inputSeconds*budget.sttMicroUsdPerMinute/60+characters*budget.ttsMicroUsdPer1000/1000);
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(710321)::text`;
    const session=await lockInterview(tx,id,owner);
    if(!budgetAllows(budget,owner))throw new WorkflowError(429,'Voice authorization ended');
    const lease=await tx.interviewEvent.findFirst({where:{interviewId:id,type:'voice.connected'},orderBy:{sequence:'desc'}});
    if((lease?.payload as {mediaId?:string}|undefined)?.mediaId!==mediaId||session.status!=='IN_PROGRESS'||
      session.currentQuestionId!==operation.questionId||session.workflowPhase!=='AWAITING_ANSWER')
      throw new WorkflowError(409,'Voice turn changed');
    const prior=await tx.interviewEvent.count({where:{interviewId:id,type:'voice.operation.reserved',
      payload:{path:['key'],equals:operation.key}}});
    if(prior&&(!operation.repeat||operation.kind!=='TTS'))throw new WorkflowError(409,'Voice operation already reserved');
    const [usage]=await tx.$queryRaw<{streams:number;input:number;output:number;cost:number;ownerStreams:number;sessionStreams:number}[]>`
      SELECT count(*)::int AS streams, coalesce(sum((e.payload->>'inputSeconds')::int),0)::int AS input,
      coalesce(sum((e.payload->>'characters')::int),0)::int AS output,
      coalesce(sum((e.payload->>'microUsd')::int),0)::int AS cost,
      count(*) FILTER (WHERE i."userId"=${owner})::int AS "ownerStreams",
      count(*) FILTER (WHERE i.id=${id})::int AS "sessionStreams"
      FROM "InterviewEvent" e JOIN "Interview" i ON i.id=e."interviewId"
      WHERE e.type='voice.operation.reserved' AND e.payload->>'authorizationId'=${budget.id}`;
    if(usage.streams>=budget.maxStreams||usage.ownerStreams>=64||usage.sessionStreams>=48||
      usage.input+inputSeconds>budget.maxInputSeconds||usage.output+characters>budget.maxOutputCharacters||usage.cost+microUsd>budget.maxMicroUsd)
      throw new WorkflowError(429,'Voice budget exhausted');
    await events(tx,session,[{type:'voice.operation.reserved',payload:{
      authorizationId:budget.id,mediaId,...operation,inputSeconds,microUsd,
    }}]);
  });
}
