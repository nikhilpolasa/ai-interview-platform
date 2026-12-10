// Deterministic streaming provider. Deliberately does not recognize real speech.
class ControlledSpeechProvider {
 name='controlled-test-speech';listeners=[];spoken=[];closed=0;failNext=false;automatic=false;last=null;
 async listen(rate,receive,fail){
  if(this.failNext){this.failNext=false;throw new Error('Controlled outage');}
  const item={rate,receive,fail,frames:0,closed:false};this.listeners.push(item);this.last=item;
  return{write:chunk=>{item.frames++;if(this.automatic&&item.frames===5)receive({text:'I compare alternatives',final:false,end:false,segment:'0'});if(this.automatic&&item.frames===65)receive({text:'I compare alternatives and test trade-offs using representative cases.',final:true,end:true,segment:'0'});},finish:()=>receive({text:'',final:true,end:false,flushed:true,segment:'empty'}),close:()=>{item.closed=true;this.closed++;}};
 }
 async speak(text,receive,signal){
  this.spoken.push(text);
  if(this.silentOnce){this.silentOnce=false;return;}
  if(this.delayBeforeFirst)await new Promise(resolve=>setTimeout(resolve,this.delayBeforeFirst));
  // Three PCM packets, delivered incrementally; no recorded audio or credentials.
  const count=this.audible?18:3;
  for(let i=0;i<count;i++){
    await new Promise(r=>setTimeout(r,this.audible?45:15));if(signal.aborted)return;
    const samples=Buffer.alloc(4800);
    for(let offset=0;offset<samples.length;offset+=2)samples.writeInt16LE(Math.round(1200*Math.sin(Math.PI*2*440*(i*2400+offset/2)/24000)),offset);
    receive(samples);
  }
 }
}
module.exports={ControlledSpeechProvider};
