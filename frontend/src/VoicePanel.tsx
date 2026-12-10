import { useEffect,useRef,useState } from 'react';
import type { InterviewEvent,Snapshot } from './api';
import { VoiceClient,type VoiceFinal,type VoiceStatus } from './voice-client';
import { api,errorMessage } from './api';
import { z } from 'zod';
import { emitVoiceMetric,emitVoiceTrace } from './voice-metrics';
import type { VoiceActivation } from './voice-device';
export function VoicePanel({id,state,events,disabled,browserAvailable=true,takeActivation,onClock,onFinal,onDraft,onStatus}:{id:string;state:Snapshot;events:InterviewEvent[];disabled:boolean;browserAvailable?:boolean;takeActivation?:()=>VoiceActivation|undefined;onClock?:()=>void;onDraft?:(text:string,stable?:string,utteranceId?:string)=>void;onStatus?:(status:VoiceStatus)=>void;onFinal:(value:VoiceFinal,restore:boolean)=>void}){
  const[consent,setConsent]=useState(false),[status,setStatus]=useState<VoiceStatus>('off'),[caption,setCaption]=useState(''),[error,setError]=useState(''),[muted,setMuted]=useState(false),[devices,setDevices]=useState<MediaDeviceInfo[]>([]),[device,setDevice]=useState('');
  const [captions,setCaptions]=useState(false),[volume,setVolume]=useState(1),[speaker,setSpeaker]=useState('');
  const client=useRef<VoiceClient|null>(null),latest=useRef({onFinal,onDraft}),spoken=useRef(new Set<string>());latest.current={onFinal,onDraft};
  const [textOnly,setTextOnly]=useState(false);
  const available=browserAvailable&&state.capabilities?.voice.available!==false;
  const enabled=available&&!textOnly&&!['off','unavailable'].includes(status);
  const canListen=state.status==='IN_PROGRESS'&&state.workflowPhase==='AWAITING_ANSWER'&&!disabled;
  const current=useRef({questionId:state.currentQuestionId,canListen});current.current={questionId:state.currentQuestionId,canListen};
  useEffect(()=>()=>client.current?.stop(),[]);
  useEffect(()=>{if(!available){client.current?.stop();client.current=null;setStatus('unavailable');setMuted(false);}},[available]);
  useEffect(()=>{const changed=()=>{if(client.current){client.current.stop();client.current=null;setError('Audio devices changed. Select a microphone and enable voice again.');}};navigator.mediaDevices?.addEventListener?.('devicechange',changed);return()=>navigator.mediaDevices?.removeEventListener?.('devicechange',changed);},[]);
  useEffect(()=>{client.current?.setQuestion(state.currentQuestionId,canListen);},[state.currentQuestionId,canListen,status==='connecting']);
  useEffect(()=>{
    if(!enabled||!client.current)return;
    const ready=events.filter(e=>e.type==='question.ready'&&e.payload.questionId===state.currentQuestionId).at(-1);
    if(!canListen)return;
    const eligible=events.filter(e=>
      (e.type==='question.ready'&&e.id===ready?.id)||
      (['interviewer.rephrase','interviewer.clarification','interviewer.hint'].includes(e.type)&&e.payload.questionId===state.currentQuestionId));
    const fresh=eligible.filter(e=>!spoken.current.has(e.id));for(const e of fresh)spoken.current.add(e.id);
    if(fresh.length)client.current.speak(fresh.map(e=>e.id));
  },[events,enabled,canListen,state.currentQuestionId]);
  function useText(){client.current?.stop();client.current=null;setStatus('off');setConsent(false);setMuted(false);setTextOnly(true);}
  async function enable(activation?:VoiceActivation){
    if(!available||!canListen||(!consent&&!activation)||textOnly){activation?.cancel();return;}
    setError('');client.current?.stop();
    const voice=new VoiceClient(id,{status:setStatus,partial:(...draft)=>latest.current.onDraft?.(...draft),caption:setCaption,error:setError,metric:emitVoiceMetric,trace:emitVoiceTrace,clock:onClock,final:value=>latest.current.onFinal(value,false)});
    client.current=voice;spoken.current.clear();
    voice.setQuestion(current.current.questionId,current.current.canListen);
    if(activation){setConsent(true);setSpeaker(activation.speakerId??'');}
    await voice.start(device||undefined,activation);
    if(client.current!==voice)return;
    voice.setQuestion(current.current.questionId,current.current.canListen);
    if(navigator.mediaDevices?.enumerateDevices)try{setDevices((await navigator.mediaDevices.enumerateDevices()).filter(d=>d.deviceId));}catch{/* Device labels are optional. */}
  }
  useEffect(()=>{if(canListen){const activation=takeActivation?.();if(activation)void enable(activation);}},[canListen,takeActivation]);
  const repeat=events.filter(e=>e.type==='interviewer.rephrase'&&e.payload.questionId===state.currentQuestionId||e.type==='question.ready'&&e.payload.questionId===state.currentQuestionId).at(-1);
  const recovered=events.filter(e=>e.type==='voice.transcript.final'&&!e.payload.redacted&&e.payload.questionId===state.currentQuestionId&&!events.some(r=>r.type==='voice.transcript.redacted'&&r.payload.transcriptEventId===e.id)).at(-1);
  useEffect(()=>{onStatus?.(status);},[status,onStatus]);
  const labels:Record<VoiceStatus,string>={off:'Voice off',connecting:'Connecting voice',listening:'Listening to you',speaking:'Interviewer speaking',thinking:'Preparing audio or transcript',muted:'Microphone muted',reconnecting:'Reconnecting voice',review:'Review transcript',unavailable:'Voice unavailable'};
  const playbackIssue=error.startsWith('Couldn’t play the question');
  return <section className="voice-panel" aria-label="Voice interview controls">
    <div className="voice-heading"><p role="status">{!available?'Voice unavailable':labels[status]}</p></div>
    {!textOnly&&error&&<p role="alert">{error}</p>}
    {!textOnly&&(!available||status==='unavailable')&&<button type="button" onClick={useText}>Switch to text</button>}
    {available&&!textOnly&&(!enabled?<>
      {(!consent||status==='off')&&<label className="voice-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>I consent to live microphone processing. Recording is off. Final drafts are saved.</label>}
      {status!=='unavailable'&&<button type="button" className="button secondary" disabled={!consent||!canListen} onClick={()=>void enable()}>Enable voice</button>}
      {status==='unavailable'&&<button type="button" className="text-button" disabled={!consent||!canListen} onClick={()=>void enable()}>Retry voice</button>}
    </>:<div className="actions">
      {(status==='listening'||status==='speaking')&&<button type="button" className="button" disabled={!canListen||muted} onClick={()=>client.current?.finish()}>Finish answer</button>}
      {status==='speaking'&&<button type="button" onClick={()=>client.current?.interrupt()}>Stop interviewer speech</button>}
      {status!=='speaking'&&<button type="button" disabled={!repeat} onClick={()=>{if(repeat){setError('');void client.current?.repeat(repeat.id);}}}>{playbackIssue?'Play question again':'Replay question'}</button>}
      {['listening','speaking','muted'].includes(status)&&<button type="button" onClick={()=>setMuted(client.current?.mute()??false)}>{muted?'Unmute microphone':'Mute microphone'}</button>}
      <button type="button" className="text-button" onClick={useText}>{playbackIssue?'Continue in text':'Switch to text'}</button>
    </div>)}
    {textOnly&&available&&<button type="button" onClick={()=>setTextOnly(false)}>Show voice options</button>}
    {((available&&!textOnly&&(enabled||devices.length>0))||(recovered&&canListen))&&<details><summary>More</summary>
      {enabled&&<><label className="voice-consent"><input type="checkbox" checked={captions} onChange={e=>setCaptions(e.target.checked)}/>Show spoken captions</label><label>Interviewer volume<input type="range" min="0" max="1" step="0.05" value={volume} onChange={e=>{const value=Number(e.target.value);setVolume(value);client.current?.setVolume(value);}}/></label></>}
      {devices.some(d=>d.kind==='audiooutput')&&typeof AudioContext!=='undefined'&&'setSinkId' in AudioContext.prototype&&<label>Speaker<select value={speaker} onChange={e=>{const value=e.target.value;void client.current?.selectSpeaker(value).then(()=>setSpeaker(value),()=>setError('Could not switch speakers.'));}}><option value="">System default</option>{devices.filter(d=>d.kind==='audiooutput').map((d,i)=><option value={d.deviceId} key={d.deviceId}>{d.label||`Speaker ${i+1}`}</option>)}</select></label>}
      {devices.some(d=>d.kind==='audioinput')&&<label>Microphone<select value={device} onChange={e=>{setDevice(e.target.value);client.current?.stop();client.current=null;}}><option value="">System default</option>{devices.filter(d=>d.kind==='audioinput').map((d,i)=><option value={d.deviceId} key={d.deviceId}>{d.label||`Microphone ${i+1}`}</option>)}</select></label>}
      {recovered&&canListen&&<div className="actions"><button type="button" onClick={()=>onFinal({questionId:state.currentQuestionId!,utteranceId:String(recovered.payload.utteranceId),text:String(recovered.payload.text),eventId:recovered.id},true)}>Restore saved draft</button>
        <button type="button" disabled={disabled} onClick={()=>{client.current?.stop();client.current=null;void api.request(`/interviews/${encodeURIComponent(id)}/voice-drafts/${encodeURIComponent(recovered.id)}`,z.object({redacted:z.literal(true)}),{method:'DELETE',body:{}}).then(()=>{onFinal({questionId:state.currentQuestionId!,utteranceId:'',text:'',eventId:''},false);setError('Unsubmitted voice draft deleted.');}).catch(e=>setError(errorMessage(e)));}}>Delete unsubmitted voice draft</button></div>}
    </details>}
    {enabled&&captions&&caption&&<p className="small"><strong>Spoken caption:</strong> {caption}</p>}
  </section>;
}
