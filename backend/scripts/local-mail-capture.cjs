'use strict';
// Development operator tool. Implements the existing HTTP mail contract with
// real in-memory capture receipts; never sends externally or changes auth rules.
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const{spawnSync}=require('node:child_process');
function operatorUI(){
 const form=document.querySelector('form'),input=document.querySelector('input'),list=document.querySelector('#messages'),status=document.querySelector('#status');
 form.addEventListener('submit',async e=>{e.preventDefault();list.replaceChildren();try{const r=await fetch('/messages',{headers:{Authorization:'Bearer '+input.value.trim()}});if(!r.ok)throw Error();const result=await r.json();status.textContent=result.messages.length+' captured messages; none externally delivered.';for(const m of result.messages){const item=document.createElement('article'),h=document.createElement('h2'),text=document.createElement('pre');h.textContent=m.subject+' — '+m.to;text.textContent=m.text;item.append(h,text);const found=m.text.match(/https?:\/\/[^\s]+/);if(found){const u=new URL(found[0]);if(u.origin===result.publicAppOrigin&&['/verify-email','/reset-password'].includes(u.pathname)&&/^#token=[A-Za-z0-9_-]+$/.test(u.hash)){const a=document.createElement('a');a.href=u.href;a.textContent='Open local account confirmation';a.rel='noreferrer';item.append(a);}}list.append(item);}}catch{status.textContent='Capture inbox unavailable or access token invalid.';}});
}
function createCaptureServer({token,publicAppOrigin='http://localhost:3000',ttlMs=30*60000,now=Date.now}){
 if(process.env.NODE_ENV!=='development')throw Error('Local mail capture requires NODE_ENV=development');
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw Error('A private randomly generated local capture token is required');
 const app=new URL(publicAppOrigin);if(!['localhost','127.0.0.1'].includes(app.hostname)||app.protocol!=='http:'||app.origin!==publicAppOrigin)throw Error('Local capture accepts only an exact loopback application origin');
 const messages=new Map();const prune=()=>{for(const[k,m]of messages)if(now()-m.time>=ttlMs)messages.delete(k);};
 const server=http.createServer(async(req,res)=>{
  const send=(code,body)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));};
  if(req.url==='/'&&req.method==='GET'){
   const nonce=crypto.randomBytes(16).toString('base64');res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`});
   res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local development email capture</title><main><h1>Local development email capture</h1><p>Messages are captured in memory for 30 minutes. No external email is delivered. Keep this inbox and its token private.</p><form><label>Private capture access token <input type="password" required autocomplete="off"></label><button>Load captured messages</button></form><p id="status" role="status"></p><section id="messages" aria-label="Captured messages"></section></main><script nonce="${nonce}">(${operatorUI.toString()})();</script></html>`);return;
  }
  if(req.url!=='/messages'||!['GET','POST'].includes(req.method)){send(404,{error:'Not found'});return;}
  if(req.headers.origin&&req.headers.origin!==`http://127.0.0.1:${server.address().port}`){send(403,{error:'Origin rejected'});return;}
  const supplied=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+token);
  if(supplied.length!==expected.length||!crypto.timingSafeEqual(supplied,expected)){send(401,{error:'Unauthorized'});return;}
  prune();if(req.method==='GET'){send(200,{delivery:'LOCAL_CAPTURE_ONLY',publicAppOrigin,messages:[...messages.values()].map(({message,id,time})=>({id,...message,capturedAt:new Date(time).toISOString()}))});return;}
  let length=0,chunks=[];try{
   if(req.headers['content-type']!=='application/json'||req.headers['content-encoding']){send(415,{error:'JSON required'});req.resume();return;}
   for await(const chunk of req){length+=chunk.length;if(length>32768){send(413,{error:'Message too large'});req.resume();return;}chunks.push(chunk);}
   const body=JSON.parse(Buffer.concat(chunks).toString('utf8')),key=req.headers['idempotency-key'];
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['from','to','subject','text'].includes(k))||['from','to','subject','text'].some(k=>typeof body[k]!=='string'||!body[k].trim()||body[k].length>(k==='text'?12000:500))||typeof key!=='string'||!/^[A-Za-z0-9:_-]{1,200}$/.test(key)){send(400,{error:'Invalid message'});return;}
   const digest=crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex'),previous=messages.get(key);
   if(previous){send(previous.digest===digest?200:409,previous.digest===digest?{id:previous.id,delivery:'LOCAL_CAPTURE_ONLY'}:{error:'Idempotency conflict'});return;}
   if(messages.size>=25){send(429,{error:'Capture inbox full; wait for retention expiry'});return;}
   const id='capture-'+crypto.randomUUID();messages.set(key,{id,digest,time:now(),message:body});send(202,{id,delivery:'LOCAL_CAPTURE_ONLY'});
  }catch{if(!res.writableEnded)send(400,{error:'Invalid JSON'});}
 });server.requestTimeout=5000;server.headersTimeout=5000;server.maxHeadersCount=30;return server;
}
function start(){
 if(process.argv.slice(2).join(' ')!=='--start')throw Error('Usage: NODE_ENV=development node scripts/local-mail-capture.cjs --start');
 if(process.env.NODE_ENV!=='development')throw Error('Local mail capture requires NODE_ENV=development');
 const dir=path.resolve(__dirname,'../../.local/mail-capture');fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(process.platform==='win32'){const r=spawnSync('whoami',['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true}),sid=r.stdout?.match(/S-1-[0-9-]+/);if(!sid||spawnSync('icacls',[dir,'/inheritance:r','/grant:r','*'+sid[0]+':(OI)(CI)F'],{stdio:'ignore',windowsHide:true}).status!==0)throw Error('Cannot restrict capture credentials to the operator');}else fs.chmodSync(dir,0o700);
 const file=path.join(dir,'config.json');let config;if(fs.existsSync(file))config=JSON.parse(fs.readFileSync(file,'utf8'));else{config={EMAIL_DELIVERY:'http',EMAIL_HTTP_URL:'http://127.0.0.1:8025/messages',EMAIL_HTTP_TOKEN:crypto.randomBytes(32).toString('hex'),EMAIL_FROM:'local-capture@localhost.invalid',PUBLIC_APP_ORIGIN:'http://localhost:3000'};fs.writeFileSync(file,JSON.stringify(config,null,2),{flag:'wx',mode:0o600});}
 const server=createCaptureServer({token:config.EMAIL_HTTP_TOKEN,publicAppOrigin:config.PUBLIC_APP_ORIGIN});server.on('error',()=>{console.error('Local capture could not start; check port 8025.');process.exitCode=1;});server.listen(8025,'127.0.0.1',()=>{console.log('Local development inbox: http://127.0.0.1:8025 (no external delivery)');console.log('Private worker configuration: '+file);});
 const stop=()=>{server.closeAllConnections();server.close();};process.once('SIGINT',stop);process.once('SIGTERM',stop);
}
module.exports={createCaptureServer};if(require.main===module)try{start();}catch{console.error('Local capture refused startup; requires development mode and private valid configuration.');process.exitCode=1;}
