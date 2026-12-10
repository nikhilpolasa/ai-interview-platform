import { AIServiceError } from '../lib/ai-client';
import { catalogVersion } from '../exercises/catalog';
import { ObjectValue, WorkflowError } from './contracts';
import { intelligent } from './intelligence';

export const modeVersion = 'practice-modes-v1';
export const categories = {
  TECHNICAL: { label: 'Technical', name: 'Role Fundamentals', topics: ['fundamentals','APIs','databases','debugging'], objective: 'Explain role-relevant concepts, correctness and technical trade-offs.' },
  BEHAVIORAL: { label: 'Behavioral / HR', name: 'Behavioral and Collaboration', topics: ['collaboration','conflict resolution','ownership','reflection'], objective: 'Discuss a concrete example, your own actions, outcomes and reflection without assuming the event occurred.' },
  PROJECT: { label: 'Project deep dive', name: 'Project Deep Dive', topics: ['contribution','design choices','project debugging','learning'], objective: 'Explore reviewed project claims, or a hypothetical project when no project evidence is supplied.' },
  CODING: { label: 'Coding / DSA', name: 'Coding', topics: ['algorithms','edge cases','complexity'], objective: 'Review the versioned coding problem and saved source; discuss correctness, edge cases and complexity without claiming execution.' },
  SQL: { label: 'SQL', name: 'SQL', topics: ['joins','aggregation','window functions','transactions','query optimization','indexing','normalization','alternatives'], objective: 'Reason about SQL queries, relational semantics and edge cases. Queries are discussed, never executed.' },
  SYSTEM_DESIGN: { label: 'System design', name: 'System Design', topics: ['requirements','scalability','consistency','fault tolerance','security'], objective: 'Discover requirements and justify architecture, capacity, security and failure trade-offs.' },
} as const;
export type Category = keyof typeof categories;
const presets: Record<string, {label:string;categories:Category[]}> = {
  FULL_MOCK: { label:'Full Mock', categories:['TECHNICAL','PROJECT','BEHAVIORAL','CODING','SYSTEM_DESIGN','SQL'] },
  TECHNICAL_ONLY: { label:'Technical Only', categories:['TECHNICAL'] },
  BEHAVIORAL_ONLY: { label:'Behavioral / HR Only', categories:['BEHAVIORAL'] },
  CODING_ONLY: { label:'Coding / DSA Only', categories:['CODING'] },
  SQL_ONLY: { label:'SQL Only', categories:['SQL'] },
  CUSTOM: { label:'Custom Practice', categories:[] },
};
const interactive=(category:string)=>['CODING','SYSTEM_DESIGN'].includes(category);
export const modeOptions = () => ({ version:modeVersion, modes:Object.entries(presets).map(([id,value])=>({id,...value})), categories:Object.entries(categories).map(([id,value])=>({id,label:value.label,topics:[...value.topics],primaryLimit:interactive(id)?1:15})), difficulties:['easy','medium','hard'], answerModes:['TEXT','VOICE'] });

// Only server-owned enums reach the planner. Free-form resume/JD/answer content is never policy.
export function practiceConfig(payload:ObjectValue) {
  const fail=():never=>{throw new WorkflowError(400,'Invalid practice mode, category, topic or difficulty configuration');};
  if(typeof payload.mode!=='string'||!Object.hasOwn(presets,payload.mode)||payload.rounds!==undefined||payload.dialogueMode!=='professional')fail();
  if(payload.difficulty!==undefined&&!['easy','medium','hard'].includes(payload.difficulty))fail();
  if(payload.answerMode!==undefined&&!['TEXT','VOICE'].includes(payload.answerMode))fail();
  const selected=payload.mode==='CUSTOM'?payload.categories:presets[payload.mode]!.categories;
  if(payload.mode!=='CUSTOM'&&payload.categories!==undefined)fail();
  if(!Array.isArray(selected)||!selected.length||selected.length>6||new Set(selected).size!==selected.length||selected.some(c=>typeof c!=='string'||!Object.hasOwn(categories,c)))fail();
  const topics=payload.topics===undefined?{}:payload.topics;
  if(!topics||typeof topics!=='object'||Array.isArray(topics)||Object.keys(topics).some(c=>!selected.includes(c)))fail();
  const resolved:Record<string,string[]>={};
  for(const c of selected as Category[]){
    const values=topics[c]===undefined?[...categories[c].topics]:topics[c];
    if(!Array.isArray(values)||!values.length||values.length>8||new Set(values).size!==values.length||values.some(t=>!(categories[c].topics as readonly unknown[]).includes(t)))fail();
    resolved[c]=[...values];
  }
  const onlyInteractive=selected.every(interactive);
  const count=payload.primaryQuestions??(onlyInteractive?selected.length:Math.max(6,selected.length));
  if(!Number.isInteger(count)||count<1||count>15||count<selected.length||onlyInteractive&&count>selected.length)fail();
  if(payload.goal!==undefined && (payload.durationMinutes??30)<2*count+3*selected.filter(interactive).length)
    throw new WorkflowError(400,'Allow more response time or choose fewer questions for these rounds');
  return { version:modeVersion, mode:payload.mode,...(payload.goal?{goal:payload.goal}:{}), categories:[...selected] as Category[], topics:resolved,...(payload.sqlWorkspace===true?{sqlWorkspace:true}:{}),
    difficulty:payload.difficulty??(['mid','senior'].includes(payload.experienceLevel)?'hard':payload.experienceLevel==='junior'?'medium':'easy'), answerMode:payload.answerMode??'TEXT', primaryQuestions:count };
}
export function practicePlan(role:string,level:string,config:ReturnType<typeof practiceConfig>){
  const conversational=config.categories.filter(c=>!interactive(c));
  const extra=config.primaryQuestions-config.categories.length;
  const sections=config.categories.flatMap((category,index)=>{
    const order=conversational.indexOf(category);
    const count=interactive(category)?1:1+Math.floor(extra/conversational.length)+(order<extra%conversational.length?1:0);
    const section={category,name:categories[category].name,objective:category==='SQL'&&config.sqlWorkspace?'Use the isolated local SQLite workspace to query synthetic data; submitted results are not server verified.':categories[category].objective,topics:config.topics[category],difficulty:config.difficulty};
    return count>10?[{...section,question_count:10},{...section,question_count:count-10}]:[{...section,question_count:count}];
  });
  return { target_role:role,experience_level:level,overall_difficulty:config.difficulty,focus_skills:sections.flatMap(s=>s.topics),total_questions:config.primaryQuestions,sections,practice:config,
    ...(config.categories.some(c=>['CODING','SYSTEM_DESIGN'].includes(c))?{interactiveVersion:catalogVersion}:{}) };
}
export function practiceScope(plan:any,section:any){
  if(!plan?.practice)return undefined;
  const p=plan.practice;
  const levels=['easy','medium','hard'],validDifficulty=intelligent(plan)?levels.includes(section.difficulty)&&Math.abs(levels.indexOf(section.difficulty)-levels.indexOf(p.difficulty))<=(plan.intelligence.adaptiveDifficulty?1:0):section.difficulty===p.difficulty;
  if(p.version!==modeVersion||!Object.hasOwn(categories,section?.category)||!p.categories.includes(section.category)||categories[section.category as Category].name!==section.name||!validDifficulty||!Array.isArray(section.topics)||!section.topics.length||section.topics.some((t:string)=>!p.topics[section.category]?.includes(t)))throw new AIServiceError(502,'Interview scope integrity failure');
  return {version:modeVersion,mode:p.mode,...(p.goal?{goal:p.goal}:{}),category:section.category,allowed_categories:p.categories,topics:section.topics,difficulty:section.difficulty};
}
export function scopedQuestion(plan:any,section:any,question:any){
  const scope=practiceScope(plan,section);
  if(scope&&(!scope.topics.includes(question.topic)||question.section_name!==section.name||question.difficulty!==scope.difficulty))throw new AIServiceError(502,'Question is outside the selected practice scope');
}
