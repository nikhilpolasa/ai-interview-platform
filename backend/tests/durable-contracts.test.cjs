const { test } = require('node:test');
const assert = require('node:assert/strict');
require('ts-node/register/transpile-only');
const { profileContract, blueprintContract, questionContract, evaluationContract, decisionContract, parseCommand, canonical } = require('../src/interviews/contracts');
const fixture = require('./fixtures/workflow.json');
test('job observations distinguish unclaimed work, scheduled retries and expired leases without mutating jobs',()=>{
  const {operationStatus}=require('../src/interviews/operation-status');
  const now=new Date('2026-11-15T00:00:30Z');
  const job={status:'PENDING',attempts:0,createdAt:new Date('2026-11-15T00:00:00Z'),availableAt:new Date('2026-11-15T00:00:00Z'),leaseExpiresAt:null};
  assert.equal(operationStatus(job,now),'DELAYED_UNCLAIMED');
  assert.equal(operationStatus({...job,availableAt:now},now),'QUEUED');
  assert.equal(operationStatus({...job,availableAt:new Date(now.getTime()+1000)},now),'QUEUED');
  assert.equal(operationStatus({...job,attempts:1,availableAt:new Date(now.getTime()+1000)},now),'RETRY_SCHEDULED');
  assert.equal(operationStatus({...job,status:'RUNNING',leaseExpiresAt:new Date(now.getTime()+1000)},now),'RUNNING');
  assert.equal(operationStatus({...job,status:'RUNNING',leaseExpiresAt:now},now),'LEASE_EXPIRED');
  assert.equal(operationStatus({...job,status:'FAILED'},now),'FAILED');
  assert.equal(job.status,'PENDING');assert.equal(job.leaseExpiresAt,null);
});
test('durable runtime contracts reject malformed nested profiles, plans, questions and scores', () => {
  assert.doesNotThrow(() => profileContract(fixture.profile));
  assert.doesNotThrow(() => blueprintContract(fixture.blueprint));
  for (const value of [{ skills: [] }, { ...fixture.profile, projects: [{ name: 'untyped' }] }, { ...fixture.profile, skills: [42] }]) assert.throws(() => profileContract(value));
  for (const value of [{ ...fixture.blueprint, sections: [] }, { ...fixture.blueprint, total_questions: 2 }, { ...fixture.blueprint, sections: [{ ...fixture.blueprint.sections[0], question_count: 1.5 }] }]) assert.throws(() => blueprintContract(value));
  assert.throws(() => questionContract({ ...fixture.question, difficulty: 'hard' }, fixture.blueprint.sections[0], []));
  assert.throws(() => questionContract(fixture.question, fixture.blueprint.sections[0], ['  ' + fixture.question.question.toUpperCase() + '  ']));
  assert.throws(() => evaluationContract({ ...fixture.evaluation, total_score: 8 }));
  assert.throws(() => evaluationContract({ ...fixture.evaluation, scores: { ...fixture.evaluation.scores, clarity: -1 } }));
});
test('adaptive result guards agree with shared Python policy boundary fixtures', () => {
  for (const entry of require('./fixtures/adaptive-cases.json')) {
    const evaluation = { ...fixture.evaluation, scores: entry.scores, total_score: Object.values(entry.scores).reduce((a,b) => a+b, 0), improvements: entry.improvements };
    const focus = entry.improvements.map(s => s.trim()).find(Boolean);
    const decision = { action: entry.action, reason: 'Shared policy fixture reason.', focus_area: entry.action === 'advance' ? null : focus };
    assert.doesNotThrow(() => decisionContract(decision, evaluation, entry.used, entry.max));
    assert.throws(() => decisionContract({ ...decision, action: entry.action === 'advance' ? 'clarify' : 'advance' }, evaluation, entry.used, entry.max));
  }
});
test('commands canonicalize harmless key order and reject ownership selectors/invalid fields', () => {
  assert.equal(canonical(parseCommand({ type: 'answer', payload: { questionId: 'q1', answer: '  a submitted answer  ' } })), canonical(parseCommand({ payload: { answer: 'a submitted answer', questionId: 'q1' }, type: 'answer' })));
  for (const value of [null, { type: 'unknown' }, { type: 'start', payload: { userId: 'forged' } }, { type: 'answer', payload: { questionId: 'q1', answer: '' } }, { type: 'prepare', payload: { experienceLevel: 'junior', maxFollowups: 3 } }, { type: 'retry', payload: {} }]) assert.throws(() => parseCommand(value));
});
