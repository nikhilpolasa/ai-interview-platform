import { prisma } from '../lib/prisma';
import { WorkflowError } from '../interviews/contracts';
import { kindFor,problem } from './catalog';
export async function workspace(owner:string,id:string,revision?:string){
 return prisma.$transaction(async tx=>{
  const s=await tx.interview.findUnique({where:{id,userId:owner}});if(!s)throw new WorkflowError(404,'Interview not found');
  const q=s.currentQuestionId?await tx.question.findFirst({where:{id:s.currentQuestionId,interviewId:id,interview:{userId:owner}}}):null;
  const kind=(s.blueprint as any)?.interactiveVersion?kindFor(q?.sectionName??''):null;if(!q||!kind)return{kind:null};const root=q.rootPrimaryId??q.id;
  const revisions=await tx.interviewEvent.findMany({where:{interviewId:id,type:'artifact.saved',payload:{path:['rootQuestionId'],equals:root}},orderBy:{sequence:'asc'}});
  const ready=await tx.interviewEvent.findFirst({where:{interviewId:id,type:'question.ready',payload:{path:['questionId'],equals:root}}});const frozen=(ready?.payload as any)?.problem;if(!frozen)throw new WorkflowError(409,'Problem snapshot missing');
  const latest=revisions.at(-1);const attempts=await tx.interviewEvent.findMany({where:{interviewId:id,type:{in:['code.run.unavailable','code.run.browser']},payload:{path:['rootQuestionId'],equals:root}},orderBy:{sequence:'desc'},take:10});
  const selected=revision?revisions.find(e=>e.id===revision):null;if(revision&&!selected)throw new WorkflowError(404,'Artifact revision not found');
  return{kind,rootQuestionId:root,questionId:q.id,workflowVersion:s.workflowVersion,problem:frozen,...(selected?{historical:{eventId:selected.id,...selected.payload as object}}:{}),latest:latest?{eventId:latest.id,...latest.payload as object}:null,revisions:revisions.map(e=>({eventId:e.id,revision:(e.payload as any).revision,sourceHash:(e.payload as any).sourceHash,createdAt:e.createdAt})),attempts:attempts.map(e=>({eventId:e.id,...e.payload as object}))};
 });
}
