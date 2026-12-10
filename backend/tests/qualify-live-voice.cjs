// Manual real-device driver. No provider keys, account credentials, audio or transcript capture.
const fs=require('node:fs'),path=require('node:path');
const allowed=new Set(['localInterruptionMs','estimatedInterruptToOutputStopMs','serverFirstAudioMs','playbackTurnMs','ttsRequestToScheduledOutputMs','ttsRequestToPlaybackClockMs','estimatedOutputDeviceLatencyMs','estimatedSpeechEndToFinalMs','manualFinishToFinalMs','voiceCommandToAckMs','voiceSubmissionToOrchestrationReadyMs']);
function options(args){
 const live=args.includes('--live'),check=args.includes('--check');if(live===check)throw new Error('Choose --check or explicit --live');
 const at=args.indexOf('--origin');const raw=at<0?'http://localhost:5000':args[at+1];const url=new URL(raw);
 if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!(url.protocol==='https:'||url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)))throw new Error('Use an exact HTTPS origin or loopback HTTP origin, without credentials/path/query');
 for(let i=0;i<args.length;i++){if(args[i]==='--origin'){if(++i>=args.length)throw new Error('Origin value required');}else if(!['--live','--check'].includes(args[i]))throw new Error('Unknown qualification argument');}
 return{live,origin:url.origin};
}
async function main(){
 const opt=options(process.argv.slice(2));
 if(!opt.live){
  require('ts-node').register({project:path.resolve(__dirname,'../tsconfig.json'),transpileOnly:true});
  const {configuredProvider}=require('../src/voice/provider');
  let readiness='DISABLED';
  try{if(configuredProvider())readiness='POLICY_CONFIGURED';}catch{readiness='INVALID_CONFIGURATION';process.exitCode=1;}
  console.log(JSON.stringify({mode:'CHECK_ONLY',readiness,browserOpened:false,providerCalled:false}));return;
 }
 const{chromium}=require('../../frontend/node_modules/@playwright/test');const browser=await chromium.launch({headless:false});
 const context=await browser.newContext({acceptDownloads:false});const samples=[],providers=new Set();let connections=0,closed=false;
 await context.exposeBinding('qualificationMetric',(_source,d)=>{if(samples.length<1000&&d&&allowed.has(d.name)&&Number.isFinite(d.ms)&&d.ms>=0&&d.ms<=3600000)samples.push({name:d.name,ms:d.ms});});
 await context.addInitScript(()=>window.addEventListener('aperture:voice-metric',e=>{const d=e.detail;void window.qualificationMetric({name:d?.name,ms:d?.ms});}));
 const page=await context.newPage();page.on('websocket',()=>connections++);
 page.on('response',async response=>{if(response.request().method()==='POST'&&new URL(response.url()).pathname.endsWith('/voice-sessions')&&response.ok())try{const data=await response.json();if(typeof data.provider==='string'&&/^[a-z0-9-]{1,80}$/.test(data.provider))providers.add(data.provider);}catch{/* Never print upstream response bodies. */}});
 const output=path.resolve(__dirname,'../../frontend/test-results');fs.mkdirSync(output,{recursive:true});
 const finish=async()=>{if(closed)return;closed=true;
  const report={version:1,mode:'MANUAL_REAL_BROWSER_ATTEMPT',providerVerification:'PENDING_OPERATOR_AND_PROVIDER_USAGE_REVIEW',reportedProviders:[...providers],webSocketConnections:connections,samples,physicalDeviceVerified:false,audibleResponseLatency:null,interruptionToAudibleStop:null,wordErrorRate:null,providerUsage:null,providerCost:null,remainingChecklist:'docs/VOICE_QUALIFICATION.md'};
  fs.writeFileSync(path.join(output,'manual-voice-qualification.json'),JSON.stringify(report,null,2)+'\n');await browser.close();console.log('Saved content-free attempt evidence; live/acoustic/billing claims still require operator review.');};
 process.once('SIGINT',()=>void finish());page.once('close',()=>void finish());
 console.log('Manual browser opened. Sign in using synthetic data; grant consent/permissions yourself. No fake devices, storage state, HAR, video or tracing are enabled. Close the tab or press Ctrl+C to finish.');
 try{await page.goto(opt.origin);await new Promise(resolve=>browser.once('disconnected',resolve));}catch(error){await finish();throw error;}
}
if(require.main===module)main().catch(()=>{console.error('Qualification could not complete. No live result is claimed; inspect the manual procedure.');process.exitCode=1;});
module.exports={options};
