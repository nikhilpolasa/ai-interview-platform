import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, errorMessage } from './api';
import { Alert, Confirmation, PageTitle, Status } from './components';
import { pdfDigest, preparation } from './preparation-api';
import { usePolling } from './state';

export function PreparationLibrary(){
  const navigate=useNavigate();const load=useCallback((signal:AbortSignal)=>preparation.list(signal),[]);const result=usePolling(load,5000);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');const upload=useRef<{file:File;key:string;digest:string}|null>(null);const textIntent=useRef<{text:string;kind:'jds'|'resume-text';key:string}|null>(null);const controller=useRef(new AbortController());const active=useRef(true);
  useEffect(()=>()=>{active.current=false;controller.current.abort();},[]);
  async function submit(event:FormEvent<HTMLFormElement>,kind:'pdf'|'jds'|'resume-text'){
    event.preventDefault();if(busy)return;const form=new FormData(event.currentTarget);setBusy(true);setError('');
    try{
      let receipt;
      if(kind==='pdf'){
        const file=form.get('file') as File;
        const digest=await pdfDigest(file);
        if(upload.current?.digest!==digest)upload.current={file,key:crypto.randomUUID(),digest};receipt=await preparation.upload(file,upload.current.key,controller.current.signal);
      }else{
        const text=String(form.get('text'));if(textIntent.current?.text!==text||textIntent.current.kind!==kind)textIntent.current={text,kind,key:crypto.randomUUID()};receipt=await preparation.create(kind,text,textIntent.current.key,controller.current.signal);
      }
      if(active.current)navigate('/preparation/'+receipt.documentId);
    }catch(e){if(active.current)setError(errorMessage(e)+' If the response was interrupted, check the library before uploading again.');}finally{if(active.current)setBusy(false);}
  }
  return <><PageTitle title="Resume & job descriptions">Add optional context for personalized questions. Review extracted information before using it in an interview.</PageTitle>{error&&<Alert>{error}</Alert>}<div className="preparation-grid"><form className="panel" id="resume-upload" tabIndex={-1} onSubmit={e=>void submit(e,'pdf')}><h2>Upload a resume</h2><p className="muted small">PDF only, up to 5 MiB and 15 pages. No OCR: scanned, encrypted or unreadable files may require pasted text.</p><label>Resume PDF<input name="file" type="file" accept="application/pdf,.pdf" required disabled={busy}/></label><p className="small muted">Private original retained up to 30 days. Parsed versions remain until removed. Interview snapshots have separate history retention.</p><button className="button" disabled={busy}>Upload and extract</button></form><form className="panel" onSubmit={e=>void submit(e,'jds')}><h2>Add a job description</h2><label>Job description text<textarea name="text" minLength={50} maxLength={20000} required rows={5} disabled={busy}/></label><p className="small muted">50–20,000 characters. Links are text only; we do not visit them.</p><button className="button" disabled={busy}>Analyze job description</button></form></div><details className="panel paste-fallback"><summary>Prefer to paste resume text?</summary><form onSubmit={e=>void submit(e,'resume-text')}><label>Resume source text<textarea name="text" required minLength={50} maxLength={50000} rows={6}/></label><button disabled={busy}>Analyze resume text</button></form></details><div className="section-header"><h2>Your private library</h2><Link to="/practice/new">Configure interview</Link></div>{!!result.error&&<Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>}{result.loading?<Status>Loading your documents…</Status>:!result.data?.documents.length?<div className="panel"><p>No documents yet. Upload a resume or paste a JD to get started.</p></div>:<div className="history-list">{result.data.documents.map(d=><Link className="history-row" to={'/preparation/'+d.id} key={d.id}><div className="history-title"><h3>{d.filename??(d.kind==='JD'?'Job description':'Resume')}</h3><p>{new Date(d.createdAt).toLocaleString()} · Version {d.versions[0]?.revision}{d.versions.some(version=>version.id===result.data?.defaultResumeVersionId)&&' · Account default'}</p></div><span className="badge">{d.versions[0]?.confirmed?'Reviewed':d.versions[0]?.status==='READY'?'Review required':d.versions[0]?.status.toLowerCase()}</span></Link>)}</div>}</>;
}
const shapes:Record<string,unknown>={education:{institution:'',degree:null,field_of_study:null,start_date:null,end_date:null,grade:null},experience:{organization:'',role:null,start_date:null,end_date:null,description:null},projects:{name:'',description:null,technologies:[],concepts:[]},volunteer_experience:{name:'',organization:null,date:null,description:null}};
const label=(name:string)=>name.replaceAll('_',' ').replace(/^./,s=>s.toUpperCase());
function ProfileFields({value,path='',name='Profile',change}:{value:any;path?:string;name?:string;change:(value:any)=>void}){
  if(Array.isArray(value))return <fieldset className="profile-list"><legend>{label(name)}</legend>{value.map((item,index)=><div className="profile-item" key={index}><ProfileFields value={item} path={`${path}/${index}`} name={`${name} ${index+1}`} change={updated=>change(value.map((v,i)=>i===index?updated:v))}/><button type="button" className="text-button" onClick={()=>change(value.filter((_,i)=>i!==index))}>Remove {label(name)} {index+1}</button></div>)}<button type="button" onClick={()=>change([...value,structuredClone(shapes[name]??'')])}>Add {label(name)}</button></fieldset>;
  if(value&&typeof value==='object')return <div className="profile-fields">{Object.entries(value).map(([key,v])=><ProfileFields key={key} value={v} path={`${path}/${key}`} name={key} change={updated=>change({...value,[key]:updated})}/>)}</div>;
  const required=/^\/(projects|volunteer_experience)\/\d+\/name$|^\/education\/\d+\/institution$|^\/experience\/\d+\/organization$/.test(path)||/^\/(skills|achievements|certifications|links|participation)\/\d+$/.test(path)||/\/(technologies|concepts)\/\d+$/.test(path);
  const optional=!required&&(value===null||['name','email','phone','location','summary','degree','field_of_study','start_date','end_date','grade','role','description','date'].includes(name));
  return <label className={['summary','description'].includes(name)?'long-field':undefined}>{label(name)}{['summary','description'].includes(name)?<textarea value={value??''} rows={3} maxLength={2000} aria-label={`Profile ${path}`} onChange={e=>change(e.target.value||null)}/>:<input value={value??''} maxLength={2000} required={required} aria-label={`Profile ${path}`} onChange={e=>change(e.target.value===''&&optional?null:e.target.value)}/>}</label>;
}
export function DocumentReview(){const{id}=useParams();const[params]=useSearchParams();const versionId=params.get('version');return <Review key={id+':'+versionId} id={id!} versionId={versionId}/>;}
export function Review({id,versionId,onSelect,onRemove}:{id:string;versionId:string|null;onSelect?:(id:string)=>void;onRemove?:()=>void}){
  const navigate=useNavigate();const load=useCallback(async(signal:AbortSignal)=>{const response=await preparation.document(id,signal);if(versionId)response.document.versions=[(await preparation.version(id,versionId,signal)).version];return response;},[id,versionId]);const result=usePolling(load);const d=result.data?.document,v=d?.versions[0];
  const [draft,setDraft]=useState<Record<string,unknown>|null>(null),[jdText,setJdText]=useState(''),[accepted,setAccepted]=useState<string[]>([]),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[deleting,setDeleting]=useState(false);
  const intent=useRef<{key:string;body:unknown}|null>(null);const controller=useRef(new AbortController());const active=useRef(true);
  useEffect(()=>()=>{active.current=false;controller.current.abort();},[]);
  useEffect(()=>{setDraft(v?.profile?structuredClone(v.profile):null);setJdText(v?.sourceText??'');setConfirmed(false);setAccepted([]);},[v?.id,v?.status]);
  useEffect(()=>{if(v?.id&&!onSelect)document.querySelector<HTMLElement>('[data-page-title]')?.focus();},[v?.id,onSelect]);
  async function setDefault(version:string|null){
    setBusy(true);setError('');
    try{await preparation.defaultResume(version);setDefaultSaved(version?'Default resume updated.':'Default resume cleared.');}
    catch(e){setError(errorMessage(e));}
    finally{setBusy(false);}
  }
  const [defaultSaved,setDefaultSaved]=useState('');
  async function save(e:FormEvent){e.preventDefault();if(busy||!v||!d)return;setBusy(true);setError('');
    if(!intent.current)intent.current={key:crypto.randomUUID(),body:{baseVersionId:v.id,...(d.kind==='RESUME'?{profile:draft}:{text:jdText}),confirmed,acceptedInferences:accepted}};
    try{await preparation.save(id,intent.current.body,intent.current.key,controller.current.signal);intent.current=null;if(active.current){setConfirmed(false);result.refresh();}}
    catch(e){if(active.current){setError(errorMessage(e));if(e instanceof ApiError&&e.status>=400&&e.status<500)intent.current=null;}}
    finally{if(active.current)setBusy(false);}
  }
  if(!d||!v)return <><PageTitle title="Review your document"/>{result.error?<Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>:<Status>Loading your private document…</Status>}</>;
  const inferences=(v.claims??[]).filter(c=>c.origin==='INFERRED'&&!c.confirmed);
  const history=result.data?.history??[v];const historical=history[0]?.id!==v.id;
  return <>{!onSelect&&<Link className="back-link" to="/preparation">← Your library</Link>}<PageTitle eyebrow={`VERSION ${v.revision} · ${v.confirmed?'REVIEWED':'REVIEW REQUIRED'}`} title={d.kind==='RESUME'?'Your resume, reviewed.':'The role, in context.'}>Extracted text and AI interpretations are candidate claims, not independently verified facts or demonstrated skill.</PageTitle>{!onSelect&&<label>Document version<select value={v.id} onChange={e=>navigate('/preparation/'+encodeURIComponent(id)+'?version='+encodeURIComponent(e.target.value))}>{history.map(item=><option value={item.id} key={item.id}>Version {item.revision} - {item.confirmed?'Reviewed':item.status}</option>)}</select></label>}{historical&&<Status>This historical version is read-only. <Link to={'/preparation/'+encodeURIComponent(id)}>Open the latest version to edit</Link>.</Status>}{error&&<Alert>{error}</Alert>}{!!result.error&&<Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>}{['PENDING','RUNNING'].includes(v.status)&&<Status>{v.errorCode?'The analysis service is temporarily unavailable or returned invalid data. A bounded retry is scheduled.':'Extracting and analyzing safely. You can leave this page and return to the saved job.'}</Status>}{v.status==='FAILED'&&<Alert>Analysis could not finish safely. The PDF may be unreadable, scanned or encrypted, or the analysis provider may be unavailable. Try again or use pasted text.<button disabled={busy} onClick={async()=>{setBusy(true);try{await preparation.retry(id);result.refresh();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}}>Retry analysis</button></Alert>}
    {v.status==='READY'&&draft&&<><div className="actions">{v.confirmed&&(onSelect
      ?<button type="button" className="button" onClick={()=>onSelect(v.id)}>Use for this interview</button>
      :<Link className="button" to={'/practice/new?'+(d.kind==='RESUME'?'resume':'jd')+'='+encodeURIComponent(v.id)}>Use for an interview</Link>)}
      {!onSelect&&d.kind==='RESUME'&&v.confirmed&&<button type="button" disabled={busy} onClick={()=>void setDefault(v.id)}>Set as default resume</button>}
      {!onSelect&&d.kind==='RESUME'&&v.confirmed&&<button type="button" disabled={busy} onClick={()=>void setDefault(null)}>Clear account default</button>}
      {defaultSaved&&<Status>{defaultSaved}</Status>}{d.kind==='RESUME'&&d.expiresAt&&<a href={`/api/preparation/documents/${encodeURIComponent(id)}/file`} download>Download original PDF</a>}</div><form onSubmit={save} className="panel profile-editor"><fieldset disabled={busy||!!intent.current||historical}><legend>{d.kind==='RESUME'?'Correct your structured profile':'Review the extracted job description'}</legend>{d.kind==='RESUME'?<ProfileFields value={draft} change={setDraft}/>:<><label>JD source text<textarea value={jdText} rows={9} minLength={50} maxLength={20000} onChange={e=>setJdText(e.target.value)}/></label><p className="small muted">Changing the source creates a new analysis version. Review and confirm that version before using it.</p><dl className="jd-profile">{Object.entries(draft).map(([kind,value])=><div key={kind}><dt>{label(kind)}</dt><dd>{(Array.isArray(value)?value:value?[value]:[]).map((item:any,index:number)=><div key={index}><strong>{item.text}</strong><blockquote>{item.quote}</blockquote></div>)}{!value||Array.isArray(value)&&!value.length?'Not stated in source.':''}</dd></div>)}</dl></>}
      <details className="provenance"><summary>Source evidence and provenance ({v.claims?.length??0} fields)</summary><ul>{v.claims?.map(c=><li key={c.path}><strong>{c.path}: {c.value}</strong><span className="badge">{c.origin==='EXTRACTED'?'Extracted':c.origin==='USER_PROVIDED'?'User provided':'Inferred / unverified'}</span>{c.quote&&<blockquote>{c.quote}</blockquote>}{c.start!==null&&<span className="small muted">Source characters {c.start}–{c.end}</span>}</li>)}</ul></details>
      {inferences.length>0&&<fieldset><legend>Inferences require individual confirmation</legend><p className="small muted">These values were not found verbatim. Correct or remove them, or explicitly attest each remaining claim. Attestation does not prove ability.</p>{inferences.map(c=><label className="checkbox" key={c.path}><input type="checkbox" checked={accepted.includes(c.path)} onChange={e=>setAccepted(values=>e.target.checked?[...values,c.path]:values.filter(v=>v!==c.path))}/>I attest {c.path}: {c.value}</label>)}</fieldset>}
      <label className="checkbox"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed this profile or JD and understand that its statements are claims, not proven interview performance.</label></fieldset><button className="button" disabled={busy||historical||(!confirmed&&!(d.kind==='JD'&&jdText!==v.sourceText))}>{intent.current?'Retry saved review':d.kind==='JD'&&jdText!==v.sourceText?'Analyze revised JD':'Save reviewed version'}</button></form><details className="panel source-text"><summary>Original extracted or pasted source</summary><p className="preserve">{v.sourceText}</p></details></>}
    <div className="actions"><button className="text-button" disabled={busy} onClick={()=>setDeleting(true)}>Remove from library</button></div>{deleting&&<Confirmation title="Remove this library document?" detail="The PDF, text and library profile versions will be purged. Existing interview snapshots and reports are retained; this is not deletion of your interview history." label="Remove document" close={()=>setDeleting(false)} confirm={()=>{setDeleting(false);setBusy(true);void preparation.remove(id).then(()=>onRemove?onRemove():navigate('/preparation')).catch(e=>setError(errorMessage(e))).finally(()=>setBusy(false));}}/>}</>;
}
export function GroundingComparison({resumeVersionId,jdVersionId}:{resumeVersionId:string;jdVersionId:string}){
  const compare=useCallback((signal:AbortSignal)=>preparation.compare({resumeVersionId,jdVersionId},signal),[resumeVersionId,jdVersionId]);
  const result=usePolling(compare,30000);
  if(result.error)return <Alert retry={result.refresh}>{errorMessage(result.error)}</Alert>;
  if(!result.data?.comparison.length)return null;
  return <details className="grounding-comparison"><summary>Compare resume claims with job requirements</summary>
    {result.data.comparison.map(row=><details key={row.requirementRef}>
      <summary>{row.requirement} ? {row.status==='RESUME_CLAIM_PRESENT'?'Resume claim found':'Not evidenced in resume'}</summary>
      <blockquote>{row.quote}</blockquote><p className="small">{row.uncertainty}</p>
      {row.claimRefs.map(ref=><p className="small evidence-ref" key={ref}>{ref}</p>)}
    </details>)}
  </details>;
}
