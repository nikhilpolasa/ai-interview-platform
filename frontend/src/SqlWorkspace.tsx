import { CodeEditor } from './CodeEditor';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, errorMessage, type PendingCommand } from './api';
import { usePolling } from './state';
import { executeSql, type SqlObservation } from './sql-execution';
const Problem=z.object({id:z.string(),version:z.string(),title:z.string(),description:z.string(),schema:z.string(),sample:z.string(),starter:z.string(),fingerprint:z.string(),fixtures:z.array(z.object({id:z.string(),seed:z.string(),rows:z.array(z.array(z.unknown()))})),columns:z.array(z.string())});
const Workspace=z.object({enabled:z.literal(true),questionId:z.string(),rootQuestionId:z.string(),workflowVersion:z.number(),problem:Problem,latest:z.object({eventId:z.string(),query:z.string(),revision:z.number()}).nullable(),attempts:z.array(z.object({eventId:z.string(),result:z.object({status:z.string(),durationMs:z.number(),matched:z.number(),total:z.number(),provenance:z.string()})}))});
export function SqlWorkspace({id,root,disabled,onSelect,onWorkflowVersion,refresh}:{id:string;root:string;disabled:boolean;onSelect:(id:string|null)=>void;onWorkflowVersion:(version:number)=>void;refresh:()=>void}){
 const load=useCallback((signal:AbortSignal)=>api.request(`/interviews/${id}/sql-workspace`,Workspace,{signal}),[id]);const state=usePolling(load),w=state.data;
 const key=`sql-draft:${id}:${root}`,pendingKey=key+':pending';
 const [query,setQuery]=useState(''),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<SqlObservation|null>(null);
 const controller=useRef<AbortController|null>(null),lock=useRef(false),initialized=useRef(false);
 useEffect(()=>()=>{controller.current?.abort();onSelect(null);},[onSelect]);
 useEffect(()=>{if(!w||initialized.current)return;initialized.current=true;const draft=sessionStorage.getItem(key);setQuery(draft??w.latest?.query??w.problem.starter);setDirty(draft!==null&&draft!==w.latest?.query);},[w,key]);
 useEffect(()=>{onSelect(!busy&&!dirty&&w?.latest?.query===query?w.latest.eventId:null);},[w,query,dirty,busy,onSelect]);
 function change(value:string){setQuery(value);setDirty(true);setResult(null);sessionStorage.setItem(key,value);onSelect(null);}
 async function command(type:string,payload:Record<string,unknown>,version:number){
  const saved=sessionStorage.getItem(pendingKey);let envelope:PendingCommand;
  if(saved)envelope=JSON.parse(saved);else{envelope={key:crypto.randomUUID(),version,command:{type,payload}};sessionStorage.setItem(pendingKey,JSON.stringify(envelope));}
  let receipt;try{receipt=await api.command(id,envelope);sessionStorage.removeItem(pendingKey);}catch(e){if((e as {status?:number}).status&&Number((e as {status?:number}).status)<500)sessionStorage.removeItem(pendingKey);throw e;}
  onWorkflowVersion(receipt.version);
  if(envelope.command.type!==type||JSON.stringify(envelope.command.payload)!==JSON.stringify(payload)){state.refresh();refresh();throw new Error('Previous request confirmed. Retry the current action.');}
  state.refresh();refresh();return api.request(`/interviews/${id}/sql-workspace`,Workspace);
 }
 async function act(run:boolean,reset=false){
  if(lock.current||!w)return;lock.current=true;setBusy(true);setError('');onSelect(null);
  try{
   const text=reset?w.problem.starter:query;let fresh=w;
   if(reset||dirty||!w.latest||sessionStorage.getItem(pendingKey))fresh=await command('save_sql',{questionId:w.questionId,baseRevision:w.latest?.revision??0,query:text},w.workflowVersion);
   if(reset){setQuery(text);setResult(null);}
   setDirty(false);sessionStorage.removeItem(key);
   if(run){
    setResult(null);
    controller.current=new AbortController();
    const observation=await executeSql(fresh.problem,text,controller.current.signal);
    const {status,durationMs,matched,total,engine}=observation;
    fresh=await command('sql_attempt',{questionId:fresh.questionId,sqlRevisionId:fresh.latest!.eventId,result:{status,durationMs,matched,total,engine}},fresh.workflowVersion);
    setResult(observation);
   }
   onSelect(fresh.latest!.eventId);
  }catch(e){setError(errorMessage(e));}finally{lock.current=false;setBusy(false);}
 }
 if(!w)return <p role="status">{state.error?errorMessage(state.error):'Restoring SQL workspace…'}</p>;
 return <section aria-label="SQL workspace" className="panel sql-workspace"><h2>{w.problem.title}</h2><p>{w.problem.description}</p>
 <details><summary>Database schema and sample data</summary><pre>{w.problem.schema}</pre><pre>{w.problem.sample}</pre></details>
 <CodeEditor label="SQL query" rows={8} maxLength={3000} value={query} disabled={disabled||busy} onChange={change}/>
 <div className="actions"><button disabled={disabled||busy||!query.trim()} onClick={()=>void act(true)}>Run Query</button><button disabled={disabled||busy||!query.trim()} onClick={()=>void act(false)}>Save SQL draft</button><button disabled={disabled||busy} onClick={()=>void act(false,true)}>Reset SQL workspace</button>{busy&&<button onClick={()=>controller.current?.abort()}>Stop query</button>}</div>
 <p role="status">{busy?'Running or saving SQL…':dirty?'Unsaved changes. Save before submitting.':w.latest?`Saved SQL revision ${w.latest.revision}.`:'Run or save your query before submitting.'}</p>{error&&<p role="alert">{error}</p>}
 <p className="workspace-note">SQLite runs in this browser. Public test results are untrusted and do not affect scores.</p>
 {result&&<div role="region" aria-label="SQL results"><p role="status">{result.status} · {Math.round(result.durationMs)} ms · {result.matched}/{result.total} public cases matched (browser-reported).</p>{result.error&&<p role="alert">{result.error}</p>}{result.status==='SUCCESS'&&<><p>{result.rows?.length??0} sample rows.</p><div tabIndex={0} role="region" aria-label="Query result table"><table><caption>Sample query results</caption><thead><tr>{result.columns?.map((c,i)=><th scope="col" key={i}>{c}</th>)}</tr></thead><tbody>{result.rows?.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell===null?'NULL':String(cell)}</td>)}</tr>)}</tbody></table></div></>}</div>}
 <details><summary>Query rules</summary><p>Use one read-only SELECT or WITH statement. Three public cases run with a 1,500 ms limit and up to 100 rows per case. Each run starts fresh. Row order is ignored, and duplicate counts and NULL values are preserved.</p></details>
 {w.attempts.length>0&&<details><summary>Saved browser attempts ({w.attempts.length})</summary>{w.attempts.map(a=><p key={a.eventId}>{a.result.status} · {Math.round(a.result.durationMs)} ms · {a.result.matched}/{a.result.total} · browser-reported, not verified</p>)}</details>}</section>;
}
