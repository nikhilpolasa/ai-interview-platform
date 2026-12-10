import { useEffect,useRef,useState } from 'react';
import { microphone,type SinkContext } from './voice-device';

export type VoiceSelection={consent:boolean;microphone:string;speaker:string};

export function VoiceReady({selection,onSelection}:{selection:VoiceSelection;onSelection:(value:VoiceSelection)=>void}){
  const [status,setStatus]=useState(''),[level,setLevel]=useState<number|null>(null);
  const [devices,setDevices]=useState<MediaDeviceInfo[]>([]);
  const cleanup=useRef<()=>void>(()=>{});
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;cleanup.current();};},[]);
  useEffect(()=>{if(!selection.consent){cleanup.current();setLevel(null);}},[selection.consent]);

  async function checkMicrophone(){
    cleanup.current();
    let cancelled=false,stream:MediaStream|undefined,frame=0,timer:ReturnType<typeof setTimeout>|undefined,context:AudioContext|undefined;
    cleanup.current=()=>{cancelled=true;clearTimeout(timer);cancelAnimationFrame(frame);stream?.getTracks().forEach(track=>track.stop());void context?.close().catch(()=>{});};
    try{
      context=new AudioContext();void context.resume().catch(()=>{});
      setStatus('Waiting for microphone permission.');
      stream=await microphone(selection.microphone||undefined);
      if(cancelled){stream.getTracks().forEach(track=>track.stop());return;}
      const analyser=context.createAnalyser();context.createMediaStreamSource(stream).connect(analyser);
      const samples=new Float32Array(analyser.fftSize);
      let detected=false;
      function read(){analyser.getFloatTimeDomainData(samples);const strength=Math.min(1,Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length)*8);detected||=strength>.04;setLevel(strength);frame=requestAnimationFrame(read);}
      setStatus('Speak briefly to check the input level.');read();
      timer=setTimeout(()=>{cleanup.current();setLevel(null);setStatus(detected?'Microphone input detected.':'Microphone opened. No clear input detected.');},3500);
      const found=await navigator.mediaDevices.enumerateDevices();if(mounted.current)setDevices(found);
    }catch(error){if(cancelled)return;cleanup.current();setLevel(null);setStatus((error as DOMException)?.name==='NotAllowedError'?'Microphone access was denied. You can start in text.':'Microphone check failed. Check the device or start in text.');}
  }

  async function checkSpeaker(){
    let context:SinkContext|undefined;
    try{
      context=new AudioContext();await context.resume();
      if(selection.speaker&&context.setSinkId)await context.setSinkId(selection.speaker);
      if(!mounted.current){void context.close();return;}
      const tone=context.createOscillator(),gain=context.createGain();gain.gain.value=.08;tone.connect(gain);gain.connect(context.destination);
      tone.onended=()=>{void context?.close().catch(()=>{});};tone.start();tone.stop(context.currentTime+.25);
      setStatus('Speaker test played.');
    }catch{void context?.close().catch(()=>{});if(mounted.current)setStatus('Speaker test failed. Check your audio output.');}
  }

  const inputs=devices.filter(device=>device.kind==='audioinput'&&device.deviceId);
  const outputs=devices.filter(device=>device.kind==='audiooutput'&&device.deviceId);
  return <div className="voice-ready" aria-label="Voice readiness">
    <label><input type="checkbox" checked={selection.consent} onChange={event=>onSelection({...selection,consent:event.target.checked})}/>Use microphone in this interview</label>
    <p className="small muted">Voice sends English speech for transcription. Aperture saves drafts and answers. Audio recording is off.</p>
    {selection.consent&&<div className="actions"><button type="button" onClick={()=>void checkMicrophone()}>Check microphone</button><button type="button" onClick={()=>void checkSpeaker()}>Test speaker</button></div>}
    {selection.consent&&(inputs.length>0||outputs.length>0)&&<details><summary>Audio devices</summary>
      {inputs.length>0&&<label>Microphone<select value={selection.microphone} onChange={event=>onSelection({...selection,microphone:event.target.value})}><option value="">System default</option>{inputs.map((device,index)=><option key={device.deviceId} value={device.deviceId}>{device.label||`Microphone ${index+1}`}</option>)}</select></label>}
      {outputs.length>0&&'setSinkId' in AudioContext.prototype&&<label>Speaker<select value={selection.speaker} onChange={event=>onSelection({...selection,speaker:event.target.value})}><option value="">System default</option>{outputs.map((device,index)=><option key={device.deviceId} value={device.deviceId}>{device.label||`Speaker ${index+1}`}</option>)}</select></label>}
    </details>}
    {selection.consent&&level!==null&&<meter aria-label="Microphone input level" min="0" max="1" value={level}/>}
    {selection.consent&&status&&<p role="status">{status}</p>}
  </div>;
}
