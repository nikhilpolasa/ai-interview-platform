import { z } from 'zod';
import { api } from './api';
import { microphone,type SinkContext,type VoiceActivation } from './voice-device';
export type VoiceFinal={questionId:string;utteranceId:string;text:string;eventId:string};
export type VoiceStatus='off'|'connecting'|'listening'|'speaking'|'thinking'|'muted'|'reconnecting'|'review'|'unavailable';
export interface VoiceCallbacks {status:(value:VoiceStatus)=>void;partial:(text:string,stable?:string,utteranceId?:string)=>void;final:(value:VoiceFinal)=>void;caption:(text:string)=>void;error:(text:string)=>void;metric:(name:string,ms:number)=>void;clock?:()=>void;trace?:(stage:string,details:{questionId:string;eventId:string;epoch:number;bytes?:number;code?:string})=>void}
const Grant=z.object({ticket:z.string(),path:z.literal('/api/voice'),protocol:z.literal('voice-v1')});
const Final=z.object({type:z.literal('transcript.final'),questionId:z.string(),utteranceId:z.string(),text:z.string().max(5000),eventId:z.string()});
export class VoiceClient {
  private socket?:WebSocket;private stream?:MediaStream;private context?:AudioContext;private node?:AudioWorkletNode;private source?:MediaStreamAudioSourceNode;
  private output?:GainNode;private analyser?:AnalyserNode;private outputSamples=new Float32Array(256);private activation?:VoiceActivation;
  private stopped=false;private muted=false;private listening=false;private canListen=false;private question='';private utterance='';private epoch=-1;private retries=0;
  private connectTimer:ReturnType<typeof setTimeout>|undefined;
  private lastVoicedAt:number|undefined;private finishAt:number|undefined;private requestAt=0;private firstOutput=false;
  private playing=new Set<AudioBufferSourceNode>();private nextTime=0;private tail:ReturnType<typeof setTimeout>|undefined;private reconnectTimer:ReturnType<typeof setTimeout>|undefined;
  private speechQueue:string[]=[];private speechBusy=false;private speechEvent='';private speechStarted=0;private voicedFrames=0;private finalSeen=new Set<string>();
  private chunks:{at:number;duration:number}[]=[];private firstPlayedTimer?:ReturnType<typeof setTimeout>;
  private ready=false;private heard=false;private flushing=false;private awaitingInput=false;private speechTimer?:ReturnType<typeof setTimeout>;
  constructor(private interview:string,private cb:VoiceCallbacks){}
  async start(deviceId?:string,activation?:VoiceActivation){
    this.cb.status('connecting');
    try{
      if(!navigator.mediaDevices?.getUserMedia||!window.AudioContext)throw new Error('Voice needs a secure browser with microphone support.');
      this.activation=activation;
      this.context=activation?.context??new AudioContext({sampleRate:16000});
      let timeout:ReturnType<typeof setTimeout>|undefined;
      try{await Promise.race([activation?.ready??this.context.resume(),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Audio context suspended')),4000);})]);}
      finally{clearTimeout(timeout);}
      if(this.stopped)return;
      if(this.context.state&&this.context.state!=='running')throw new Error('Audio context suspended');
      this.stream=await (activation?.stream??microphone(deviceId));
      if(this.stopped){this.stream.getTracks().forEach(t=>t.stop());return;}
      if(activation?.speakerId)await this.selectSpeaker(activation.speakerId);
      if(this.stopped)return;
      if(typeof this.context.createGain==='function'){
        this.output=this.context.createGain();this.analyser=this.context.createAnalyser();this.analyser.fftSize=256;
        this.output.connect(this.analyser);this.analyser.connect(this.context.destination);
      }
      for(const track of this.stream.getTracks())track.onended=()=>this.fail('The microphone was disconnected. Choose a device or use text.');
      await this.context.audioWorklet.addModule('/voice-capture.js');
      if(this.stopped)return;
      this.node=new AudioWorkletNode(this.context,'interview-capture');this.source=this.context.createMediaStreamSource(this.stream);this.source.connect(this.node);this.node.connect(this.context.destination);
      this.node.port.onmessage=event=>this.audio(event.data);
      await this.connect();
    }catch(error){const name=(error as {name?:string})?.name;const detail=name==='NotAllowedError'?'Microphone permission was denied. Allow microphone access in your browser or continue in text.':name==='NotFoundError'?'No microphone was found. Connect a microphone and enable voice again, or continue in text.':name==='NotReadableError'?'Your microphone is busy or unavailable. Close other audio apps and retry, or continue in text.':name==='SecurityError'?'Microphone access requires HTTPS or localhost. Continue in text.':'Check microphone permission and provider availability, or continue in text.';this.fail('Voice could not start. '+detail);}
  }
  setVolume(volume:number){
    if(!this.output)return;
    this.output.gain.value=Math.min(1,Math.max(0,volume));
    if(this.output.gain.value===0&&this.speechBusy&&this.heard)this.playbackFailed('OUTPUT_MUTED');
  }
  async selectSpeaker(deviceId:string){const context=this.context as SinkContext|undefined;if(context?.setSinkId)await context.setSinkId(deviceId);}
  private async connect(){
    if(this.stopped)return;
    try{
      const grant=await api.request(`/interviews/${encodeURIComponent(this.interview)}/voice-sessions`,Grant,{method:'POST',body:{consent:true,policyVersion:'microphone-processing-v1'}});
      if(this.stopped)return;
      const url=new URL(grant.path,location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';
      const socket=new WebSocket(url);socket.binaryType='arraybuffer';this.socket=socket;
      this.connectTimer=setTimeout(()=>socket.close(),8000);
      socket.onopen=()=>socket.send(JSON.stringify({type:'hello',ticket:grant.ticket}));
      socket.onmessage=event=>{if(this.socket!==socket||this.stopped)return;try{typeof event.data==='string'?this.message(JSON.parse(event.data)):this.play(event.data);}catch{this.fail('Voice returned an invalid response. Continue in text.');}};
      socket.onclose=()=>{clearTimeout(this.connectTimer);if(this.socket!==socket||this.stopped)return;this.ready=false;this.listening=false;this.awaitingInput=false;for(const track of this.stream?.getAudioTracks()??[])track.enabled=false;this.haltPlayback();this.speechBusy=false;this.speechEvent='';this.cb.error('Voice connection interrupted. Your draft is still available.');this.cb.status('reconnecting');if(this.retries>=3){this.fail('Voice reconnect limit reached. Use text or enable voice again.');return;}this.reconnectTimer=setTimeout(()=>void this.connect(),[500,1500,3000][this.retries++]);};
      socket.onerror=()=>socket.close();
    }catch{this.fail('Voice service is unavailable. Text interviews remain available.');}
  }
  private send(value:unknown){if(this.socket?.readyState===WebSocket.OPEN)this.socket.send(JSON.stringify(value));}
  setQuestion(id:string|null,canListen:boolean){
    if(this.stopped)return;
    this.canListen=canListen;
    for(const track of this.stream?.getAudioTracks()??[])track.enabled=canListen&&!this.muted;
    if(id!==this.question){this.interrupt(false);this.question=id??'';this.utterance='';this.listening=false;this.awaitingInput=false;this.flushing=false;this.cb.partial('');}
    if(!canListen){
      if(this.speechBusy)this.interrupt();
      if(this.listening||this.awaitingInput){this.send({type:'mute'});this.utterance='';this.awaitingInput=false;this.flushing=false;this.cb.partial('');}
      this.listening=false;this.cb.status(this.muted?'muted':'thinking');return;
    }
    if(!this.listening&&!this.utterance)queueMicrotask(()=>{if(!this.speechBusy&&!this.speechQueue.length&&!this.utterance)this.listen();});
  }
  private listen(){if(!this.ready||!this.canListen||!this.question||this.listening||this.awaitingInput||this.muted||this.stopped)return;this.lastVoicedAt=undefined;this.finishAt=undefined;this.flushing=false;this.awaitingInput=true;this.utterance||=crypto.randomUUID();for(const track of this.stream?.getAudioTracks()??[])track.enabled=true;this.send({type:'listen',questionId:this.question,utteranceId:this.utterance,rate:this.context!.sampleRate});}
  continueAnswer(){if(this.stopped)return;this.utterance='';this.cb.partial('');this.listen();}
  finish(){if(this.stopped||!this.listening||this.flushing)return;this.flushing=true;this.finishAt=performance.now();this.cb.status('thinking');this.send({type:'finish'});}
  mute(){if(this.stopped)return this.muted;this.muted=!this.muted;for(const t of this.stream?.getAudioTracks()??[])t.enabled=this.canListen&&!this.muted;if(this.muted){this.cb.status('muted');}else if(this.listening){this.cb.status(this.heard&&this.speechBusy?'speaking':'listening');}else{this.utterance='';this.listen();}return this.muted;}
  speak(eventIds:string[]){for(const id of eventIds)if(!this.speechQueue.includes(id)&&id!==this.speechEvent)this.speechQueue.push(id);this.nextSpeech();}
  async repeat(eventId:string){try{await this.context?.resume();}catch{this.cb.error('Couldn’t play the question. Continue in text or check your speaker.');return;}if(!this.ready||this.stopped)return;this.interrupt(false);this.speechQueue.push(eventId);this.nextSpeech(true);}
  interrupt(update=true){const began=performance.now(),active=this.speechBusy;if(active)this.trace('playback.interrupted');this.ackDelivery('interrupted');this.haltPlayback();this.speechQueue=[];this.speechBusy=false;this.speechEvent='';if(active)this.send({type:'interrupt'});if(update&&active)this.cb.status(this.restingStatus());this.cb.metric('localInterruptionMs',performance.now()-began);this.cb.metric('estimatedInterruptToOutputStopMs',performance.now()-began+((this.context?.baseLatency??0)+(this.context?.outputLatency??0))*1000);}
  private ackDelivery(outcome:'completed'|'interrupted'){
    if(this.epoch<0||!this.speechEvent)return;
    const now=this.context?.currentTime??0;
    const playedMs=this.heard?this.chunks.reduce((sum,chunk)=>sum+Math.max(0,Math.min(now-chunk.at,chunk.duration)),0)*1000:0;
    this.send({type:'delivery',eventId:this.speechEvent,epoch:this.epoch,playedMs:Math.round(playedMs),outcome});
  }
  private restingStatus():VoiceStatus{return this.muted?'muted':this.listening?'listening':this.utterance?'review':'thinking';}
  private trace(stage:string,bytes?:number,code?:string){this.cb.trace?.(stage,{questionId:this.question,eventId:this.speechEvent,epoch:this.epoch,...(bytes===undefined?{}:{bytes}),...(code?{code}:{})});}
  private playbackFailed(code:string){this.trace('playback.failed',undefined,code);this.interrupt(false);this.cb.error('Couldn’t play the question. Play it again or continue in text.');this.cb.status(this.restingStatus());}
  private haltPlayback(){clearTimeout(this.tail);clearTimeout(this.firstPlayedTimer);clearTimeout(this.speechTimer);for(const n of this.playing){try{n.stop();n.disconnect();}catch{/* already ended */}}this.playing.clear();this.chunks=[];this.voicedFrames=0;this.nextTime=0;this.epoch=-1;this.heard=false;}
  private nextSpeech(repeat=false){if(!this.ready||this.speechBusy||!this.speechQueue.length)return;this.speechEvent=this.speechQueue.shift()!;this.speechBusy=true;this.requestAt=performance.now();this.firstOutput=false;
    this.trace('voice.requested');this.send({type:'speak',eventId:this.speechEvent,...(repeat?{repeat:true}:{})});this.speechTimer=setTimeout(()=>this.playbackFailed('NO_COMPLETION'),30000);
  }
  private audio(buffer:ArrayBuffer){
    if(this.stopped||this.muted||this.flushing||!this.listening||this.socket?.readyState!==WebSocket.OPEN)return;
    const pcm=new Int16Array(buffer);let energy=0;for(const x of pcm)energy+=(x/32768)**2;
    this.voicedFrames=Math.sqrt(energy/pcm.length)>.02?this.voicedFrames+1:0;
    if(this.voicedFrames)this.lastVoicedAt=performance.now();
    if(this.voicedFrames>=6&&this.heard&&this.speechBusy)this.interrupt();
    if(this.socket.bufferedAmount>64000){this.fail('Audio connection is too slow. Continue in text and retry voice later.');return;}
    this.socket.send(buffer);
  }
  private play(buffer:ArrayBuffer){
    if(buffer.byteLength<6||buffer.byteLength%2||!this.context)return;
    const view=new DataView(buffer);if(view.getUint32(0,true)!==this.epoch)return;
    const samples=(buffer.byteLength-4)/2,ctx=this.context;
    if(ctx.state&&ctx.state!=='running'){this.playbackFailed('CONTEXT_SUSPENDED');return;}
    if(this.nextTime-ctx.currentTime+samples/24000>41){this.playbackFailed('OUTPUT_LIMIT');return;}
    const audio=ctx.createBuffer(1,samples,24000),channel=audio.getChannelData(0);for(let i=0;i<samples;i++)channel[i]=view.getInt16(4+i*2,true)/32768;
    const node=ctx.createBufferSource();node.buffer=audio;node.connect(this.output??ctx.destination);this.playing.add(node);node.onended=()=>{node.disconnect();this.playing.delete(node);};
    const at=Math.max(ctx.currentTime+.025,this.nextTime);node.start(at);this.nextTime=at+samples/24000;
    this.chunks.push({at,duration:samples/24000});
    if(!this.firstOutput){this.firstOutput=true;this.trace('playback.scheduled',buffer.byteLength-4);this.cb.metric('ttsRequestToScheduledOutputMs',performance.now()-this.requestAt+(at-ctx.currentTime)*1000);this.cb.metric('estimatedOutputDeviceLatencyMs',((ctx.baseLatency??0)+(ctx.outputLatency??0))*1000);
      const observe=()=>{
        this.analyser?.getFloatTimeDomainData(this.outputSamples);
        if(ctx.state==='running'&&ctx.currentTime>=at&&this.outputSamples.some(value=>Math.abs(value)>.0001)){
          this.heard=true;this.voicedFrames=0;this.trace('playback.first-frame');this.send({type:'playback',eventId:this.speechEvent,epoch:this.epoch});this.cb.status('speaking');
          this.cb.metric('ttsRequestToPlaybackClockMs',performance.now()-this.requestAt);
        }else if(this.speechBusy)this.firstPlayedTimer=setTimeout(observe,10);
      };
      this.firstPlayedTimer=setTimeout(observe,Math.ceil((at-ctx.currentTime)*1000)+3);
    }
  }
  private message(v:Record<string,any>){
    switch(v.type){
      case'ready':clearTimeout(this.connectTimer);this.ready=true;for(const track of this.stream?.getAudioTracks()??[])track.enabled=this.canListen&&!this.muted;this.cb.status(this.muted?'muted':'thinking');this.nextSpeech();this.listen();break;
      case'listening':if(this.canListen&&v.questionId===this.question&&(!v.utteranceId||v.utteranceId===this.utterance)){this.awaitingInput=false;this.listening=true;this.cb.status(this.muted?'muted':this.heard?'speaking':'listening');}break;
      case'transcript.partial':if(v.questionId===this.question&&v.utteranceId===this.utterance&&typeof v.text==='string'&&v.text.length<=5000)this.cb.partial(v.text,typeof v.stable==='string'?v.stable:undefined,this.utterance);break;
      case'transcript.final':{const final=Final.parse(v);if(final.questionId!==this.question||final.utteranceId!==this.utterance)return;this.listening=false;this.awaitingInput=false;this.flushing=false;for(const track of this.stream?.getAudioTracks()??[])track.enabled=false;this.cb.status('review');if(this.finalSeen.has(final.eventId))return;this.finalSeen.add(final.eventId);if(this.lastVoicedAt!==undefined)this.cb.metric('estimatedSpeechEndToFinalMs',performance.now()-this.lastVoicedAt);if(this.finishAt!==undefined)this.cb.metric('manualFinishToFinalMs',performance.now()-this.finishAt);this.lastVoicedAt=undefined;this.finishAt=undefined;this.cb.partial('');this.cb.final(final);break;}
      case'speech.start':if(v.eventId!==this.speechEvent||(v.questionId&&v.questionId!==this.question))return;this.epoch=v.epoch;this.chunks=[];this.speechStarted=performance.now();this.cb.caption(v.text);this.trace('tts.authorized');if(this.context?.state==='running')this.trace('playback.context.running');this.cb.clock?.();this.listen();break;
      case'speech.first':if(v.epoch===this.epoch){this.trace('tts.first-chunk',v.bytes);this.cb.metric('serverFirstAudioMs',v.latencyMs);}break;
      case'speech.end':if(v.eventId===this.speechEvent&&v.epoch===this.epoch){
        if(!this.firstOutput){this.playbackFailed('EMPTY_AUDIO');break;}
        clearTimeout(this.speechTimer);
        const until=performance.now()+42000;
        const drained=()=>{
          const context=this.context;
          if(context?.state==='suspended'||performance.now()>until){this.playbackFailed('PLAYBACK_STALLED');return;}
          const remaining=(this.nextTime-(context?.currentTime??0))*1000;
          if(remaining>0){this.tail=setTimeout(drained,Math.min(remaining+5,250));return;}
          if(!this.heard){this.playbackFailed('NO_AUDIBLE_SIGNAL');return;}
          this.ackDelivery('completed');this.trace('playback.ended',v.bytes);this.cb.metric('playbackTurnMs',performance.now()-this.speechStarted);
          this.haltPlayback();this.speechBusy=false;this.speechEvent='';this.cb.status(this.restingStatus());this.nextSpeech();
        };
        drained();
      }break;
      case'speech.failed':if(v.eventId===this.speechEvent)this.playbackFailed(v.code);break;
      case'speech.skipped':if(v.eventId===this.speechEvent){this.speechBusy=false;this.speechEvent='';this.nextSpeech();}break;
      case'speech.timeout':if(v.eventId===this.speechEvent&&v.epoch===this.epoch){this.interrupt();this.cb.error('Speech delivery took too long. Read the question or play it again.');this.cb.status(this.listening?'listening':'thinking');}break;
      case'delivery.closed':this.cb.clock?.();break;
      case'state.changed':this.listening=false;this.interrupt();break;
      case'error':this.listening=false;this.awaitingInput=false;this.flushing=false;for(const track of this.stream?.getAudioTracks()??[])track.enabled=false;this.cb.error(v.code==='INPUT_LIMIT'?'The microphone reached its time limit. Review your draft or continue in text.':v.code==='TRANSCRIPT_UNCERTAIN'?'The microphone stopped. Review your draft or continue in text.':'No finalized speech came through. You can type your answer.');this.cb.status('review');break;
      // An explicit server termination is not a transient transport disconnect.
      // In particular, provider failure must not keep the mic or auto-readmit.
      case'ended':
        if(v.code==='SESSION_LIMIT'){this.socket?.close();break;}
        this.fail(v.code==='REPLACED'?'Voice moved to another tab. This tab can continue in text.':v.code==='BUDGET_EXHAUSTED'?'Voice reached its usage limit. Your draft is still available. Continue in text.':v.code==='AUTH_EXPIRED'?'The voice session expired. Review your draft and continue in text.':v.code==='BACKPRESSURE'?'The audio connection is too slow. Continue in text.':'Voice session ended. Continue in text or enable voice again.');break;
    }
  }
  stop(){if(this.stopped)return;this.ackDelivery('interrupted');this.send({type:'stop'});this.stopped=true;clearTimeout(this.connectTimer);clearTimeout(this.reconnectTimer);this.haltPlayback();this.socket?.close();this.node?.disconnect();this.source?.disconnect();this.output?.disconnect();this.analyser?.disconnect();for(const t of this.stream?.getTracks()??[]){t.onended=null;t.stop();}if(this.activation)this.activation.cancel();else void this.context?.close().catch(()=>{});this.cb.status('off');}
  private fail(message:string){this.stop();this.cb.error(message);this.cb.status('unavailable');}
}
