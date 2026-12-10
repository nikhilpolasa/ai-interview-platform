import { evaluationContract, ObjectValue } from './contracts';
import { AIServiceError } from '../lib/ai-client';
import { hash } from '../preparation/contracts';
import type { Tx } from './service';
import { categories, type Category } from './modes';

export const rubric={technical_accuracy:4,completeness:3,reasoning:2,clarity:1};
export function assessmentInputHash(q: { id: string; content: string; topic: string | null;
  difficulty: string | null; sectionName: string | null; sectionIndex: number | null }, answer: string) {
  return hash({ questionId: q.id, question: q.content, topic: q.topic, difficulty: q.difficulty,
    sectionName: q.sectionName, sectionIndex: q.sectionIndex, answer });
}

export type AssessmentSource = 'SIMULATED' | 'PROVIDER' | 'UNKNOWN';

export function groundedEvaluation(value:unknown,answer:string){
  const evaluation=evaluationContract(value);
  const expected=[['feedback',0],...evaluation.strengths.map((_:any,i:number)=>['strength',i]),...evaluation.improvements.map((_:any,i:number)=>['improvement',i])];
  const annotations=evaluation.evidence;
  const invalid=()=>{throw new AIServiceError(502,'Invalid evaluation evidence');};
  if(evaluation.strengths.length>8||evaluation.improvements.length>8||evaluation.feedback.length>2000||[...evaluation.strengths,...evaluation.improvements].some(t=>t.length>1000))invalid();
  if(!Array.isArray(annotations)||annotations.length!==expected.length)invalid();
  if(Object.keys(evaluation.scores).length!==Object.keys(rubric).length)invalid();
  for(const [kind,index] of expected){
    const matches=annotations.filter((a:any)=>a?.kind===kind&&a.index===index);
    if(matches.length!==1)invalid();
    const a=matches[0];
    if(!Object.hasOwn(rubric,a.dimension)||typeof a.quote!=='string'||!a.quote.trim()||a.quote.length>1000||!answer.includes(a.quote)||Object.keys(a).some(k=>!['kind','index','dimension','quote'].includes(k)))invalid();
  }
  return evaluation;
}
export async function detailedReport(tx:Tx,session:any,questions:any[],snapshot:ObjectValue){
  const events=await tx.interviewEvent.findMany({where:{interviewId:session.id,interview:{userId:session.userId}},orderBy:{sequence:'asc'}});
  const recordedJobs=events.flatMap(e=>{
    const event=e.payload as ObjectValue;
    return e.type==='evaluation.ready' && event.assessmentInputHash && typeof event.jobId==='string' ? [event.jobId as string] : [];
  });
  const evaluationJobs=recordedJobs.length ? await tx.interviewJob.findMany({where:{id:{in:recordedJobs},
    interviewId:session.id,ownerId:session.userId,kind:'EVALUATE',status:'SUCCEEDED'}}) : [];
  const round=(n:number)=>Math.round(n*100)/100;
  const scored=questions.filter(q=>q.evaluation!==null&&q.score!==null);
  const answers=questions.filter(q=>q.answerText!==null).map(q=>{
    const questionTurn=events.find(e=>e.type==='question.ready'&&(e.payload as any).questionId===q.id);
    const answerTurn=events.find(e=>e.type==='answer.accepted'&&(e.payload as any).questionId===q.id);
    const evaluationTurn=events.find(e=>e.type==='evaluation.ready'&&(e.payload as any).questionId===q.id);
    if(!questionTurn||!answerTurn||questionTurn.sequence>=answerTurn.sequence)throw new Error('Missing persisted answer evidence');
    const accepted=answerTurn.payload as ObjectValue;
    const evaluated=evaluationTurn?.payload as ObjectValue | undefined;
    if (evaluationTurn && evaluationTurn.sequence <= answerTurn.sequence) throw new Error('Invalid assessment event sequence');
    if (accepted.assessmentInputHash) {
      const section=session.blueprint?.sections?.[q.sectionIndex];
      if (accepted.assessmentInputHash!==assessmentInputHash(q,q.answerText) || q.sectionName!==section?.name ||
          (questionTurn.payload as ObjectValue).content!==q.content || !!q.evaluation!==(q.score!==null) ||
          !!q.evaluation!==!!evaluationTurn)
        throw new Error('Inconsistent saved question or answer');
      if (q.evaluation) {
        const job=evaluationJobs.find(j=>j.id===evaluated?.jobId);
        const input=job?.input as ObjectValue | undefined;
        if (evaluated?.answerTurnId!==answerTurn.id || evaluated.assessmentInputHash!==accepted.assessmentInputHash ||
            input?.questionId!==q.id || input?.answerTurnId!==answerTurn.id ||
            input?.assessmentInputHash!==accepted.assessmentInputHash || q.feedback!==q.evaluation.feedback ||
            evaluated.evaluationHash!==hash(q.evaluation) ||
            (section?.category && q.evaluation.assessment && q.evaluation.assessment.round!==section.category))
          throw new Error('Inconsistent saved assessment');
      }
    }
    const assessmentSource:AssessmentSource=evaluated?.assessmentSource==='SIMULATED' || evaluated?.assessmentSource==='PROVIDER'
      ? evaluated.assessmentSource : 'UNKNOWN';
    const artifactId=(answerTurn.payload as any).artifactEventId;const artifact=artifactId?events.find(e=>e.id===artifactId&&e.type==='artifact.saved'):null;
    if(artifactId&&(!artifact||(artifact.payload as any).rootQuestionId!==(q.rootPrimaryId??q.id)))throw new Error('Missing artifact evidence');
    const sqlId=(answerTurn.payload as any).sqlRevisionId;
    const sqlRevision=sqlId?events.find(e=>e.id===sqlId&&e.type==='sql.saved'&&(e.payload as any).rootQuestionId===(q.rootPrimaryId??q.id)):null;
    if(sqlId&&!sqlRevision)throw new Error('Missing SQL evidence');
    const sql=sqlRevision?{revisionId:sqlRevision.id,query:(sqlRevision.payload as any).query,problem:(answerTurn.payload as any).sqlProblem,provenance:'BROWSER_REPORTED_UNTRUSTED',attempts:((answerTurn.payload as any).sqlAttemptIds??[]).map((id:string)=>{const e=events.find(e=>e.id===id&&e.type==='sql.attempt'&&(e.payload as any).sqlRevisionId===sqlId);if(!e)throw new Error('Missing SQL attempt evidence');return{eventId:e.id,result:(e.payload as any).result};})}:null;
    const codeExecution=artifact?(events.filter(e=>e.type==='code.run.browser'&&(e.payload as any).artifactEventId===artifact.id).map(e=>({eventId:e.id,result:e.payload}))):[];
    return {...(sql?{sql}:{}),...(codeExecution.length?{codeExecution}:{}),...(artifact?{artifact:{eventId:artifact.id,...artifact.payload as object}}:{}),questionId:q.id,questionTurnId:questionTurn.id,answerTurnId:answerTurn.id,evaluationTurnId:evaluationTurn?.id??null,question:q.content,answer:q.answerText,sectionIndex:q.sectionIndex,kind:q.kind,assessmentSource,...(q.evaluation?.interpretation?{interpretation:q.evaluation.interpretation}:{}),scores:q.evaluation?.scores??null,totalScore:q.score,evaluation:q.evaluation,...(q.evaluation?.assessment?{assessment:q.evaluation.assessment}:{})};
  });
  const claims=answers.flatMap(a=>{
    if(!a.evaluation)return [];
    const evaluation=groundedEvaluation(a.evaluation,a.answer);
    if(!a.evaluationTurnId||evaluation.total_score!==a.totalScore)throw new Error('Inconsistent evaluation evidence');
    return evaluation.evidence.map((e:any)=>({id:`${a.questionId}:${e.kind}:${e.index}`,kind:e.kind,text:e.kind==='feedback'?evaluation.feedback:e.kind==='strength'?evaluation.strengths[e.index]:evaluation.improvements[e.index],dimension:e.dimension,quote:e.quote,quoteStart:a.answer.indexOf(e.quote),questionId:a.questionId,questionTurnId:a.questionTurnId,answerTurnId:a.answerTurnId,evaluationTurnId:a.evaluationTurnId,uncertainty:'AI interpretation of this answer; the quote identifies its source, not objective proof of the interpretation.'}));
  });
  const sections=((session.blueprint?.sections??[]) as ObjectValue[]).map((s,index)=>{
    const rows=questions.filter(q=>q.sectionIndex===index);const evaluated=rows.filter(q=>q.evaluation&&q.score!==null);
    return {name:s.name,...(evaluated[0]?.evaluation.assessment?{round:evaluated[0].evaluation.assessment.round}:{}),index,plannedPrimary:s.question_count,primaryAsked:rows.filter(q=>q.kind==='PRIMARY').length,asked:rows.length,evaluated:evaluated.length,unscored:rows.length-evaluated.length,meanScore10:evaluated.length?round(evaluated.reduce((sum,q)=>sum+q.score,0)/evaluated.length):null,criteria:Object.fromEntries(Object.keys(rubric).map(key=>[key,evaluated.length?round(evaluated.reduce((sum,q)=>sum+q.evaluation.scores[key],0)/evaluated.length):null]))};
  });
  const improvements = claims.filter(c => c.kind === 'improvement');
  const priorities = sections.flatMap((section: { index: number; name: string }) => {
    const sectionScores=scored.filter(q=>q.sectionIndex===section.index);
    const sectionQuestions=new Set(sectionScores.map(q=>q.id));
    return Object.entries(rubric).flatMap(([dimension, max]) => {
      const relevant = improvements.filter(c => c.dimension === dimension && sectionQuestions.has(c.questionId));
      if (!relevant.length) return [];
      const focus = relevant[0];
      const question = questions.find(q => q.id === focus.questionId);
      const plannedSection = session.blueprint?.sections?.[question?.sectionIndex];
      const category = plannedSection?.category as Category | undefined;
      const topic = question?.topic;
      const target = category && Object.hasOwn(categories, category) && typeof topic === 'string' &&
        (categories[category].topics as readonly string[]).includes(topic) && plannedSection.topics?.includes(topic)
        ? { version: 'competency-map-v1', category, topic, questionId: focus.questionId, claimId: focus.id, sectionIndex: question.sectionIndex }
        : undefined;
      return [{
        dimension, sectionName: section.name,
        priority: round(sectionScores.reduce((sum, q) => sum + (max - q.evaluation.scores[dimension]) / max, 0) / sectionScores.length),
        claimIds: relevant.map(c => c.id), questionIds: [...new Set(relevant.map(c => c.questionId))],
        exercise: focus.text, ...(target ? { target } : {}),
      }];
    });
  }).sort((a, b) => b.priority - a.priority);
  const sources=[...new Set(answers.filter(a=>a.totalScore!==null).map(a=>a.assessmentSource))];
  const assessmentSource=sources.length>1?'MIXED':sources[0]??session.blueprint?.assessmentSource??'UNKNOWN';
  return {version:1,assessmentSource,...(session.blueprint?.interactiveVersion?{interactiveVersion:session.blueprint.interactiveVersion}:{}),rubricVersion:session.blueprint?.interactiveVersion?'per-answer-versioned-v1':session.blueprint?.dialoguePolicy?.rubricVersion??'technical-4-3-2-1-v1',promptVersion:session.blueprint?.interactiveVersion?'per-answer-versioned-v1':session.blueprint?.dialoguePolicy?.evaluationPromptVersion??'grounded-evaluation-v1',aggregation:'Scores reflect saved evaluations, including follow-ups. Section averages use the evaluated answers in each section. Interactive round rubrics are shown separately. Skipped, unanswered and unevaluated work is excluded.',uncertainty:assessmentSource==='SIMULATED'?'Simulated test assessments use deterministic scenarios and scoring rules. These scores do not measure candidate performance.':'Assessments are advisory and reflect only the saved answers. Reviewed resume statements are candidate claims.',inputs:{resumeVersionId:snapshot.resume?.versionId??null,jdVersionId:snapshot.jd?.versionId??null,comparison:snapshot.comparison??[]},sections,answers,claims,priorities,sourceHash:hash({answers,events:events.map(e=>({id:e.id,sequence:e.sequence,type:e.type}))})};
}
