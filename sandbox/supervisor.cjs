'use strict';
const {randomBytes}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {configuration,containerSpecification,limits,policyVersion}=require('./policy.cjs');

function payloadContract(value){
 if(!value||Object.keys(value).sort().join(',')!=='args,code,language'||!['javascript','python'].includes(value.language)||typeof value.code!=='string'||!value.code.trim()||value.code.length>3500||!Array.isArray(value.args)||value.args.length>4||Buffer.byteLength(JSON.stringify(value))>32768)throw new Error('Invalid execution payload');
 return structuredClone(value);
}
function verifyContainer(actual,spec){
 const h=actual?.HostConfig,c=actual?.Config,want=spec.HostConfig;
 if(!c||!h||c.User!==spec.User||c.WorkingDir!==spec.WorkingDir||JSON.stringify(c.Entrypoint)!==JSON.stringify(spec.Entrypoint)||JSON.stringify(c.Cmd)!==JSON.stringify(spec.Cmd)||actual.State?.Running)throw new Error('Effective container policy rejected');
 for(const key of ['Runtime','NetworkMode','ReadonlyRootfs','Privileged','Memory','MemorySwap','NanoCpus','PidsLimit','IpcMode','PidMode','PublishAllPorts'])if(h[key]!==want[key])throw new Error('Effective container policy rejected');
 for(const key of ['Binds','Devices','DeviceRequests','Mounts','CapAdd'])if(h[key]?.length)throw new Error('Unexpected host access');
 if(!h.CapDrop?.includes('ALL')||!h.SecurityOpt?.includes('no-new-privileges:true')||h.SecurityOpt.some(s=>/unconfined/.test(s))||Object.keys(h.PortBindings??{}).length||h.LogConfig?.Type!=='none'||h.RestartPolicy?.Name!=='no')throw new Error('Effective container policy rejected');
 if(JSON.stringify(h.Tmpfs)!==JSON.stringify(want.Tmpfs)||h.Ulimits?.length!==want.Ulimits.length||want.Ulimits.some(w=>!h.Ulimits.some(a=>a.Name===w.Name&&a.Soft===w.Soft&&a.Hard===w.Hard)))throw new Error('Effective filesystem policy rejected');
 if(actual.Mounts?.some(m=>m.Type!=='tmpfs'||m.Destination!=='/work'||m.Source))throw new Error('Unexpected mount');
 if(!Array.isArray(c.Env)||c.Env.some(v=>!/^(PATH|LANG|LC_ALL|TZ|NODE_VERSION|PYTHON_VERSION)=/.test(v)))throw new Error('Unexpected container environment');
 if(c.Labels?.['org.interview.attempt']!==spec.Labels['org.interview.attempt']||c.Labels?.['org.interview.supervisor']!==spec.Labels['org.interview.supervisor']||c.Labels?.['org.interview.policy']!==policyVersion)throw new Error('Container ownership rejected');
}

// No listener, public endpoint or application enable switch. Operators must qualify this library first.
class Supervisor {
 constructor(config,adapter,workerId,{now=()=>performance.now()}={}){
  configuration(config);if(!/^[a-f0-9]{32}$/.test(workerId))throw new Error('Persistent worker identity required');
  this.config=structuredClone(config);this.adapter=adapter;this.workerId=workerId;this.active=0;this.poisoned=false;this.now=now;
 }
 async run(input,{signal}={}){
  const payload=payloadContract(input);
  if(this.poisoned||this.active>=limits.concurrency)throw new Error('Runner unavailable or at capacity');
  if(signal?.aborted)return{status:'CANCELLED',cleanupVerified:true,output:null,exitCode:null,oomKilled:null,supervisorElapsedMs:null};
  this.active++;
  const attemptId=randomBytes(16).toString('hex');let id=null,createAttempted=false,handle=null,timer=null,sampling=null,busySampling=false;
  let stopReason=null,outputSize=0,chunks=[],sampledMemoryBytes=null,cpuMs=null,started=null,ended=null,result=null,stage='PREFLIGHT';
  const timings={watchdogFiredMs:null,startAcknowledgedMs:null,stopRequestedMs:null,stopAcknowledgedMs:null,attachEndedMs:null};
  let cut;const cutoff=new Promise(resolve=>cut=resolve);
  const stop=reason=>{if(!stopReason){stopReason=reason;cut();}};
  const cancelled=()=>stop('CANCELLED');
  signal?.addEventListener('abort',cancelled,{once:true});
  try{
   await this.adapter.preflight(this.config);
   if(signal?.aborted)throw new Error('Cancelled before creation');
   const spec=containerSpecification(this.config,payload.language,attemptId);
   spec.Labels['org.interview.supervisor']=this.workerId;
   stage='CREATE';createAttempted=true;id=await this.adapter.create(spec,'interview-'+this.workerId+'-'+attemptId);
   stage='VERIFY';
   verifyContainer(await this.adapter.inspect(id),spec);
   if(signal?.aborted)throw new Error('Cancelled before start');
   started=this.now();
   timer=setTimeout(()=>{timings.watchdogFiredMs=Math.round(this.now()-started);stop('TIME_LIMIT');},limits.wallMs);
   stage='ATTACH_AND_START';handle=this.adapter.start(id,{protocol:1,code:payload.code,args:payload.args},chunk=>{
    const remaining=limits.outputBytes-outputSize;
    if(remaining>0)chunks.push(Buffer.from(chunk.subarray(0,remaining)));
    outputSize+=chunk.length;if(outputSize>limits.outputBytes)stop('OUTPUT_LIMIT');
   },{deadlineAt:performance.now()+limits.wallMs});
   handle.started?.then(()=>{timings.startAcknowledgedMs=Math.round(this.now()-started);}).catch(()=>{});
   // Docker stats are observed samples, not an invented peak or guaranteed final CPU total.
   sampling=setInterval(async()=>{
    if(busySampling)return;busySampling=true;
    try{const s=await this.adapter.stats(id);const memory=s?.memory_stats?.usage,cpu=s?.cpu_stats?.cpu_usage?.total_usage;
     if(Number.isSafeInteger(memory)&&memory>=0)sampledMemoryBytes=Math.max(sampledMemoryBytes??0,memory);
     if(Number.isSafeInteger(cpu)&&cpu>=0)cpuMs=Math.max(cpuMs??0,cpu/1e6);
    }catch{/* Metrics unavailable, not zero. */}finally{busySampling=false;}
   },200);
   await Promise.race([handle.done,cutoff]);
   if(stopReason){
    // Fence input and detach before awaiting remote termination. A delayed start acknowledgement
    // must never write candidate input after cancellation/deadline, nor keep attach alive during kill.
    handle.close();stage='STOP_REQUEST';timings.stopRequestedMs=Math.round(this.now()-started);
    await this.adapter.kill(id);timings.stopAcknowledgedMs=Math.round(this.now()-started);
   }
   // Bounded attach shutdown; container removal below is independent of the connection.
   stage='ATTACH_SHUTDOWN';
   await Promise.race([handle.done.catch(error=>{if(!stopReason)throw error;}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error('Attach shutdown failed')),2000);t.unref?.();})]);
   ended=this.now();timings.attachEndedMs=Math.round(ended-started);stage='FINAL_INSPECTION';
   const final=await this.adapter.inspect(id);
   if(final.State?.Running||!Number.isInteger(final.State?.ExitCode))throw new Error('Final state unavailable');
   const containerStart=Date.parse(final.State.StartedAt),containerFinish=Date.parse(final.State.FinishedAt);
   const containerElapsedMs=Number.isFinite(containerStart)&&containerStart>0&&Number.isFinite(containerFinish)&&containerFinish>=containerStart?containerFinish-containerStart:null;
   result={attemptId,status:stopReason??(final.State.OOMKilled?'MEMORY_LIMIT':final.State.ExitCode===0?'EXITED':'RUNTIME_ERROR'),
    exitCode:final.State.ExitCode,oomKilled:final.State.OOMKilled===true,
    supervisorElapsedMs:Math.round(ended-started),containerElapsedMs,timings:{...timings},sampledMemoryBytes,sampledCpuMs:cpuMs,
    output:Buffer.concat(chunks).toString('utf8'),outputBytes:Math.min(outputSize,limits.outputBytes),
    policyVersion,imageDigest:this.config.images[payload.language].digest,runtimeVersion:this.config.images[payload.language].version};
   // Qualifier assertions alone cannot protect future callers of this supervisor.
   // Never accept a completed result after a scheduling stall or a missing timeout lifetime.
   const elapsed=this.now()-started;
   if(elapsed>limits.wallMs+(stopReason?7250:250)||containerElapsedMs!==null&&containerElapsedMs>limits.wallMs+250||stopReason==='TIME_LIMIT'&&(containerElapsedMs===null||timings.watchdogFiredMs>limits.wallMs+250)){
    this.poisoned=true;result={...result,status:'INFRASTRUCTURE_FAILED',failureStage:'TIMING_VALIDATION',failureCode:'EXECUTION_OVERRUN',output:null};
   }
  }catch(error){
   const code=/^(DOCKER_HTTP_[0-9]{3}|DOCKER_TRANSPORT|DOCKER_DEADLINE|DOCKER_ATTACH)$/.test(error?.code??'')?error.code:null;
   result={attemptId,status:signal?.aborted?'CANCELLED':'INFRASTRUCTURE_FAILED',failureStage:stage,failureCode:code,stopReason,output:null,exitCode:null,oomKilled:null,
    supervisorElapsedMs:started===null?null:Math.round(this.now()-started),timings:{...timings},sampledMemoryBytes,sampledCpuMs:cpuMs};
  }finally{
   clearTimeout(timer);clearInterval(sampling);signal?.removeEventListener('abort',cancelled);handle?.close();
   const cleanupStarted=this.now();let cleaned=id===null&&!createAttempted;
   if(id){try{await this.adapter.remove(id);cleaned=await this.adapter.absent(id);}catch{cleaned=false;}}
   else if(createAttempted){
    // A lost create acknowledgement may still have created a container. Never report clean without reconciliation.
    try{const rows=await this.adapter.owned(this.workerId);if(!Array.isArray(rows)||rows.length>100)throw new Error('Invalid reconciliation');
     const matches=rows.filter(r=>r.Labels?.['org.interview.attempt']===attemptId);
     if(matches.length!==1)throw new Error('Ambiguous create requires operator reconciliation');
     for(const row of matches){
      if(!/^[a-f0-9]{64}$/.test(row.Id)||row.Labels?.['org.interview.supervisor']!==this.workerId||row.Labels?.['org.interview.policy']!==policyVersion)throw new Error('Invalid reconciliation owner');
      await this.adapter.remove(row.Id);if(!await this.adapter.absent(row.Id))throw new Error('Unremoved container');
     }cleaned=true;
    }catch{cleaned=false;}
   }
   const cleanupElapsedMs=Math.round(this.now()-cleanupStarted);
   if(!cleaned||cleanupElapsedMs>10000){this.poisoned=true;result={...result,attemptId,status:'CLEANUP_FAILED',output:null,exitCode:null,oomKilled:null};}
   this.active--;result.cleanupVerified=cleaned;result.cleanupElapsedMs=cleanupElapsedMs;
  }
  return result;
 }
 // Explicit recovery of this worker's containers only. Run before accepting work, under one operator-owned worker lock.
 async recover(){
  if(this.active)throw new Error('Recovery requires an idle worker');
  this.poisoned=true;
  const rows=await this.adapter.owned(this.workerId);
  if(!Array.isArray(rows)||rows.length>100)throw new Error('Recovery list rejected');
  for(const row of rows){
   if(!/^[a-f0-9]{64}$/.test(row.Id)||row.Labels?.['org.interview.supervisor']!==this.workerId||row.Labels?.['org.interview.policy']!==policyVersion)throw new Error('Recovery ownership rejected');
   await this.adapter.remove(row.Id);if(!await this.adapter.absent(row.Id)){this.poisoned=true;throw new Error('Recovery cleanup failed');}
  }
  this.poisoned=false;return{removed:rows.length};
 }
}
module.exports={Supervisor,payloadContract,verifyContainer};
