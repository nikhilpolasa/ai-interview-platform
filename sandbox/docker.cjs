'use strict';
// Trusted supervisor transport on the dedicated Linux VM only. Never load in application services.
const http = require('node:http');
const {performance}=require('node:perf_hooks');
const {hostPrerequisites,imagePrerequisites} = require('./policy.cjs');
const socketPath='/var/run/docker.sock', api='/v1.51';
const validId=id=>{if(!/^[a-f0-9]{64}$/.test(id))throw new Error('Invalid container identity');return id;};
class Docker {
 constructor(){if(process.platform!=='linux')throw new Error('Separate Linux runner required');}
 request(method,path,body,allowed=[200,201,204]) {
  return new Promise((resolve,reject)=>{
   const requestedAt=performance.now();
   const bytes=body===undefined?null:Buffer.from(JSON.stringify(body));let size=0,chunks=[];
   const req=http.request({socketPath,path:api+path,method,headers:bytes?{'Content-Type':'application/json','Content-Length':bytes.length}:{}},res=>{
    res.on('data',b=>{size+=b.length;if(size>1048576){req.destroy(new Error('Docker response bound exceeded'));return;}chunks.push(b);});
    res.on('error',()=>reject(new Error('Docker response failed')));
    res.on('end',()=>{
     // A stalled event loop can deliver a response before an overdue timer callback.
     if(performance.now()-requestedAt>5000){const error=new Error('Docker deadline exceeded');error.code='DOCKER_DEADLINE';return reject(error);}
     if(!allowed.includes(res.statusCode)){const error=new Error('Docker operation rejected');error.code='DOCKER_HTTP_'+res.statusCode;return reject(error);}
     try{resolve({status:res.statusCode,body:chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):null});}catch{reject(new Error('Invalid Docker response'));}
    });
   });
   const deadline=setTimeout(()=>req.destroy(new Error('Docker deadline exceeded')),5000);req.once('close',()=>clearTimeout(deadline));
   req.setTimeout(5000,()=>req.destroy(new Error('Docker deadline exceeded')));
   req.on('error',error=>{const safe=new Error('Docker transport failed');safe.code=error?.message==='Docker deadline exceeded'?'DOCKER_DEADLINE':'DOCKER_TRANSPORT';reject(safe);});
   if(bytes)req.write(bytes);req.end();
  });
 }
 async preflight(config){
  const info=(await this.request('GET','/info')).body;hostPrerequisites(info);
  for(const pin of Object.values(config.images))imagePrerequisites((await this.request('GET','/images/'+encodeURIComponent(pin.digest)+'/json')).body,pin);
 }
 async create(spec,name){const result=(await this.request('POST','/containers/create?name='+encodeURIComponent(name),spec)).body;if(result?.Warnings?.length)throw new Error('Container controls produced warnings');return validId(result?.Id);}
 async inspect(id){return(await this.request('GET','/containers/'+validId(id)+'/json')).body;}
 async stats(id){return(await this.request('GET','/containers/'+validId(id)+'/stats?stream=false&one-shot=true')).body;}
 async kill(id){await this.request('POST','/containers/'+validId(id)+'/kill?signal=KILL',undefined,[204,409]);}
 async remove(id){await this.request('DELETE','/containers/'+validId(id)+'?force=true&v=true',undefined,[204]);}
 async absent(id){return(await this.request('GET','/containers/'+validId(id)+'/json',undefined,[200,404])).status===404;}
 async owned(worker){
  if(!/^[a-f0-9]{32}$/.test(worker))throw new Error('Invalid worker identity');
  const filters=encodeURIComponent(JSON.stringify({label:['org.interview.supervisor='+worker]}));
  return(await this.request('GET','/containers/json?all=true&filters='+filters)).body;
 }
 start(id,payload,onOutput,{deadlineAt=Infinity}={}){
  validId(id);
  let connection=null,req=null,finished=false,startedResolve,startedReject,cancelAttach;
  const started=new Promise((r,j)=>{startedResolve=r;startedReject=j;});started.catch(()=>{});
  const done=new Promise((resolve,reject)=>{
   const fail=()=>{if(!finished){finished=true;connection?.destroy();const error=new Error('Container attach failed');error.code='DOCKER_ATTACH';startedReject(error);reject(error);}};
   cancelAttach=fail;
   req=http.request({socketPath,path:api+'/containers/'+id+'/attach?stream=1&stdin=1&stdout=1&stderr=1',method:'POST',headers:{Connection:'Upgrade',Upgrade:'tcp'}});
   req.setTimeout(5000,()=>{req.destroy();fail();});req.on('error',fail);
   req.on('response',res=>{res.destroy();fail();});
   req.on('upgrade',(res,socket,head)=>{
    connection=socket;socket.on('error',fail);
    if(res.statusCode!==101)return fail();
    let header=Buffer.alloc(0),remaining=0;
    const consume=chunk=>{
     let offset=0;
     while(offset<chunk.length){
      if(remaining===0){
       const count=Math.min(8-header.length,chunk.length-offset);header=Buffer.concat([header,chunk.subarray(offset,offset+count)]);offset+=count;
       if(header.length<8)return;
       if(![1,2].includes(header[0])||header[1]||header[2]||header[3])return fail();
       remaining=header.readUInt32BE(4);header=Buffer.alloc(0);if(remaining>1048576)return fail();
       if(remaining===0)continue;
      }
      const count=Math.min(remaining,chunk.length-offset);onOutput(chunk.subarray(offset,offset+count));offset+=count;remaining-=count;
     }
    };
    socket.on('data',consume);
    socket.on('end',()=>{if(remaining||header.length)return fail();if(!finished){finished=true;resolve();}});
    socket.on('close',()=>{if(!finished)fail();});
    if(head.length)consume(head);
    if(finished)return;
    this.request('POST','/containers/'+id+'/start').then(()=>{
     if(performance.now()>=deadlineAt)return fail();
     startedResolve();
     if(!finished)socket.end(JSON.stringify(payload));
    }).catch(fail);
   });
   req.end();
  });
  return{done,started,close:()=>{cancelAttach();connection?.destroy();req?.destroy();}};
 }
}
module.exports={Docker};
