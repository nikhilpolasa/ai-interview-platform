import { createHash, randomUUID } from 'node:crypto';
import { Interview, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { canonical, ObjectValue, parseCommand, WorkflowError } from './contracts';
import { assessmentInputHash, detailedReport } from './evidence';
import { presentationEventTypes,presentationEvidence } from './report-view';
import { closing, dialoguePolicy, introduction, professional, transition } from './dialogue';
import { kindFor,problem } from '../exercises/catalog';
import { artifactAnswer,sourceHash,validateArtifact,validateCodeObservation } from '../exercises/artifacts';
import { unavailableExecution } from '../exercises/execution';
import { practiceConfig } from './modes';
import { clarificationOnly, coaching, hintFor, intelligenceConfig, intelligent, intelligenceVersion } from './intelligence';
import { sqlEnabled, sqlVersion, sqlQuery, sqlResult } from '../exercises/sql';
import { localScopeSql, type LocalInterviewScope } from './local-scope';

export type Tx = Prisma.TransactionClient;
export const json = (value: unknown) => value as Prisma.InputJsonValue;
export const preparedStartPolicy = 'prepared-first-question-v1';
export function usesPreparedStart(blueprint: unknown) {
  return (blueprint as ObjectValue | null)?.startPolicy === preparedStartPolicy;
}
export async function lockInterview(tx: Tx, id: string, ownerId: string): Promise<Interview> {
  const found = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT id FROM "Interview" WHERE id = ${id} AND "userId" = ${ownerId} FOR UPDATE`);
  if (!found.length) throw new WorkflowError(404, 'Interview not found');
  return tx.interview.findUniqueOrThrow({ where: { id, userId: ownerId } });
}
export async function events(tx: Tx, session: Interview, entries: Array<{ id?: string; type: string; payload: unknown }>) {
  if (!entries.length) return;
  await tx.interviewEvent.createMany({ data: entries.map((entry, index) => ({ id: entry.id, interviewId: session.id, sequence: session.eventSequence + index + 1, type: entry.type, payload: json(entry.payload) })) });
  session.eventSequence += entries.length;
  await tx.interview.update({ where: { id: session.id, userId: session.userId }, data: { eventSequence: session.eventSequence } });
}
export async function enqueue(tx: Tx, session: Interview, kind: string, input: unknown) {
  const job = await tx.interviewJob.create({ data: { interviewId: session.id, ownerId: session.userId, epoch: session.workflowEpoch, kind, input: json(input) } });
  const phase = { PREPARE: 'PREPARING', GENERATE: 'GENERATING', EVALUATE: 'EVALUATING', ADVANCE: 'DECIDING', REPHRASE: 'REPHRASING' }[kind];
  if (!phase) throw new Error('Unknown job kind');
  await tx.interview.update({ where: { id: session.id, userId: session.userId }, data: { pendingJobId: job.id, workflowPhase: phase, responseStartedAt: null } });
  return job;
}
export function elapsed(session: Pick<Interview,'status'|'workflowPhase'|'activeElapsedMs'|'responseStartedAt'>, now = new Date()): number {
  const started = session.status === 'IN_PROGRESS' && session.workflowPhase === 'AWAITING_ANSWER' && session.responseStartedAt;
  return Math.min(2147483647, session.activeElapsedMs + (started ? Math.max(0, now.getTime() - started.getTime()) : 0));
}
export async function complete(tx: Tx, session: Interview, reason: string, aborted = false) {
  if (usesPreparedStart(session.blueprint) && !session.startedAt) {
    await tx.question.deleteMany({ where: { interviewId: session.id, interview: { userId: session.userId }, workflowPrimaryIndex: 1 } });
  }
  const questions = await tx.question.findMany({ where: { interviewId: session.id, interview: { userId: session.userId } }, orderBy: { sequence: 'asc' } });
  const scored = questions.filter(q => q.score !== null);
  const evidence = questions.map(q => ({ questionId: q.id, kind: q.kind, primaryIndex: q.workflowPrimaryIndex, sectionIndex: q.sectionIndex, score: q.score, answered: q.answerText !== null }));
  const plan = session.blueprint as ObjectValue | null;
  const binding=await tx.interviewPreparation.findUnique({where:{interviewId:session.id,ownerId:session.userId}});
  const detail=binding||professional(plan)?await detailedReport(tx,session,questions,(binding?.snapshot??{}) as ObjectValue):undefined;
  const presentationEvents=await tx.interviewEvent.findMany({where:{interviewId:session.id,interview:{userId:session.userId},
    type:{in:presentationEventTypes}},orderBy:{sequence:'asc'},select:{id:true,type:true,payload:true}});
  const summary = { presentationEvidence:presentationEvidence(questions,presentationEvents,{evidence,detail}),schemaVersion: 1, policyVersion: intelligent(plan)?intelligenceVersion:'adaptive-v1', reason, ...(intelligent(plan)?{intelligence:plan!.intelligence,assistedAnswers:questions.filter(q=>(q.evaluation as any)?.interpretation?.assisted).length}:{}), ...(plan?.practice?{practice:plan.practice}:{}),
    plannedPrimaryQuestions: plan?.total_questions ?? 0, primaryAsked: questions.filter(q=>q.kind==='PRIMARY').length,
    followUpsAsked: questions.filter(q=>q.kind==='FOLLOW_UP'||q.kind==='CLARIFICATION').length,
    assessmentSource: detail?.assessmentSource??plan?.assessmentSource??'UNKNOWN',
    questionsAsked: questions.length, answered: questions.filter(q => q.answerText !== null).length,
    evaluated: scored.length, unscored: questions.length - scored.length,
    meanScore10: plan?.interactiveVersion?null:scored.length ? Math.round(scored.reduce((n, q) => n + q.score!, 0) / scored.length * 100) / 100 : null,
    scoringMethod: plan?.interactiveVersion?'Section-specific advisory rubrics are not combined. Code execution was unavailable; no test correctness is claimed.':(coaching(plan)?'Practice mean includes assisted retries and probes; it is not an independent assessment. ':'')+'Unweighted mean of evaluated questions, including probes; delivery metrics excluded.', evidence,
    ...(detail?{detail}:{}) };
  await tx.interviewJob.updateMany({ where: { interviewId: session.id, ownerId: session.userId, status: { in: ['PENDING','RUNNING'] } }, data: { status: 'CANCELLED', completedAt: new Date(), leaseToken: null } });
  await tx.interview.update({ where: { id: session.id, userId: session.userId }, data: {
    status: aborted ? 'ABORTED' : 'COMPLETED', workflowPhase: aborted ? 'ABORTED' : 'COMPLETED',
    pendingJobId: null, responseStartedAt: null, activeElapsedMs: elapsed(session),
    completedAt: new Date(), workflowEpoch: { increment: 1 }, summary: json(summary), finishRequested: false,
  } });
  await events(tx, session, [{ type: aborted ? 'interview.cancelled' : 'interview.completed', payload: { reason, message:professional(plan)?closing(summary.answered,summary.evaluated,reason,aborted):aborted ? 'Interview cancelled. Submitted work has been retained.' : 'Thank you. Your interview is complete and your summary is ready.',...(professional(plan)?{dialogueVersion:dialoguePolicy.version,intent:'CLOSE',origin:'SERVER_POLICY'}:{}) } }]);
}

export async function submitCommand(ownerId: string, id: string, key: string, expectedVersion: number, raw: unknown, voiceAvailable=false) {
  const command = parseCommand(raw);
  const digest = createHash('sha256').update(canonical(command)).digest('hex');
  return prisma.$transaction(async tx => {
    const session = await lockInterview(tx, id, ownerId);
    const receipt = await tx.interviewCommand.findUnique({ where: { interviewId_key: { interviewId: id, key } } });
    if (receipt) {
      if (receipt.requestHash !== digest) throw new WorkflowError(409, 'Idempotency key was used for different input');
      return { status: receipt.httpStatus, result: receipt.result, replay: true };
    }
    if (session.workflowVersion !== expectedVersion) throw new WorkflowError(412, 'Interview version changed; reload the snapshot');
    const { type, payload } = command;
    if (['COMPLETED','ABORTED'].includes(session.status)) throw new WorkflowError(409, 'Interview is terminal');
    const requireState = (condition: unknown, message: string) => { if (!condition) throw new WorkflowError(409, message); };
    let jobId: string | null = null;
    let accepted = 200;
    let extra:Record<string,unknown>={};
    if (type === 'prepare') {
      requireState(!session.workflowManaged && session.status === 'PENDING' && !session.blueprint && !session.resumeProfile && session.currentPrimaryIndex === 0, 'Durable mode requires a fresh unprepared interview');
      requireState(await tx.question.count({ where: { interviewId: id, interview: { userId: ownerId } } }) === 0, 'Existing questions cannot be reinterpreted');
      if (session.resumeText.trim().length < 50) throw new WorkflowError(400, 'Resume text requires at least 50 characters');
      if (session.jobTitle.trim().length < 3) throw new WorkflowError(400, 'Job title requires at least 3 characters');
      await tx.interview.update({ where: { id, userId: ownerId }, data: { workflowManaged: true, status: 'PREPARING', durationSeconds: (payload.durationMinutes ?? 30) * 60, maxFollowups: payload.maxFollowups ?? 1 } });
      if(payload.mode===undefined&&payload.primaryQuestions!==undefined && !await tx.interviewPreparation.findUnique({where:{interviewId:id,ownerId}}))throw new WorkflowError(400,'Question-count selection requires reviewed preparation inputs');
      jobId = (await enqueue(tx, session, 'PREPARE', { experienceLevel: payload.experienceLevel, ...(payload.prepareFirstQuestion===true ? { prepareFirstQuestion: true } : {}), ...(payload.sqlWorkspace?{sqlWorkspace:sqlVersion}:{}), ...(intelligenceConfig(payload)?{intelligence:intelligenceConfig(payload)}:{}), ...(payload.primaryQuestions===undefined?{}:{primaryQuestions:payload.primaryQuestions}),...(payload.dialogueMode?{dialogueMode:payload.dialogueMode}:{}),...(payload.rounds?{rounds:payload.rounds}:{}),...(payload.mode!==undefined?{practice:practiceConfig(payload)}:{}) })).id;
      accepted = 202;
    } else {
      requireState(session.workflowManaged, 'Use prepare on a fresh interview to enter durable mode');
      switch (type) {
        case 'hint':
        case 'continue':
        case 'retry_answer': {
          requireState(coaching(session.blueprint),'Practice coaching is disabled for this interview');
          requireState(session.status==='IN_PROGRESS'&&!session.pendingJobId&&session.currentQuestionId===payload.questionId,'Practice turn is not available');
          const q=await tx.question.findFirst({where:{id:payload.questionId,interviewId:id,interview:{userId:ownerId}}});requireState(q,'Question is unavailable');
          const timeRemaining=elapsed(session)<session.durationSeconds*1000;
          if(type==='continue'&&session.workflowPhase==='REVIEW'&&!timeRemaining){
            await complete(tx,session,'TIME_LIMIT');
            break;
          }
          requireState(timeRemaining,'Interview time limit reached');
          const root=q!.rootPrimaryId??q!.id;
          if(type==='hint'){
            requireState(['AWAITING_ANSWER','REVIEW'].includes(session.workflowPhase),'Hint is unavailable');
            requireState(await tx.interviewEvent.count({where:{interviewId:id,type:'interviewer.hint',payload:{path:['rootQuestionId'],equals:root}}})<1,'Hint budget reached');
            const section=(session.blueprint as any).sections[q!.sectionIndex!];
            await events(tx,session,[{type:'interviewer.hint',payload:{questionId:q!.id,rootQuestionId:root,message:hintFor(section.category,q!.topic),origin:'SERVER_POLICY',policyVersion:intelligenceVersion}}]);
          }else{
            requireState(session.workflowPhase==='REVIEW'&&q!.evaluation&&q!.answerText!==null,'Review a saved evaluation first');
            await tx.interview.update({where:{id,userId:ownerId},data:{activeElapsedMs:elapsed(session),responseStartedAt:null}});
            if(type==='retry_answer'){
              const used=await tx.question.count({where:{interviewId:id,workflowPrimaryIndex:q!.workflowPrimaryIndex,kind:{not:'PRIMARY'}}});requireState(used<session.maxFollowups,'Root follow-up/retry budget reached');
              await events(tx,session,[{type:'candidate.retry_answer',payload:{questionId:q!.id,rootQuestionId:root,policyVersion:intelligenceVersion}}]);
              jobId=(await enqueue(tx,session,'GENERATE',{primaryIndex:session.currentPrimaryIndex,retryQuestionId:q!.id})).id;
            }else jobId=(await enqueue(tx,session,'ADVANCE',{questionId:q!.id})).id;
            accepted=202;
          }
          break;
        }
        case 'save_sql':
        case 'sql_attempt': {
          requireState(sqlEnabled(session.blueprint)&&session.status==='IN_PROGRESS'&&session.workflowPhase==='AWAITING_ANSWER'&&!session.pendingJobId&&session.currentQuestionId===payload.questionId,'SQL workspace is not editable');
          requireState(elapsed(session)<session.durationSeconds*1000,'Interview time limit reached');
          const q=await tx.question.findFirst({where:{id:payload.questionId,interviewId:id,sectionName:'SQL',interview:{userId:ownerId}}});requireState(q,'SQL question unavailable');const root=q!.rootPrimaryId??q!.id;
          if(type==='save_sql'){
            const count=await tx.interviewEvent.count({where:{interviewId:id,type:'sql.saved',payload:{path:['rootQuestionId'],equals:root}}});requireState(count<50&&count===payload.baseRevision,'SQL revision changed or limit reached');
            await events(tx,session,[{type:'sql.saved',payload:{rootQuestionId:root,questionId:q!.id,revision:count+1,query:sqlQuery(payload.query),sourceHash:sourceHash(payload.query),version:sqlVersion}}]);
          }else{
            const revision=await tx.interviewEvent.findFirst({where:{id:payload.sqlRevisionId,interviewId:id,type:'sql.saved',payload:{path:['rootQuestionId'],equals:root}}});requireState(revision,'SQL revision unavailable');
            requireState(await tx.interviewEvent.count({where:{interviewId:id,type:'sql.attempt',payload:{path:['rootQuestionId'],equals:root}}})<30,'SQL attempt limit reached');
            await events(tx,session,[{type:'sql.attempt',payload:{rootQuestionId:root,questionId:q!.id,sqlRevisionId:revision!.id,queryHash:(revision!.payload as any).sourceHash,result:sqlResult(payload.result)}}]);
          }
          break;
        }
        case 'save_artifact':
        case 'run_code': {
          requireState(['IN_PROGRESS','PAUSED'].includes(session.status)&&session.workflowPhase==='AWAITING_ANSWER'&&!session.pendingJobId&&session.currentQuestionId===payload.questionId,'Workspace is not editable');
          const q=await tx.question.findFirst({where:{id:payload.questionId,interviewId:id,interview:{userId:ownerId}}});const kind=(session.blueprint as any)?.interactiveVersion?kindFor(q?.sectionName??''):null;requireState(q&&kind,'Not an interactive round');const root=q!.rootPrimaryId??q!.id;
          if(type==='save_artifact'){
            const rows=await tx.interviewEvent.findMany({where:{interviewId:id,type:'artifact.saved',payload:{path:['rootQuestionId'],equals:root}},orderBy:{sequence:'asc'}});
            requireState(rows.length<40&&await tx.interviewEvent.count({where:{interviewId:id,type:'artifact.saved'}})<100,'Artifact revision limit reached');
            if(rows.length!==payload.baseRevision)throw new WorkflowError(412,'Artifact revision changed; restore the latest before saving');
            const data=validateArtifact(payload.artifact,kind!);const revision=rows.length+1;
            const ready=await tx.interviewEvent.findFirst({where:{interviewId:id,type:'question.ready',payload:{path:['questionId'],equals:root}}});const frozen=(ready?.payload as any)?.problem;requireState(frozen,'Problem snapshot missing');
            await events(tx,session,[{type:'artifact.saved',payload:{rootQuestionId:root,kind,revision,data,sourceHash:sourceHash(data),problem:frozen}}]);extra={artifactRevision:revision};
          }else{
            requireState(kind==='CODING','Run Code requires a coding round');const artifact=await tx.interviewEvent.findFirst({where:{id:payload.artifactEventId,interviewId:id,type:'artifact.saved',interview:{userId:ownerId}}});requireState(artifact&&(artifact.payload as ObjectValue).rootQuestionId===root,'Artifact is not available');
            const attempts=await tx.interviewEvent.count({where:{interviewId:id,type:{in:['code.run.unavailable','code.run.browser']},payload:{path:['rootQuestionId'],equals:root}}});requireState(attempts<30,'Execution request limit reached');
            if(payload.observation!==undefined){const ready=await tx.interviewEvent.findFirst({where:{interviewId:id,type:'question.ready',payload:{path:['questionId'],equals:root}}});const frozen=(ready?.payload as any)?.problem;requireState(frozen,'Problem snapshot missing');const observation=validateCodeObservation(payload.observation,frozen,artifact);await events(tx,session,[{type:'code.run.browser',payload:{rootQuestionId:root,...observation}}]);extra={executionStatus:observation.status,provenance:observation.provenance};}
            else{await events(tx,session,[{type:'code.run.unavailable',payload:{rootQuestionId:root,artifactEventId:artifact!.id,...unavailableExecution(artifact!.payload)}}]);extra={executionStatus:'UNAVAILABLE'};}
          }
          break;
        }
        case 'repeat':
        case 'clarify':
        case 'rephrase': {
          requireState(session.status === 'IN_PROGRESS' && session.workflowPhase === 'AWAITING_ANSWER' && !session.pendingJobId && session.currentQuestionId === payload.questionId, 'Question is not awaiting a response');
          requireState(elapsed(session) < session.durationSeconds * 1000, 'Interview time limit reached');
          const question = await tx.question.findFirst({ where: { id: payload.questionId, interviewId: id, interview: { userId: ownerId }, answerText: null } });
          requireState(question, 'Question is not available');
          if(type==='clarify')requireState(professional(session.blueprint),'Clarification requires the professional dialogue policy');
          const used = await tx.interviewEvent.count({ where: { interviewId: id, type:professional(session.blueprint)&&type!=='repeat'?{in:['candidate.rephrase','candidate.clarify']}:'candidate.' + type, payload: { path: ['questionId'], equals: payload.questionId } } });
          requireState(used < (type === 'repeat' ? 3 : 2), 'Request limit reached for this question');
          await events(tx, session, [{ type: 'candidate.' + type, payload: { questionId: question!.id, message: type === 'repeat' ? 'Could you repeat the original question?' :type==='clarify'?(payload.request??'Could you clarify what this question asks, without giving the answer?'): 'Could you rephrase the question without changing what it asks?' } }]);
          if (type === 'rephrase'||type==='clarify') {
            await tx.interview.update({ where: { id, userId: ownerId }, data: { activeElapsedMs: elapsed(session), responseStartedAt: null } });
            jobId = (await enqueue(tx, session, 'REPHRASE', { questionId: question!.id,...(type==='clarify'?{intent:'EXPLAIN_QUESTION',request:payload.request??null}:{}) })).id; accepted = 202;
          } else await events(tx, session, [{ type: 'interviewer.repeat', payload: { questionId: question!.id, message: question!.content } }]);
          break;
        }
        case 'start':
          requireState(session.status === 'READY' && session.workflowPhase === 'READY' && !session.pendingJobId, 'Prepare the interview before starting');
          await tx.interview.update({ where: { id, userId: ownerId }, data: { status: 'IN_PROGRESS', startedAt: new Date() } });
          await events(tx, session, [{ type: 'interviewer.introduction', payload: { message:professional(session.blueprint)?introduction(session):'Welcome. We will work through your interview plan one question at a time. You may pause, skip, or finish at any time between questions.',...(professional(session.blueprint)?{dialogueVersion:dialoguePolicy.version,intent:'INTRODUCE',origin:'SERVER_POLICY'}:{}) } }]);
          if (usesPreparedStart(session.blueprint)) {
            const prepared = await tx.interviewJob.findFirst({
              where: { interviewId: id, ownerId, epoch: session.workflowEpoch, kind: 'GENERATE', status: 'SUCCEEDED',
                input: { path: ['prestart'], equals: true } },
              orderBy: { createdAt: 'desc' },
            });
            const saved = (prepared?.input as ObjectValue | undefined)?.prepared;
            const first = typeof saved?.questionId === 'string' ? await tx.question.findFirst({
              where: { id: saved.questionId, interviewId: id, interview: { userId: ownerId }, kind: 'PRIMARY',
                workflowPrimaryIndex: 1, sequence: 1, answerText: null },
            }) : null;
            if (!first || first.sectionIndex === null || session.currentPrimaryIndex !== 0 || session.currentQuestionId)
              throw new WorkflowError(409, 'The prepared first question is unavailable');
            const event = { ...saved.metadata, questionId: first.id, kind: first.kind, primaryIndex: 1, content: first.content };
            const section = (session.blueprint as ObjectValue).sections[first.sectionIndex];
            await events(tx, session, [
              { type: 'interviewer.transition', payload: { sectionIndex: first.sectionIndex, message: transition(section, null),
                ...(professional(session.blueprint) ? { dialogueVersion: dialoguePolicy.version, intent: 'TRANSITION', origin: 'SERVER_POLICY' } : {}) } },
              { type: 'question.ready', payload: event },
            ]);
            const voiceStart=payload.voice===true&&voiceAvailable&&(session.blueprint as ObjectValue).practice?.answerMode==='VOICE';
            await tx.interview.update({ where: { id, userId: ownerId }, data: {
              currentQuestionId: first.id, currentPrimaryIndex: 1, workflowPhase: 'AWAITING_ANSWER', responseStartedAt: new Date(Date.now()+(voiceStart?3000:0)),
            } });
            break;
          }
          jobId = (await enqueue(tx, session, 'GENERATE', { primaryIndex: 1 })).id; accepted = 202; break;
        case 'answer':
        case 'skip': {
          requireState(session.status === 'IN_PROGRESS' && session.workflowPhase === 'AWAITING_ANSWER' && !session.pendingJobId && session.currentQuestionId === payload.questionId, 'Question is not awaiting an answer');
          requireState(elapsed(session) < session.durationSeconds * 1000, 'Interview time limit reached');
          const question = await tx.question.findFirst({ where: { id: payload.questionId, interviewId: id, interview: { userId: ownerId } } });
          requireState(question && question.answerText === null && question.workflowPrimaryIndex !== null, 'Question has already advanced');
          if(type==='answer'&&professional(session.blueprint)&&clarificationOnly(payload.answer,question!.sectionName))
            throw new WorkflowError(422,'This reads like a request for clarification. Use the question controls, or edit the draft before submitting your answer.');
          await tx.interview.update({ where: { id, userId: ownerId }, data: { activeElapsedMs: elapsed(session), responseStartedAt: null } });
          const originalAnswer=payload.answer;
          const answerTurnId = type === 'answer' ? randomUUID() : undefined;
          let evaluationHash: string | undefined;
          let artifactSource:Record<string,unknown>={};
          if (type === 'answer') {
            if(sqlEnabled(session.blueprint)&&question!.sectionName==='SQL'){
              const root=question!.rootPrimaryId??question!.id;
              const revision=await tx.interviewEvent.findFirst({where:{id:payload.sqlRevisionId??'',interviewId:id,type:'sql.saved',payload:{path:['rootQuestionId'],equals:root}}});requireState(revision,'Save and select a SQL revision before submitting');
              const v=revision!.payload as any;if(v.sourceHash!==sourceHash(v.query))throw new WorkflowError(409,'SQL integrity check failed');
              const ready=await tx.interviewEvent.findFirst({where:{interviewId:id,type:'question.ready',payload:{path:['questionId'],equals:root}}});const p=(ready?.payload as any)?.sqlProblem;requireState(p,'SQL problem unavailable');
              if(payload.answer.length>800)throw new WorkflowError(400,'Explain SQL reasoning in 1–800 characters');
              payload.answer=`SQL problem ${p.id}@${p.version}; ${p.description}\nSchema: ${p.schema}\nCandidate SQL (browser execution untrusted, not server verified):\n${v.query}\nCandidate explanation:\n${payload.answer}`;
              const attempts=await tx.interviewEvent.findMany({where:{interviewId:id,type:'sql.attempt',payload:{path:['sqlRevisionId'],equals:revision!.id}},orderBy:{sequence:'asc'}});
              artifactSource={sqlRevisionId:revision!.id,sqlProblem:p,sqlAttemptIds:attempts.map(e=>e.id),sqlProvenance:'BROWSER_REPORTED_UNTRUSTED'};
            }else if(payload.sqlRevisionId)throw new WorkflowError(400,'SQL revision does not belong to this round');
            const kind=(session.blueprint as any)?.interactiveVersion?kindFor(question!.sectionName??''):null;if(kind){
              const a=await tx.interviewEvent.findFirst({where:{id:payload.artifactEventId??'',interviewId:id,type:'artifact.saved',interview:{userId:ownerId}}});const value=a?.payload as ObjectValue|undefined;
              requireState(a&&value?.rootQuestionId===(question!.rootPrimaryId??question!.id)&&value.kind===kind,'Save and select an artifact before answering');
              if(value!.sourceHash!==sourceHash(value!.data))throw new WorkflowError(409,'Artifact integrity check failed');
              artifactSource={artifactEventId:a!.id,artifactRevision:value!.revision,artifactSourceHash:value!.sourceHash};payload.answer=artifactAnswer(value,payload.answer);
            }else if(payload.artifactEventId)throw new WorkflowError(400,'Artifact does not belong to this round');
            await tx.question.update({ where: { id: question!.id, interviewId: id, interview: { userId: ownerId } }, data: { answerText: payload.answer } });
            evaluationHash = assessmentInputHash(question!, payload.answer);
            jobId = (await enqueue(tx, session, 'EVALUATE', { questionId: question!.id, answerTurnId, assessmentInputHash: evaluationHash })).id;
          } else {
            await tx.question.update({ where: { id: question!.id, interviewId: id, interview: { userId: ownerId } }, data: { decision: json({ action: 'advance', reason: 'Candidate skipped this question', focus_area: null,...(intelligent(session.blueprint)?{interpretation:'UNANSWERED',advisory:true,policyVersion:intelligenceVersion}:{}) }) } });
            jobId = (await enqueue(tx, session, 'ADVANCE', { questionId: question!.id, skipped: true })).id;
          }
          let voiceSource:Record<string,unknown>={};
          if(type==='answer'&&payload.transcriptEventId){
            const source=await tx.interviewEvent.findFirst({where:{id:payload.transcriptEventId,interviewId:id,type:'voice.transcript.final',interview:{userId:ownerId}}});
            const data=source?.payload as ObjectValue|undefined;
            if(!source||data?.questionId!==question!.id||data.redacted||typeof data.text!=='string')throw new WorkflowError(400,'Invalid voice transcript reference');
            voiceSource={transcriptEventId:source.id,inputMode:'VOICE',candidateCorrected:data.text!==originalAnswer};
          }
          await events(tx, session, [{ id: answerTurnId, type: type === 'answer' ? 'answer.accepted' : 'question.skipped',
            payload: { questionId: question!.id, ...(evaluationHash ? { assessmentInputHash: evaluationHash } : {}), ...voiceSource, ...artifactSource } }]);
          accepted = 202; break;
        }
        case 'pause':
          requireState(session.status === 'IN_PROGRESS' && (session.workflowPhase === 'AWAITING_ANSWER'||coaching(session.blueprint)&&session.workflowPhase==='REVIEW') && !session.pendingJobId, 'Pause is available between pending AI operations');
          await tx.interview.update({ where: { id, userId: ownerId }, data: { status: 'PAUSED', activeElapsedMs: elapsed(session), responseStartedAt: null } }); break;
        case 'resume':
          requireState(session.status === 'PAUSED', 'Interview is not paused');
          await tx.interview.update({ where: { id, userId: ownerId }, data: { status: 'IN_PROGRESS', responseStartedAt: session.workflowPhase==='AWAITING_ANSWER'?new Date():null } }); break;
        case 'finish':
          requireState(['IN_PROGRESS','PAUSED'].includes(session.status), 'Interview cannot finish in this state');
          if (session.workflowPhase === 'EVALUATING') {
            requireState(!session.finishRequested, 'Finish has already been requested');
            await tx.interview.update({ where: { id, userId: ownerId }, data: { finishRequested: true } });
            accepted = 202; jobId = session.pendingJobId;
          } else await complete(tx, session, 'USER_FINISH');
          break;
        case 'cancel': await complete(tx, session, 'USER_CANCEL', true); break;
        case 'retry': {
          requireState(session.workflowPhase === 'JOB_FAILED' && session.pendingJobId === payload.jobId, 'No matching failed operation');
          const failed = await tx.interviewJob.findFirst({ where: { id: payload.jobId, interviewId: id, ownerId, status: 'FAILED' } });
          requireState(failed, 'Failed operation not found');
          requireState(!['PROVIDER_BUDGET_EXHAUSTED','PROVIDER_OUTCOME_UNCERTAIN','INVALID_WORKFLOW_CONTEXT'].includes(failed!.errorCode ?? ''),
            'This operation cannot be retried from the interview');
          if(intelligent(session.blueprint)){
            const input=failed!.input as ObjectValue,logicalStep=failed!.kind+':'+String(input.questionId??input.retryQuestionId??input.primaryIndex??'prepare');
            requireState(await tx.interviewEvent.count({where:{interviewId:id,type:'job.manual_retry'}})<6&&await tx.interviewEvent.count({where:{interviewId:id,type:'job.manual_retry',payload:{path:['logicalStep'],equals:logicalStep}}})<2,'Manual retry budget exhausted');
            await events(tx,session,[{type:'job.manual_retry',payload:{logicalStep,failedJobId:failed!.id,policyVersion:intelligenceVersion}}]);
          }
          const { localProviderBudget: _reservations, ...retryInput } = failed!.input as ObjectValue;
          jobId = (await enqueue(tx, session, failed!.kind, retryInput)).id; accepted = 202; break;
        }
        default: throw new WorkflowError(400, 'Unsupported command');
      }
    }
    await tx.interview.update({ where: { id, userId: ownerId }, data: { workflowVersion: { increment: 1 } } });
    await events(tx, session, [{ type: 'command.' + type, payload: { operationId: jobId } }]);
    const result = { interviewId: id, version: session.workflowVersion + 1, operationId: jobId, eventCursor: session.eventSequence,...extra };
    await tx.interviewCommand.create({ data: { interviewId: id, ownerId, key, requestHash: digest, type, httpStatus: accepted, result: json(result) } });
    return { status: accepted, result, replay: false };
  });
}

export async function expireInterviews(scope?: LocalInterviewScope) {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ id: string; userId: string }>>(Prisma.sql`
      SELECT id,"userId" FROM "Interview" i WHERE "workflowManaged" AND status = 'IN_PROGRESS'
      AND "workflowPhase" = 'AWAITING_ANSWER' AND "responseStartedAt" IS NOT NULL
      AND "activeElapsedMs" + EXTRACT(EPOCH FROM (timezone('UTC', NOW()) - "responseStartedAt"))*1000 >= "durationSeconds"*1000
      ${localScopeSql(scope)}
      ORDER BY "responseStartedAt" LIMIT 20 FOR UPDATE SKIP LOCKED`);
    for (const row of rows) {
      const session = await lockInterview(tx, row.id, row.userId);
      if (session.workflowPhase!=='AWAITING_ANSWER' || elapsed(session) < session.durationSeconds * 1000) continue;
      await complete(tx, session, 'TIME_LIMIT');
      await tx.interview.update({ where: { id: row.id, userId: row.userId }, data: { workflowVersion: { increment: 1 } } });
    }
    return rows.length;
  });
}
