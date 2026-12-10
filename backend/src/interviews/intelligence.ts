import { AIServiceError } from '../lib/ai-client';
import { ObjectValue, WorkflowError } from './contracts';

export const intelligenceVersion='adaptive-text-v2';
export const intelligent=(plan:any)=>plan?.intelligence?.version===intelligenceVersion;
export const assessment=(plan:any)=>plan?.practice?.goal==='MOCK_INTERVIEW'||
  (plan?.practice?.goal===undefined&&plan?.practice?.mode==='FULL_MOCK');
export const coaching=(plan:any)=>intelligent(plan)&&plan.intelligence.coaching===true&&!assessment(plan);
export function clarificationOnly(answer:string,section:string|null):boolean{
 const text=answer.trim().toLowerCase().replace(/[?!.,]+$/u,'').replace(/\s+/gu,' ');
 if(/^(?:could you |can you |please )?(?:repeat|rephrase|clarify) (?:the|this|that) question(?: please)?$/u.test(text))return true;
 return section==='SQL'&&/^(?:where (?:are|can i see|can i find) (?:the )?(?:rows|schema|tables|example rows|sample rows)|(?:can i|could i) see (?:the )?(?:schema|example rows|sample rows)|(?:can you |could you |please )show (?:me )?(?:the )?(?:schema|example rows|sample rows))$/u.test(text);
}
export function noLanguageEvidence(answer:string):boolean{
 const words=answer.trim().split(/\s+/u).filter(token=>/[\p{L}\p{N}]/u.test(token));
 if(!words.length)return true;
 // Reject only obvious repeated keyboard noise, leaving short and multilingual answers eligible.
 return words.length>=3&&words.every(word=>word===words[0]&&/^[b-df-hj-np-tv-z]{3,}$/u.test(word));
}
export function intelligenceConfig(payload:ObjectValue){
 const isAssessment=payload.goal==='MOCK_INTERVIEW'||(payload.goal===undefined&&payload.mode==='FULL_MOCK');
 if(payload.intelligenceMode===undefined){if(payload.coachingEnabled!==undefined||payload.adaptiveDifficulty!==undefined)throw new WorkflowError(400,'Adaptive settings require an intelligence policy');return undefined;}
 if(payload.intelligenceMode!=='adaptive-v2'||!payload.mode||payload.dialogueMode!=='professional'||[payload.coachingEnabled,payload.adaptiveDifficulty].some(v=>v!==undefined&&typeof v!=='boolean')||isAssessment&&payload.coachingEnabled===true)throw new WorkflowError(400,'Invalid adaptive interview policy');
 return{version:intelligenceVersion,coaching:!isAssessment&&(payload.coachingEnabled??true),adaptiveDifficulty:payload.adaptiveDifficulty??true};
}
export function interpretation(evaluation:any,answer:string,assisted=false){
 const a=evaluation.assessment,s=evaluation.scores;
 const unclear=s.clarity===0||a?.uncertainty==='HIGH'&&['AMBIGUOUS_SCOPE','LIMITED_DETAIL'].includes(a.uncertainty_code);
 const classification=unclear?'UNCLEAR':evaluation.total_score>=8&&s.technical_accuracy>=3&&s.reasoning>=1&&a?.uncertainty!=='HIGH'?'CORRECT':evaluation.total_score<=4&&s.technical_accuracy<=1?'INCORRECT':'PARTIAL';
 const improvement=evaluation.improvements.findIndex((v:string)=>!!v.trim());
 const evidence=evaluation.evidence?.find((e:any)=>e.kind==='improvement'&&e.index===improvement);
 if(evidence&&!answer.includes(evidence.quote))throw new AIServiceError(502,'Interpretation evidence unavailable');
 return{version:intelligenceVersion,classification,advisory:true,assisted,focusIndex:improvement,focusDimension:evidence?.dimension??null,focusQuote:evidence?.quote??null,reasonCode:unclear?'LIMITED_OR_AMBIGUOUS_EVIDENCE':classification==='CORRECT'?'HIGH_RUBRIC_SUPPORT':classification==='INCORRECT'?'LOW_RUBRIC_SUPPORT':'PARTIAL_RUBRIC_SUPPORT'};
}
export function adaptiveDecision(evaluation:any,used:number,max:number,remainingSeconds:number){
 const i=evaluation.interpretation;
 if(i?.version!==intelligenceVersion)throw new AIServiceError(502,'Missing response interpretation');
 const advance=i.classification==='CORRECT'||used>=max||remainingSeconds<60||i.focusIndex<0||!i.focusQuote;
 return{action:advance?'advance':i.classification==='UNCLEAR'||i.classification==='INCORRECT'?'clarify':'follow_up',reason:used>=max?'Root follow-up budget reached':remainingSeconds<60?'Reserve remaining response time':advance?'No further evidence-focused probe selected':'Explore the saved rubric evidence; this interpretation is advisory',focus_area:advance?null:evaluation.improvements[i.focusIndex],interpretation:i.classification,policyVersion:intelligenceVersion};
}
const levels=['easy','medium','hard'];
export function effectiveSection(plan:any,section:any,questions:any[],current?:any){
 if(!intelligent(plan))return section;
 if(current)return{...section,difficulty:current.difficulty,topics:[current.topic]};
 const prior=questions.filter(q=>q.sectionName===section.name);
 const primary=prior.filter(q=>q.kind==='PRIMARY').length;
 const last=prior.filter(q=>q.evaluation?.interpretation&&!q.evaluation.interpretation.assisted).at(-1);
 let index=levels.indexOf(plan.practice.difficulty);
 if(plan.intelligence.adaptiveDifficulty&&last){const c=last.evaluation.interpretation.classification;index=Math.max(0,Math.min(2,index+(c==='CORRECT'?1:c==='INCORRECT'?-1:0)));}
 return{...section,difficulty:levels[index],topics:[section.topics[primary%section.topics.length]]};
}
export function nearDuplicate(question:string,previous:string[]){
 const tokens=(s:string)=>new Set(s.normalize('NFKC').toLowerCase().replace(/(?<=\p{L})\p{Dash_Punctuation}(?=\p{L})/gu,'').replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\b\d+\b/g,' ').split(/\s+/).filter(Boolean));
 const a=tokens(question);
 return previous.some(s=>{const b=tokens(s),intersection=[...a].filter(w=>b.has(w)).length;return a.size===b.size&&intersection===a.size||Math.min(a.size,b.size)>=8&&intersection/new Set([...a,...b]).size>=0.9;});
}
export function hintFor(category:string,topic?:string|null){
 if(category==='SQL'&&topic==='transactions')return 'Compare two sessions reading the same row. Identify which statement must protect the write.';
 if(category==='SQL'&&topic==='joins')return 'Check the stated schema and a small edge case. Trace a row from the preserved table that has no match.';
 const focus:Record<string,string>={TECHNICAL:'State one invariant, then compare an alternative under a concrete constraint.',SQL:'Check the stated schema and a small edge case; explain each step of your query reasoning without claiming execution.',BEHAVIORAL:'Separate the situation, your own action, the outcome and what remains uncertain.',PROJECT:'Separate your contribution from team decisions and explain one constraint and trade-off.',CODING:'Walk through a small edge case and an invariant; label complexity assumptions as unmeasured.',SYSTEM_DESIGN:'State one requirement and failure assumption, then compare two ways to address it.'};
 return focus[category]??'State one assumption and work through a small example.';
}
