import { prisma } from '../lib/prisma';
import { elapsed,events,lockInterview } from '../interviews/service';

const deliveryGraceMs=12000;
type Delivery={owner:string;interview:string;mediaId:string;eventId:string;questionId:string;epoch:number};

export async function holdDelivery(delivery:Delivery){
  return prisma.$transaction(async tx=>{
    const s=await lockInterview(tx,delivery.interview,delivery.owner);
    if(s.status!=='IN_PROGRESS'||s.workflowPhase!=='AWAITING_ANSWER'||s.currentQuestionId!==delivery.questionId||!s.responseStartedAt)return;
    const existing=await tx.interviewEvent.count({where:{interviewId:s.id,type:'voice.delivery.open',payload:{path:['questionId'],equals:delivery.questionId}}});
    if(existing||elapsed(s)>=s.durationSeconds*1000)return;
    const now=new Date(),resumeAt=new Date(now.getTime()+deliveryGraceMs);
    await tx.interview.update({where:{id:s.id,userId:s.userId},data:{activeElapsedMs:elapsed(s,now),responseStartedAt:resumeAt}});
    const {eventId,questionId,mediaId,epoch}=delivery;
    await events(tx,s,[{type:'voice.delivery.open',payload:{eventId,questionId,mediaId,epoch,resumeAt:resumeAt.toISOString()}}]);
    return resumeAt.getTime();
  });
}

export async function closeDelivery(delivery:Delivery,outcome:'completed'|'interrupted',playedMs:number|null){
  await prisma.$transaction(async tx=>{
    const s=await lockInterview(tx,delivery.interview,delivery.owner);
    const open=await tx.interviewEvent.findFirst({where:{interviewId:s.id,type:'voice.delivery.open',payload:{path:['questionId'],equals:delivery.questionId}}});
    const payload=open?.payload as {eventId:string;mediaId:string;epoch:number;resumeAt:string}|undefined;
    if(!payload||payload.eventId!==delivery.eventId||payload.mediaId!==delivery.mediaId||payload.epoch!==delivery.epoch)return;
    if(await tx.interviewEvent.count({where:{interviewId:s.id,type:'voice.delivery.closed',payload:{path:['questionId'],equals:delivery.questionId}}}))return;
    const now=new Date();
    if(s.status==='IN_PROGRESS'&&s.workflowPhase==='AWAITING_ANSWER'&&s.currentQuestionId===delivery.questionId&&
      s.responseStartedAt?.toISOString()===payload.resumeAt&&s.responseStartedAt>now)
      await tx.interview.update({where:{id:s.id,userId:s.userId},data:{responseStartedAt:now}});
    const {eventId,questionId,mediaId,epoch}=delivery;
    await events(tx,s,[{type:'voice.delivery.closed',payload:{eventId,questionId,mediaId,epoch,outcome,estimatedPlayedMs:playedMs}}]);
  });
}
