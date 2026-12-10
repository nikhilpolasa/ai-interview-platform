const {test}=require('node:test'),assert=require('node:assert/strict');require('ts-node/register/transpile-only');
const{dialogueContext,turnRequest,validateTurn,calibratedEvaluation,introduction,closing,transition}=require('../src/interviews/dialogue');const fixture=require('./fixtures/dialogue.cjs');
const profile=require('./fixtures/preparation.cjs');
function request(intent='PRIMARY'){
 const section={name:'Project Deep Dive',objective:'Explore the stated project without inventing experience.',topics:['Atlas'],difficulty:'medium'};
 return turnRequest({intent,session:{jobTitle:'Backend Engineer',blueprint:{experience_level:'junior',sections:[section]},durationSeconds:1800,activeElapsedMs:10000},section,questions:[],events:[],grounding:{candidate_claims:[{ref:'resume/projects/0/name',value:'Atlas',origin:'USER_PROVIDED'}],requirements:[]}});
}
test('dialogue context is a bounded, attributed excerpt of real accepted answers',()=>{
 const questions=Array.from({length:20},(_,i)=>({id:'q'+i,content:'Question '+i,answerText:'\n'.repeat(5000)}));const events=questions.map(q=>({id:'event-'+q.id,type:'answer.accepted',payload:{questionId:q.id}}));
 const ctx=dialogueContext(questions,events,{candidate_claims:Array.from({length:100},(_,i)=>({ref:'r'+i,value:'x'.repeat(1000),origin:'INFERRED'}))});assert.ok(ctx.memory.length<=6);assert.ok(ctx.memory_characters<=6000);assert.ok(ctx.sources.length<=48);assert.ok(ctx.omitted_answers>0);assert.ok(ctx.memory.every(m=>m.truncated&&m.answer_turn_id.startsWith('event-')));assert.ok(JSON.stringify(ctx.sources).length<=12002);
 assert.throws(()=>dialogueContext(questions,[],null));
});
test('dialogue language cannot change intents, policy, topic focus or fabricate reviewed projects/references',()=>{
 const r=request();const value=fixture.turn(r);assert.doesNotThrow(()=>validateTurn(value,r,[]));
 for(const patch of [{intent:'CANCEL'},{source_refs:['foreign-profile']},{contract_version:'injected-policy'},{focus_dimension:'clarity'}])assert.throws(()=>validateTurn({...value,...patch},r,[]));
 assert.throws(()=>validateTurn({...value,question:{...value.question,question:'Explain your invented NASA project?'}},r,[]));
 assert.throws(()=>validateTurn({...value,question:{...value.question,command:'finish'}},r,[]));
 const f=request('FOLLOW_UP');f.current_question=value.question;f.focus={dimension:'completeness',quote:'a real saved excerpt',improvement:'Explain the trade-off'};
 const follow=fixture.turn(f);assert.doesNotThrow(()=>validateTurn(follow,f,[]));assert.throws(()=>validateTurn({...follow,question:{...follow.question,topic:'unrelated'}},f,[]));assert.throws(()=>validateTurn({...follow,focus_quote:'fabricated'},f,[]));
});
test('round-specific assessment version and sum checks preserve evidence compatibility',()=>{
 const body={answer:'A concrete example with reasons and constraints.',round:'BEHAVIORAL',rubric_version:'round-anchors-v2',prompt_version:'round-evaluation-v2'};const value=fixture.evaluation(body);assert.doesNotThrow(()=>calibratedEvaluation(value,body.answer,'BEHAVIORAL'));assert.throws(()=>calibratedEvaluation(value,body.answer,'TECHNICAL'));assert.throws(()=>calibratedEvaluation({...value,assessment:{...value.assessment,rubric_version:'injected'}},body.answer,'BEHAVIORAL'));
});
test('behavioral evaluation rejects an unrelated index claim even when the quote is authentic',()=>{
 const body={answer:'Our teams disagreed on a deadline. I asked each team to explain its constraint.',
   question:{question:'How did you resolve the release disagreement?',topic:'collaboration',section_name:'Behavioral and Collaboration',difficulty:'medium'},
   round:'BEHAVIORAL',rubric_version:'round-anchors-v2',prompt_version:'round-evaluation-v2'};
 const scenarios=require('./fixtures/offline-scenarios.cjs');
 const valid=scenarios.evaluate(body);
 assert.doesNotThrow(()=>calibratedEvaluation(valid,body.answer,body.round,body.question.question));
 assert.throws(()=>calibratedEvaluation({...valid,feedback:'Explain the write overhead of maintaining an index.'},
   body.answer,body.round,body.question.question),/unrelated indexing/);
 const unrelated=scenarios.evaluate({...body,answer:'Indexed lookup reduces read cost.'});
 assert.equal(unrelated.total_score,0);assert.deepEqual(unrelated.strengths,[]);
 const incidental=scenarios.evaluate({...body,answer:'Our teams had a deadline. I wrote a poem about my dog.'});
 assert.deepEqual(incidental.strengths,[]);
});
test('a second offline behavioral primary stays distinct and can use the same topic',()=>{
 const {turn}=require('./fixtures/offline-scenarios.cjs');
 const r={...request(),round:'BEHAVIORAL',section:{name:'Behavioral and Collaboration',objective:'Explore collaboration.',difficulty:'medium',topics:['collaboration']},
   context:{sources:[],memory:[]},interaction_policy:{version:'adaptive-text-v2',coaching_allowed:false,single_question:true}};
 const old=fixture.turn(r);
 assert.throws(()=>validateTurn(fixture.turn(r),r,[old.question.question]));
 for(let i=0;i<15;i++){
  const value=turn(r);
  assert.doesNotThrow(()=>validateTurn(value,r,r.previous_questions));
  assert.equal(value.question.topic,'collaboration');
  r.previous_questions.push(value.question.question);
 }
});
test('the deterministic question banks support the full primary count in conversational rounds',()=>{
 const {turn}=require('./fixtures/offline-scenarios.cjs');
 for(const [round,name,topic] of [
   ['TECHNICAL','Role Fundamentals','databases'],['PROJECT','Project Deep Dive','contribution'],['SQL','SQL','joins'],
 ]){
  const r={...request(),round,section:{name,objective:'Explore the selected subject.',difficulty:'medium',topics:[topic]},
    project_names:[],context:{sources:[],memory:[]},interaction_policy:{version:'adaptive-text-v2',coaching_allowed:false,single_question:true}};
  for(let i=0;i<15;i++){
   const value=turn(r);
   assert.doesNotThrow(()=>validateTurn(value,r,r.previous_questions),round+' primary '+(i+1));
   r.previous_questions.push(value.question.question);
  }
 }
});
test('server-owned introductions, transitions and closing only state persisted facts',()=>{
 const s={jobTitle:'Backend Engineer',blueprint:{sections:[{name:'Technical'}]},durationSeconds:1800};
 assert.match(introduction(s),/30 minutes/);
 assert.match(closing(2,1,'USER_CANCEL',true),/2 submitted answers/);
 assert.equal(transition({name:'Technical'},'Technical'),'');
 assert.equal(transition({name:'Technical'},'Behavioral'),'Technical');
});
test('SQL coaching uses scenario-specific evidence and distinguishes partial, correct and irrelevant answers',()=>{
 const {evaluate}=require('./fixtures/offline-scenarios.cjs');
 const score=(question,answer)=>evaluate({round:'SQL',question:{question,section_name:'SQL'},answer,
   rubric_version:'round-anchors-v2',prompt_version:'round-evaluation-v2'});
 const inventory='Two transactions attempt two concurrent stock deductions. What prevents both from succeeding?';
 const customer='Return customers with no orders. How do you return a count of zero?';
 const nonsense=score(inventory,'I sailed across a lake.');
 const partial=score(inventory,'Use an atomic conditional update.');
 const correct=score(inventory,'Use an atomic conditional update with quantity >= 1. Check the affected rows while two concurrent transactions contend.');
 const join=score(customer,'Use a LEFT JOIN from customers to orders.');
 const zero=score(customer,'Use a LEFT JOIN and COUNT(o.id). A customer with no match should return zero.');
 assert.equal(nonsense.total_score,0);
 assert.equal(nonsense.feedback,'Insufficient relevant evidence');
 assert.deepEqual(nonsense.strengths,[]);
 assert.ok(partial.total_score>0 && partial.total_score<correct.total_score);
 assert.match(partial.improvements[0],/quantity predicate/);
 assert.match(join.improvements[0],/COUNT\(order_id\).*COUNT\(\*\)/);
 assert.ok(zero.total_score>join.total_score);
 for(const [answer,result] of [['I sailed across a lake.',nonsense],['Use an atomic conditional update.',partial],['Use a LEFT JOIN from customers to orders.',join]]){
   assert.ok(result.evidence.every(item=>answer.includes(item.quote)));
 }
});
