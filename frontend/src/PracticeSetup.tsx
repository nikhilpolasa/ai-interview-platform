import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, errorMessage } from './api';
import { useAuth } from './auth';
import { pendingKey, usePolling } from './state';
import { Alert, Icon, PageTitle, Status } from './components';
import { eligibleDocuments, InterviewContext } from './InterviewContext';
import { preparation } from './preparation-api';
import { modeGuide } from './design-content';
import { practiceOptions } from './practice-api';
import { RolePicker } from './RolePicker';
import { browserSupportsVoice } from './voice-device';

type Creation={key:string;body:{jobTitle:string;resumeVersionId?:string;jdVersionId?:string;generalPractice:true;resumeText?:string};prepare:Record<string,unknown>};
type DocumentReceipt={kind:'RESUME'|'JD';id:string;name:string};
const durations=[
  {id:'quick',title:'Quick',minutes:15,count:2},
  {id:'standard',title:'Standard',minutes:30,count:4},
  {id:'in-depth',title:'In-depth',minutes:60,count:6},
];
const experiences:Record<string,string>={student:'Student',intern:'Entry-level',junior:'Junior',mid:'Mid-level',senior:'Senior'};
const difficulties:Record<string,string>={easy:'Easy',medium:'Medium',hard:'Hard'};
const goals={PRACTICE:'Practice',MOCK_INTERVIEW:'Mock Interview'} as const;
const goalDetails={PRACTICE:'Learn with hints, retries and feedback when available.',MOCK_INTERVIEW:'Rehearse the interview and get feedback at the end.'};
const focusDetails:Record<string,string>={
  FULL_MOCK:'Six rounds across core skills.',TECHNICAL_ONLY:'Concepts and trade-offs.',
  BEHAVIORAL_ONLY:'Experience and collaboration.',CODING_ONLY:'Solve and explain a coding problem.',
  SQL_ONLY:'SQL discussion by default.',CUSTOM:'Choose your own rounds.',
};
const recommendedTopics:Record<string,string[]>={
  frontend:['debugging','APIs','edge cases'],backend:['APIs','databases','scalability','transactions'],
  data:['databases','joins','aggregation','window functions','indexing'],
  manager:['ownership','conflict resolution','collaboration','requirements'],
  platform:['fault tolerance','consistency','security','scalability'],
};
function Choice({name,value,title,detail,selected,disabled,choose}:{
  name:string;value:string;title:string;detail:string;selected:boolean;disabled?:boolean;choose:(value:string)=>void;
}){
  const id=useId();
  return <label className="setup-choice">
    <input type="radio" name={name} value={value} checked={selected} disabled={disabled} onChange={()=>choose(value)}
      onClick={()=>{if(selected&&name==='preset')choose(value);}}
      aria-labelledby={id+'-title'} aria-describedby={id+'-detail'}/>
    <strong id={id+'-title'}>{title}</strong><span id={id+'-detail'}>{detail}</span>
  </label>;
}
export function Setup(){
  const auth=useAuth(),navigate=useNavigate(),storageKey='aperture.setup:'+auth.user!.id;
  const documentKey='aperture.setup-document:'+auth.user!.id;
  const [search]=useSearchParams();
  const [initial]=useState<Creation|null>(()=>{
    try{return JSON.parse(sessionStorage.getItem(storageKey)??'null');}catch{return null;}
  });
  const creation=useRef(initial);
  const previous=initial?.prepare;
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(!!initial);
  const requestedMode=search.get('mode')??'';
  const initialMode=modeGuide[requestedMode]?requestedMode:'FULL_MOCK';
  const [mode,setMode]=useState(String(previous?.mode??initialMode));
  const requestedGoal=previous?.goal??search.get('goal');
  const [goal,setGoal]=useState<keyof typeof goals>(requestedGoal==='PRACTICE'||requestedGoal==='MOCK_INTERVIEW'
    ?requestedGoal:initialMode==='FULL_MOCK'?'MOCK_INTERVIEW':'PRACTICE');
  const [role,setRole]=useState(initial?.body.jobTitle??'');
  const [roleError,setRoleError]=useState('');
  const [experience,setExperience]=useState(String(previous?.experienceLevel??'junior'));
  const [difficulty,setDifficulty]=useState(String(previous?.difficulty??'recommended'));
  const [answerMode,setAnswerMode]=useState(String(previous?.answerMode??'TEXT'));
  const suggestedCategory=search.get('category'),suggestedTopic=search.get('topic');
  const [presetId,setPreset]=useState('standard');
  const [durationOverride,setDuration]=useState<number|undefined>(previous?.durationMinutes as number|undefined);
  const [questionOverride,setCount]=useState<number|undefined>((previous?.primaryQuestions as number|undefined)??(suggestedCategory&&suggestedTopic?1:undefined));
  const [followups,setFollowups]=useState(Number(previous?.maxFollowups??1)||1);
  const [adaptive,setAdaptive]=useState(previous?Number(previous.maxFollowups)>0:true);
  const [coach,setCoach]=useState(previous?.coachingEnabled!==false);
  const [varyDifficulty,setVaryDifficulty]=useState(previous?.adaptiveDifficulty!==false);
  const [sqlWorkspace,setSqlWorkspace]=useState(previous?.sqlWorkspace===true);
  const [custom,setCustom]=useState<string[]>(previous?.categories as string[]??[suggestedCategory??'TECHNICAL']);
  const [topics,setTopics]=useState<Record<string,string[]>>(previous?.topics as Record<string,string[]>??(suggestedCategory&&suggestedTopic?{[suggestedCategory]:[suggestedTopic]}:{}));
  const [resumeChoice,chooseResume]=useState(initial?(initial.body.resumeVersionId??(initial.body.resumeText?'paste':'none')):(search.get('resume')??'default'));
  const [background,setBackground]=useState(initial?.body.resumeText??'');
  const [jdChoice,chooseJd]=useState(initial?.body.jdVersionId??search.get('jd')??'none');
  const [pendingDocument,storePendingDocument]=useState<DocumentReceipt|null>(()=>{
    try{return JSON.parse(sessionStorage.getItem(documentKey)??'null');}catch{return null;}
  });
  function setPendingDocument(receipt:DocumentReceipt|null){
    storePendingDocument(receipt);
    try{
      if(receipt)sessionStorage.setItem(documentKey,JSON.stringify(receipt));
      else sessionStorage.removeItem(documentKey);
    }catch{/* In-memory review can continue when storage is disabled. */}
  }
  const controller=useRef(new AbortController()),active=useRef(true),submitting=useRef(false);
  useEffect(()=>{
    active.current=true;controller.current=new AbortController();
    return()=>{active.current=false;controller.current.abort();};
  },[]);
  const optionsResult=usePolling(practiceOptions,60000);
  const options=optionsResult.data;
  const loadLibrary=useCallback((signal:AbortSignal)=>preparation.list(signal),[]);
  const library=usePolling(loadLibrary,5000);
  const resumeOptions=eligibleDocuments(library.data??undefined,'RESUME'),jdOptions=eligibleDocuments(library.data??undefined,'JD');
  const resume=resumeOptions.find(v=>v.id===(resumeChoice==='default'?library.data?.defaultResumeVersionId:resumeChoice));
  const jd=jdOptions.find(v=>v.id===jdChoice);
  const staleSource=Boolean(library.data&&((!['default','none','paste'].includes(resumeChoice)&&!resume)||(jdChoice!=='none'&&!jd)));
  const pendingVersion=library.data?.documents.find(document=>document.id===pendingDocument?.id)?.versions[0];
  const pendingStatus=pendingVersion?.status==='FAILED'?'Analysis failed':pendingVersion?.confirmed?'Reviewed · ready to attach':pendingVersion?.status==='READY'?'Ready to review':'Extracting';
  const selected=mode==='CUSTOM'?custom.filter(id=>options?.categories.some(category=>category.id===id)):options?.modes.find(m=>m.id===mode)?.categories??[];
  const workspaceCount=selected.filter(c=>options?.categories.find(v=>v.id===c)?.primaryLimit===1).length;
  const conversational=selected.filter(c=>options?.categories.find(v=>v.id===c)?.primaryLimit!==1);
  const useSqlWorkspace=selected.includes('SQL')&&sqlWorkspace;
  const minimumMinutes=Math.max(10,2*selected.length+3*workspaceCount);
  const maximumQuestions=selected.length&&!conversational.length?selected.length
    :useSqlWorkspace?Math.min(15,selected.length+conversational.indexOf('SQL')):15;
  const preset=durations.find(p=>p.id===presetId)!;
  const effectivePreset=durations.find(p=>p.minutes>=Math.max(preset.minutes,minimumMinutes))??preset;
  const duration=Math.max(durationOverride??effectivePreset.minutes,minimumMinutes);
  const count=selected.length
    ?Math.max(selected.length,Math.min(questionOverride??effectivePreset.count,maximumQuestions,Math.floor((duration-3*workspaceCount)/2)))
    :0;
  const effectiveFollowups=adaptive?followups:0;
  const effectiveDifficulty=difficulty==='recommended'?(experience==='junior'?'medium':['mid','senior'].includes(experience)?'hard':'easy'):difficulty;
  const voiceAvailable=options?.voiceAvailable&&browserSupportsVoice();
  const effectiveAnswerMode=voiceAvailable?answerMode:'TEXT';
  const roleTerms=Object.entries(recommendedTopics).filter(([term])=>role.toLowerCase().includes(term)).flatMap(([,values])=>values);
  const extra=count-selected.length;
  const selectedTopics=Object.fromEntries(selected.map(category=>{
    const available=options?.categories.find(c=>c.id===category)?.topics??[];
    const order=conversational.indexOf(category);
    const allocation=order<0?1:1+Math.floor(extra/conversational.length)+(order<extra%conversational.length?1:0);
    const ranked=[...available].sort((a,b)=>Number(roleTerms.includes(b))-Number(roleTerms.includes(a)));
    return [category,topics[category]?.filter(topic=>available.includes(topic))??ranked.slice(0,allocation)];
  }));
  const topicList=Object.values(selectedTopics).flat();
  const isCustom=durationOverride!==undefined||questionOverride!==undefined||followups!==1||!adaptive||!coach||!varyDifficulty||useSqlWorkspace||Object.keys(topics).some(category=>selected.includes(category));
  const contextText=pendingDocument?pendingDocument.name+' · '+pendingStatus:undefined;
  function choosePreset(id:string){setPreset(id);setDuration(undefined);setCount(undefined);}
  function toggleCategory(category:string){
    setCustom(values=>values.includes(category)?values.filter(v=>v!==category):[...values,category]);
  }
  function toggleTopic(category:string,topic:string){
    const current=selectedTopics[category];
    setTopics(values=>({...values,[category]:current.includes(topic)?current.filter(t=>t!==topic):[...current,topic]}));
  }
  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(submitting.current||!options||(!creation.current&&(!library.data||!selected.length||staleSource||pendingDocument)))return;
    setError('');
    if(!creation.current&&role.trim().length<3){
      setRoleError('Enter a target role with at least three characters.');
      event.currentTarget.querySelector<HTMLInputElement>('input[name="role"]')?.focus();
      return;
    }
    if(!creation.current&&resumeChoice==='paste'&&background.trim().length<50){setError('Enter at least 50 characters of resume context or choose No resume.');return;}
    if(!creation.current&&selected.some(category=>!selectedTopics[category].length)){setError('Choose at least one topic for each selected category.');return;}
    submitting.current=true;
    setBusy(true);
    try{
      if(!creation.current){
        creation.current={
          key:crypto.randomUUID(),
          body:{jobTitle:role.trim(),generalPractice:true,...(resume?{resumeVersionId:resume.id}:{}),...(jd?{jdVersionId:jd.id}:{}),
            ...(resumeChoice==='paste'?{resumeText:background.trim()}:{})},
          prepare:{
            goal,prepareFirstQuestion:true,intelligenceMode:'adaptive-v2',coachingEnabled:goal==='PRACTICE'&&coach,adaptiveDifficulty:adaptive&&varyDifficulty,
            mode,dialogueMode:'professional',experienceLevel:experience,difficulty:effectiveDifficulty,durationMinutes:duration,
            maxFollowups:effectiveFollowups,answerMode:effectiveAnswerMode,primaryQuestions:count,topics:selectedTopics,
            ...(useSqlWorkspace?{sqlWorkspace:true}:{}),...(mode==='CUSTOM'?{categories:selected}:{}),
          },
        };
      }
   sessionStorage.setItem(storageKey,JSON.stringify(creation.current));
   const result=await preparation.interview(creation.current.body,creation.current.key,controller.current.signal),id=result.interview.id;
   const pending={key:crypto.randomUUID(),version:0,command:{type:'prepare',payload:creation.current.prepare}};
   sessionStorage.setItem(pendingKey(auth.user!.id,id),JSON.stringify(pending));
   sessionStorage.removeItem(storageKey);creation.current=null;
   try{await api.command(id,pending,controller.current.signal);sessionStorage.removeItem(pendingKey(auth.user!.id,id));}catch{/* Reconcile the exact command envelope in the room. */}
   if(active.current)navigate('/interview/'+id);
  }catch(e){if(active.current){setError(errorMessage(e));if(e instanceof ApiError&&e.status>=400&&e.status<500){sessionStorage.removeItem(storageKey);creation.current=null;setUncertain(false);}else setUncertain(true);}}
  finally{submitting.current=false;if(active.current)setBusy(false);}
 }
  return <>
    <PageTitle title="Configure your interview">Choose how you want to practice, then review your session before preparing it.</PageTitle>
    <form className="setup-layout" onSubmit={submit}>
      <div className="panel setup-form">
        <fieldset className="setup-fields" disabled={busy||uncertain||!options}>
          <fieldset className="setup-section">
            <legend>Session goal</legend>
            <div className="setup-choices goal-choices">{Object.entries(goals).map(([id,title])=>
              <Choice key={id} name="goal" value={id} title={title} detail={goalDetails[id as keyof typeof goals]}
                selected={goal===id} choose={value=>setGoal(value as keyof typeof goals)}/>)}</div>
          </fieldset>
          <fieldset className="setup-section">
            <legend>Interview focus</legend>
            <div className="setup-choices focus-choices">{options?.modes.map(item=>
              <Choice key={item.id} name="mode" value={item.id} title={item.label} detail={focusDetails[item.id]}
                selected={mode===item.id} choose={setMode}/>)}</div>
            {mode==='CUSTOM'&&<p className="small muted">Choose the rounds under Customize Interview.</p>}
          </fieldset>
          <section className="setup-section" aria-label="Role and experience">
            <RolePicker value={role} change={value=>{setRole(value);setRoleError('');}} error={roleError}/>
            <div className="setup-selects">
              <label>Experience level<select value={experience} onChange={e=>setExperience(e.target.value)}>
                {Object.entries(experiences).map(([value,label])=><option key={value} value={value}>{label}</option>)}
              </select></label>
              <label>Difficulty<select value={difficulty} onChange={e=>setDifficulty(e.target.value)}>
                <option value="recommended">Recommended</option>
                {options?.difficulties.map(value=><option key={value} value={value}>{difficulties[value]}</option>)}
              </select></label>
              <label>Answer method<select value={effectiveAnswerMode} onChange={e=>setAnswerMode(e.target.value)}>
                <option value="TEXT">Text</option><option value="VOICE" disabled={!voiceAvailable}>Voice with text fallback</option>
              </select></label>
            </div>
            <p className="small muted">{difficulty==='recommended'&&<>Recommended for {experiences[experience].toLowerCase()} experience: {difficulties[effectiveDifficulty]}. </>}
              {!voiceAvailable&&'Voice is unavailable in this browser or environment.'}</p>
          </section>
          <fieldset className="setup-section">
            <legend>Duration</legend>
            <div className="setup-choices duration-choices">{durations.map(item=><Choice key={item.id}
              name="preset" value={item.id} title={item.title} detail={item.minutes+' min'}
              selected={effectivePreset.id===item.id} disabled={minimumMinutes>item.minutes} choose={choosePreset}/>)}</div>
            <p className="small muted">{minimumMinutes>15?'These rounds need at least '+minimumMinutes+' active response minutes. ':''}
              {count?effectivePreset.title+' plans '+count+(count===1?' primary question. ':' primary questions. '):'Choose rounds to plan your questions. '}
              {isCustom&&<strong>Custom settings</strong>}</p>
          </fieldset>
          <details className="setup-customize">
            <summary>Customize Interview</summary>
            {mode==='CUSTOM'&&<fieldset><legend>Practice categories</legend><div className="setup-checks">{options?.categories.map(category=>
              <label className="checkbox" key={category.id}><input type="checkbox" checked={selected.includes(category.id)}
                onChange={()=>toggleCategory(category.id)}/>{category.label}</label>)}</div></fieldset>}
            <div className="setup-selects">
              <label>Response time budget<select value={duration} onChange={e=>setDuration(Number(e.target.value))}>
                {[...new Set([10,15,20,25,30,45,60,90,duration])].sort((a,b)=>a-b).filter(value=>value>=minimumMinutes)
                  .map(value=><option key={value} value={value}>{value} minutes</option>)}
              </select></label>
              <label>Primary questions<select value={count} onChange={e=>setCount(Number(e.target.value))}>
                {Array.from({length:Math.min(maximumQuestions,Math.floor((duration-3*workspaceCount)/2))},(_,index)=>index+1)
                  .filter(value=>count>0&&value>=selected.length).map(value=><option key={value} value={value}>{value}</option>)}
              </select></label>
              <label>Follow-ups per question<select disabled={!adaptive} value={effectiveFollowups} onChange={e=>setFollowups(Number(e.target.value))}>
                {!adaptive?<option value="0">Off</option>:[1,2].map(value=><option key={value} value={value}>{value}</option>)}
              </select></label>
            </div>
            <div className="setup-checks">
              <label className="checkbox"><input type="checkbox" checked={adaptive} onChange={e=>setAdaptive(e.target.checked)}/>Adaptive follow-ups</label>
              {adaptive&&<label className="checkbox"><input type="checkbox" checked={varyDifficulty} onChange={e=>setVaryDifficulty(e.target.checked)}/>Adjust difficulty within one level</label>}
              {goal==='PRACTICE'&&<label className="checkbox"><input type="checkbox" checked={coach} onChange={e=>setCoach(e.target.checked)}/>Practice hints, retries and immediate feedback</label>}
              {selected.includes('SQL')&&<label className="checkbox"><input type="checkbox" checked={useSqlWorkspace} onChange={e=>setSqlWorkspace(e.target.checked)}/>Interactive SQLite workspace</label>}
            </div>
            <fieldset className="setup-topics">
              <legend>Topic focus</legend>
              <p className="small muted">A pool of possible topics for {count} {count===1?'question':'questions'}. Individual topics may not come up.</p>
              <button type="button" onClick={()=>setTopics({})}>Use recommended topics</button>
              {selected.map(id=>{
                const category=options?.categories.find(item=>item.id===id)!;
                return <fieldset key={id}><legend>{category.label}</legend><div className="setup-checks">{category.topics.map(topic=>
                  <label className="checkbox" key={topic}><input type="checkbox" checked={selectedTopics[id].includes(topic)}
                    onChange={()=>toggleTopic(id,topic)}/>{topic}</label>)}</div></fieldset>;
              })}
            </fieldset>
          </details>
          <InterviewContext library={library.data??undefined} resumeChoice={resumeChoice} jdChoice={jdChoice}
            chooseResume={chooseResume} chooseJd={chooseJd} pending={pendingDocument} setPending={setPendingDocument} refresh={library.refresh}
            background={background} setBackground={setBackground}/>
        </fieldset>
      </div>
      <aside className="setup-aside" aria-labelledby="session-preview">
        <h2 id="session-preview">Session summary</h2>
        <p className="summary-goal">{goals[goal]} · {modeGuide[mode]?.title}</p>
        <dl className="session-preview">
          <dt>Role</dt><dd>{role.trim()||'Enter a target role'}</dd>
          <dt>Level</dt><dd>{experiences[experience]} · {difficulties[effectiveDifficulty]}</dd>
          <dt>Response time</dt><dd>{duration} min</dd>
          <dt>Questions</dt><dd>{count||'Choose rounds'}</dd>
          <dt>Adaptive follow-ups</dt><dd>{adaptive?'Up to '+effectiveFollowups+' per question':'Off'}</dd>
          <dt>Answer method</dt><dd>{effectiveAnswerMode==='VOICE'?'Voice with text fallback':'Text'}</dd>
          {selected.includes('SQL')&&<><dt>SQL format</dt><dd>{useSqlWorkspace?'Browser workspace':'SQL discussion — no query execution'}</dd></>}
          <dt>Topic focus</dt><dd>{topicList.length?topicList.slice(0,3).join(', ')+(topicList.length>3?' + '+(topicList.length-3)+' more':''):'Choose topics'}</dd>
          <dt>Resume</dt><dd>{pendingDocument?.kind==='RESUME'?contextText:resume?(resumeChoice==='default'?'Default · ':'')+resume.label:
            resumeChoice==='paste'?'Pasted background':resumeChoice!=='default'&&resumeChoice!=='none'?'Unavailable':'None'}</dd>
          <dt>Job description</dt><dd>{pendingDocument?.kind==='JD'?contextText:jd?.label??(jdChoice==='none'?'None':'Unavailable')}</dd>
        </dl>
      </aside>
      <div className="setup-actions">
        {optionsResult.loading&&<Status>Loading interview options…</Status>}
        {!!optionsResult.error&&<Alert retry={optionsResult.refresh}>{errorMessage(optionsResult.error)}</Alert>}
        {!!library.error&&<Alert retry={library.refresh}>{errorMessage(library.error)}</Alert>}
        {staleSource&&<Alert>A selected document version is unavailable. Choose a reviewed version or select None.</Alert>}
        {pendingDocument&&<p className="small muted">Finish reviewing the document or keep your current selection to proceed.</p>}
        {error&&<Alert>{error}</Alert>}
        {uncertain&&<Alert>Creation could not be confirmed. Retry the saved configuration to reuse its identifier, or check your overview.</Alert>}
        <button className="button" disabled={busy||!options||(!uncertain&&(!selected.length||!library.data||staleSource||!!pendingDocument))}>
          {busy?'Preparing…':uncertain?'Retry saved configuration':'Prepare Interview'} <Icon name="arrow"/>
        </button>
      </div>
    </form>
  </>;
}
