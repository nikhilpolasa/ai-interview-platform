'use strict';
const{test}=require('node:test'),assert=require('node:assert/strict');
test('development capture honors real HTTP receipts, authorization, idempotency, retention and explicit non-delivery',async t=>{
 const prior={...process.env};process.env.NODE_ENV='development';require('ts-node/register/transpile-only');const{createCaptureServer}=require('../scripts/local-mail-capture.cjs');const{configuredDelivery}=require('../src/mail/delivery');const token='a'.repeat(64);let now=1000000;
 const server=createCaptureServer({token,now:()=>now,ttlMs:1000});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));for(const k of Object.keys(process.env))if(!(k in prior))delete process.env[k];Object.assign(process.env,prior);});
 Object.assign(process.env,{EMAIL_DELIVERY:'http',EMAIL_HTTP_URL:base+'/messages',EMAIL_HTTP_TOKEN:token,EMAIL_FROM:'capture@localhost.invalid',PUBLIC_APP_ORIGIN:'http://localhost:3000'});
 const message={to:'local-acceptance@example.invalid',subject:'Capture contract check',text:'A synthetic development capture; no external delivery.',idempotencyKey:'acceptance-1'};
 await configuredDelivery().send(message);const headers={Authorization:'Bearer '+token};let inbox=await(await fetch(base+'/messages',{headers})).json();assert.equal(inbox.delivery,'LOCAL_CAPTURE_ONLY');assert.equal(inbox.messages.length,1);assert.match(inbox.messages[0].id,/^capture-/);assert.equal(inbox.messages[0].text,message.text);
 await configuredDelivery().send(message);inbox=await(await fetch(base+'/messages',{headers})).json();assert.equal(inbox.messages.length,1);
 assert.equal((await fetch(base+'/messages')).status,401);assert.equal((await fetch(base+'/messages',{headers:{...headers,Origin:'https://foreign.invalid'}})).status,403);
 await assert.rejects(()=>configuredDelivery().send({...message,text:'Changed body with reused key'}),/EMAIL_DELIVERY_FAILED/);
 const home=await fetch(base+'/');assert.match(await home.text(),/No external email is delivered/);assert.match(home.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 now+=1001;inbox=await(await fetch(base+'/messages',{headers})).json();assert.equal(inbox.messages.length,0);
 process.env.NODE_ENV='production';assert.throws(()=>createCaptureServer({token}),/requires NODE_ENV=development/);
});
