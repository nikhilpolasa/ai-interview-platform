import { z } from 'zod';
import { EvidenceReportSchema } from './Reports';

const id = z.string().min(1).max(128);
const nullableText = z.string().nullable();
export const UserSchema = z.object({ id, email: z.string(), name: nullableText, emailVerifiedAt: nullableText, emailVerificationRequired: z.boolean() });
const SessionSchema = z.object({ user: UserSchema, csrfToken: z.string().min(20) });
export type User = z.infer<typeof UserSchema>;
const Scores = z.object({ technical_accuracy: z.number().int().min(0).max(4), completeness: z.number().int().min(0).max(3), reasoning: z.number().int().min(0).max(2), clarity: z.number().int().min(0).max(1) });
export const Interpretation = z.object({version:z.literal('adaptive-text-v2'),classification:z.enum(['CORRECT','PARTIAL','INCORRECT','UNCLEAR']),advisory:z.literal(true),assisted:z.boolean(),focusIndex:z.number(),focusDimension:z.string().nullable(),focusQuote:z.string().nullable(),reasonCode:z.string()});
const Evaluation = z.object({interpretation:Interpretation.optional(), scores: Scores, total_score: z.number().int().min(0).max(10), strengths: z.array(z.string()), improvements: z.array(z.string()), feedback: z.string() }).refine(v => Object.values(v.scores).reduce((a,b) => a+b,0) === v.total_score);
const QuestionSchema = z.object({ id, content: z.string(), kind: z.string(), sequence: z.number().nullable(), answerText: nullableText, score: z.number().nullable(), feedback: nullableText, evaluation: Evaluation.nullable(), decision: z.unknown(), topic: nullableText, sectionName: nullableText, difficulty: nullableText, parentQuestionId: nullableText, rootPrimaryId: nullableText, workflowPrimaryIndex: z.number().nullable(), sectionIndex: z.number().nullable() });
const Practice = z.object({version:z.string(),mode:z.string(),goal:z.enum(['PRACTICE','MOCK_INTERVIEW']).optional(),categories:z.array(z.string()),topics:z.record(z.string(),z.array(z.string())),difficulty:z.string(),answerMode:z.enum(['TEXT','VOICE']),primaryQuestions:z.number()});
const Blueprint = z.object({assessmentSource:z.enum(['SIMULATED','PROVIDER']).optional(),sqlWorkspace:z.literal('sqlite-practice-v1').optional(),intelligence:z.object({version:z.literal('adaptive-text-v2'),coaching:z.boolean(),adaptiveDifficulty:z.boolean()}).optional(),practice:Practice.optional(), interactiveVersion:z.string().optional(), dialoguePolicy:z.object({version:z.string(),rubricVersion:z.string(),evaluationPromptVersion:z.string()}).optional(), total_questions: z.number().int().positive(), target_role: z.string(), experience_level: z.string(), sections: z.array(z.object({ name: z.string(), objective: z.string(), question_count: z.number(), difficulty: z.string() })) });
export const SnapshotSchema = z.object({ id, status: z.string(), jobTitle: z.string(), startedAt: nullableText, completedAt: nullableText, firstQuestionPrepared:z.boolean().optional(), processing:z.enum(['available','unavailable','disabled']).optional(), requestedAnswerMode:z.enum(['TEXT','VOICE']).nullable().optional(), capabilities:z.object({voice:z.object({available:z.boolean()})}).optional(), workflowManaged: z.boolean(), workflowVersion: z.number().int(), workflowPhase: z.string(), eventSequence: z.number().int(), currentQuestionId: nullableText, currentPrimaryIndex: z.number(), pendingJobId: nullableText, blueprint: Blueprint.nullable(), durationSeconds: z.number(), activeElapsedMs: z.number(), elapsedMs: z.number(), responseStartedAt: nullableText, maxFollowups: z.number(), finishRequested: z.boolean(), serverTime: z.string(), questions: z.array(QuestionSchema), operation: z.object({ id, kind: z.string(), status: z.string(), attempts: z.number(), availableAt: z.string(), errorCode: nullableText, createdAt:z.string().optional(),leaseExpiresAt:nullableText.optional(),observation:z.string().optional() }).nullable() });
export type Snapshot = z.infer<typeof SnapshotSchema>;
export type Question = Snapshot['questions'][number];
export const EventsSchema = z.object({ events: z.array(z.object({ id, sequence: z.number().int(), type: z.string(), payload: z.record(z.string(), z.unknown()), createdAt: z.string() })), nextCursor: z.number().int(), latestCursor: z.number().int() });
export type InterviewEvent = z.infer<typeof EventsSchema>['events'][number];
const Access=z.object({action:z.enum(['RESUME','DETAILS','PARTIAL','REPORT']),pdf:z.boolean(),partial:z.boolean()});
const HistoryItem = z.object({ id, jobTitle: z.string(), status: z.string(), createdAt: z.string(), completedAt: nullableText, workflowManaged: z.boolean(), workflowPhase: z.string(), currentPrimaryIndex: z.number(), durationSeconds: z.number(),reportAccess:Access.optional() });
export const HistorySchema = z.object({ items: z.array(HistoryItem), nextCursor: nullableText, counts: z.object({ total: z.number(), completed: z.number(), active: z.number() }) });
export type History = z.infer<typeof HistorySchema>;
export const ReportSchema = z.object({assessmentSource:z.enum(['SIMULATED','PROVIDER','MIXED','UNKNOWN']).optional(),followUpsAsked:z.number().int().nonnegative().optional(),practice:Practice.optional(), detail:EvidenceReportSchema.optional(), schemaVersion: z.number(), policyVersion: z.string(), reason: z.string(), plannedPrimaryQuestions: z.number(), primaryAsked: z.number(), questionsAsked: z.number(), answered: z.number(), evaluated: z.number(), unscored: z.number(), meanScore10: z.number().nullable(), scoringMethod: z.string(), evidence: z.array(z.object({ questionId: id, kind: z.string(), primaryIndex: z.number().nullable(), sectionIndex: z.number().nullable(), score: z.number().nullable(), answered: z.boolean() })) });
export type Report = z.infer<typeof ReportSchema>;
const ReportViewSchema=z.object({summary:ReportSchema,presentation:Access.extend({
  historicalMismatch:z.boolean(),role:z.string(),mode:z.string(),goal:z.string(),outcome:z.string(),date:z.string(),durationSeconds:z.number(),
  activeElapsedMs:z.number(),source:z.string(),sql:nullableText,followUps:z.number(),retries:z.number(),clarifications:z.number(),rephrases:z.number(),
  rows:z.array(z.object({id,question:z.string(),topic:nullableText,section:nullableText,kind:z.string(),label:z.string(),retry:z.boolean(),
    questionTurnId:nullableText,parentQuestionId:nullableText,rootQuestionId:nullableText,answer:nullableText,score:z.number().nullable(),feedback:nullableText,skipped:z.boolean()})),
  interactions:z.array(z.object({id,questionId:id,label:z.string(),text:z.string()})),
})});
export type ReportPresentation=z.infer<typeof ReportViewSchema>['presentation'];
export type HistoryFilter='active'|'completed'|'cancelled'|'assessed';
const Receipt = z.object({ interviewId: id, version: z.number().int(), operationId: nullableText, eventCursor: z.number().int() });
export type Command = { type: string; payload: Record<string, unknown> };
export type PendingCommand = { key: string; version: number; command: Command };
export class ApiError extends Error {
  constructor(public status: number, message: string, public retryable = false) { super(message); }
}
export class ApiClient {
  private csrf = '';
  clear() { this.csrf = ''; }
  async request<T>(path: string, schema: z.ZodType<T>, options: { method?: string; body?: unknown; rawBody?:Blob; signal?: AbortSignal; headers?: Record<string,string>; authenticated?: boolean } = {}): Promise<T> {
    const method = options.method ?? 'GET';
    let response: Response;
    try {
      response = await fetch('/api' + path, { method, credentials: 'include', signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
        headers: { ...(method === 'GET' ? {} : { 'Content-Type': 'application/json', ...(this.csrf ? { 'X-CSRF-Token': this.csrf } : {}) }), ...options.headers },
        ...(options.rawBody?{body:options.rawBody}:options.body === undefined ? {} : { body: JSON.stringify(options.body) }) });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ApiError(0, 'Connection interrupted. Your saved answers are safe. Please try again.', true);
    }
    let value: unknown;
    try { value = await response.json(); } catch {
      if(response.status===401&&options.authenticated!==false)window.dispatchEvent(new Event('aperture:expired'));
      throw new ApiError(response.ok?502:response.status||502,response.status>=500?'The interview is temporarily unavailable. Refresh to check your saved progress.':'The API returned an unreadable response. Refresh status before continuing.',true);
    }
    if (!response.ok) {
      if (response.status === 401 && options.authenticated !== false) window.dispatchEvent(new Event('aperture:expired'));
      const safe = z.object({ message: z.string() }).safeParse(value);
      throw new ApiError(response.status, safe.success ? safe.data.message : 'Unable to complete this request.', response.status === 429 || response.status >= 500);
    }
    const result = schema.safeParse(value);
    if (!result.success) throw new ApiError(502, 'The service returned an unexpected response. Please refresh before continuing.');
    return result.data;
  }
  async me(signal?: AbortSignal) { const result = await this.request('/auth/me', SessionSchema, { signal }); signal?.throwIfAborted(); this.csrf = result.csrfToken; return result.user; }
  async authenticate(mode: 'login'|'register', email: string, password: string, name?: string) {
    const result = await this.request('/auth/' + mode, SessionSchema, { method: 'POST', body: { email, password, ...(mode === 'register' && name ? { name } : {}) }, authenticated: false }); this.csrf = result.csrfToken; return result.user;
  }
  async logout() { await this.request('/auth/logout', z.object({ message: z.string() }), { method: 'POST', body: {} }); this.clear(); }
  snapshot(id: string, signal?: AbortSignal) { return this.request('/interviews/' + encodeURIComponent(id), SnapshotSchema, { signal }); }
  history(cursor?: string, signal?: AbortSignal, filter?:HistoryFilter) {
    const query=new URLSearchParams();
    if(cursor)query.set('cursor',cursor);
    if(filter)query.set('filter',filter);
    return this.request('/interviews'+(query.size?'?'+query:''),HistorySchema,{signal});
  }
  events(id: string, after: number, signal?: AbortSignal) { return this.request(`/interviews/${encodeURIComponent(id)}/events?after=${after}`, EventsSchema, { signal }); }
  report(id: string, signal?: AbortSignal) { return this.request(`/interviews/${encodeURIComponent(id)}/report`, ReportSchema, { signal }); }
  reportView(id:string,signal?:AbortSignal){return this.request(`/interviews/${encodeURIComponent(id)}/report/view`,ReportViewSchema,{signal});}
  async downloadReport(id:string,signal:AbortSignal){
    const response=await fetch(`/api/interviews/${encodeURIComponent(id)}/report/pdf`,{
      credentials:'include',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(22000)]),
    });
    if(!response.ok){
      if(response.status===401)window.dispatchEvent(new Event('aperture:expired'));
      const failure=await response.json().catch(()=>null);
      throw new ApiError(response.status,typeof failure?.message==='string'?failure.message:'PDF unavailable. Try again.');
    }
    if(!response.headers.get('Content-Type')?.startsWith('application/pdf'))throw new ApiError(502,'The download did not contain a PDF.');
    const name=response.headers.get('Content-Disposition')?.match(/filename="([A-Za-z0-9_-]+\.pdf)"/)?.[1]??'Aperture_Report.pdf';
    const url=URL.createObjectURL(await response.blob());
    const download=document.createElement('a');
    download.href=url;download.download=name;download.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  command(id: string, pending: PendingCommand, signal?: AbortSignal) { return this.request(`/interviews/${encodeURIComponent(id)}/commands`, Receipt, { method: 'POST', body: pending.command, signal, headers: { 'Idempotency-Key': pending.key, 'If-Match': `"${pending.version}"` } }); }
  async create(jobTitle: string, resumeText: string, signal?: AbortSignal) {
    const body = z.object({ jobTitle: z.string().trim().min(3).max(120), resumeText: z.string().trim().min(50).max(50000) }).parse({ jobTitle, resumeText });
    return this.request('/interviews', z.object({ interview: z.object({ id }) }), { method: 'POST', body, signal });
  }
  resend() { return this.request('/auth/email-verification/resend', z.object({ message: z.string() }), { method: 'POST', body: {} }); }
  delivery(signal?: AbortSignal) { return this.request('/auth/email/status', z.object({ delivery: z.object({ status: z.string(), failureCode: nullableText, createdAt: z.string(), completedAt: nullableText }).nullable(), note: z.string() }), { signal }); }
  recover(email: string) { return this.request('/auth/password-reset/request', z.object({ message: z.string() }), { method: 'POST', body: { email }, authenticated: false }); }
}
export const api = new ApiClient();
export const errorMessage = (error: unknown): string => error instanceof z.ZodError ? 'Please check the required fields and try again.' : error instanceof Error ? error.message : 'Something went wrong. Please try again.';
