import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { Request, Response } from 'express';
import WebSocket,{WebSocketServer} from 'ws';
import { authConfig,authContext,readToken,tokenHash } from '../auth/security';
import { prisma } from '../lib/prisma';
import { events,lockInterview } from '../interviews/service';
import { WorkflowError } from '../interviews/contracts';
import { configuredProvider,type Recognizer,type SpeechProvider } from './provider';
import { budgetAllows,inputLeaseSeconds,reserveSpeech } from './budget';
import { closeDelivery,holdDelivery } from './delivery';

type Grant={owner:string;interview:string;session:string;expires:number;mediaId:string};
const validId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
function loadVoiceProvider(){
  try{return configuredProvider();}
  catch{console.warn('Voice is disabled by invalid operator configuration.');return null;}
}
export class VoiceGateway {
  private grants=new Map<string,Grant>();private live=new Map<string,{interview:string;close:()=>void}>();
  private admissions=new Map<string,{start:number;count:number}>();
  constructor(readonly provider:SpeechProvider|null=loadVoiceProvider()){}
  available(owner:string){return !!this.provider&&(!this.provider.budget||budgetAllows(this.provider.budget,owner));}
  async redactDraft(req:Request,res:Response){
    const owner=authContext(res).userId,id=String(req.params.id),eventId=String(req.params.eventId);
    if(!validId(eventId))throw new WorkflowError(400,'Invalid voice draft');
    await prisma.$transaction(async tx=>{
      const s=await lockInterview(tx,id,owner);
      const draft=await tx.interviewEvent.findFirst({where:{id:eventId,interviewId:id,type:'voice.transcript.final',interview:{userId:owner}}});
      if(!draft)throw new WorkflowError(404,'Voice draft not found');
      const used=await tx.interviewEvent.count({where:{interviewId:id,type:'answer.accepted',payload:{path:['transcriptEventId'],equals:eventId}}});
      if(used)throw new WorkflowError(409,'Submitted evidence cannot be removed by draft controls; account erasure requires operator review');
      const p=draft.payload as Record<string,unknown>;if(p.redacted)return;
      const lease=this.live.get(owner);if(lease?.interview===id)lease.close();
      await tx.interviewEvent.update({where:{id:draft.id},data:{payload:{questionId:String(p.questionId),utteranceId:String(p.utteranceId),redacted:true,redactedAt:new Date().toISOString()}}});
      await events(tx,s,[{type:'voice.transcript.redacted',payload:{transcriptEventId:draft.id}}]);
    });
    res.set('Cache-Control','no-store').json({redacted:true});
  }
  async grant(req:Request,res:Response){
    const auth=authContext(res),provider=this.provider;
    if(!provider||!this.available(auth.userId))throw new WorkflowError(503,'Voice is unavailable. Text interviews remain available.');
    const body=req.body;if(!body||body.consent!==true||body.policyVersion!=='microphone-processing-v1'||Object.keys(body).some(k=>!['consent','policyVersion'].includes(k)))throw new WorkflowError(400,'Explicit microphone processing consent required');
    const id=String(req.params.id),now=Date.now(),mediaId=randomUUID();
    for(const[k,v]of this.grants)if(v.expires<now)this.grants.delete(k);
    for(const[k,v]of this.admissions)if(v.start<now-60000)this.admissions.delete(k);
    const bucket=this.admissions.get(auth.userId)??{start:now,count:0};this.admissions.set(auth.userId,bucket);
    if(++bucket.count>8||this.grants.size>=1024||this.live.size>=32)throw new WorkflowError(429,'Voice capacity reached. Use text or retry later.');
    await prisma.$transaction(async tx=>{
      // Serialize the account-wide daily cap across different interviews.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${auth.userId} FOR UPDATE`;
      const s=await lockInterview(tx,id,auth.userId);
      if((s.blueprint as any)?.practice?.answerMode==='TEXT')throw new WorkflowError(409,'This interview is configured for text answers');
      if(!s.workflowManaged||!['READY','IN_PROGRESS','PAUSED'].includes(s.status))throw new WorkflowError(409,'Voice requires a prepared active interview');
      const daily=await tx.interviewEvent.count({where:{interview:{userId:auth.userId},type:'voice.consent',createdAt:{gte:new Date(now-86400000)}}});
      if(daily>=30)throw new WorkflowError(429,'Daily voice session limit reached');
      await events(tx,s,[{type:'voice.consent',payload:{mediaId,policyVersion:'microphone-processing-v1',purpose:'STREAMING_PROCESSING',recording:false,provider:this.provider!.name}}]);
    });
    if(this.grants.size>=1024)throw new WorkflowError(429,'Voice capacity reached');
    const ticket=randomBytes(32).toString('base64url');this.grants.set(tokenHash(ticket),{owner:auth.userId,interview:id,session:auth.tokenHash,expires:now+30000,mediaId});
    res.set('Cache-Control','no-store').json({ticket,expiresIn:30,path:'/api/voice',protocol:'voice-v1',provider:provider.name});
  }
  attach(server:Server){
    const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
    let pending=0;
    server.on('upgrade',(req,socket,head)=>{
      const reject=()=>{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');};
      if(wss.clients.size+pending>=64||req.url!=='/api/voice'||!authConfig().origins.has(req.headers.origin??'')){reject();return;}
      const token=readToken(req as Request,authConfig());if(!token){reject();return;}
      const hash=tokenHash(token);
      pending++;
      this.authorized(hash).then(auth=>{if(!auth||socket.destroyed){reject();return;}wss.handleUpgrade(req,socket,head,ws=>this.connection(ws,hash,auth.userId));}).catch(reject).finally(()=>pending--);
    });
    const shutdown=()=>{for(const lease of this.live.values())lease.close();for(const socket of wss.clients)socket.terminate();wss.close();};
    server.on('close',shutdown);
    return shutdown;
  }
  private authorized(hash:string){return prisma.authSession.findFirst({where:{tokenHash:hash,revokedAt:null,expiresAt:{gt:new Date()},user:{passwordHash:{not:null},OR:[{emailVerificationRequired:false},{emailVerifiedAt:{not:null}}]}},select:{userId:true}});}
  private connection(ws:WebSocket,hash:string,owner:string){
    let grant:Grant|undefined,ended=false,recognizer:Recognizer|undefined,listenEpoch=0,questionId='',utterance='',rate=16000,bytes=0,ttsChars=0;
    let segments=new Map<string,string>(),confidenceBySegment=new Map<string,number>(),finalized=false,utteranceStarted=0,pcmWindow=Date.now(),windowBytes=0;
    let speech:AbortController|undefined,speechEpoch=0,controls=0,controlWindow=Date.now(),serial=Promise.resolve(),expiry:NodeJS.Timeout|undefined;
    let queued=0,inputStarts=0,speechStarts=0,speechBytes=0,speechQuestion:string|null=null,monitoring=false,inputAbort:AbortController|undefined;
    let pcmSeconds=0,streamInputBytes=0;
    let finishing=false;
    const replay=new Map<string,unknown>();let finalTimer:NodeJS.Timeout|undefined,inputTimer:NodeJS.Timeout|undefined;
    let delivery:Parameters<typeof closeDelivery>[0]|undefined,outputEventId='',playedEpoch=-1;
    const send=(value:unknown)=>{if(!ended&&ws.readyState===WebSocket.OPEN){if(ws.bufferedAmount>256000){end('BACKPRESSURE');return;}ws.send(JSON.stringify(value));}};
    const stopSpeech=()=>{speech?.abort();speech=undefined;speechEpoch++;send({type:'speech.stopped',epoch:speechEpoch});};
    const stopInput=()=>{listenEpoch++;inputAbort?.abort();inputAbort=undefined;recognizer?.close();recognizer=undefined;clearTimeout(finalTimer);clearTimeout(inputTimer);};
    const end=(code='STOPPED')=>{if(ended)return;ended=true;if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<=256000)ws.send(JSON.stringify({type:'ended',code}));stopInput();speech?.abort();clearTimeout(hello);clearTimeout(expiry);clearInterval(check);
      if(delivery)void closeDelivery(delivery,'interrupted',null).catch(()=>{});
      if(grant&&this.live.get(owner)?.close===terminate)this.live.delete(owner);
      ws.close(1000,code);const force=setTimeout(()=>ws.terminate(),1000);force.unref();ws.once('close',()=>clearTimeout(force));
      if(grant)void this.record(grant,'voice.ended',{mediaId:grant.mediaId,code,pcmBytes:bytes,pcmSeconds,ttsCharacters:ttsChars,recording:false}).catch(()=>{});
    };
    const terminate=()=>end('REPLACED');
    const hello=setTimeout(()=>end('ADMISSION_TIMEOUT'),5000);
    const check=setInterval(()=>{if(monitoring||ended)return;monitoring=true;void(async()=>{
      if(!await this.authorized(hash)){end('AUTH_EXPIRED');return;}
      if(ended)return;
      if(grant){const s=await prisma.interview.findUnique({where:{id:grant.interview,userId:owner}});if(!s){end('NOT_FOUND');return;}
        if(recognizer&&(s.currentQuestionId!==questionId||s.workflowPhase!=='AWAITING_ANSWER'||s.status!=='IN_PROGRESS')){stopInput();stopSpeech();send({type:'state.changed'});}
        if(s.status==='PAUSED'){stopInput();stopSpeech();}
        if(speech&&speechQuestion!==null&&speechQuestion!==s.currentQuestionId)stopSpeech();
        if(['COMPLETED','ABORTED'].includes(s.status)){stopInput();if(speechQuestion!==null)stopSpeech();}
      }
    })().catch(()=>end('SERVICE_UNAVAILABLE')).finally(()=>{monitoring=false;});},3000);
    const stableText=()=>[...segments].sort(([a],[b])=>Number(a)-Number(b)).map(([,text])=>text).join(' ').trim();
    const finalize=async(epoch:number,limit=false)=>{
      if(finalized||epoch!==listenEpoch||!grant)return;
      finalized=true;const text=stableText();stopInput();const finalEpoch=listenEpoch;
      if(!text||text.length>5000){send({type:'error',code:limit?'INPUT_LIMIT':text?'TRANSCRIPT_LIMIT':'NO_FINAL_SPEECH'});return;}
      if(!await this.authorized(hash)){end('AUTH_EXPIRED');return;}
      const saved=await prisma.$transaction(async tx=>{
        const s=await lockInterview(tx,grant!.interview,owner);
        const connection=await tx.interviewEvent.findFirst({where:{interviewId:s.id,type:'voice.connected'},orderBy:{sequence:'desc'}});
        if(ended||finalEpoch!==listenEpoch||!connection||(connection.payload as Record<string,unknown>).mediaId!==grant!.mediaId)throw new WorkflowError(409,'Voice connection changed');
        if(s.currentQuestionId!==questionId||s.status!=='IN_PROGRESS'||s.workflowPhase!=='AWAITING_ANSWER')throw new WorkflowError(409,'Question changed');
        const previous=await tx.interviewEvent.findFirst({where:{interviewId:s.id,type:'voice.transcript.final',payload:{path:['utteranceId'],equals:utterance}}});
        if(previous){if((previous.payload as Record<string,unknown>).redacted)throw new WorkflowError(409,'Voice draft was deleted');return previous;}
        const confidence=confidenceBySegment.size===segments.size?Math.min(...confidenceBySegment.values()):null;
        await events(tx,s,[{type:'voice.transcript.final',payload:{questionId,utteranceId:utterance,text,mediaId:grant!.mediaId,workflowEpoch:s.workflowEpoch,
          provider:this.provider!.name,origin:'STREAMING_STT',providerMinimumConfidence:confidence,policyVersion:'microphone-processing-v1'}}]);
        return tx.interviewEvent.findUniqueOrThrow({where:{interviewId_sequence:{interviewId:s.id,sequence:s.eventSequence}}});
      });
      const value={type:'transcript.final',questionId,utteranceId:utterance,text:(saved.payload as Record<string,unknown>).text,eventId:saved.id,latencyMs:Date.now()-utteranceStarted};replay.set(utterance,value);send(value);
      if(limit)send({type:'error',code:'INPUT_LIMIT'});
    };
    ws.on('message',(data,binary)=>{
      if(ended)return;
      if(binary){
        if(!grant){end('UNEXPECTED_AUDIO');return;}
        const now=Date.now();if(now-pcmWindow>=1000){pcmWindow=now;windowBytes=0;}
        windowBytes+=(data as Buffer).length;bytes+=(data as Buffer).length;pcmSeconds+=(data as Buffer).length/(rate*2);
        if((data as Buffer).length%2||(data as Buffer).length>8192||windowBytes>rate*2*1.5||pcmSeconds>1200){end('AUDIO_LIMIT');return;}
        if(recognizer&&!finalized&&!finishing){
          streamInputBytes+=(data as Buffer).length;
          if(this.provider?.budget&&streamInputBytes>inputLeaseSeconds*rate*2){const epoch=listenEpoch;finishing=true;serial=serial.then(()=>finalize(epoch,true)).catch(()=>end('SERVICE_UNAVAILABLE'));return;}
          recognizer.write(Buffer.from(data as Buffer));
        }
        return;
      }
      if(Date.now()-controlWindow>60000){controls=0;controlWindow=Date.now();}if(++controls>180){end('CONTROL_LIMIT');return;}
      // Cancellation never waits behind a provider handshake or database work.
      try{const urgent=JSON.parse(data.toString());if(grant&&urgent.type==='delivery'){
        if(Object.keys(urgent).length!==5||!validId(urgent.eventId)||!Number.isSafeInteger(urgent.epoch)||!Number.isSafeInteger(urgent.playedMs)||urgent.playedMs<0||urgent.playedMs>40000||!['completed','interrupted'].includes(urgent.outcome))throw new Error();
        const held=delivery;
        if(held&&held.eventId===urgent.eventId&&held.epoch===urgent.epoch){
          delivery=undefined;
          if(urgent.outcome==='interrupted')stopSpeech();
          void closeDelivery(held,urgent.outcome,Math.min(urgent.playedMs,Math.round(speechBytes/48)))
            .then(()=>send({type:'delivery.closed'})).catch(()=>end('SERVICE_UNAVAILABLE'));
        }
        return;
      }if(grant&&Object.keys(urgent).length===1){
        if(urgent.type==='stop'){end();return;}
        if(urgent.type==='interrupt'){stopSpeech();return;}
        if(urgent.type==='mute'){stopInput();send({type:'muted'});return;}
      }}catch{end('INVALID_MESSAGE');return;}
      if(++queued>16){end('QUEUE_LIMIT');return;}
      serial=serial.then(async()=>{
        if(ended)return;
        const v=JSON.parse(data.toString());if(!v||typeof v.type!=='string')throw new Error();
        const fields:Record<string,string[]>={hello:['ticket'],listen:['questionId','utteranceId','rate'],speak:['eventId','repeat'],playback:['eventId','epoch'],stop:[],interrupt:[],mute:[],finish:[]};
        if(!Object.hasOwn(fields,v.type)||Object.keys(v).some(k=>k!=='type'&&!fields[v.type]!.includes(k)))throw new Error();
        if(!grant){
          if(v.type!=='hello'||typeof v.ticket!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(v.ticket)||Object.keys(v).some(k=>!['type','ticket'].includes(k)))throw new Error();
          const ticketHash=tokenHash(v.ticket),entry=this.grants.get(ticketHash);this.grants.delete(ticketHash);
          if(!entry||entry.expires<Date.now()||entry.owner!==owner||entry.session!==hash)throw new Error();
          if(!await this.authorized(hash))throw new Error();
          if(!this.available(owner)||(this.live.size>=32&&!this.live.has(owner)))throw new Error();
          grant=entry;this.live.get(owner)?.close();this.live.set(owner,{interview:entry.interview,close:terminate});
          await prisma.$transaction(async tx=>{const s=await lockInterview(tx,entry.interview,owner);if(ended||!['READY','IN_PROGRESS','PAUSED'].includes(s.status))throw new Error();await events(tx,s,[{type:'voice.connected',payload:{mediaId:entry.mediaId}}]);});
          if(ended)return;clearTimeout(hello);
          const deadline=this.provider?.budget?.expiresAt??Infinity;
          expiry=setTimeout(()=>end(Date.now()>=deadline?'AUTH_EXPIRED':'SESSION_LIMIT'),Math.max(1,Math.min(1200000,deadline-Date.now())));
          send({type:'ready',protocol:'voice-v1',outputRate:24000});return;
        }
        if(!await this.authorized(hash)){end('AUTH_EXPIRED');return;}
        if(v.type==='stop'){end();return;}
        if(v.type==='interrupt'){stopSpeech();return;}
        if(v.type==='mute'){stopInput();send({type:'muted'});return;}
        if(v.type==='playback'){
          if(!validId(v.eventId)||!Number.isSafeInteger(v.epoch))throw new Error();
          if(v.eventId===outputEventId&&v.epoch===speechEpoch&&playedEpoch!==speechEpoch&&speechBytes>0){
            playedEpoch=speechEpoch;
            await this.record(grant,'voice.delivery.started',{eventId:outputEventId,questionId:speechQuestion,mediaId:grant.mediaId,epoch:speechEpoch,bytesSent:speechBytes});
          }
          return;
        }
        if(v.type==='finish'){
          if(recognizer&&!finishing){finishing=true;recognizer.finish();const epoch=listenEpoch;
            finalTimer=setTimeout(()=>{serial=serial.then(()=>finalize(epoch)).catch(()=>end('SERVICE_UNAVAILABLE'));},1800);}
          return;
        }
        if(v.type==='listen'){
          if(!validId(v.questionId)||!validId(v.utteranceId)||![16000,24000,44100,48000].includes(v.rate))throw new Error();
          const s=await prisma.interview.findUnique({where:{id:grant.interview,userId:owner}});
          if(!s||s.currentQuestionId!==v.questionId||s.workflowPhase!=='AWAITING_ANSWER'||s.status!=='IN_PROGRESS')throw new Error();
          if(replay.has(v.utteranceId)){const cached=replay.get(v.utteranceId) as Record<string,unknown>;if(cached.questionId!==v.questionId)throw new Error();send(cached);return;}
          const prior=await prisma.interviewEvent.findFirst({where:{interviewId:grant.interview,type:'voice.transcript.final',interview:{userId:owner},payload:{path:['utteranceId'],equals:v.utteranceId}}});
          if(prior){const p=prior.payload as Record<string,unknown>;if(p.questionId!==v.questionId||p.redacted)throw new Error();send({type:'transcript.final',questionId:p.questionId,utteranceId:p.utteranceId,text:p.text,eventId:prior.id});return;}
          if(++inputStarts>64){end('UTTERANCE_LIMIT');return;}
          stopInput();questionId=v.questionId;utterance=v.utteranceId;rate=v.rate;streamInputBytes=0;segments=new Map();confidenceBySegment=new Map();finalized=false;finishing=false;utteranceStarted=Date.now();const epoch=listenEpoch;
          inputAbort=new AbortController();
          if(this.provider!.budget){
            try{await reserveSpeech(this.provider!.budget,owner,grant.interview,grant.mediaId,{kind:'STT',key:'stt:'+utterance,characters:0,questionId});}
            catch(error){if(!(error instanceof WorkflowError))throw error;if(error.status===409){stopInput();send({type:'error',code:'TRANSCRIPT_UNCERTAIN'});return;}end('BUDGET_EXHAUSTED');return;}
            if(ended||epoch!==listenEpoch)return;
            inputTimer=setTimeout(()=>{
              finishing=true;
              const active=recognizer;
              stopInput();
              if(!active){send({type:'error',code:'INPUT_LIMIT'});return;}
              const cappedEpoch=listenEpoch;
              serial=serial.then(()=>finalize(cappedEpoch,true)).catch(()=>end('SERVICE_UNAVAILABLE'));
            },inputLeaseSeconds*1000-1000);
          }
          try{recognizer=await this.provider!.listen(rate,result=>{
            if(ended||epoch!==listenEpoch)return;
            if(typeof result.text!=='string'||result.text.length>5000||typeof result.final!=='boolean'||typeof result.end!=='boolean'||typeof result.segment!=='string'||result.segment.length>128){end('INVALID_TRANSCRIPT');return;}
            if(++queued>16){end('QUEUE_LIMIT');return;}
            serial=serial.then(async()=>{if(epoch!==listenEpoch||finalized||ended)return;
              if(result.final&&result.text){
                segments.set(result.segment,result.text);
                if(typeof result.confidence==='number'&&result.confidence>=0&&result.confidence<=1)confidenceBySegment.set(result.segment,result.confidence);
                else confidenceBySegment.delete(result.segment);
              }
              const stable=stableText();
              if(segments.size>128||stable.length>5000){end('TRANSCRIPT_LIMIT');return;}
              const pending=!result.final&&!segments.has(result.segment)?result.text:'';
              send({type:'transcript.partial',questionId,utteranceId:utterance,stable,text:[stable,pending].filter(Boolean).join(' ').slice(0,5000)});
              if(finishing&&result.flushed)await finalize(epoch);
            }).catch(()=>end('INVALID_TRANSCRIPT')).finally(()=>queued--);
          },()=>{if(epoch===listenEpoch&&!ended)end('PROVIDER_UNAVAILABLE');},inputAbort.signal);}catch{if(ended||epoch!==listenEpoch)return;end('PROVIDER_UNAVAILABLE');return;}
          if(ended||epoch!==listenEpoch){recognizer.close();recognizer=undefined;return;}send({type:'listening',questionId,utteranceId:utterance});return;
        }
        if(v.type==='speak'){
          if(!validId(v.eventId)||(v.repeat!==undefined&&typeof v.repeat!=='boolean'))throw new Error();
          const requestedEpoch=speechEpoch;
          const event=await prisma.interviewEvent.findFirst({where:{id:v.eventId,interviewId:grant.interview,interview:{userId:owner}},include:{interview:true}});
          if(!event)throw new Error();const s=event.interview,p=event.payload as Record<string,unknown>;
          const last=await prisma.interviewEvent.findFirst({where:{interviewId:s.id,type:'answer.accepted'},orderBy:{sequence:'desc'}});
          const currentReady=await prisma.interviewEvent.findFirst({where:{interviewId:s.id,type:'question.ready',payload:{path:['questionId'],equals:s.currentQuestionId??''}},orderBy:{sequence:'desc'}});
          let text='';
          if(event.type==='question.ready'&&p.questionId===s.currentQuestionId&&s.status==='IN_PROGRESS')text=(await prisma.question.findFirst({where:{id:s.currentQuestionId!,interviewId:s.id,interview:{userId:owner}}}))?.content??'';
          else if(event.type.startsWith('interviewer.')&&event.sequence>(last?.sequence??0)&&s.status==='IN_PROGRESS'&&typeof p.message==='string'&&(
            p.questionId===s.currentQuestionId||(['interviewer.transition','interviewer.acknowledgment'].includes(event.type)&&event.sequence===(currentReady?.sequence??0)-1)||(event.type==='interviewer.introduction'&&s.currentPrimaryIndex===1)
          ))text=p.message;
          else if(['interview.completed','interview.cancelled'].includes(event.type)&&typeof p.message==='string')text=p.message;
          if(!text||text.length>1500||ttsChars+text.length>12000||++speechStarts>64){send({type:'speech.failed',eventId:event.id,code:'UNAVAILABLE'});return;}
          if(this.provider!.budget){
            if(!s.currentQuestionId||s.workflowPhase!=='AWAITING_ANSWER'){send({type:'speech.skipped',eventId:event.id});return;}
            try{await reserveSpeech(this.provider!.budget,owner,s.id,grant.mediaId,{kind:'TTS',key:'tts:'+event.id,characters:text.length,questionId:s.currentQuestionId,repeat:v.repeat===true});}
            catch(error){if(!(error instanceof WorkflowError))throw error;if(error.status===409){send({type:'speech.skipped',eventId:event.id});return;}send({type:'speech.failed',eventId:event.id,code:'LIMIT'});return;}
          }
          if(ended)return;
          if(speechEpoch!==requestedEpoch){send({type:'speech.failed',eventId:event.id,code:'INTERRUPTED'});return;}
          stopSpeech();outputEventId=event.id;speechQuestion=['COMPLETED','ABORTED'].includes(s.status)?null:s.currentQuestionId;ttsChars+=text.length;speechBytes=0;const abort=new AbortController();speech=abort;const epoch=speechEpoch;const started=Date.now();let first=true;
          if(event.type==='question.ready'&&speechQuestion&&v.repeat!==true){
            delivery={owner,interview:s.id,mediaId:grant.mediaId,eventId:event.id,questionId:speechQuestion,epoch};
            const held=delivery;
            await holdDelivery(held);
            if(ended||abort.signal.aborted){await closeDelivery(held,'interrupted',null);return;}
          }
          send({type:'speech.start',eventId:event.id,questionId:speechQuestion,epoch,text,rate:24000});
          void this.provider!.speak(text,chunk=>{if(ended||abort.signal.aborted||epoch!==speechEpoch)return;speechBytes+=chunk.length;if(chunk.length>256000||chunk.length%2||speechBytes>1920000){end('INVALID_AUDIO');return;}
            if(first){first=false;send({type:'speech.first',epoch,bytes:chunk.length,latencyMs:Date.now()-started});}
            // Binary frames carry a four-byte playback epoch before little-endian PCM.
            if(ws.bufferedAmount>256000){end('BACKPRESSURE');return;}const out=Buffer.allocUnsafe(chunk.length+4);out.writeUInt32LE(epoch,0);chunk.copy(out,4);ws.send(out);
          },abort.signal).then(()=>{if(!abort.signal.aborted&&epoch===speechEpoch)send({type:'speech.end',epoch,eventId:event.id,bytes:speechBytes});}).catch(()=>{
            if(abort.signal.aborted||epoch!==speechEpoch)return;
            send({type:'speech.failed',eventId:event.id,epoch,code:'PROVIDER_UNAVAILABLE'});
            const held=delivery;
            if(held?.epoch===epoch){delivery=undefined;void closeDelivery(held,'interrupted',null).then(()=>send({type:'delivery.closed'})).catch(()=>end('SERVICE_UNAVAILABLE'));}
          });return;
        }
        throw new Error();
      }).catch(()=>end('INVALID_MESSAGE')).finally(()=>queued--);
    });
    ws.on('close',()=>end('DISCONNECTED'));ws.on('error',()=>end('DISCONNECTED'));
  }
  private async record(grant:Grant,type:string,payload:unknown){await prisma.$transaction(async tx=>{const s=await lockInterview(tx,grant.interview,grant.owner);await events(tx,s,[{type,payload}]);});}
}
