import { sqlWorkspace } from '../exercises/sql';
import { Router, Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authContext } from '../auth/security';
import { elapsed, submitCommand, usesPreparedStart } from './service';
import { interviewTrace } from './telemetry';
import { WorkflowError } from './contracts';
import { workspace } from '../exercises/workspace';
import { modeOptions } from './modes';
import { assessment, intelligent } from './intelligence';
import { operationStatus } from './operation-status';
import { reportAvailability, reportView } from './report-view';
import { pdfFilename, renderReportPdf } from './report-pdf';

const route = (handler: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
  try { await handler(req, res); }
  catch (error) { if (error instanceof WorkflowError) res.status(error.status).json({ message: error.message }); else next(error); }
};
export const interviewWorkflowRouter = Router();
interviewWorkflowRouter.get('/:id/sql-workspace',route(async(req,res)=>{res.json(await sqlWorkspace(authContext(res).userId,String(req.params.id)));}));
interviewWorkflowRouter.get('/options',route(async(req,res)=>{
  res.json({...modeOptions(),voiceAvailable:!!req.app.locals.voice?.available(authContext(res).userId)});
}));
interviewWorkflowRouter.get('/:id/workspace',route(async(req,res)=>{const revision=req.query.revision;if(revision!==undefined&&(typeof revision!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(revision)))throw new WorkflowError(400,'Invalid revision');res.json(await workspace(authContext(res).userId,String(req.params.id),revision));}));
interviewWorkflowRouter.get('/', route(async (req, res) => {
  const ownerId = authContext(res).userId;
  const cursor = req.query.cursor;
  const filter = req.query.filter;
  const filters:Record<string,Prisma.InterviewWhereInput>={
    active:{OR:[{status:'PENDING'},{workflowManaged:true,status:{in:['PREPARING','READY','IN_PROGRESS','PAUSED']}}]},
    completed:{status:'COMPLETED'},cancelled:{status:'ABORTED'},
    assessed:{status:{in:['COMPLETED','ABORTED']},summary:{path:['evaluated'],gt:0}},
  };
  if(filter!==undefined&&(typeof filter!=='string'||!Object.hasOwn(filters,filter)))throw new WorkflowError(400,'Invalid history filter');
  const scope=typeof filter==='string'?filters[filter]:{};
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(cursor))) throw new WorkflowError(400, 'Invalid history cursor');
  const result = await prisma.$transaction(async tx => {
    const anchor = typeof cursor === 'string' ? await tx.interview.findUnique({ where: { id: cursor, userId: ownerId }, select: { id: true, createdAt: true } }) : null;
    if (cursor && !anchor) throw new WorkflowError(404, 'History cursor not found');
    const rows = await tx.interview.findMany({ where: { userId: ownerId, AND: [scope, ...(anchor ? [{ OR: [{ createdAt: { lt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { lt: anchor.id } }] }] : [])] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 21,
      select: { id: true, jobTitle: true, status: true, createdAt: true, completedAt: true, workflowManaged: true, workflowPhase: true, currentPrimaryIndex: true, durationSeconds: true } });
    const [total, completed, active] = await Promise.all([
      tx.interview.count({ where: { userId: ownerId } }), tx.interview.count({ where: { userId: ownerId, status: 'COMPLETED' } }),
      tx.interview.count({ where: { userId: ownerId, status: { in: ['PREPARING','READY','IN_PROGRESS','PAUSED'] } } }),
    ]);
    const items = rows.slice(0,20);
    const terminal=items.filter(row=>['COMPLETED','ABORTED'].includes(row.status)).map(row=>row.id);
    const receipts=terminal.length?await tx.$queryRaw<{id:string;reason:string;answered:number;evaluated:number;primaryAsked:number;plannedPrimaryQuestions:number;questionsAsked:number}[]>`
      SELECT id, summary->>'reason' AS reason, (summary->>'answered')::int AS answered,
       (summary->>'evaluated')::int AS evaluated, (summary->>'primaryAsked')::int AS "primaryAsked",
       (summary->>'plannedPrimaryQuestions')::int AS "plannedPrimaryQuestions", (summary->>'questionsAsked')::int AS "questionsAsked"
      FROM "Interview" WHERE "userId"=${ownerId} AND id IN (${Prisma.join(terminal)}) AND summary IS NOT NULL`:[];
    return { items:items.map(item=>({...item,reportAccess:reportAvailability(item.status,receipts.find(receipt=>receipt.id===item.id),item.workflowManaged)})),
      nextCursor: rows.length > 20 ? items.at(-1)!.id : null, counts: { total, completed, active } };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  res.json(result);
}));
interviewWorkflowRouter.post('/:id/commands', route(async (req, res) => {
  const key = req.get('Idempotency-Key');
  const match = req.get('If-Match')?.match(/^(?:"(0|[1-9]\d{0,9})"|(0|[1-9]\d{0,9}))$/);
  if (!key || !match) throw new WorkflowError(428, 'Valid Idempotency-Key and If-Match headers are required');
  const version = Number(match[1] ?? match[2]);
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key) || version > 2147483647) throw new WorkflowError(400, 'Invalid command headers');
  const started = performance.now();
  const interviewId = String(req.params.id);
  const ownerId = authContext(res).userId;
  const result = await submitCommand(ownerId, interviewId, key, version, req.body, !!req.app.locals.voice?.available(ownerId));
  const receipt = result.result as { version: number; operationId?: string };
  if (!result.replay) {
    interviewTrace('command.committed', { interviewId, jobId: receipt.operationId ?? undefined,
      version: receipt.version, kind: req.body.type, ms: performance.now() - started });
    if (receipt.operationId) req.app.locals.interviewWorker?.wake();
  }
  res.set('ETag', `"${(result.result as Record<string, unknown>).version}"`);
  if (result.replay) res.set('X-Idempotent-Replay', 'true');
  res.status(result.status).json(result.result);
}));

interviewWorkflowRouter.get('/:id', route(async (req, res) => {
  const ownerId = authContext(res).userId;
  const result = await prisma.$transaction(async tx => {
    const session = await tx.interview.findUnique({ where: { id: String(req.params.id), userId: ownerId }, select: {
      id: true, userId: true, preparation: { select: { createdAt: true } }, status: true, jobTitle: true, startedAt: true, completedAt: true,
      workflowManaged: true, workflowVersion: true, workflowPhase: true, eventSequence: true,
      currentQuestionId: true, currentPrimaryIndex: true, pendingJobId: true, blueprint: true,
      durationSeconds: true, activeElapsedMs: true, responseStartedAt: true, maxFollowups: true, finishRequested: true,
      questions: { orderBy: { sequence: 'asc' }, select: { id: true, content: true, kind: true, sequence: true,
        answerText: true, score: true, feedback: true, evaluation: true, decision: true,
        topic: true, sectionName: true, difficulty: true, parentQuestionId: true, rootPrimaryId: true, workflowPrimaryIndex: true, sectionIndex: true } },
    } });
    if (!session) throw new WorkflowError(404, 'Interview not found');
    const job = session.pendingJobId ? await tx.interviewJob.findFirst({ where: { id: session.pendingJobId, interviewId: session.id, ownerId }, select: { id: true, kind: true, status: true, attempts: true, availableAt: true, createdAt:true, leaseExpiresAt:true, errorCode: true, input:true } }) : null;
    const serverTime = new Date();
    const {input,...publicJob}=job??{input:null};
    const requested=(input as any)?.practice?.answerMode;
    const operation=job?{...publicJob,observation:operationStatus(job,serverTime)}:null;
    const { userId, preparation, ...snapshot } = session;
    const hideQuestions = usesPreparedStart(snapshot.blueprint) && !snapshot.startedAt;
    const firstQuestionPrepared = hideQuestions && snapshot.status === 'READY' && snapshot.questions.some(q => q.sequence === 1);
    if (hideQuestions) snapshot.questions = [];
    return { ...snapshot, operation, requestedAnswerMode:requested==='TEXT'||requested==='VOICE'?requested:null,
      firstQuestionPrepared,
      processing: req.app.locals.interviewWorker?.availability({ id: session.id, userId, admittedAt: preparation?.createdAt }),
      capabilities:{voice:{available:!!req.app.locals.voice?.available(ownerId)}},
      serverTime, elapsedMs: elapsed(session, serverTime) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  if((assessment(result.blueprint)&&(intelligent(result.blueprint)||(result.blueprint as any)?.practice?.goal==='MOCK_INTERVIEW'))&&!['COMPLETED','ABORTED'].includes(result.status)){
    result.questions=result.questions.map(q=>({...q,score:null,feedback:null,evaluation:null,decision:null}));
  }
  res.set('ETag', `"${result.workflowVersion}"`).json(result);
}));

interviewWorkflowRouter.get('/:id/events', route(async (req, res) => {
  const raw = req.query.after ?? '0';
  if (typeof raw !== 'string' || !/^\d{1,10}$/.test(raw) || Number(raw) > 2147483647) throw new WorkflowError(400, 'Invalid event cursor');
  const ownerId = authContext(res).userId;
  const result = await prisma.$transaction(async tx => {
    const session = await tx.interview.findUnique({ where: { id: String(req.params.id), userId: ownerId }, select: { eventSequence: true } });
    if (!session) throw new WorkflowError(404, 'Interview not found');
    if (Number(raw) > session.eventSequence) throw new WorkflowError(409, 'Event cursor is beyond this snapshot; reload the interview');
    const entries = await tx.interviewEvent.findMany({ where: { interviewId: String(req.params.id), interview: { userId: ownerId }, sequence: { gt: Number(raw) } }, orderBy: { sequence: 'asc' }, take: 100,
      select: { id: true, sequence: true, type: true, payload: true, createdAt: true } });
    const projected=entries.map(event=>/^(voice\.operation\.|voice\.delivery\.|voice\.(?:consent|connected|ended)$)/.test(event.type)?
      {...event,type:'voice.activity',payload:{}}:event);
    return { events: projected, nextCursor: entries.at(-1)?.sequence ?? Number(raw), latestCursor: session.eventSequence };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  res.json(result);
}));
interviewWorkflowRouter.get('/:id/jobs/:jobId', route(async (req, res) => {
  const job = await prisma.interviewJob.findFirst({ where: { id: String(req.params.jobId), interviewId: String(req.params.id), ownerId: authContext(res).userId },
    select: { id: true, kind: true, status: true, attempts: true, availableAt: true, errorCode: true, createdAt: true, completedAt: true } });
  if (!job) throw new WorkflowError(404, 'Operation not found');
  res.json(job);
}));
interviewWorkflowRouter.get('/:id/report', route(async (req, res) => {
  const session = await prisma.interview.findUnique({ where: { id: String(req.params.id), userId: authContext(res).userId }, select: { status: true, summary: true, workflowVersion: true } });
  if (!session) throw new WorkflowError(404, 'Interview not found');
  if (!session.summary || !['COMPLETED','ABORTED'].includes(session.status)) throw new WorkflowError(409, 'Durable summary is not ready');
  res.set('ETag', `"${session.workflowVersion}"`).json(session.summary);
}));

interviewWorkflowRouter.get('/:id/report/view',route(async(req,res)=>{
  res.set('Cache-Control','private, no-store').json(await reportView(authContext(res).userId,String(req.params.id)));
}));
interviewWorkflowRouter.get('/:id/report/pdf',route(async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const id=String(req.params.id);
  const report=await reportView(authContext(res).userId,id);
  if(!report.presentation.pdf)throw new WorkflowError(409,'This interview has no saved answers to export.');
  const controller=new AbortController();
  const abort=()=>controller.abort();
  res.once('close',abort);
  if(res.destroyed)abort();
  try{
    const pdf=await renderReportPdf(report,controller.signal);
    if(!controller.signal.aborted)res.set({
      'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${pdfFilename(report.presentation,id)}"`,
      'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",
      'Referrer-Policy':'no-referrer',
    }).send(pdf);
  }catch(error){if(!controller.signal.aborted)throw error;}
  finally{res.off('close',abort);}
}));
