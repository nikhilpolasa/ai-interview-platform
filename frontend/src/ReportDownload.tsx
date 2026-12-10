import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from './api';
import { Alert } from './components';

export function ReportDownload({id,partial}:{id:string;partial:boolean}){
  const current=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>()=>current.current?.abort(),[]);
  async function download(){
    if(current.current)return;
    const controller=new AbortController();
    current.current=controller;
    setError('');
    setBusy(true);
    try{await api.downloadReport(id,controller.signal);}
    catch(error){if(!controller.signal.aborted)setError(errorMessage(error));}
    finally{current.current=null;if(!controller.signal.aborted)setBusy(false);}
  }
  return <div className="report-download">
    <button type="button" disabled={busy} onClick={()=>void download()}>{busy?'Preparing PDF…':partial?'Download partial PDF':'Download PDF'}</button>
    {error&&<Alert>{error}</Alert>}
  </div>;
}
