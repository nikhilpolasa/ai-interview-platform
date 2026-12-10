import { sqlEnabled, sqlProblem } from '../exercises/sql';
import { randomInt, randomUUID } from 'node:crypto';
import { Interview, InterviewJob, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AIServiceError, callAIService } from '../lib/ai-client';
import { blueprintContract, decisionContract, evaluationContract, ObjectValue, profileContract, questionContract, sectionForPrimary, WorkflowError } from './contracts';
import { complete, elapsed, enqueue, events, expireInterviews, json, lockInterview, preparedStartPolicy, usesPreparedStart, Tx } from './service';
import { compactGrounding, emptyProfile, hash, provenance } from '../preparation/contracts';
import { assessmentInputHash, groundedEvaluation, type AssessmentSource } from './evidence';
import { acknowledgment, calibratedEvaluation, dialoguePolicy, professional, roundFor, transition, turnRequest, validateTurn } from './dialogue';
import { kindFor,problem,roundPlan } from '../exercises/catalog';
import { artifactEvaluation,artifactPrompt,artifactRubric } from '../exercises/artifacts';
import { practicePlan, practiceScope, scopedQuestion } from './modes';
import { adaptiveDecision, coaching, effectiveSection, intelligent, interpretation, intelligenceVersion, noLanguageEvidence } from './intelligence';
import { localScopeSql, type LocalInterviewScope } from './local-scope';
import { interviewTrace } from './telemetry';

const ai = (endpoint: string, input: unknown) => callAIService<unknown>(endpoint, input, { timeoutMs: 30000 });
const singleAttemptLease = 'single-attempt:';
type AIRequest = typeof ai;
export type LocalWorkerPolicy = {
  scope: LocalInterviewScope; origin: string; mode: 'offline' | 'provider';
  token?: string; maxOperations: number; maxRequests: number; canDispatch: () => boolean;
  accountMaxRequests?: number; globalMaxRequests?: number; policyExpiresAt?: number;
  requestTimeoutMs?: number;
};
class ProviderBudgetError extends Error {}
type JobScope = {
  interviewId: string; ownerId: string; jobId: string; version: number; epoch: number;
  kind: 'PREPARE' | 'GENERATE';
};
function inputOf(job: InterviewJob): ObjectValue {
  const value = job.input;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new WorkflowError(409, 'Invalid job context');
  return value as ObjectValue;
}
async function claim(scope?: LocalInterviewScope) {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; attempts: number; noRetry: boolean }>>(Prisma.sql`
      SELECT j.id,j.attempts,COALESCE(starts_with(j."leaseToken", ${singleAttemptLease}),false) AS "noRetry"
      FROM "InterviewJob" j JOIN "Interview" i ON i.id=j."interviewId" AND i."userId"=j."ownerId"
      WHERE ((j.status = 'PENDING' AND j."availableAt" <= timezone('UTC', NOW()))
         OR (j.status = 'RUNNING' AND j."leaseExpiresAt" < timezone('UTC', NOW())))
      ${localScopeSql(scope)}
      ORDER BY j."availableAt",j.id LIMIT 1 FOR UPDATE OF j SKIP LOCKED`);
    if (!rows[0]) return null;
    const exhausted = rows[0].attempts >= 3 || rows[0].noRetry;
    const job = await tx.interviewJob.update({ where: { id: rows[0].id }, data: { status: 'RUNNING', attempts: { increment: exhausted ? 0 : 1 }, leaseToken: (rows[0].noRetry ? singleAttemptLease : '') + randomUUID(), leaseExpiresAt: new Date(Date.now() + 120000) } });
    return { job, exhausted };
  });
}
async function reserveProviderOperation(job: InterviewJob, policy: LocalWorkerPolicy, outbound: boolean) {
  const reservation = await prisma.$transaction(async tx => {
    // Serialize all paid reservations before taking any interview locks.
    if (outbound) await tx.$queryRaw`SELECT pg_advisory_xact_lock(190411021, 2)::text`;
    const session = await lockInterview(tx, job.interviewId, job.ownerId);
    if (!eligible(session, job) || !await ownedLease(tx, job)) throw new WorkflowError(409, 'Operation is stale');
    if (!policy.policyExpiresAt || Date.now() >= policy.policyExpiresAt) throw new ProviderBudgetError();
    const [usage] = await tx.$queryRaw<Array<{ operations: number; requests: number }>>(Prisma.sql`
      SELECT COALESCE(SUM((input->'localProviderBudget'->>'operations')::integer),0)::integer AS operations,
             COALESCE(SUM((input->'localProviderBudget'->>'requests')::integer),0)::integer AS requests
      FROM "InterviewJob" WHERE "interviewId"=${job.interviewId} AND "ownerId"=${job.ownerId}`);
    if (usage.operations >= policy.maxOperations || (outbound && usage.requests >= policy.maxRequests)) {
      throw new ProviderBudgetError();
    }
    if (outbound) {
      const [all] = await tx.$queryRaw<Array<{ account: number; installation: number }>>`
        SELECT COALESCE(SUM((input->'localProviderBudget'->>'requests')::integer)
                 FILTER (WHERE "ownerId"=${job.ownerId}),0)::integer AS account,
               COALESCE(SUM((input->'localProviderBudget'->>'requests')::integer),0)::integer AS installation
          FROM "InterviewJob" WHERE input ? 'localProviderBudget'`;
      if (!policy.accountMaxRequests || !policy.globalMaxRequests ||
          all.account >= policy.accountMaxRequests || all.installation >= policy.globalMaxRequests) throw new ProviderBudgetError();
    }
    const input = inputOf(job);
    const previous = input.localProviderBudget ?? { operations: 0, requests: 0 };
    const leaseToken = outbound && !job.leaseToken!.startsWith(singleAttemptLease) ? singleAttemptLease + job.leaseToken : job.leaseToken;
    const updated = json({ ...input, localProviderBudget: {
      operations: previous.operations + 1, requests: previous.requests + Number(outbound),
    } });
    await tx.interviewJob.update({ where: { id: job.id, ownerId: job.ownerId, interviewId: job.interviewId },
      data: { input: updated, leaseToken } });
    return { leaseToken, updated };
  });
  job.leaseToken = reservation.leaseToken;
  job.input = reservation.updated as Prisma.JsonValue;
}

function workerRequest(job: InterviewJob, policy?: LocalWorkerPolicy): AIRequest {
  return async (endpoint, input) => {
    if (policy && !policy.canDispatch()) throw new AIServiceError(503, 'Processing is temporarily unavailable');
    if (policy?.mode === 'provider') {
      if (!policy.token) throw new AIServiceError(503, 'Provider processing is disabled');
      // Budget is reserved before network I/O, including when billing is uncertain.
      const outbound = endpoint !== '/interview/next-action' && endpoint !== '/interview/plan';
      await reserveProviderOperation(job, policy, outbound);
      if (!policy.canDispatch()) throw new AIServiceError(503, 'Processing is temporarily unavailable');
    }
    const started = performance.now();
    const trace = { interviewId: job.interviewId, jobId: job.id, kind: job.kind, endpoint };
    interviewTrace('ai.request', trace);
    try {
      const result = await callAIService<unknown>(endpoint, input, {
        timeoutMs: policy?.requestTimeoutMs ?? 30000, origin: policy?.origin, managedToken: policy?.token, jobId: job.id, offline: policy?.mode === 'offline',
      });
      interviewTrace('ai.response', { ...trace, ms: performance.now() - started, outcome: 'received' });
      return result;
    } catch (error) {
      interviewTrace('ai.response', { ...trace, ms: performance.now() - started, outcome: 'failed' });
      throw error;
    }
  };
}
function validateAI<T>(job: InterviewJob, validate: () => T) {
  const started = performance.now();
  try { return validate(); }
  finally {
    interviewTrace('ai.validated', { interviewId: job.interviewId, jobId: job.id, kind: job.kind, ms: performance.now() - started });
  }
}
async function claimScoped(scope: JobScope) {
  return prisma.$transaction(async tx => {
    const session = await lockInterview(tx, scope.interviewId, scope.ownerId);
    if (session.workflowVersion !== scope.version || session.workflowEpoch !== scope.epoch ||
        session.currentPrimaryIndex !== 0 || session.currentQuestionId || session.responseStartedAt ||
        session.activeElapsedMs !== 0 || session.finishRequested) return null;
    const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT id FROM "InterviewJob" WHERE id = ${scope.jobId} AND "interviewId" = ${scope.interviewId}
      AND "ownerId" = ${scope.ownerId} AND kind = ${scope.kind} AND epoch = ${scope.epoch}
      AND status = 'PENDING' AND attempts = 0 AND "availableAt" <= timezone('UTC', NOW())
      AND "leaseToken" IS NULL AND "leaseExpiresAt" IS NULL AND "errorCode" IS NULL AND "completedAt" IS NULL
      FOR UPDATE SKIP LOCKED`);
    if (!rows.length) return null;
    const target = { id: scope.jobId, interviewId: scope.interviewId, ownerId: scope.ownerId };
    const job = await tx.interviewJob.findUniqueOrThrow({ where: target });
    if (!eligible(session, job)) return null;
    const binding = await tx.interviewPreparation.findUnique({
      where: { interviewId: scope.interviewId, ownerId: scope.ownerId },
      select: { resumeVersionId: true, jdVersionId: true, snapshot: true },
    });
    if (!binding || binding.resumeVersionId || binding.jdVersionId ||
        !binding.snapshot || typeof binding.snapshot !== 'object' || Array.isArray(binding.snapshot) ||
        binding.snapshot.generalPractice !== true || binding.snapshot.pastedResume ||
        binding.snapshot.resume || binding.snapshot.jd) return null;
    const input = inputOf(job);
    if (scope.kind === 'PREPARE'
      ? input.practice?.answerMode !== 'TEXT' || input.dialogueMode !== 'professional'
      : input.primaryIndex !== 1 || input.retryQuestionId || !professional(session.blueprint) ||
        (session.blueprint as ObjectValue)?.practice?.answerMode !== 'TEXT') return null;
    if (await tx.question.count({ where: { interviewId: scope.interviewId, interview: { userId: scope.ownerId } } })) return null;
    const leased = await tx.interviewJob.update({
      where: target,
      data: {
        // A later global worker can settle an expired lease without making another request.
        status: 'RUNNING', attempts: 1, leaseToken: singleAttemptLease + randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 120000),
      },
    });
    return { job: leased, session };
  });
}
function eligible(session: Interview, job: InterviewJob) {
  const phase = { PREPARE: 'PREPARING', GENERATE: 'GENERATING', EVALUATE: 'EVALUATING', ADVANCE: 'DECIDING', REPHRASE: 'REPHRASING' }[job.kind];
  const prestart = job.kind === 'GENERATE' && (job.input as ObjectValue | null)?.prestart === true;
  return session.workflowManaged && session.pendingJobId === job.id && session.workflowEpoch === job.epoch &&
    session.workflowPhase === phase && (prestart ? usesPreparedStart(session.blueprint) && session.status === 'PREPARING' && !session.startedAt
      : job.kind === 'PREPARE' ? session.status === 'PREPARING' : session.status === 'IN_PROGRESS');
}
async function ownedLease(tx: Tx, job: InterviewJob) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT id FROM "InterviewJob" WHERE id = ${job.id} AND "ownerId" = ${job.ownerId}
    AND status = 'RUNNING' AND "leaseToken" = ${job.leaseToken} AND "leaseExpiresAt" > timezone('UTC', NOW()) FOR UPDATE`);
  return rows.length === 1;
}
async function perform(job: InterviewJob, session: Interview, requestAI: AIRequest = ai, assessmentSource: AssessmentSource = 'UNKNOWN') {
  const input = inputOf(job);
  const binding=await prisma.interviewPreparation.findUnique({where:{interviewId:session.id,ownerId:job.ownerId}});
  const prepared=binding?.snapshot as ObjectValue|undefined;
  const grounding=prepared?compactGrounding(prepared.pastedResume&&session.resumeProfile?{...prepared,resume:{versionId:session.id,claims:provenance(session.resumeProfile as ObjectValue,session.resumeText).filter(c=>c.origin==='EXTRACTED')}}:prepared):undefined;
  if (job.kind === 'PREPARE') {
    const profile = profileContract(prepared&&!prepared.pastedResume?(prepared.resume?.profile??emptyProfile()):await requestAI('/resume/analyze', { text: session.resumeText }));
    const plan = blueprintContract(input.practice?practicePlan(session.jobTitle,input.experienceLevel,input.practice):input.rounds?roundPlan(session.jobTitle,input.experienceLevel,input.rounds):await requestAI('/interview/plan', { target_role: session.jobTitle, experience_level: input.experienceLevel, resume_profile: profile, ...(grounding?{grounding,primary_questions:input.primaryQuestions??10}:{}) }));
    if(grounding&&!input.rounds&&!input.practice&&(plan.total_questions!==(input.primaryQuestions??10)||!['Role Fundamentals','Project Deep Dive','Behavioral and Collaboration'].every(name=>plan.sections.some((s:any)=>s.name===name))))throw new AIServiceError(502,'Invalid grounded plan coverage');
    if (plan.target_role !== session.jobTitle || plan.experience_level !== input.experienceLevel) throw new AIServiceError(502, 'Invalid plan identity');
    delete plan.dialoguePolicy;if(!input.rounds&&!input.practice)delete plan.interactiveVersion;
    if(!input.practice)delete plan.practice; // Mode policy must never originate in provider output.
    delete plan.sqlWorkspace;if(input.sqlWorkspace)plan.sqlWorkspace=input.sqlWorkspace;
    delete plan.intelligence;if(input.intelligence)plan.intelligence=input.intelligence;
    delete plan.startPolicy;if(input.prepareFirstQuestion)plan.startPolicy=preparedStartPolicy;
    delete plan.assessmentSource;
    if (assessmentSource !== 'UNKNOWN') plan.assessmentSource = assessmentSource;
    if(input.dialogueMode==='professional')plan.dialoguePolicy={...dialoguePolicy};
    return { profile, plan };
  }
  const plan = blueprintContract(session.blueprint);
  const profile = profileContract(session.resumeProfile);
  const questions = await prisma.question.findMany({ where: { interviewId: session.id, interview: { userId: job.ownerId } }, orderBy: { sequence: 'asc' } });
  const previous = questions.map(q => q.content);
  const dialogueEvents=professional(plan)?await prisma.interviewEvent.findMany({where:{interviewId:session.id,interview:{userId:job.ownerId}},orderBy:{sequence:'asc'}}):[];
  const language=async(intent:string,section:any,current?:any,focus?:any,clarification?:string)=>{
    const request=turnRequest({intent,session,section,questions,events:dialogueEvents,grounding,current,focus,clarification});
    const raw = await requestAI('/interview/dialogue-turn', request);
    return validateAI(job, () => {
      const result = validateTurn(raw, request, previous);
      scopedQuestion(plan, section, result.generated);
      return result;
    });
  };
  if (job.kind === 'GENERATE') {
    if(input.retryQuestionId){
      const q=questions.find(q=>q.id===input.retryQuestionId);
      if(!coaching(plan)||!q||q.id!==session.currentQuestionId||!q.evaluation||!q.answerText||questions.filter(v=>v.workflowPrimaryIndex===q.workflowPrimaryIndex&&v.kind!=='PRIMARY').length>=session.maxFollowups)throw new WorkflowError(409,'Retry context changed');
      return{generated:{question:q.content,topic:q.topic,section_name:q.sectionName,difficulty:q.difficulty},primaryIndex:q.workflowPrimaryIndex,sectionIndex:q.sectionIndex,questionId:q.id,rootId:q.rootPrimaryId??q.id,retryAttempt:true,decision:{action:'follow_up',reason:'Explicit Practice retry; previous answer and evaluation retained'},dialogue:{intent:'RETRY_ANSWER',origin:'SERVER_POLICY',sourceQuestionId:q.id,policyVersion:intelligenceVersion}};
    }
    if (!Number.isInteger(input.primaryIndex) || input.primaryIndex !== session.currentPrimaryIndex + 1) throw new WorkflowError(409, 'Invalid primary cursor');
    const sectionIndex = sectionForPrimary(plan, input.primaryIndex);
    const section=effectiveSection(plan,plan.sections[sectionIndex],questions);
    if(sqlEnabled(plan)&&section.name==='SQL'){const p=sqlProblem(section.topics[0],section.difficulty);return{generated:{question:p.description+' What query would you use and why?',topic:p.topic,section_name:'SQL',difficulty:section.difficulty},primaryIndex:input.primaryIndex,sectionIndex,sqlProblem:p};}
    const kind=plan.interactiveVersion?kindFor(plan.sections[sectionIndex].name):null;
    if(kind){const p=problem(kind,session.jobTitle,section.difficulty);return{generated:{question:`For the ${session.jobTitle} role, ${p.title.toLowerCase()}: what requirements and trade-offs will guide your solution?`,topic:section.topics[0],section_name:section.name,difficulty:section.difficulty},primaryIndex:input.primaryIndex,sectionIndex};}
    if(professional(plan))return {...await language('PRIMARY',section),primaryIndex:input.primaryIndex,sectionIndex};
    const { startPolicy: _startPolicy, ...providerPlan } = plan;
    const generated = questionContract(await requestAI('/interview/question', { resume_profile: profile, blueprint: providerPlan, section_index: sectionIndex, previous_questions: previous.slice(-20), ...(grounding?{grounding}:{}) }), plan.sections[sectionIndex], previous);
    return { generated, primaryIndex: input.primaryIndex, sectionIndex };
  }
  const q = questions.find(q => q.id === input.questionId);
  if (!q || q.id !== session.currentQuestionId || q.workflowPrimaryIndex !== session.currentPrimaryIndex || q.sectionIndex === null) throw new WorkflowError(409, 'Question context changed');
  const dto = { question: q.content, topic: q.topic, section_name: q.sectionName, difficulty: q.difficulty };
  const section=effectiveSection(plan,plan.sections[q.sectionIndex],questions,q);
  scopedQuestion(plan,section,dto);
  const scope=practiceScope(plan,section);
  const interpreted=(evaluation:ObjectValue)=>{
    if(intelligent(plan))evaluation.interpretation=interpretation(evaluation,q.answerText!,dialogueEvents.some(e=>['interviewer.hint','candidate.retry_answer'].includes(e.type)&&(e.payload as any).rootQuestionId===(q.rootPrimaryId??q.id)));
    return evaluation;
  };
  if (job.kind === 'REPHRASE') {
    if (q.answerText !== null) throw new WorkflowError(409, 'Question already answered');
    if(professional(plan)){
      const prior=dialogueEvents.filter(e=>e.type==='interviewer.rephrase'&&(e.payload as any).questionId===q.id).map(e=>(e.payload as any).message);
      const request=turnRequest({intent:input.intent==='EXPLAIN_QUESTION'?'EXPLAIN_QUESTION':'REPHRASE',session,section,questions,events:dialogueEvents,grounding,current:q,clarification:input.request,priorRephrasings:prior});
      const turn=validateTurn(await requestAI('/interview/dialogue-turn',request),request,[q.content,...prior]);return{questionId:q.id,message:turn.generated.question,dialogue:turn.dialogue};
    }
    const prior = await prisma.interviewEvent.findMany({ where: { interviewId: session.id, interview: { userId: job.ownerId }, type: 'interviewer.rephrase', payload: { path: ['questionId'], equals: q.id } }, orderBy: { sequence: 'asc' } });
    const previous_rephrasings = prior.map(e => (e.payload as ObjectValue).message as string);
    const generated = questionContract(await requestAI('/interview/rephrase', { question: dto, previous_rephrasings }), plan.sections[q.sectionIndex], [q.content, ...previous_rephrasings]);
    return { questionId: q.id, message: generated.question };
  }
  if (job.kind === 'EVALUATE') {
    if (!q.answerText || q.evaluation !== null || q.score !== null) throw new WorkflowError(409, 'Answer context changed');
    if (input.answerTurnId || input.assessmentInputHash) {
      if (typeof input.answerTurnId !== 'string' || typeof input.assessmentInputHash !== 'string')
        throw new WorkflowError(409, 'Saved assessment lineage is incomplete');
      const accepted = await prisma.interviewEvent.findFirst({ where: { id: input.answerTurnId, interviewId: session.id,
        type: 'answer.accepted', interview: { userId: job.ownerId } } });
      const context = accepted?.payload as ObjectValue | undefined;
      if (context?.questionId !== q.id || context?.assessmentInputHash !== input.assessmentInputHash ||
          assessmentInputHash(q, q.answerText) !== input.assessmentInputHash)
        throw new WorkflowError(409, 'Saved assessment input changed');
    }
    const kind=plan.interactiveVersion?kindFor(q.sectionName??''):null;
    if(!kind&&intelligent(plan)&&q.sectionName!=='SQL'&&noLanguageEvidence(q.answerText))
      return {questionId:q.id,abstention:'NO_LANGUAGE_EVIDENCE'};
    if(kind){
      const raw=await requestAI('/interview/evaluate-artifact',{question:dto,answer:q.answerText,round:kind,rubric_version:artifactRubric,prompt_version:artifactPrompt,...(scope?{practice_scope:scope}:{})});
      return {questionId:q.id,assessmentSource,evaluation:interpreted(artifactEvaluation(raw,q.answerText,kind))};
    }
    const raw=await requestAI(professional(plan)?'/interview/evaluate-conversation':grounding?'/interview/evaluate-grounded':'/interview/evaluate', { question: dto, answer: q.answerText, ...(professional(plan)?{round:roundFor(q.sectionName??'',false,!!scope),rubric_version:dialoguePolicy.rubricVersion,prompt_version:dialoguePolicy.evaluationPromptVersion}:{}),...(scope?{practice_scope:scope}:{}) });
    const evaluation = validateAI(job, () => professional(plan)
      ? calibratedEvaluation(raw,q.answerText!,roundFor(q.sectionName??'',false,!!scope),q.content)
      : grounding ? groundedEvaluation(raw,q.answerText!) : evaluationContract(raw));
    return { questionId: q.id, assessmentSource, evaluation:interpreted(evaluation) };
  }
  if (job.kind !== 'ADVANCE') throw new WorkflowError(409, 'Unknown job kind');
  const decisionStarted = performance.now();
  let decision: ObjectValue = { action: 'advance', reason: input.abstained?'No assessable language was submitted':'Candidate skipped this question', focus_area: null,...(intelligent(plan)?{interpretation:'UNANSWERED',advisory:true,policyVersion:intelligenceVersion}:{}) };
  const used = questions.filter(item => item.workflowPrimaryIndex === q.workflowPrimaryIndex && item.kind !== 'PRIMARY').length;
  if (!input.skipped&&!input.abstained) {
    if (!q.answerText) throw new WorkflowError(409, 'Question has no answer');
    const evaluation = evaluationContract(q.evaluation);
    decision = intelligent(plan)?adaptiveDecision(q.evaluation,used,session.maxFollowups,session.durationSeconds-elapsed(session)/1000):decisionContract(await requestAI('/interview/next-action', { evaluation, followups_used: used, max_followups: session.maxFollowups }), evaluation, used, session.maxFollowups);
  }
  interviewTrace('decision.computed', { interviewId: job.interviewId, jobId: job.id, kind: job.kind,
    ms: performance.now() - decisionStarted, outcome: decision.action });
  if (session.finishRequested || elapsed(session) >= session.durationSeconds * 1000) return { questionId: q.id, decision, finish: session.finishRequested ? 'USER_FINISH' : 'TIME_LIMIT' };
  if (decision.action !== 'advance') {
    if(professional(plan)){
      const evaluation=groundedEvaluation(q.evaluation,q.answerText!);const index=intelligent(plan)?evaluation.interpretation.focusIndex:0;const annotation=evaluation.evidence.find((e:any)=>e.kind==='improvement'&&e.index===index);
      if(!annotation)throw new AIServiceError(502,'Missing probe evidence');
      const focus={dimension:annotation.dimension,quote:annotation.quote,improvement:evaluation.improvements[index]};
      const turn=await language(decision.action==='clarify'?'CLARIFY_ANSWER':'FOLLOW_UP',section,q,focus);
      return {questionId:q.id,decision,...turn,primaryIndex:q.workflowPrimaryIndex,sectionIndex:q.sectionIndex,rootId:q.rootPrimaryId??q.id};
    }
    const generated = questionContract(await requestAI('/interview/follow-up', { original_question: dto, candidate_answer: q.answerText, evaluation: q.evaluation, followups_used: used, max_followups: session.maxFollowups, previous_questions: previous.slice(-20) }), plan.sections[q.sectionIndex], previous);
    return { questionId: q.id, decision, generated, primaryIndex: q.workflowPrimaryIndex, sectionIndex: q.sectionIndex, rootId: q.rootPrimaryId ?? q.id };
  }
  return { questionId: q.id, decision, ...(session.currentPrimaryIndex >= plan.total_questions ? { finish: 'PLAN_EXHAUSTED' } : { nextPrimary: session.currentPrimaryIndex + 1 }) };
}

async function saveQuestion(tx: Tx, session: Interview, result: ObjectValue, followup = false) {
  const maximum = await tx.question.aggregate({ where: { interviewId: session.id, interview: { userId: session.userId } }, _max: { sequence: true } });
  const q = await tx.question.create({ data: { interviewId: session.id, content: result.generated.question.trim(),
    topic: result.generated.topic, difficulty: result.generated.difficulty, sectionName: result.generated.section_name,
    sequence: (maximum._max.sequence ?? 0) + 1, kind: followup ? (result.decision?.action==='clarify'?'CLARIFICATION':'FOLLOW_UP') : 'PRIMARY',
    parentQuestionId: followup ? result.questionId : null, rootPrimaryId: followup ? result.rootId : null,
    workflowPrimaryIndex: result.primaryIndex, sectionIndex: result.sectionIndex,
  } });
  if (!followup) await tx.question.update({ where: { id: q.id, interviewId: session.id, interview: { userId: session.userId } }, data: { rootPrimaryId: q.id } });
  return q;
}

function questionMetadata(session: Interview, result: ObjectValue, sectionName: string | null, difficulty: string | null, followup = false) {
  const kind = !followup && (session.blueprint as ObjectValue).interactiveVersion ? kindFor(sectionName ?? '') : null;
  return { ...(result.sqlProblem ? { sqlProblem: result.sqlProblem } : {}),
    ...(kind ? { problem: problem(kind, session.jobTitle, difficulty!) } : {}),
    ...(result.dialogue ? { dialogue: result.dialogue } : {}) };
}

async function installQuestion(tx: Tx, session: Interview, result: ObjectValue, followup = false) {
  const q = await saveQuestion(tx, session, result, followup);
  await tx.interview.update({ where: { id: session.id, userId: session.userId }, data: {
    currentQuestionId: q.id, currentPrimaryIndex: result.primaryIndex, workflowPhase: 'AWAITING_ANSWER', pendingJobId: null, responseStartedAt: new Date(),
  } });
  if(professional(session.blueprint)){
    const previous=await tx.question.findFirst({where:{interviewId:session.id,interview:{userId:session.userId},id:{not:q.id}},orderBy:{sequence:'desc'}});
    if(followup&&previous?.answerText){const accepted=await tx.interviewEvent.findFirst({where:{interviewId:session.id,type:'answer.accepted',payload:{path:['questionId'],equals:previous.id}},orderBy:{sequence:'desc'}});const ack=acknowledgment(previous.answerText);await events(tx,session,[{type:'interviewer.acknowledgment',payload:{message:ack.message,questionId:previous.id,quote:ack.quote,dialogueVersion:dialoguePolicy.version,intent:'ACKNOWLEDGE',sourceEventIds:accepted?[accepted.id]:[],origin:'SERVER_POLICY'}}]);}
    if (!followup && previous?.sectionName !== q.sectionName)
      await events(tx,session,[{type:'interviewer.transition',payload:{sectionIndex:result.sectionIndex,message:transition((session.blueprint as any).sections[result.sectionIndex],previous?.sectionName??null),dialogueVersion:dialoguePolicy.version,intent:'TRANSITION',origin:'SERVER_POLICY'}}]);
  }else if (!followup) await events(tx, session, [{ type: 'interviewer.transition', payload: { sectionIndex: result.sectionIndex, message: `Let's continue with ${q.sectionName}.` } }]);
  await events(tx, session, [{ type: 'question.ready', payload: { questionId: q.id, kind: q.kind,
    primaryIndex: result.primaryIndex, content: q.content, ...questionMetadata(session, result, q.sectionName, q.difficulty, followup) } }]);
}

async function commit(job: InterviewJob, result: ObjectValue) {
  return prisma.$transaction(async tx => {
    const session = await lockInterview(tx, job.interviewId, job.ownerId);
    if (!await ownedLease(tx, job)) return false;
    if (!eligible(session, job)) {
      await tx.interviewJob.update({ where: { id: job.id }, data: { status: 'CANCELLED', completedAt: new Date() } }); return false;
    }
    // Finish the current job before terminal completion cancels remaining work.
    await tx.interviewJob.update({ where: { id: job.id }, data: { status: 'SUCCEEDED', completedAt: new Date(), leaseToken: null, errorCode: null } });
    if (job.kind === 'PREPARE') {
      const prestart = usesPreparedStart(result.plan);
      await tx.interview.update({ where: { id: session.id, userId: job.ownerId }, data: { resumeProfile: json(result.profile), blueprint: json(result.plan),
        ...(prestart ? {} : { status: 'READY', workflowPhase: 'READY', pendingJobId: null }) } });
      if (prestart) await enqueue(tx, session, 'GENERATE', { primaryIndex: 1, prestart: true });
      else await events(tx, session, [{ type: 'interview.ready', payload: { totalQuestions: result.plan.total_questions } }]);
    } else if (job.kind === 'GENERATE' && inputOf(job).prestart === true) {
      const first = await saveQuestion(tx, session, result);
      await tx.interviewJob.update({ where: { id: job.id, interviewId: session.id, ownerId: job.ownerId },
        data: { input: json({ ...inputOf(job), prepared: {
          questionId: first.id, metadata: questionMetadata(session, result, first.sectionName, first.difficulty),
        } }) } });
      await tx.interview.update({ where: { id: session.id, userId: job.ownerId }, data: {
        status: 'READY', workflowPhase: 'READY', pendingJobId: null,
      } });
      await events(tx, session, [{ type: 'interview.ready', payload: { totalQuestions: (session.blueprint as ObjectValue).total_questions } }]);
    } else if (job.kind === 'GENERATE') await installQuestion(tx, session, result,!!result.retryAttempt);
    else if (job.kind === 'REPHRASE') {
      await tx.interview.update({ where: { id: session.id, userId: job.ownerId }, data: { workflowPhase: 'AWAITING_ANSWER', pendingJobId: null, responseStartedAt: new Date() } });
      await events(tx, session, [{ type: 'interviewer.rephrase', payload: result }]);
    }
    else if (job.kind === 'EVALUATE') {
      const input = inputOf(job);
      const question = await tx.question.findFirst({ where: { id: result.questionId, interviewId: session.id, interview: { userId: job.ownerId } } });
      if (!question?.answerText || question.id !== input.questionId || (input.assessmentInputHash &&
          assessmentInputHash(question, question.answerText) !== input.assessmentInputHash))
        throw new WorkflowError(409, 'Saved assessment input changed before commit');
      if(result.abstention){
        await events(tx,session,[{type:'evaluation.abstained',payload:{questionId:question.id,answerTurnId:input.answerTurnId,reason:result.abstention}}]);
        if(session.finishRequested)await complete(tx,session,'USER_FINISH');
        else await enqueue(tx,session,'ADVANCE',{questionId:question.id,abstained:true});
      }else{
      const saved = await tx.question.updateMany({ where: { id: result.questionId, interviewId: session.id, interview: { userId: job.ownerId }, evaluation: { equals: Prisma.DbNull }, score: null }, data: { score: result.evaluation.total_score, feedback: result.evaluation.feedback, evaluation: json(result.evaluation) } });
      if (saved.count !== 1) throw new WorkflowError(409, 'Answer evaluation was already committed');
      await events(tx, session, [{ type: 'evaluation.ready', payload: { questionId: result.questionId, jobId: job.id,
        assessmentSource: result.assessmentSource, answerTurnId: input.answerTurnId, assessmentInputHash: input.assessmentInputHash,
        evaluationHash: hash(result.evaluation) } }]);
      if (session.finishRequested) await complete(tx, session, 'USER_FINISH');
      else if(coaching(session.blueprint)){
        await tx.interview.update({where:{id:session.id,userId:job.ownerId},data:{workflowPhase:'REVIEW',pendingJobId:null,responseStartedAt:null}});
        await events(tx,session,[{type:'interviewer.feedback',payload:{questionId:result.questionId,message:result.evaluation.feedback,interpretation:result.evaluation.interpretation,policyVersion:intelligenceVersion}}]);
      }
      else await enqueue(tx, session, 'ADVANCE', { questionId: result.questionId });
      }
    } else {
      await tx.question.updateMany({ where: { id: result.questionId, interviewId: session.id, interview: { userId: job.ownerId } }, data: { decision: json(result.decision) } });
      await events(tx, session, [{ type: 'decision.committed', payload: { questionId: result.questionId, action: result.decision.action } }]);
      if (result.finish) await complete(tx, session, result.finish);
      else if (result.generated) await installQuestion(tx, session, result, true);
      else await enqueue(tx, session, 'GENERATE', { primaryIndex: result.nextPrimary });
    }
    await tx.interview.update({ where: { id: session.id, userId: job.ownerId }, data: { workflowVersion: { increment: 1 } } });
    return true;
  });
}

async function fail(job: InterviewJob, error: unknown, exhausted = false) {
  const transient = error instanceof AIServiceError && (error.statusCode === 503 || error.retryable);
  const reserved = job.leaseToken?.startsWith(singleAttemptLease);
  const retry = !exhausted && !reserved && transient && job.attempts < 3;
  const code = reserved && (exhausted || transient) ? 'PROVIDER_OUTCOME_UNCERTAIN'
    : exhausted ? 'LEASE_EXHAUSTED' : error instanceof ProviderBudgetError ? 'PROVIDER_BUDGET_EXHAUSTED'
    : error instanceof AIServiceError ? transient ? 'AI_UNAVAILABLE' : 'INVALID_AI_RESPONSE' : 'INVALID_WORKFLOW_CONTEXT';
  return prisma.$transaction(async tx => {
    const session = await lockInterview(tx, job.interviewId, job.ownerId);
    if (!await ownedLease(tx, job)) return false;
    if (!eligible(session, job)) {
      await tx.interviewJob.update({ where: { id: job.id }, data: { status: 'CANCELLED', completedAt: new Date() } }); return false;
    }
    await tx.interviewJob.update({ where: { id: job.id }, data: { status: retry ? 'PENDING' : 'FAILED', errorCode: code, leaseToken: null,
      availableAt: new Date(Date.now() + Math.max(1000 * 2 ** (job.attempts - 1) + randomInt(251), error instanceof AIServiceError ? error.retryAfterMs : 0)), completedAt: retry ? null : new Date() } });
    await tx.interview.update({ where: { id: session.id, userId: job.ownerId }, data: { workflowVersion: { increment: 1 }, ...(retry ? {} : { workflowPhase: 'JOB_FAILED' }) } });
    await events(tx, session, [{ type: retry ? 'job.retry_scheduled' : 'job.failed', payload: { operationId: job.id, code } }]);
    return true;
  });
}

export async function processScopedInterviewJob(scope: JobScope, firstDialogue?: (input: unknown) => Promise<unknown>) {
  if (!['PREPARE', 'GENERATE'].includes(scope.kind) || (scope.kind === 'GENERATE' && !firstDialogue))
    throw new WorkflowError(400, 'Invalid scoped operation');
  const claimed = await claimScoped(scope);
  if (!claimed) return 'NOT_CLAIMED';
  const { job, session } = claimed;
  let used = false;
  try {
    const result = await perform(job, session, async (endpoint, input) => {
      if (used || job.kind !== 'GENERATE' || endpoint !== '/interview/dialogue-turn' || !firstDialogue)
        throw new WorkflowError(409, 'AI operation outside scoped job');
      used = true;
      return firstDialogue(input);
    });
    if (job.kind === 'GENERATE' && !used) throw new WorkflowError(409, 'Expected first dialogue question');
    return await commit(job, result) ? 'SUCCEEDED' : 'STALE';
  } catch (error) {
    return await fail(job, error) ? 'FAILED' : 'STALE';
  }
}

export async function processInterviewBatch(limit = 10, policy?: LocalWorkerPolicy, beforeClaim?: () => boolean) {
  const totals = { succeeded: 0, failed: 0, stale: 0, expired: beforeClaim && !beforeClaim() ? 0 : await expireInterviews(policy?.scope) };
  for (let i = 0; i < Math.min(limit, 100); i++) {
    if ((beforeClaim && !beforeClaim()) || (policy && !policy.canDispatch())) break;
    const claimed = await claim(policy?.scope); if (!claimed) break;
    const { job, exhausted } = claimed;
    const trace = { interviewId: job.interviewId, jobId: job.id, kind: job.kind };
    interviewTrace('job.claimed', { ...trace, queueMs: Math.max(0, Date.now() - job.availableAt.getTime()) });
    try {
      if (exhausted) { await fail(job, null, true); totals.failed++; continue; }
      const session = await prisma.interview.findUnique({ where: { id: job.interviewId, userId: job.ownerId } });
      if (!session || !eligible(session, job)) { await fail(job, new WorkflowError(409, 'Stale job')); totals.stale++; continue; }
      const started = performance.now();
      const source = policy?.mode === 'offline' ? 'SIMULATED' : policy?.mode === 'provider' ? 'PROVIDER' : 'UNKNOWN';
      const result = await perform(job, session, workerRequest(job, policy), source);
      interviewTrace('job.executed', { ...trace, ms: performance.now() - started });
      const writing = performance.now();
      const committed = await commit(job, result);
      interviewTrace('job.committed', { ...trace, ms: performance.now() - writing, outcome: committed ? 'succeeded' : 'stale' });
      if (committed) totals.succeeded++; else totals.stale++;
    } catch (error) {
      await fail(job, error); totals.failed++;
      interviewTrace('job.failed', trace);
    }
  }
  return totals;
}
