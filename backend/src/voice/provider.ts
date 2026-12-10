import WebSocket from 'ws';
import { voiceBudget,type VoiceBudget } from './budget';

export type Recognition = { text:string; final:boolean; end:boolean; segment:string; flushed?:boolean; confidence?:number };
export interface Recognizer { write(chunk:Buffer):void; finish():void; close():void }
export interface SpeechProvider {
  readonly budget?:VoiceBudget;
  readonly name:string;
  listen(rate:number,receive:(value:Recognition)=>void,fail:()=>void,signal?:AbortSignal):Promise<Recognizer>;
  speak(text:string,receive:(chunk:Buffer)=>void,signal:AbortSignal):Promise<void>;
}
const connect=(url:string,key:string,signal?:AbortSignal)=>new Promise<WebSocket>((resolve,reject)=>{
  if(signal?.aborted){reject(new Error('Speech cancelled'));return;}
  const socket=new WebSocket(url,{headers:{Authorization:`Token ${key}`},handshakeTimeout:7000,maxPayload:256*1024});
  const abort=()=>{socket.terminate();reject(new Error('Speech cancelled'));};signal?.addEventListener('abort',abort,{once:true});
  const clean=()=>signal?.removeEventListener('abort',abort);
  socket.once('open',()=>{clean();resolve(socket);});socket.once('error',()=>{clean();reject(new Error('Speech provider unavailable'));});
});
export class DeepgramProvider implements SpeechProvider {
  readonly name='deepgram-nova3-aura2-en-v1';
  constructor(private key:string,private open:typeof connect=connect,readonly budget?:VoiceBudget){}
  async listen(rate:number,receive:(value:Recognition)=>void,fail:()=>void,signal?:AbortSignal){
    const query=new URLSearchParams({model:'nova-3',language:'en-US',encoding:'linear16',sample_rate:String(rate),channels:'1',interim_results:'true',endpointing:'1200',vad_events:'true',mip_opt_out:'true'});
    const socket=await this.open(`wss://api.deepgram.com/v1/listen?${query}`,this.key,signal);let closed=false;
    const close=()=>{if(closed)return;closed=true;clearInterval(keep);signal?.removeEventListener('abort',close);socket.terminate();};
    const keep=setInterval(()=>{if(socket.readyState===WebSocket.OPEN)socket.send('{"type":"KeepAlive"}');},4000);
    signal?.addEventListener('abort',close,{once:true});if(signal?.aborted)close();
    socket.on('message',(data,binary)=>{if(closed)return;try{
      if(binary||(data as Buffer).length>128000)throw new Error();const v=JSON.parse(data.toString());
      if(v.type==='Error')throw new Error();
      if(v.type==='Results'){
        const alternative=v.channel?.alternatives?.[0],text=alternative?.transcript;
        if(typeof text!=='string'||text.length>5000||typeof v.is_final!=='boolean'||!Number.isFinite(v.start)||v.start<0||!Number.isFinite(v.duration)||v.duration<0||v.duration>1200||[v.speech_final,v.from_finalize].some(flag=>flag!==undefined&&typeof flag!=='boolean'))throw new Error();
        const confidence=alternative.confidence;
        receive({text,final:v.is_final,end:v.speech_final===true,flushed:v.from_finalize===true,segment:String(v.start),
          ...(typeof confidence==='number'&&Number.isFinite(confidence)&&confidence>=0&&confidence<=1?{confidence}:{})});
      }
    }catch{fail();}});
    socket.on('error',()=>{if(!closed)fail();});socket.on('close',()=>{clearInterval(keep);if(!closed)fail();});
    return {write(chunk:Buffer){if(closed)return;if(socket.readyState!==WebSocket.OPEN||socket.bufferedAmount>64000){fail();return;}socket.send(chunk);},finish(){if(!closed&&socket.readyState===WebSocket.OPEN)socket.send('{"type":"Finalize"}');},close};
  }
  async speak(text:string,receive:(chunk:Buffer)=>void,signal:AbortSignal){
    const socket=await this.open('wss://api.deepgram.com/v1/speak?model=aura-2-asteria-en&encoding=linear16&sample_rate=24000&mip_opt_out=true',this.key,signal);
    return new Promise<void>((resolve,reject)=>{
      let done=false,audioBytes=0;const finish=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);socket.close();error?reject(error):resolve();};
      const abort=()=>{if(socket.readyState===WebSocket.OPEN)socket.send('{"type":"Clear"}');finish();};
      const timer=setTimeout(()=>finish(new Error('Speech provider timeout')),20000);
      signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return;}
      socket.on('message',(data,binary)=>{if(done)return;try{if(binary){audioBytes+=(data as Buffer).length;if((data as Buffer).length%2||(data as Buffer).length>256000||audioBytes>1920000)throw new Error();receive(Buffer.from(data as Buffer));}else{const v=JSON.parse(data.toString());if(v.type==='Flushed'){if(!audioBytes)throw new Error();finish();}else if(v.type==='Error')throw new Error();}}catch{finish(new Error('Invalid speech response'));}});
      socket.on('error',()=>finish(new Error('Speech provider unavailable')));socket.on('close',()=>{if(!done)finish(new Error('Speech interrupted'));});
      socket.send(JSON.stringify({type:'Speak',text}));socket.send('{"type":"Flush"}');
    });
  }
}
export function configuredProvider(env:NodeJS.ProcessEnv=process.env):SpeechProvider|null {
  if(env.VOICE_ENABLED!=='true')return null;
  if(!env.DEEPGRAM_API_KEY)throw new Error('VOICE_ENABLED requires DEEPGRAM_API_KEY');
  if(env.VOICE_TOPOLOGY!=='single-process'||(env.WEB_CONCURRENCY&&env.WEB_CONCURRENCY!=='1')||(env.NODE_APP_INSTANCE&&env.NODE_APP_INSTANCE!=='0'))throw new Error('Voice requires VOICE_TOPOLOGY=single-process and one backend process');
  return new DeepgramProvider(env.DEEPGRAM_API_KEY,connect,voiceBudget(env.APERTURE_VOICE_AUTHORIZATION));
}
