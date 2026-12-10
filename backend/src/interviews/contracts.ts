import { AIServiceError } from '../lib/ai-client';
import { practiceConfig, practicePlan } from './modes';
import { intelligenceConfig } from './intelligence';
import { sqlQuery, sqlResult } from '../exercises/sql';

export class WorkflowError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export type ObjectValue = Record<string, any>;
const levels = ['student', 'intern', 'junior', 'mid', 'senior'];
const difficulties = ['easy', 'medium', 'hard'];
function invalid(): never { throw new AIServiceError(502, 'Invalid AI response contract'); }
function object(value: unknown): ObjectValue { if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(); return value as ObjectValue; }
function text(value: unknown, max = 5000, min = 0): string { if (typeof value !== 'string' || value.trim().length < min || value.length > max) invalid(); return value; }
function array(value: unknown, max = 200): any[] { if (!Array.isArray(value) || value.length > max) invalid(); return value; }
function strings(value: unknown, max = 200): string[] { return array(value, max).map(item => text(item, 2000)); }
function nullable(value: unknown): void { if (value !== null) text(value, 10000); }
export function profileContract(value: unknown): ObjectValue {
  const p = object(value);
  for (const key of ['name','email','phone','location','summary']) nullable(p[key]);
  for (const key of ['skills','achievements','certifications','links','participation']) strings(p[key]);
  const shapes: Record<string, { required: string[]; optional: string[]; lists?: string[] }> = {
    education: { required: ['institution'], optional: ['degree','field_of_study','start_date','end_date','grade'] },
    experience: { required: ['organization'], optional: ['role','start_date','end_date','description'] },
    projects: { required: ['name'], optional: ['description'], lists: ['technologies','concepts'] },
    volunteer_experience: { required: ['name'], optional: ['organization','date','description'] },
  };
  for (const [key, shape] of Object.entries(shapes)) for (const item of array(p[key], 100)) {
    const row = object(item);
    shape.required.forEach(key => text(row[key], 2000));
    shape.optional.forEach(key => nullable(row[key]));
    shape.lists?.forEach(key => strings(row[key]));
  }
  return p;
}
export function blueprintContract(value: unknown): ObjectValue {
  const p = object(value);
  text(p.target_role, 120, 3);
  if (!levels.includes(p.experience_level) || !difficulties.includes(p.overall_difficulty)) invalid();
  strings(p.focus_skills);
  const sections = array(p.sections, 20);
  if (!sections.length) invalid();
  let total = 0;
  for (const item of sections) {
    const s = object(item);
    text(s.name, 120, 1); text(s.objective, 2000, 1); strings(s.topics);
    if (!Number.isInteger(s.question_count) || s.question_count < 1 || s.question_count > 10 || !difficulties.includes(s.difficulty)) invalid();
    total += s.question_count;
  }
  if (!Number.isInteger(p.total_questions) || total !== p.total_questions || total < 1 || total > 30) invalid();
  return p;
}
export function questionContract(value: unknown, section: ObjectValue, previous: string[]): ObjectValue {
  const p = object(value);
  text(p.question, 500, 10); text(p.topic, 200, 1);
  if (p.section_name !== section.name || p.difficulty !== section.difficulty) invalid();
  const normalize = (value: string) => value.toLowerCase().trim().replace(/\s+/g, ' ');
  if (previous.some(item => normalize(item) === normalize(p.question))) invalid();
  return p;
}
export function evaluationContract(value: unknown): ObjectValue {
  const p = object(value); const s = object(p.scores);
  let total = 0;
  for (const [name, max] of Object.entries({ technical_accuracy: 4, completeness: 3, reasoning: 2, clarity: 1 })) {
    const n = s[name];
    if (!Number.isInteger(n) || n < 0 || n > max) invalid(); total += n;
  }
  if (p.total_score !== total) invalid();
  strings(p.strengths, 30); strings(p.improvements, 30); text(p.feedback, 10000, 10);
  return p;
}
export function decisionContract(value: unknown, evaluation: ObjectValue, used: number, max: number): ObjectValue {
  const p = object(value); text(p.reason, 2000, 5);
  const focus = evaluation.improvements.map((s: string) => s.trim()).find(Boolean);
  const expected = evaluation.total_score >= 8 || used >= max || !focus ? 'advance' : evaluation.total_score <= 4 ? 'clarify' : 'follow_up';
  if (p.action !== expected || (expected === 'advance' ? p.focus_area !== null : p.focus_area !== focus)) invalid();
  return p;
}
export function sectionForPrimary(plan: ObjectValue, primary: number): number {
  let covered = 0;
  for (let i = 0; i < plan.sections.length; i++) { covered += plan.sections[i].question_count; if (primary <= covered) return i; }
  throw new WorkflowError(409, 'Interview plan exhausted');
}

export function parseCommand(value: unknown): ObjectValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new WorkflowError(400, 'Command object required');
  const body = value as ObjectValue;
  const shapes: Record<string, string[]> = { prepare: ['experienceLevel','durationMinutes','maxFollowups','primaryQuestions','dialogueMode','rounds','mode','categories','topics','difficulty','answerMode','intelligenceMode','coachingEnabled','adaptiveDifficulty','sqlWorkspace','prepareFirstQuestion','goal'], save_sql:['questionId','baseRevision','query'], sql_attempt:['questionId','sqlRevisionId','result'], hint:['questionId'], continue:['questionId'], retry_answer:['questionId'], start: ['voice'], answer: ['questionId','answer','transcriptEventId','artifactEventId','sqlRevisionId'], save_artifact:['questionId','baseRevision','artifact'], run_code:['questionId','artifactEventId','observation'], clarify:['questionId','request'], rephrase: ['questionId'], repeat: ['questionId'], pause: [], resume: [], skip: ['questionId'], finish: [], cancel: [], retry: ['jobId'] };
  if (typeof body.type !== 'string' || !Object.hasOwn(shapes, body.type) || Object.keys(body).some(key => !['type','payload'].includes(key))) throw new WorkflowError(400, 'Invalid command type or fields');
  const payload = body.payload ?? {};
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || Object.keys(payload).some(key => !shapes[body.type]!.includes(key))) throw new WorkflowError(400, 'Invalid command payload');
  const fail = () => { throw new WorkflowError(400, 'Invalid command payload'); };
  if(body.type==='start'&&payload.voice!==undefined&&payload.voice!==true)fail();
  if(body.type==='prepare'){
    if(payload.sqlWorkspace!==undefined&&(payload.sqlWorkspace!==true||!['SQL_ONLY','CUSTOM'].includes(payload.mode)||payload.mode==='CUSTOM'&&!payload.categories?.includes('SQL')))fail();
    intelligenceConfig(payload);
    if(payload.mode!==undefined){const config=practiceConfig(payload);if(payload.sqlWorkspace&&practicePlan('SQL practice',payload.experienceLevel,config).sections.filter(s=>s.category==='SQL').reduce((n,s)=>n+s.question_count,0)!==1)fail();}
    else if(['categories','topics','difficulty','answerMode'].some(k=>payload[k]!==undefined))fail();
  }
  if(body.type==='save_sql'){sqlQuery(payload.query);if(!Number.isInteger(payload.baseRevision)||payload.baseRevision<0||payload.baseRevision>=50)fail();}
  if(body.type==='sql_attempt')sqlResult(payload.result);
  if(payload.sqlRevisionId!==undefined&&(typeof payload.sqlRevisionId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(payload.sqlRevisionId)))fail();
  if(body.type==='sql_attempt'&&!payload.sqlRevisionId)fail();
  if(payload.artifactEventId!==undefined&&(typeof payload.artifactEventId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(payload.artifactEventId)))fail();
  if(body.type==='run_code'&&!payload.artifactEventId)fail();
  if(body.type==='run_code'&&payload.observation!==undefined){const o=payload.observation;if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!['status','durationMs','stdout','error','engine','cases'].includes(k))||!['PASSED','FAILED','SYNTAX_ERROR','RUNTIME_ERROR','TIMEOUT','OUTPUT_LIMIT','UNAVAILABLE'].includes(o.status)||!Number.isFinite(o.durationMs)||typeof o.stdout!=='string'||!Array.isArray(o.cases))fail();}
  if(body.type==='save_artifact'&&(!Number.isInteger(payload.baseRevision)||payload.baseRevision<0||payload.baseRevision>=40))fail();
  if(body.type==='prepare'&&payload.goal!==undefined&&(!payload.mode||!['PRACTICE','MOCK_INTERVIEW'].includes(payload.goal)))fail();
  if(body.type==='prepare'&&payload.rounds!==undefined&&(!Array.isArray(payload.rounds)||!payload.rounds.length||payload.rounds.length>5||new Set(payload.rounds).size!==payload.rounds.length||payload.rounds.some((r:any)=>!['CODING','SYSTEM_DESIGN','TECHNICAL','PROJECT','BEHAVIORAL'].includes(r))||payload.dialogueMode!=='professional'||payload.primaryQuestions!==undefined))fail();
  if(payload.transcriptEventId!==undefined&&(typeof payload.transcriptEventId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(payload.transcriptEventId)))fail();
  if(body.type==='prepare'&&payload.dialogueMode!==undefined&&payload.dialogueMode!=='professional')fail();
  if(body.type==='clarify'&&payload.request!==undefined&&(typeof payload.request!=='string'||!payload.request.trim()||payload.request.length>250))fail();
  if(body.type==='prepare' && payload.primaryQuestions!==undefined && (!Number.isInteger(payload.primaryQuestions)||payload.primaryQuestions<(payload.mode===undefined?3:1)||payload.primaryQuestions>15))fail();
  if (body.type === 'prepare' && ((payload.prepareFirstQuestion !== undefined && typeof payload.prepareFirstQuestion !== 'boolean') || !levels.includes(payload.experienceLevel) ||
    (payload.durationMinutes !== undefined && (!Number.isInteger(payload.durationMinutes) || payload.durationMinutes < 10 || payload.durationMinutes > 90)) ||
    (payload.maxFollowups !== undefined && (!Number.isInteger(payload.maxFollowups) || payload.maxFollowups < 0 || payload.maxFollowups > 2)))) fail();
  for (const key of ['questionId','jobId']) if (shapes[body.type]!.includes(key) && (typeof payload[key] !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(payload[key]))) fail();
  if (body.type === 'answer' && (typeof payload.answer !== 'string' || !payload.answer.trim() || payload.answer.trim().length > 5000)) fail();
  return { type: body.type, payload: { ...payload, ...(body.type === 'answer' ? { answer: payload.answer.trim() } : {}) } };
}
export function canonical(value: any): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  return JSON.stringify(value);
}
