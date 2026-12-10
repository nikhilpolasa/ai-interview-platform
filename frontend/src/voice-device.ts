export function browserSupportsVoice():boolean {
  return window.isSecureContext && typeof AudioContext==='function' && typeof AudioWorkletNode==='function' &&
    typeof WebSocket==='function' && typeof navigator.mediaDevices?.getUserMedia==='function';
}

export function microphone(deviceId?:string){
  return navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,
    autoGainControl:true,...(deviceId?{deviceId:{exact:deviceId}}:{})},video:false});
}

export function voiceFromGesture(deviceId?:string,speakerId?:string){
  const context=new AudioContext({sampleRate:16000});
  const ready=context.resume();
  void ready.catch(()=>{});
  let cancelled=false;
  const stream=microphone(deviceId).then(value=>{
    if(cancelled){value.getTracks().forEach(track=>track.stop());throw new Error('Voice start cancelled');}
    return value;
  });
  void stream.catch(()=>{});
  const cancel=()=>{cancelled=true;void stream.then(value=>value.getTracks().forEach(track=>track.stop()),()=>{});void context.close().catch(()=>{});};
  return {context,ready,stream,cancel,speakerId};
}

export type VoiceActivation=ReturnType<typeof voiceFromGesture>;
export type SinkContext=AudioContext & {setSinkId?:(id:string)=>Promise<void>};
