import { createHash } from 'node:crypto';
import { AIServiceError } from '../lib/ai-client';
import { canonical, ObjectValue, questionContract } from './contracts';
import { groundedEvaluation } from './evidence';
import { practiceScope } from './modes';
import { coaching, intelligent, intelligenceVersion, nearDuplicate } from './intelligence';

export const dialoguePolicy=Object.freeze({version:'professional-text-v1',promptVersion:'dialogue-language-v1',rubricVersion:'round-anchors-v2',evaluationPromptVersion:'round-evaluation-v2',maxMemoryTurns:6,maxMemoryCharacters:6000,maxSourceCharacters:12000});
export const professional=(plan:any)=>plan?.dialoguePolicy?.version===dialoguePolicy.version;
export const roundFor=(section:string,interactive=false,scoped=false)=>interactive&&/system design/i.test(section)?'SYSTEM_DESIGN':interactive&&/coding/i.test(section)?'CODING':scoped&&section==='SQL'?'SQL':/behavior|collaboration/i.test(section)?'BEHAVIORAL':/project/i.test(section)?'PROJECT':'TECHNICAL';
export const dimensionLabels=(round:string)=>({technical_accuracy:round==='BEHAVIORAL'?'Example consistency':round==='PROJECT'?'Engineering consistency':'Technical accuracy',completeness:'Coverage',reasoning:round==='BEHAVIORAL'?'Decision reasoning':'Reasoning',clarity:'Clarity'});
const digest=(value:unknown)=>createHash('sha256').update(canonical(value)).digest('hex');
export function dialogueContext(questions:any[],events:any[],grounding:any){
  let memoryCharacters=0;
  const memory=questions.filter(q=>q.answerText!==null).slice(-6).map(q=>{
    const turn=events.find(e=>e.type==='answer.accepted'&&e.payload.questionId===q.id);
    const value={question_id:q.id,answer_turn_id:turn?.id,question:q.content.slice(0,220),answer:q.answerText.slice(0,550),truncated:q.content.length>220||q.answerText.length>550};
    memoryCharacters+=JSON.stringify(value).length;return value;
  });
  while(memoryCharacters>6000&&memory.length)memoryCharacters-=JSON.stringify(memory.shift()).length;
  if(memory.some(m=>!m.answer_turn_id))throw new AIServiceError(502,'Invalid bounded conversation memory');
  const sources:any[]=[];let characters=2;
  const claims=(grounding?.candidate_claims??[]).map((c:any)=>({ref:c.ref,kind:'CANDIDATE_CLAIM',text:c.value,origin:c.origin}));
  const requirements=(grounding?.requirements??[]).map((c:any)=>({ref:c.ref,kind:'JD_REQUIREMENT',text:c.text,origin:'EXTRACTED'}));
  // Interleave source kinds so a large resume cannot consume every JD slot/budget.
  const candidates=Array.from({length:Math.max(claims.length,requirements.length)},(_,i)=>[claims[i],requirements[i]].filter(Boolean)).flat();
  for(const c of candidates){
    const item={...c,text:Array.from(c.text).slice(0,300).join('')};const size=JSON.stringify(item).length+(sources.length?1:0);
    if(characters+size>12000)continue;characters+=size;sources.push(item);if(sources.length>=48)break;
  }
  return {memory,sources,memory_characters:memoryCharacters,omitted_answers:Math.max(0,questions.filter(q=>q.answerText!==null).length-memory.length)};
}
export function turnRequest(options:{intent:string;session:any;section:any;questions:any[];events:any[];grounding?:any;current?:any;focus?:any;clarification?:string;priorRephrasings?:string[]}){
  const {session,section,current}=options;const context=dialogueContext(options.questions,options.events,options.grounding);
  const projectNames=context.sources.filter(s=>/\/projects\/\d+\/name$/.test(s.ref)).map(s=>s.text).slice(0,3);
  const scope=practiceScope(session.blueprint,section);
  const interaction=intelligent(session.blueprint)?{version:intelligenceVersion,coaching_allowed:coaching(session.blueprint),single_question:true}:undefined;
  const previous=[...options.questions.slice(-20).map(q=>q.content),...(options.priorRephrasings??[])].slice(-20);
  return {contract_version:'dialogue-language-v1',intent:options.intent,round:roundFor(section.name,!!session.blueprint.interactiveVersion,!!scope),role:session.jobTitle,experience_level:session.blueprint.experience_level,section:{name:section.name,objective:section.objective,topics:section.topics.slice(0,8),difficulty:section.difficulty},remaining_seconds:Math.max(0,Math.floor(session.durationSeconds-session.activeElapsedMs/1000)),context,project_names:projectNames,current_question:current?{question:current.content,topic:current.topic,section_name:current.sectionName,difficulty:current.difficulty}:null,focus:options.focus??null,clarification_request:options.clarification??null,previous_questions:previous,coverage:session.blueprint.sections.map((s:any,index:number)=>({section:s.name,asked:options.questions.filter(q=>q.sectionIndex===index).length})),...(scope?{practice_scope:scope}:{}),...(interaction?{interaction_policy:interaction}:{})};
}
export function validateTurn(raw:any,request:any,previous:string[]){
  const invalid=()=>{throw new AIServiceError(502,'Invalid dialogue response');};
  if(!raw||typeof raw!=='object'||Object.keys(raw).some(k=>!['contract_version','intent','question','source_refs','focus_dimension','focus_quote'].includes(k))||raw.contract_version!=='dialogue-language-v1'||raw.intent!==request.intent)invalid();
  const question=questionContract(raw.question,request.section,previous);
  if(request.interaction_policy&&(question.question.split('?').length!==2||nearDuplicate(question.question,previous)))invalid();
  if(request.practice_scope&&!request.practice_scope.topics.includes(question.topic))invalid();
  if(Object.keys(raw.question).some(k=>!['question','topic','section_name','difficulty'].includes(k)))invalid();
  if(!question.question.trim().endsWith('?')||/```|\b(?:the answer is|the solution is|you should be hired|i observed your)\b/i.test(question.question))invalid();
  if(!Array.isArray(raw.source_refs)||raw.source_refs.length>6||new Set(raw.source_refs).size!==raw.source_refs.length||raw.source_refs.some((ref:any)=>!request.context.sources.some((s:any)=>s.ref===ref)))invalid();
  if(request.current_question&&question.topic!==request.current_question.topic)invalid();
  if(request.focus?(raw.focus_dimension!==request.focus.dimension||raw.focus_quote!==request.focus.quote):(raw.focus_dimension!==null||raw.focus_quote!==null))invalid();
  if(request.intent==='PRIMARY'&&request.round==='PROJECT'&&request.project_names.length&&!request.project_names.some((name:string)=>question.question.toLowerCase().includes(name.toLowerCase())))invalid();
  if(request.intent==='PRIMARY'&&request.context.sources.length&&raw.source_refs.length===0)invalid();
  return {generated:question,dialogue:{version:dialoguePolicy.version,intent:request.intent,round:request.round,promptVersion:dialoguePolicy.promptVersion,sourceRefs:raw.source_refs,answerTurnIds:request.context.memory.map((m:any)=>m.answer_turn_id),focusDimension:raw.focus_dimension,focusQuote:raw.focus_quote,contextHash:digest(request),memoryTurns:request.context.memory.length,memoryCharacters:request.context.memory_characters,omittedAnswers:request.context.omitted_answers}};
}
export function calibratedEvaluation(raw:any,answer:string,round:string,question=''){
  const value=groundedEvaluation(raw,answer);const a=value.assessment;
  if(Object.keys(value).some(k=>!['scores','total_score','strengths','improvements','feedback','evidence','assessment'].includes(k)))throw new AIServiceError(502,'Unexpected assessment fields');
  if(!a||Object.keys(a).some(k=>!['rubric_version','prompt_version','round','uncertainty','uncertainty_code'].includes(k))||a.rubric_version!==dialoguePolicy.rubricVersion||a.prompt_version!==dialoguePolicy.evaluationPromptVersion||a.round!==round||!['LOW','MEDIUM','HIGH'].includes(a.uncertainty)||!['SUFFICIENT_DETAIL','LIMITED_DETAIL','AMBIGUOUS_SCOPE','CLAIM_NOT_VERIFIED'].includes(a.uncertainty_code))throw new AIServiceError(502,'Invalid versioned assessment');
  if(a.uncertainty==='HIGH'&&['LIMITED_DETAIL','AMBIGUOUS_SCOPE'].includes(a.uncertainty_code)&&value.total_score>=8)
    throw new AIServiceError(502,'High score unsupported by the stated evidence');
  if(round==='SQL'&&/\b(?:(?:i|we) (?:have )?(?:ran|executed) (?:your |the )?(?:sql|query|code)|(?:the |your )?(?:sql query|query|sql) (?:was )?executed successfully)\b/i.test([value.feedback,...value.strengths,...value.improvements].join(' ')))throw new AIServiceError(502,'Unsupported SQL execution claim');
  if (round === 'BEHAVIORAL') {
    const indexing = /\b(index(?:ed)? lookup|maintaining an index|index maintenance|write overhead|query plans?)\b/gi;
    const context = `${question} ${answer}`.toLowerCase();
    const claims = [value.feedback, ...value.strengths, ...value.improvements].join(' ');
    if ([...claims.matchAll(indexing)].some(([term]) => !context.includes(term.toLowerCase())))
      throw new AIServiceError(502, 'Behavioral assessment contains unrelated indexing feedback');
  }
  return value;
}
export function introduction(session:any){return `This interview has ${Math.round(session.durationSeconds/60)} minutes of response time.`;}
export function transition(section:any,previousSection:string|null){
  return previousSection === section.name ? '' : section.name;
}
export function acknowledgment(answer:string){return { message: 'Answer saved.', quote: answer.slice(0,100) };}
export function closing(answered:number,evaluated:number,reason:string,aborted:boolean){return aborted?`We’ve stopped the interview as requested. Your ${answered} submitted answers remain saved; ${evaluated} have evaluations available.`:`Thank you for working through the interview. ${reason==='PLAN_EXHAUSTED'?'We’ve reached the end of the plan.':reason==='TIME_LIMIT'?'The response-time budget has ended.':'We’ve closed the session at your request.'} Your report draws on ${evaluated} evaluated answers and identifies any unscored work. Use it as a starting point for practice, not a hiring decision.`;}
