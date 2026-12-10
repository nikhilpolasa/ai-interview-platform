import { beforeEach,afterEach,it,expect,vi } from 'vitest';
import { api } from './api';
import { VoiceClient } from './voice-client';
let socket:FakeSocket,port:{onmessage:((v:any)=>void)|null},track:any,nodes:any[];
class FakeSocket {
 static OPEN=1;readyState=0;bufferedAmount=0;sent:any[]=[];onopen:any;onmessage:any;onclose:any;onerror:any;
 constructor(){socket=this;}send(v:any){this.sent.push(v);}close(){this.readyState=3;this.onclose?.();}open(){this.readyState=1;this.onopen?.();}receive(v:any){this.onmessage?.({data:typeof v==='object'&&!(v instanceof ArrayBuffer)?JSON.stringify(v):v});}
}
class FakeAudio {
 sampleRate=16000;currentTime=0;destination={};audioWorklet={addModule:vi.fn().mockResolvedValue(undefined)};
 resume=vi.fn().mockResolvedValue(undefined);close=vi.fn().mockResolvedValue(undefined);
 createMediaStreamSource(){return{connect(){},disconnect(){}};}
 createBuffer(_c:number,n:number){return{getChannelData:()=>new Float32Array(n)};}
 createBufferSource(){const n={buffer:null,connect:vi.fn(),disconnect:vi.fn(),start:vi.fn(),stop:vi.fn(),onended:null};nodes.push(n);return n;}
}
const callbacks=()=>({status:vi.fn(),partial:vi.fn(),final:vi.fn(),caption:vi.fn(),error:vi.fn(),metric:vi.fn()});
beforeEach(()=>{
 nodes=[];track={enabled:true,stop:vi.fn(),onended:null};
 vi.stubGlobal('WebSocket',FakeSocket);vi.stubGlobal('AudioContext',FakeAudio);vi.stubGlobal('AudioWorkletNode',class{port=port={onmessage:null};connect(){}disconnect(){}});
 Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:vi.fn().mockResolvedValue({getTracks:()=>[track],getAudioTracks:()=>[track]})}});
 vi.spyOn(api,'request').mockResolvedValue({ticket:'ephemeral',path:'/api/voice',protocol:'voice-v1'});
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();vi.useRealTimers();});
async function connected(){const cb=callbacks(),client=new VoiceClient('i',cb);await client.start();socket.open();client.setQuestion('q',true);socket.receive({type:'ready'});socket.receive({type:'listening',questionId:'q'});return{client,cb};}
it('streams PCM and keeps interim captions separate from one finalized candidate turn',async()=>{
 const{client,cb}=await connected();port.onmessage!({data:new Int16Array(320).buffer});expect(socket.sent.at(-1)).toBeInstanceOf(ArrayBuffer);
 socket.receive({type:'transcript.partial',questionId:'q',utteranceId:JSON.parse(socket.sent.find(v=>typeof v==='string'&&v.includes('"listen"'))).utteranceId,text:'partial'});expect(cb.partial).toHaveBeenCalledWith('partial',undefined,expect.any(String));expect(cb.final).not.toHaveBeenCalled();
 const final={type:'transcript.final',questionId:'q',utteranceId:JSON.parse(socket.sent.find(v=>typeof v==='string'&&v.includes('"listen"'))).utteranceId,text:'Saved speech',eventId:'e'};socket.receive(final);socket.receive(final);expect(cb.final).toHaveBeenCalledTimes(1);client.stop();expect(track.stop).toHaveBeenCalled();
});
it('failed admission releases the microphone and later room updates cannot resurrect thinking or capture',async()=>{
 vi.mocked(api.request).mockRejectedValue(new Error('provider disabled'));
 const cb=callbacks(),client=new VoiceClient('i',cb);await client.start();
 expect(track.stop).toHaveBeenCalledOnce();expect(cb.status).toHaveBeenLastCalledWith('unavailable');
 const count=cb.status.mock.calls.length;client.setQuestion(null,false);client.setQuestion('q',true);client.continueAnswer();client.finish();client.mute();
 expect(cb.status).toHaveBeenLastCalledWith('unavailable');expect(cb.status).toHaveBeenCalledTimes(count);expect(track.stop).toHaveBeenCalledOnce();
});
it('explicit provider termination releases capture without automatic paid readmission',async()=>{
 vi.useFakeTimers();const{client,cb}=await connected();socket.receive({type:'ended',code:'PROVIDER_UNAVAILABLE'});
 expect(track.stop).toHaveBeenCalledOnce();expect(cb.status).toHaveBeenLastCalledWith('unavailable');
 await vi.advanceTimersByTimeAsync(10000);expect(api.request).toHaveBeenCalledTimes(1);client.setQuestion(null,false);expect(cb.status).toHaveBeenLastCalledWith('unavailable');
});
it('interrupts scheduled sound immediately and discards stale playback epochs',async()=>{
 const{client,cb}=await connected();client.speak(['e']);socket.receive({type:'speech.start',eventId:'e',epoch:3,text:'Actual saved question'});
 const audio=new ArrayBuffer(644);new DataView(audio).setUint32(0,3,true);socket.receive(audio);expect(nodes).toHaveLength(1);
 client.interrupt();expect(nodes[0].stop).toHaveBeenCalledOnce();socket.receive(audio);expect(nodes).toHaveLength(1);expect(cb.metric).toHaveBeenCalledWith('localInterruptionMs',expect.any(Number));client.stop();
});
it('handles permission denial with text fallback and never requests a media admission',async()=>{
 vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new DOMException('Denied','NotAllowedError'));const cb=callbacks(),client=new VoiceClient('i',cb);await client.start();expect(cb.status).toHaveBeenLastCalledWith('unavailable');expect(cb.error).toHaveBeenCalled();expect(api.request).not.toHaveBeenCalled();
});
it('mutes tracks, bounds buffered audio and stops processing on overload',async()=>{
 const{client,cb}=await connected();client.mute();expect(track.enabled).toBe(false);const count=socket.sent.length;port.onmessage!({data:new Int16Array(320).buffer});expect(socket.sent).toHaveLength(count);client.mute();socket.receive({type:'listening',questionId:'q'});socket.bufferedAmount=65000;port.onmessage!({data:new Int16Array(320).buffer});expect(track.stop).toHaveBeenCalled();expect(cb.status).toHaveBeenLastCalledWith('unavailable');
});
it('reconnects with fresh admission and the same utterance identity without replaying buffered audio',async()=>{
 vi.useFakeTimers();const{client}=await connected();const old=socket,identity=JSON.parse(old.sent.find(v=>typeof v==='string'&&v.includes('"listen"'))).utteranceId;old.close();await vi.advanceTimersByTimeAsync(500);const next=socket;expect(next).not.toBe(old);next.open();next.receive({type:'ready'});const replay=JSON.parse(next.sent.find(v=>typeof v==='string'&&v.includes('"listen"')));expect(replay.utteranceId).toBe(identity);expect(next.sent.some(v=>v instanceof ArrayBuffer)).toBe(false);client.stop();
});
it('rotates an expired media lease without replaying interviewer synthesis',async()=>{
 vi.useFakeTimers();const{client}=await connected(),old=socket;
 client.speak(['saved-question']);old.receive({type:'speech.start',eventId:'saved-question',epoch:2,text:'Saved question'});
 old.receive({type:'ended',code:'SESSION_LIMIT'});expect(track.enabled).toBe(false);
 await vi.advanceTimersByTimeAsync(500);socket.open();socket.receive({type:'ready'});
 expect(socket).not.toBe(old);expect(track.enabled).toBe(true);
 const controls=socket.sent.map(value=>JSON.parse(value));
 expect(controls.some(value=>value.type==='listen')).toBe(true);expect(controls.some(value=>value.type==='speak')).toBe(false);
 client.stop();
});
it('releases a microphone permission result that arrives after voice was stopped',async()=>{
 let release:(value:any)=>void=()=>{};vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(()=>new Promise(r=>{release=r;}));const cb=callbacks(),client=new VoiceClient('i',cb);const opening=client.start();await vi.waitFor(()=>expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());client.stop();release({getTracks:()=>[track],getAudioTracks:()=>[track]});await opening;expect(track.stop).toHaveBeenCalled();expect(api.request).not.toHaveBeenCalled();
});
it('queues playback until gateway admission and sends speech before the recognizer',async()=>{
 const cb=callbacks(),client=new VoiceClient('i',cb);client.setQuestion('q',true);client.speak(['saved']);await client.start();socket.open();
 expect(socket.sent.map(value=>JSON.parse(value).type)).toEqual(['hello']);
 socket.receive({type:'ready'});expect(socket.sent.map(value=>JSON.parse(value).type)).toEqual(['hello','speak','listen']);
 socket.receive({type:'speech.start',eventId:'saved',questionId:'q',epoch:4,text:'Saved text'});
 expect(cb.status).not.toHaveBeenCalledWith('speaking');
 socket.receive({type:'speech.end',eventId:'saved',epoch:4,bytes:0});expect(cb.error).toHaveBeenCalledWith(expect.stringMatching(/play the question/));
 expect(cb.status).not.toHaveBeenCalledWith('speaking');client.stop();
});
it('releases capture when the audio context remains suspended',async()=>{
 vi.stubGlobal('AudioContext',class extends FakeAudio{state='suspended';});
 const cb=callbacks(),client=new VoiceClient('i',cb);
 await client.start();expect(api.request).not.toHaveBeenCalled();expect(cb.status).toHaveBeenLastCalledWith('unavailable');
});
it('device loss releases local resources and preserves text fallback',async()=>{
 const{client,cb}=await connected();track.onended();expect(track.stop).toHaveBeenCalled();expect(cb.status).toHaveBeenLastCalledWith('unavailable');expect(cb.error).toHaveBeenCalledWith(expect.stringMatching(/disconnected/));client.stop();
});
it('pause disables microphone frames and resume starts a fresh unfinished utterance',async()=>{
 const{client}=await connected();const original=JSON.parse(socket.sent.find(v=>typeof v==='string'&&v.includes('"listen"'))).utteranceId;
 client.setQuestion('q',false);expect(track.enabled).toBe(false);const count=socket.sent.length;
 socket.receive({type:'listening',questionId:'q'});port.onmessage!({data:new Int16Array(320).buffer});expect(socket.sent).toHaveLength(count);
 client.continueAnswer();expect(socket.sent).toHaveLength(count);client.setQuestion('q',true);await Promise.resolve();expect(track.enabled).toBe(true);
 const resumed=JSON.parse(socket.sent.filter(v=>typeof v==='string'&&v.includes('"listen"')).at(-1));expect(resumed.utteranceId).not.toBe(original);client.stop();
});
it('reconnect while paused cannot restart microphone processing',async()=>{
 vi.useFakeTimers();const{client}=await connected();client.setQuestion('q',false);socket.close();await vi.advanceTimersByTimeAsync(500);socket.open();socket.receive({type:'ready'});expect(socket.sent.some(v=>typeof v==='string'&&v.includes('"listen"'))).toBe(false);expect(track.enabled).toBe(false);client.stop();
});
