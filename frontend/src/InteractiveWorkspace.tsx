import { CodeEditor } from './CodeEditor';
import { useCallback,useEffect,useRef,useState } from 'react';
import { z } from 'zod';
import { api,ApiError,errorMessage,type PendingCommand } from './api';
import { useAuth } from './auth';
import { usePolling } from './state';
import { executeCode,type CodeObservation,type CodingLanguage } from './code-execution';
const Node=z.object({id:z.string(),type:z.string(),label:z.string(),x:z.number(),y:z.number()});
const Edge=z.object({from:z.string(),to:z.string(),label:z.string()});
const Code=z.object({language:z.enum(['javascript','typescript','python','java','c','cpp']),code:z.string().max(3500)});
const Diagram=z.object({nodes:z.array(Node).max(12),edges:z.array(Edge).max(16),notes:z.string().max(600)});
const Workspace=z.object({kind:z.enum(['CODING','SYSTEM_DESIGN']),rootQuestionId:z.string(),questionId:z.string(),workflowVersion:z.number(),problem:z.object({id:z.string(),version:z.number(),title:z.string(),description:z.string(),role:z.string(),difficulty:z.string(),constraints:z.array(z.string()).optional(),requirements:z.array(z.string()).optional(),topics:z.array(z.string()).optional(),examples:z.array(z.unknown()).optional(),publicTests:z.array(z.object({id:z.string(),input:z.record(z.string(),z.unknown()),expected:z.unknown()})).optional(),starters:z.record(z.string(),z.string()).optional(),execution:z.object({available:z.boolean(),status:z.string(),runtimes:z.record(z.string(),z.string()).optional(),reason:z.string()})}),historical:z.object({eventId:z.string(),revision:z.number(),data:z.union([Code,Diagram])}).optional(),latest:z.object({eventId:z.string(),revision:z.number(),data:z.union([Code,Diagram]),sourceHash:z.string()}).nullable(),revisions:z.array(z.object({eventId:z.string(),revision:z.number(),sourceHash:z.string()})),attempts:z.array(z.object({eventId:z.string(),artifactEventId:z.string().optional(),status:z.string(),reason:z.string().optional(),provenance:z.string().optional(),authoritative:z.boolean().optional(),durationMs:z.number().optional(),stdout:z.string().optional(),error:z.string().optional(),engine:z.string().optional(),cases:z.array(z.object({id:z.string(),status:z.string(),output:z.unknown().optional(),stdout:z.string().optional(),error:z.string().optional()})).optional()}))});
const stable=(v:any):string=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
type Design=z.infer<typeof Diagram>;
function ProblemExamples({values}:{values:unknown[]}) {
 return <div className="problem-examples">{values.map((value,index)=>{
  const parsed=z.object({input:z.unknown(),output:z.unknown()}).safeParse(value);
  return <figure key={index}><figcaption>Example {index+1}</figcaption>{parsed.success?<><strong>Input</strong><pre>{JSON.stringify(parsed.data.input)}</pre><strong>Expected output</strong><pre>{JSON.stringify(parsed.data.output)}</pre></>:<pre>{JSON.stringify(value)}</pre>}</figure>;
 })}</div>;
}
function Highlight({source}:{source:string}){return <pre className="code-preview" aria-hidden="true"><code>{source.split(/(\b(?:function|return|const|let|if|else|for|while|def|None|pass|in|class|import|true|false|null)\b|\b\d+\b)/g).map((t,i)=><span className={/^(function|return|const|let|if|else|for|while|def|None|pass|in|class|import|true|false|null|\d+)$/.test(t)?'code-keyword':undefined} key={i}>{t}</span>)}</code></pre>;}
export function ArchitectureCanvas({value,change,disabled}:{value:Design;change:(v:Design)=>void;disabled:boolean}){
 const[from,setFrom]=useState(''),[to,setTo]=useState(''),[edgeLabel,setEdgeLabel]=useState(''),drag=useRef<string|null>(null);
 const update=(id:string,patch:Partial<Design['nodes'][number]>)=>change({...value,nodes:value.nodes.map(n=>n.id===id?{...n,...patch}:n)});
 return <section aria-label="Architecture editor"><p id="canvas-help">Drag components or focus one and use arrow keys to move it. All labels and connections can also be edited below. Tab leaves each control.</p>
 <div className="design-canvas-shell" role="region" aria-label="Scrollable architecture canvas" tabIndex={0}><svg className="design-canvas" viewBox="0 0 960 540" aria-label="Interactive architecture diagram" role="group" onPointerMove={e=>{if(disabled||!drag.current)return;const box=e.currentTarget.getBoundingClientRect();update(drag.current,{x:Math.max(0,Math.min(800,Math.round((e.clientX-box.left)/box.width*960))),y:Math.max(0,Math.min(450,Math.round((e.clientY-box.top)/box.height*540)))});}} onPointerUp={()=>drag.current=null} onPointerCancel={()=>drag.current=null}>
 {value.edges.map((e,i)=>{const a=value.nodes.find(n=>n.id===e.from)!,b=value.nodes.find(n=>n.id===e.to)!;return a&&b?<g key={i}><path d={`M ${a.x+65} ${a.y+25} L ${b.x+65} ${b.y+25}`} stroke="currentColor" fill="none"/><text x={(a.x+b.x)/2+65} y={(a.y+b.y)/2+18}>{e.label||'connects to'}</text></g>:null;})}
 {value.nodes.map(n=><g key={n.id} role="button" aria-label={`Move component ${n.label.slice(0,18)} ${n.type}`} aria-describedby="canvas-help" tabIndex={disabled?-1:0} transform={`translate(${n.x},${n.y})`} onPointerDown={e=>{if(disabled)return;drag.current=n.id;e.currentTarget.ownerSVGElement?.setPointerCapture?.(e.pointerId);}} onKeyDown={e=>{const delta:Record<string,[number,number]>={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,-10],ArrowDown:[0,10]};if(disabled||!delta[e.key])return;e.preventDefault();update(n.id,{x:Math.max(0,Math.min(800,n.x+delta[e.key][0])),y:Math.max(0,Math.min(450,n.y+delta[e.key][1]))});}}><rect width="130" height="52" rx="8"/><text x="8" y="20">{n.label.slice(0,18)}</text><text x="8" y="40">{' '+n.type}</text></g>)}
 </svg></div><button type="button" disabled={disabled||value.nodes.length>=12} onClick={()=>change({...value,nodes:[...value.nodes,{id:crypto.randomUUID(),label:`Service ${value.nodes.length+1}`,type:'service',x:40+(value.nodes.length%4)*220,y:60+Math.floor(value.nodes.length/4)*130}]})}>Add component</button>
 <div className="design-components">{value.nodes.map(n=><fieldset key={n.id} disabled={disabled}><legend>Component {n.id.slice(0,8)}</legend><label>Component label<input aria-label={`Label ${n.id}`} maxLength={70} value={n.label} onChange={e=>update(n.id,{label:e.target.value})}/></label><label>Component type<select aria-label={`Type ${n.id}`} value={n.type} onChange={e=>update(n.id,{type:e.target.value})}>{['client','gateway','service','database','queue','cache'].map(t=><option key={t}>{t}</option>)}</select></label><label>X position<input type="number" min={0} max={800} value={n.x} onChange={e=>update(n.id,{x:Math.max(0,Math.min(800,Number(e.target.value)))})}/></label><label>Y position<input type="number" min={0} max={450} value={n.y} onChange={e=>update(n.id,{y:Math.max(0,Math.min(450,Number(e.target.value)))})}/></label><button type="button" onClick={()=>change({...value,nodes:value.nodes.filter(x=>x.id!==n.id),edges:value.edges.filter(e=>e.from!==n.id&&e.to!==n.id)})}>Remove {n.label}</button></fieldset>)}</div>
 <fieldset disabled={disabled}><legend>Connections</legend><label>From component<select aria-label="From component" value={from} onChange={e=>setFrom(e.target.value)}><option value="">Choose</option>{value.nodes.map(n=><option value={n.id} key={n.id}>{n.label}</option>)}</select></label><label>To component<select aria-label="To component" value={to} onChange={e=>setTo(e.target.value)}><option value="">Choose</option>{value.nodes.map(n=><option value={n.id} key={n.id}>{n.label}</option>)}</select></label><label>Connection label<input aria-label="Connection label" maxLength={70} value={edgeLabel} onChange={e=>setEdgeLabel(e.target.value)}/></label><button type="button" disabled={!value.nodes.some(n=>n.id===from)||!value.nodes.some(n=>n.id===to)||from===to||value.edges.length>=16} onClick={()=>{change({...value,edges:[...value.edges,{from,to,label:edgeLabel}]});setEdgeLabel('');}}>Add connection</button><ul>{value.edges.map((e,i)=><li key={i}>{value.nodes.find(n=>n.id===e.from)?.label} → {value.nodes.find(n=>n.id===e.to)?.label}: {e.label}<button type="button" onClick={()=>change({...value,edges:value.edges.filter((_,j)=>i!==j)})}>Remove connection {i+1}</button></li>)}</ul></fieldset>
 <label>Requirements, assumptions and trade-off notes<textarea disabled={disabled} aria-label="Requirements, assumptions and trade-off notes" value={value.notes} maxLength={600} onChange={e=>change({...value,notes:e.target.value})}/></label></section>;
}
export function InteractiveWorkspace({id,root,version,disabled,onUse,onWorkflowVersion,refresh}:{id:string;root:string;version:number;disabled:boolean;onUse:(eventId:string|null)=>void;onWorkflowVersion?:(version:number)=>void;refresh:()=>void}){
 const auth=useAuth(),key=`aperture.artifact.${auth.user!.id}.${id}.${root}`;
 const load=useCallback((signal:AbortSignal)=>api.request(`/interviews/${id}/workspace`,Workspace,{signal}),[id]);const result=usePolling(load);const w=result.data;
 const currentVersion=useRef(version);currentVersion.current=Math.max(currentVersion.current,version,w?.workflowVersion??0);
 function acceptVersion(next:number){currentVersion.current=Math.max(currentVersion.current,next);onWorkflowVersion?.(next);}
 const[data,setData]=useState<any>(null),[base,setBase]=useState(0),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[running,setRunning]=useState(false),[error,setError]=useState(''),[pending,setPending]=useState<PendingCommand|null>(null),[observation,setObservation]=useState<CodeObservation|null>(null),[observationSaved,setObservationSaved]=useState(false);const initialized=useRef(false),execution=useRef<AbortController|null>(null);
 useEffect(()=>()=>execution.current?.abort(),[]);
 useEffect(()=>{if(!w||initialized.current)return;initialized.current=true;let cached:any;try{const text=sessionStorage.getItem(key);if(text&&text.length<20000)cached=JSON.parse(text);}catch{/* Ignore corrupt tab-local data. */}
  const shape=w.kind==='CODING'?Code:Diagram;const local=shape.safeParse(cached?.dirty||cached?.pending?cached?.data:null);setData(local.success?local.data:w.latest?.data??(w.kind==='CODING'?{language:'javascript',code:w.problem.starters!.javascript}:{nodes:[],edges:[],notes:''}));setBase(local.success&&Number.isInteger(cached.base)?cached.base:w.latest?.revision??0);setDirty(local.success?!!cached.dirty:false);if(cached?.pending?.command?.type==='save_artifact')setPending(cached.pending);const previous=w.attempts.find(a=>a.provenance==='BROWSER_REPORTED_UNTRUSTED'&&a.authoritative===false&&a.artifactEventId===w.latest?.eventId);if(previous)setObservation({status:previous.status as CodeObservation['status'],durationMs:previous.durationMs??0,stdout:previous.stdout??'',...(previous.error?{error:previous.error}:{}),engine:previous.engine??'unknown',cases:(previous.cases??[]).map(c=>({id:c.id,status:c.status as any,...(c.output!==undefined?{output:c.output}:{}),...(c.stdout?{stdout:c.stdout}:{}),...(c.error?{error:c.error}:{})})),provenance:'BROWSER_REPORTED_UNTRUSTED',authoritative:false});setObservationSaved(!!previous);
 },[w,key]);
 useEffect(()=>{onUse(!dirty&&!pending&&w?.latest?.revision===base?w.latest.eventId:null);return()=>onUse(null);},[dirty,pending,w?.latest?.eventId,base,onUse]);
 function change(next:any){setObservation(null);setObservationSaved(false);setData(next);setDirty(true);try{sessionStorage.setItem(key,JSON.stringify({data:next,base,dirty:true,pending:null}));}catch{setError('Browser draft storage is full. Save a server revision before leaving.');}}
 async function save(){if(!w||!data||busy)return;setBusy(true);setError('');const command:PendingCommand=pending??{key:crypto.randomUUID(),version:currentVersion.current,command:{type:'save_artifact',payload:{questionId:undefined}}};if(!pending)command.command.payload={questionId:w.questionId,baseRevision:base,artifact:data};
  try{sessionStorage.setItem(key,JSON.stringify({data,base,dirty:true,pending:command}));setPending(command);acceptVersion((await api.command(id,command)).version);const fresh=await load(new AbortController().signal);const same=stable(fresh.latest!.data)===stable(data);const savedBase=same?fresh.latest!.revision:base+1;setBase(savedBase);setDirty(!same);setPending(null);sessionStorage.setItem(key,JSON.stringify({data,base:savedBase,dirty:!same}));if(!same)setError('A newer revision was saved elsewhere. Your draft is retained; restore or explicitly save it as another revision.');result.refresh();refresh();}catch(e){setError(errorMessage(e));if(e instanceof ApiError&&e.status>=400&&e.status<500){setPending(null);sessionStorage.setItem(key,JSON.stringify({data,base,dirty:true}));}}finally{setBusy(false);}}
 async function run(){if(!w?.latest||dirty||data.language===undefined)return;setBusy(true);setRunning(true);setError('');setObservation(null);setObservationSaved(false);execution.current=new AbortController();try{const testProblem={id:w.problem.id,publicTests:w.problem.publicTests??[]};const local=await executeCode(testProblem,(w.latest.data as z.infer<typeof Code>).code,data.language as CodingLanguage,execution.current.signal);if(execution.current.signal.aborted)return;setRunning(false);execution.current=null;setObservation(local);const{status,durationMs,stdout,error,engine,cases}=local;const receipt=await api.command(id,{key:crypto.randomUUID(),version:currentVersion.current,command:{type:'run_code',payload:{questionId:w.questionId,artifactEventId:w.latest.eventId,observation:{status,durationMs,stdout,error,engine,cases}}}});acceptVersion(receipt.version);setObservationSaved(true);result.refresh();refresh();}catch(e){setError(errorMessage(e));}finally{execution.current=null;setRunning(false);setBusy(false);}}
 if(!w||!data)return <p role="status">{result.error?errorMessage(result.error):'Restoring interactive workspace…'}</p>;
 const locked=disabled||busy||!!pending;
 const coding=w.kind==='CODING';
 const canPreview=w.problem.execution.runtimes?.[data.language]==='AVAILABLE_UNTRUSTED';
 const saveButton=<button type="button" disabled={disabled||busy||(!dirty&&!pending&&!!w.latest)} onClick={()=>void save()}>{pending?'Retry saved revision':'Save revision'}</button>;
 const savedStatus=busy?'Saving or running your work…':dirty?'Draft saved in this tab. Save a revision to submit.':w.latest?'Saved revision '+w.latest.revision+'.':'Save a revision before submitting.';
 return <section className="interactive-workspace" aria-label={(coding?'Coding':'System design')+' workspace'}>
  {error&&<p role="alert">{error}</p>}
  {coding ? <div className="coding-layout">
   <div className="coding-problem">
    <h2>{w.problem.title}</h2><p>{w.problem.description}</p>
    <details><summary>Examples and constraints</summary><ProblemExamples values={w.problem.examples??[]}/>
     <ul>{w.problem.constraints?.map(c=><li key={c}>{c}</li>)}</ul>
    </details>
    <details><summary>Public validation cases</summary><pre>{JSON.stringify(w.problem.publicTests,null,2)}</pre></details>
   </div>
   <div className="editor-pane">
    <label>Programming language<select aria-label="Programming language" disabled={locked} value={data.language} onChange={e=>{setObservation(null);change({...data,language:e.target.value});}}>
     {['javascript','typescript','python','java','c','cpp'].map(language=><option key={language} value={language}>{({javascript:'JavaScript',typescript:'TypeScript',python:'Python',java:'Java',c:'C',cpp:'C++'} as Record<string,string>)[language]}{w.problem.execution.runtimes?.[language]?.startsWith('UNAVAILABLE')?' — execution unavailable':''}</option>)}
    </select></label>
    <CodeEditor label="Source code" rows={9} maxLength={3500} value={data.code} disabled={locked} onChange={code=>{setObservation(null);change({...data,code});}}/>
    <div className="actions workspace-actions">{saveButton}
     {canPreview&&<button type="button" disabled={locked||dirty||!w.latest} onClick={()=>void run()}>Run Code</button>}
     {running&&<button type="button" onClick={()=>execution.current?.abort()}>Stop execution</button>}
     <button type="button" disabled={locked} onClick={()=>change({...data,code:w.problem.starters?.[data.language]??''})}>Load starter code</button>
     {w.latest&&!dirty&&<button type="button" disabled={locked} onClick={()=>document.getElementById('answer')?.focus()}>Explain solution below</button>}
    </div>
    <p role="status">{savedStatus}</p>
    <p className="workspace-note">{canPreview?'Public browser previews are untrusted and do not affect scores.':'Source review only. Execution is unavailable for this language.'}</p>
    <details><summary>Syntax preview</summary><Highlight source={data.code}/></details>
    {observation&&<section aria-label="Code execution output">
     <h3>Output</h3>
     <p role="status">{observation.status} · {Math.round(observation.durationMs)} ms · browser-reported, untrusted</p>
     {observation.error&&<p role="alert">{observation.error}</p>}
     <pre>{observation.stdout||'(no output)'}</pre>
     <h3>Public test results</h3>
     <ul className="test-result-list">{observation.cases.map((c,i)=><li key={c.id+'-'+i}>{c.id}: {c.status}{c.output!==undefined?' · '+JSON.stringify(c.output):''}{c.error?' · '+c.error:''}{c.stdout?' · stdout: '+c.stdout:''}</li>)}</ul>
     <p className="small">Runtime: {observation.engine}. {observationSaved?'Saved as an untrusted browser observation; never server-verified.':'This result is local to this browser.'}</p>
    </section>}
   </div>
  </div> : <>
   <h2>{w.problem.title}</h2><p>{w.problem.description}</p>
   <ul>{(w.problem.constraints??w.problem.requirements??[]).map(t=><li key={t}>{t}</li>)}</ul>
   <ArchitectureCanvas value={data} change={change} disabled={locked}/>
   <div className="actions">{saveButton}</div><p role="status">{savedStatus}</p>
  </>}
  {w.latest&&<details>
   <summary>Saved revisions ({w.revisions.length})</summary>
   <label>Revision history<select defaultValue="" disabled={locked} onChange={async e=>{
    if(!e.target.value)return;
    try{
     const history=await api.request('/interviews/'+id+'/workspace?revision='+encodeURIComponent(e.target.value),Workspace);
     if(history.historical){
      const next=history.historical.data,newBase=history.latest!.revision;
      setObservation(null);setObservationSaved(false);setData(next);setBase(newBase);setDirty(true);
      sessionStorage.setItem(key,JSON.stringify({data:next,base:newBase,dirty:true}));
     }
    }catch(e){setError(errorMessage(e));}
   }}><option value="">Choose a revision</option>{w.revisions.map(r=><option key={r.eventId} value={r.eventId}>Revision {r.revision}</option>)}</select></label>
   <div className="actions">
    <button type="button" disabled={locked} onClick={()=>{setObservation(null);setObservationSaved(false);setData(w.latest!.data);setBase(w.latest!.revision);setDirty(false);sessionStorage.removeItem(key);}}>Restore saved revision</button>
    {base<w.latest.revision&&<button type="button" disabled={locked} onClick={()=>{setObservation(null);setObservationSaved(false);setBase(w.latest!.revision);setDirty(true);sessionStorage.setItem(key,JSON.stringify({data,base:w.latest!.revision,dirty:true}));}}>Keep my draft as a new revision</button>}
   </div>
  </details>}
  <details><summary>Workspace details</summary>
   <p>{w.problem.role} · {w.problem.difficulty} · {w.problem.id}@{w.problem.version}</p>
   {coding&&<p>{w.problem.execution.reason} Browser observations do not affect scores.</p>}
   {w.attempts[0]&&<p>Last Run Code request: {w.attempts[0].status} — {w.attempts[0].reason}</p>}
  </details>
 </section>;
}
