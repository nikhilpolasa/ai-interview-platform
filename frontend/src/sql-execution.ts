import { sameRows, validateSelect } from './sql-policy';
export type SqlObservation={status:'SUCCESS'|'SQL_ERROR'|'TIMEOUT'|'OUTPUT_LIMIT'|'UNAVAILABLE';durationMs:number;matched:number;total:number;engine:string;error?:string;columns?:string[];rows?:unknown[][]};
// Trusted worker source only. Candidate text is sent as data, never interpolated into JavaScript.
const task=`
const validateSelect=${validateSelect.toString()};const sameRows=${sameRows.toString()};let SQL;
onmessage=async e=>{
 if(e.data.wasm){try{SQL=await initSqlJs({wasmBinary:new Uint8Array(e.data.wasm)});postMessage({ready:true});}catch{throw Error('Initialization failed');}return;}
 const result={status:'SUCCESS',matched:0,total:3,engine:'sql.js-1.15.2',columns:[],rows:[]};let db,statement;
 try{
  validateSelect(e.data.query);
  for(const fixture of e.data.problem.fixtures){
   db=new SQL.Database();db.run('PRAGMA hard_heap_limit=16777216; PRAGMA temp_store=MEMORY; PRAGMA max_page_count=1024;');
   if(Number(db.exec('PRAGMA hard_heap_limit')[0]?.values[0]?.[0])!==16777216)throw Error('Required memory limit unavailable');
   db.run(fixture.seed);db.run('PRAGMA query_only=ON;');
   statement=db.prepare(e.data.query);const columns=statement.getColumnNames(),rows=[];let size=0;
   if(columns.length>16)throw Error('OUTPUT_LIMIT');
   while(statement.step()){
    const row=statement.get();if(rows.length>=100||row.some(v=>typeof v==='object'&&v!==null||String(v).length>2000))throw Error('OUTPUT_LIMIT');
    size+=JSON.stringify(row).length;if(size>16000)throw Error('OUTPUT_LIMIT');rows.push(row);
   }
   if(fixture.id==='sample'){result.rows=rows;result.columns=columns;}
   if(columns.length===e.data.problem.columns.length&&sameRows(rows,fixture.rows))result.matched++;
   statement.free();statement=null;db.close();db=null;
  }
 }catch(error){result.status=error.message==='OUTPUT_LIMIT'?'OUTPUT_LIMIT':'SQL_ERROR';result.error=String(error.message).slice(0,240);result.matched=0;result.rows=[];result.columns=[];}
 finally{try{statement?.free();db?.close();}catch{}}
 postMessage(result);
};`;
export function executeSql(problem:unknown,query:string,signal?:AbortSignal):Promise<SqlObservation>{
 return new Promise(resolve=>{
  const frame=document.createElement('iframe');frame.hidden=true;frame.title='Isolated SQLite worker';frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
  const channel=new MessageChannel(),started=performance.now();let settled=false;
  const finish=(result:SqlObservation)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);channel.port1.postMessage({cancel:true});channel.port1.close();frame.remove();resolve(result);};
  const unavailable=()=>({status:'UNAVAILABLE' as const,durationMs:performance.now()-started,matched:0,total:3,engine:'sql.js-1.15.2',error:'SQL execution unavailable or cancelled.'});
  const cancel=()=>finish(unavailable());const timer=setTimeout(cancel,11000);signal?.addEventListener('abort',cancel,{once:true});
  channel.port1.onmessage=e=>finish(e.data);
  frame.onload=async()=>{try{const [{default:engine},{default:wasmUrl}]=await Promise.all([import('sql.js/dist/sql-wasm.js?raw'),import('sql.js/dist/sql-wasm.wasm?url')]);const response=await fetch(wasmUrl,{credentials:'omit',signal});if(!response.ok)throw Error();const wasm=await response.arrayBuffer();if(!settled)frame.contentWindow!.postMessage({source:engine+'\n'+task,wasm,problem,query},'*',[channel.port2,wasm]);}catch{cancel();}};
  if(signal?.aborted){cancel();return;}frame.src='/sql-runner.html';document.body.append(frame);
 });
}
