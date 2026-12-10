import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { errorMessage } from './api';
import { Alert, Status } from './components';
import { GroundingComparison, Review } from './Preparation';
import { pdfDigest, preparation, type PreparationLibraryData } from './preparation-api';

export function documentName(document:PreparationLibraryData['documents'][number],revision:number){
  const name=document.filename??(document.kind==='RESUME'?'Resume':'Job description')+' · '+new Date(document.createdAt).toLocaleDateString();
  return name+' · v'+revision;
}

export function eligibleDocuments(library:PreparationLibraryData|undefined,kind:'RESUME'|'JD'){
  return library?.documents.filter(document=>document.kind===kind).flatMap(document=>
    document.versions.filter(version=>version.confirmed&&version.status==='READY').map(version=>({
      id:version.id,label:documentName(document,version.revision),
    })))??[];
}

type UploadKind='RESUME'|'JD';
export function InterviewContext({library,resumeChoice,jdChoice,chooseResume,chooseJd,pending,setPending,refresh,background,setBackground}:{
  library:PreparationLibraryData|undefined;
  resumeChoice:string;
  jdChoice:string;
  chooseResume:(value:string)=>void;
  chooseJd:(value:string)=>void;
  pending:{kind:UploadKind;id:string;name:string}|null;
  setPending:(value:{kind:UploadKind;id:string;name:string}|null)=>void;
  refresh:()=>void;
  background:string;
  setBackground:(value:string)=>void;
}){
  const [upload,setUpload]=useState<UploadKind|null>(null);
  const [editing,setEditing]=useState(false);
  const [file,setFile]=useState<File|null>(null);
  const [jd,setJd]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const intent=useRef<{input:string;key:string}|null>(null);
  const resumes=eligibleDocuments(library,'RESUME');
  const descriptions=eligibleDocuments(library,'JD');
  const defaultResume=resumes.find(item=>item.id===library?.defaultResumeVersionId);
  const resumeVersionId=resumeChoice==='default'?defaultResume?.id:resumes.find(item=>item.id===resumeChoice)?.id;
  const jdVersionId=descriptions.find(item=>item.id===jdChoice)?.id;
  const pendingVersion=library?.documents.find(document=>document.id===pending?.id)?.versions[0];
  const pendingStatus=pendingVersion?.status==='FAILED'?'Analysis failed':pendingVersion?.confirmed?'Reviewed · ready to attach':pendingVersion?.status==='READY'?'Ready to review':'Extracting';
  function show(kind:UploadKind){
    setUpload(kind);
    setFile(null);
    setJd('');
    setError('');
    dialog.current?.showModal();
  }
  async function submit(){
    if(!upload||busy)return;
    setBusy(true);
    setError('');
    try{
      let input:string;
      let text=jd.trim();
      if(upload==='RESUME'){
        if(!file)throw new Error('Choose a resume PDF.');
        input=await pdfDigest(file);
      }else{
        if(file&&file.size>80000)throw new Error('Choose a text file under 80 KB.');
        text=file?(await file.text()).trim():text;
        if(text.length<50||text.length>20000)throw new Error('Enter 50 to 20,000 characters for the job description.');
        input=text;
      }
      if(intent.current?.input!==input)intent.current={input,key:crypto.randomUUID()};
      const result=upload==='RESUME'
        ?await preparation.upload(file!,intent.current.key)
        :await preparation.create('jds',text,intent.current.key,undefined,file?.name);
      setPending({kind:upload,id:result.documentId,name:file?.name??'Pasted job description'});
      intent.current=null;
      refresh();
    }catch(e){setError(errorMessage(e));}
    finally{setBusy(false);}
  }
  return <>
    <section className="context-picker" aria-labelledby="interview-context">
      <h2 id="interview-context">Interview context <span className="muted">(optional)</span></h2>
      <div className="context-row"><div><strong>Resume</strong><p>{resumeChoice==='paste'?'Pasted background':resumeChoice==='default'&&defaultResume?'Use default · '+defaultResume.label:resumes.find(item=>item.id===resumeChoice)?.label??(resumeChoice==='none'||resumeChoice==='default'?'None':'Unavailable version')}</p></div>
        <button type="button" aria-expanded={editing} onClick={()=>setEditing(!editing)}>{editing?'Done':resumeVersionId||resumeChoice==='paste'?'Change':'Add resume'}</button></div>
      {editing&&<div className="context-options"><label>Resume for this interview<select value={resumeChoice} onChange={e=>chooseResume(e.target.value)}>
        {defaultResume&&<option value="default">Use my default resume · {defaultResume.label}</option>}
        {!defaultResume&&resumeChoice==='default'&&<option value="default">No default resume</option>}
        <option value="none">No resume</option>
        <option value="paste">Paste background instead</option>
        {!['default','none','paste'].includes(resumeChoice)&&!resumes.some(item=>item.id===resumeChoice)&&<option value={resumeChoice}>Unavailable version</option>}
        {resumes.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
      </select></label><button type="button" disabled={!!pending} onClick={()=>show('RESUME')}>Upload for this interview only</button>
        <Link to="/preparation" target="_blank" rel="noopener">Manage library and default (opens in a new tab)</Link></div>}
      {resumeChoice==='paste'&&<label>Resume context<textarea value={background} onChange={e=>setBackground(e.target.value)}
        minLength={50} maxLength={50000} rows={3} required/><span className="small muted">50 to 50,000 characters of unreviewed candidate claims.</span></label>}
      <div className="context-row"><label>Job description<select aria-label="Job description" value={jdChoice} onChange={e=>chooseJd(e.target.value)}>
        <option value="none">None</option>
        {jdChoice!=='none'&&!descriptions.some(item=>item.id===jdChoice)&&<option value={jdChoice}>Unavailable version</option>}
        {descriptions.map(item=><option value={item.id} key={item.id}>{item.label}</option>)}
      </select></label><button type="button" disabled={!!pending} onClick={()=>show('JD')}>Paste or upload JD</button></div>
      <p className="small muted">Attachments are private and processed by the configured service. Review the extracted claims before attaching them.</p>
      {resumeVersionId&&jdVersionId&&<GroundingComparison key={resumeVersionId+':'+jdVersionId}
        resumeVersionId={resumeVersionId} jdVersionId={jdVersionId}/>}
      {pending&&<div className="context-row"><span>{pending.name} · {pendingStatus}</span><button type="button" onClick={()=>{setUpload(pending.kind);dialog.current?.showModal();}}>Continue review</button><button type="button" onClick={()=>setPending(null)}>Use current selection</button></div>}
    </section>
    {createPortal(<dialog ref={dialog} className="context-dialog" aria-label={upload==='RESUME'?'Resume for this interview':'Job description for this interview'}
      onSubmit={e=>e.stopPropagation()} onCancel={e=>{if(busy)e.preventDefault();}}>
      <button type="button" className="context-close" disabled={busy} onClick={()=>dialog.current?.close()}>Close</button>
      {pending&&pending.kind===upload
        ?<Review key={pending.id} id={pending.id} versionId={null} onRemove={()=>{setPending(null);dialog.current?.close();refresh();}}
          onSelect={id=>{if(upload==='RESUME')chooseResume(id);else chooseJd(id);setPending(null);dialog.current?.close();refresh();}}/>
        :<><h2>{upload==='RESUME'?'Upload a resume for this interview':'Add a job description'}</h2>
          <p>The reviewed document is saved to your private library. Your account default stays as selected.</p>
          {upload==='JD'&&!file&&<label>Paste job description<textarea value={jd} onChange={e=>setJd(e.target.value)} maxLength={20000} rows={5} disabled={busy}/></label>}
          {(upload==='RESUME'||!jd.trim())&&<label>{upload==='RESUME'?'Resume PDF':'Job description text file'}<input key={upload} type="file" accept={upload==='RESUME'?'.pdf,application/pdf':'.txt,text/plain'} onChange={e=>setFile(e.target.files?.[0]??null)} disabled={busy}/></label>}
          {error&&<Alert>{error}</Alert>}
          <button type="button" className="button" disabled={busy} onClick={()=>void submit()}>{busy?'Uploading…':'Upload and review'}</button></>}
    </dialog>,document.body)}
  </>;
}

export function ResumeInvitation(){
  const [visible,setVisible]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [loaded,setLoaded]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    void preparation.list(controller.signal).then(result=>{
      if(!controller.signal.aborted){setVisible(result.onboardingPending===true);setLoaded(true);}
    }).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  const navigate=useNavigate();
  async function dismiss(upload:boolean){
    setBusy(true);setError('');
    try{await preparation.dismissOnboarding();setVisible(false);if(upload)navigate('/preparation#resume-upload');}
    catch(e){setError(errorMessage(e));}
    finally{setBusy(false);}
  }
  if(!loaded||!visible)return null;
  return <section className="panel resume-invitation"><h2>Add your resume to personalize interviews.</h2><p>You can also start with a role and answer hypothetical questions.</p>
    <div className="actions"><button className="button" disabled={busy} onClick={()=>void dismiss(true)}>Upload resume</button><button disabled={busy} onClick={()=>void dismiss(false)}>Skip for now</button></div>
    {error&&<Alert>{error}</Alert>}{busy&&<Status>Saving your choice…</Status>}
  </section>;
}
