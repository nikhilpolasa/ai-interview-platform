export type CodingLanguage='python'|'javascript'|'typescript'|'java'|'c'|'cpp';
export type CaseObservation={id:string;status:'PASS'|'FAIL'|'ERROR'|'TIMEOUT';output?:unknown;stdout?:string;error?:string};
export type CodeObservation={status:'PASSED'|'FAILED'|'SYNTAX_ERROR'|'RUNTIME_ERROR'|'TIMEOUT'|'OUTPUT_LIMIT'|'UNAVAILABLE';durationMs:number;stdout:string;error?:string;engine:string;cases:CaseObservation[];provenance:'BROWSER_REPORTED_UNTRUSTED';authoritative:false};
type TestCase={id:string;input:Record<string,unknown>;expected:unknown};
const LIMIT=3500,OUT_LIMIT=4000,CASE_LIMIT=4,CASE_MS=1500;
const workerSource=`
const send=self.postMessage.bind(self);let logs='',limit=false;
const emit=(...values)=>{const line=values.map(String).join(' ');if(logs.length+line.length+1>4000){limit=true;throw Error('OUTPUT_LIMIT');}logs+=line+'\\n';};
for(const name of ['fetch','XMLHttpRequest','WebSocket','EventSource','Worker','SharedWorker','BroadcastChannel','MessageChannel','importScripts'])try{Object.defineProperty(self,name,{value:()=>{throw Error('Network and nested workers are unavailable.');},configurable:false});}catch{}
try{Object.defineProperty(self,'postMessage',{value:()=>{throw Error('Worker messaging is unavailable.');},configurable:false});}catch{}
self.console={log:emit,info:emit,warn:emit,error:emit};
onmessage=event=>{try{const {code,input}=event.data;const invoke=new Function('input',code+'\\n; if(typeof solve !== "function") throw new Error("Define solve(...args)"); return solve(...input);');const raw=invoke(input);const json=JSON.stringify(raw);if(json===undefined||json.length>4000)throw Error('OUTPUT_LIMIT');const output=JSON.parse(json);send({ok:true,output,stdout:logs});}catch(error){send({ok:false,error:String(error&&error.message||error).slice(0,400),syntax:error instanceof SyntaxError,limit:limit||error.message==='OUTPUT_LIMIT',stdout:logs});}};
`;
const stable=(v:any):string=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v);
function unavailable(engine:string,error:string):CodeObservation{return{status:'UNAVAILABLE',durationMs:0,stdout:'',error:error.slice(0,400),engine,cases:[],provenance:'BROWSER_REPORTED_UNTRUSTED',authoritative:false};}
function compare(problemId:string,input:Record<string,unknown>,actual:any,expected:any):boolean{if(problemId==='pair-sum'&&expected!==null){if(!Array.isArray(actual)||actual.length!==2||!Array.isArray(input.values))return false;const [i,j]=actual,values=input.values;return Number.isSafeInteger(i)&&Number.isSafeInteger(j)&&i!==j&&i>=0&&j>=0&&i<values.length&&j<values.length&&values[i]+values[j]===input.target;}return stable(actual)===stable(expected);}
async function compile(source:string,language:CodingLanguage){if(language==='javascript')return{source,engine:'browser-js-worker-v1'};if(language==='typescript'){try{const ts=await import('typescript');const result=ts.transpileModule(source,{fileName:'solution.ts',reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}});const issue=result.diagnostics?.find(d=>d.category===ts.DiagnosticCategory.Error);if(issue)throw Error(ts.flattenDiagnosticMessageText(issue.messageText,' '));return{source:result.outputText,engine:'typescript-6-browser-transpile+js-worker-v1'};}catch(e){throw Object.assign(Error(e instanceof Error?e.message:'TypeScript transpilation failed.'),{syntax:true});}}throw Error('Execution is unavailable for this language.');}
function runCase(test:TestCase,source:string,parameters:string[],signal?:AbortSignal):Promise<{result:any;durationMs:number}>{
 return new Promise(resolve=>{const frame=document.createElement('iframe');frame.hidden=true;frame.title='Isolated coding execution';frame.sandbox='allow-scripts';frame.referrerPolicy='no-referrer';const channel=new MessageChannel();let settled=false,timer:number;const began=performance.now();const done=(result:any)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);channel.port1.close();frame.remove();resolve({result,durationMs:performance.now()-began});};const cancel=()=>done({ok:false,error:'Execution cancelled.',cancelled:true,stdout:''});timer=window.setTimeout(()=>done({ok:false,error:'Execution exceeded 1,500 ms; isolated worker terminated.',timeout:true,stdout:''}),CASE_MS);
 channel.port1.onmessage=e=>done(performance.now()-began>CASE_MS?{ok:false,timeout:true,error:'Late worker result rejected.',stdout:''}:e.data);frame.onload=()=>{if(!settled)frame.contentWindow!.postMessage({source:workerSource,code:source,test:{...test,input:parameters.map(name=>test.input[name])}},'*',[channel.port2]);};signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted){cancel();return;}frame.src='/code-runner.html';document.body.append(frame);
 });
}
export async function executeCode(problem:{id:string;publicTests:TestCase[]},source:string,language:CodingLanguage,signal?:AbortSignal):Promise<CodeObservation>{
 const supported=language==='javascript'||language==='typescript',label=language==='javascript'?'browser-js-worker-v1':language==='typescript'?'typescript-6-browser-transpile+js-worker-v1':'unavailable';
 if(!supported)return unavailable(label,`${language} execution is unavailable in this deployment. You can still save and submit the source for interviewer review.`);
 if(typeof source!=='string'||!source.trim()||source.length>LIMIT)return unavailable(label,'Source must contain 1 to 3,500 characters.');
 if(!Array.isArray(problem.publicTests)||problem.publicTests.length<1||problem.publicTests.length>CASE_LIMIT)return unavailable(label,'Public validation fixtures are unavailable.');
 const parameters=problem.id==='pair-sum'?['values','target']:problem.id==='longest-unique-window'?['text']:null;
 if(!parameters||problem.publicTests.some(t=>parameters.some(name=>!Object.hasOwn(t.input,name))))return unavailable(label,'Problem signature or fixture input is unavailable.');
 let compiled:{source:string;engine:string};try{compiled=await compile(source,language);}catch(e){return{...unavailable(label,e instanceof Error?e.message:'Compilation failed.'),status:'SYNTAX_ERROR'};}
 const started=performance.now(),cases:CaseObservation[]=[],outputs:string[]=[];let status:CodeObservation['status']='PASSED';
 for(const test of problem.publicTests){if(signal?.aborted)return unavailable(compiled.engine,'Execution cancelled.');const run=await runCase(test,compiled.source,parameters,signal);const value=run.result;outputs.push(String(value.stdout??'').slice(0,OUT_LIMIT));
  if(value.timeout){cases.push({id:test.id,status:'TIMEOUT',stdout:String(value.stdout??'').slice(0,OUT_LIMIT),error:String(value.error)});status='TIMEOUT';break;}
  if(value.cancelled)return unavailable(compiled.engine,'Execution cancelled.');
  if(value.limit){cases.push({id:test.id,status:'ERROR',stdout:String(value.stdout??'').slice(0,OUT_LIMIT),error:'Output exceeded 4,000 characters.'});status='OUTPUT_LIMIT';break;}
  if(!value.ok){cases.push({id:test.id,status:'ERROR',stdout:String(value.stdout??'').slice(0,OUT_LIMIT),error:String(value.error??'Runtime error').slice(0,400)});status=value.syntax?'SYNTAX_ERROR':'RUNTIME_ERROR';break;}
  const pass=compare(problem.id,test.input,value.output,test.expected);cases.push({id:test.id,status:pass?'PASS':'FAIL',output:value.output,stdout:String(value.stdout??'').slice(0,OUT_LIMIT)});if(!pass)status='FAILED';
 }
 return{status,durationMs:Math.min(10000,Math.max(0,performance.now()-started)),stdout:outputs.join('').slice(0,OUT_LIMIT),engine:compiled.engine,cases,provenance:'BROWSER_REPORTED_UNTRUSTED',authoritative:false};
}
