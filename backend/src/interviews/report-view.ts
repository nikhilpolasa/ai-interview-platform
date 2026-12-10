import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { WorkflowError, type ObjectValue } from './contracts';
import { turnLabel } from './turn-label';
import { historicalFixtureMismatch } from './historical-fixture';

export function reportAvailability(status:string, summary:unknown, workflowManaged=true) {
  const report=summary as ObjectValue|null;
  const partial=status==='ABORTED'||report?.reason==='TIME_LIMIT'||
    report?.reason==='USER_FINISH'&&(report.primaryAsked<report.plannedPrimaryQuestions||report.answered<report.questionsAsked);
  const meaningful=!!report && (report.evaluated>0 || report.answered>0);
  return {
    action: !['COMPLETED','ABORTED'].includes(status) ? workflowManaged||status==='PENDING'?'RESUME':'DETAILS' :
      meaningful ? partial?'PARTIAL':'REPORT' : 'DETAILS',
    pdf: meaningful&&(status==='COMPLETED'||status==='ABORTED'),
    partial: !!partial,
  } as const;
}

const sourceLabels:Record<string,string>={
  SIMULATED:'Simulated test assessments',PROVIDER:'AI-assisted assessment',MIXED:'Multiple assessment sources',
  UNKNOWN:'Assessment source unverified',
};
const modeLabels:Record<string,string>={
  FULL_MOCK:'Full Mock',TECHNICAL_ONLY:'Technical Only',BEHAVIORAL_ONLY:'Behavioral / HR Only',
  CODING_ONLY:'Coding / DSA Only',SQL_ONLY:'SQL Only',CUSTOM:'Custom Practice',
};

type SavedQuestion=Pick<import('@prisma/client').Question,'id'|'content'|'kind'|'topic'|'sectionName'|'answerText'|'score'|'feedback'|'parentQuestionId'|'rootPrimaryId'>;
type SavedEvent=Pick<import('@prisma/client').InterviewEvent,'id'|'type'|'payload'>;
export function presentationEvidence(questions:SavedQuestion[],events:SavedEvent[],summary:ObjectValue){
  const entries=events.map(event=>({...event,payload:event.payload as ObjectValue}));
  const published=new Map(entries.filter(event=>event.type==='question.ready').map(event=>[event.payload.questionId,event]));
  const skipped=new Set(entries.filter(event=>event.type==='question.skipped').map(event=>event.payload.questionId));
  const interactions=entries.flatMap(event=>{
    const label=event.type==='candidate.clarify'?'Clarification requested':event.type==='candidate.rephrase'?'Rephrasing requested':
      event.type==='interviewer.rephrase'?'Prompt restated':null;
    return label&&typeof event.payload.message==='string'&&typeof event.payload.questionId==='string'?
      [{id:event.id,questionId:event.payload.questionId,label,text:event.payload.message}]:[];
  });
  const savedEvidence=new Map((summary.evidence??[]).map((row:ObjectValue)=>[row.questionId,row]));
  const savedAnswers=new Map((summary.detail?.answers??[]).map((row:ObjectValue)=>[row.questionId,row]));
  const rows=questions.filter(q=>savedEvidence.has(q.id)).map(q=>{
    const evidence=savedEvidence.get(q.id) as ObjectValue;
    const answer=savedAnswers.get(q.id) as ObjectValue|undefined;
    const publishedEvent=published.get(q.id);
    const retry=publishedEvent?.payload.dialogue?.intent==='RETRY_ANSWER';
    return {id:q.id,question:answer?.question??q.content,topic:q.topic,section:q.sectionName,
      kind:q.kind,label:turnLabel(q.kind,retry),retry,questionTurnId:publishedEvent?.id??null,
      parentQuestionId:q.parentQuestionId,rootQuestionId:q.rootPrimaryId,
      answer:evidence.answered?(answer?.answer??q.answerText):null,
      score:evidence.score??null,feedback:evidence.score!==null?(answer?.evaluation?.feedback??q.feedback):null,skipped:skipped.has(q.id)};
  });
  return {rows,interactions};
}
export const presentationEventTypes=['question.ready','question.skipped','candidate.clarify','candidate.rephrase','interviewer.rephrase'];

export async function reportView(ownerId:string,id:string){
  return prisma.$transaction(async tx=>{
    const session=await tx.interview.findUnique({where:{id,userId:ownerId},select:{
      status:true,summary:true,blueprint:true,jobTitle:true,createdAt:true,startedAt:true,completedAt:true,durationSeconds:true,activeElapsedMs:true,
    }});
    if(!session)throw new WorkflowError(404,'Interview not found');
    if(!session.summary||!['COMPLETED','ABORTED'].includes(session.status))throw new WorkflowError(409,'Durable summary is not ready');
    const summary=session.summary as ObjectValue;
    const plan=session.blueprint as ObjectValue|null;
    let evidence=summary.presentationEvidence as ReturnType<typeof presentationEvidence>|undefined;
    if(!evidence){
      const [questions,events]=await Promise.all([
        tx.question.findMany({where:{interviewId:id,interview:{userId:ownerId}},orderBy:{sequence:'asc'},
          select:{id:true,content:true,kind:true,topic:true,sectionName:true,answerText:true,score:true,feedback:true,parentQuestionId:true,rootPrimaryId:true}}),
        tx.interviewEvent.findMany({where:{interviewId:id,interview:{userId:ownerId},
          type:{in:presentationEventTypes}},orderBy:{sequence:'asc'},
          select:{id:true,type:true,payload:true}}),
      ]);
      evidence=presentationEvidence(questions,events,summary);
    }
    const {rows,interactions}=evidence;
    const availability=reportAvailability(session.status,summary);
    const mode=summary.practice?.mode??plan?.practice?.mode;
    const assessmentSource=summary.assessmentSource??summary.detail?.assessmentSource??'UNKNOWN';
    const sql=summary.practice?.categories?.includes('SQL')||plan?.sections?.some((section:ObjectValue)=>section.name==='SQL');
    return {summary,presentation:{
      ...availability,historicalMismatch:historicalFixtureMismatch(summary.detail),role:session.jobTitle,mode:modeLabels[mode]??'Interview practice',
      goal:summary.practice?.goal==='MOCK_INTERVIEW'||(summary.practice?.goal===undefined&&mode==='FULL_MOCK')?'Mock Interview':
        summary.practice?'Practice':'Saved interview',
      outcome:session.status==='ABORTED'?'Cancelled':summary.reason==='USER_FINISH'?(availability.partial?'Finished early':'Finished by you'):
        summary.reason==='TIME_LIMIT'?'Response time ended':'Plan completed',
      date:(session.startedAt??session.createdAt).toISOString(),durationSeconds:session.durationSeconds,activeElapsedMs:session.activeElapsedMs,
      source:sourceLabels[assessmentSource]??sourceLabels.UNKNOWN,sql:sql?(plan?.sqlWorkspace?'SQL workspace':'SQL discussion — no query execution'):null,
      followUps:rows.filter(row=>row.kind!=='PRIMARY'&&!row.retry&&['FOLLOW_UP','CLARIFICATION'].includes(row.kind)).length,
      retries:rows.filter(row=>row.retry).length,clarifications:interactions.filter(turn=>turn.label==='Clarification requested').length,
      rephrases:interactions.filter(turn=>turn.label==='Rephrasing requested').length,rows,interactions,
    }};
  },{isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead});
}
export type ReportView=Awaited<ReturnType<typeof reportView>>;
