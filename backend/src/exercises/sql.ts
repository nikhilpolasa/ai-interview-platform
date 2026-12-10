import { WorkflowError } from '../interviews/contracts';
import { sourceHash } from './artifacts';
import { prisma } from '../lib/prisma';
export const sqlVersion='sqlite-practice-v1';
export const sqlEnabled=(plan:any)=>plan?.sqlWorkspace===sqlVersion;
export function sqlProblem(topic:string,difficulty:string){
 const schema='CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL); CREATE TABLE orders(id INTEGER PRIMARY KEY, customer_id INTEGER, amount INTEGER, FOREIGN KEY(customer_id) REFERENCES customers(id));';
 const sample='INSERT INTO customers VALUES(1,\'Ada\'),(2,\'Lin\'),(3,\'Ada\'); INSERT INTO orders VALUES(1,1,10),(2,1,20),(3,2,NULL);';
 const window=topic==='window functions',aggregate=['aggregation','query optimization','transactions'].includes(topic);
 const baseDescription=window?'Return customer_id, amount and rank of each order within its customer, ordered by amount descending using RANK. Ties share rank; NULL sorts last.':aggregate?'Return customer id and total non-NULL order amount as total for customers with total at least 20. Customers with no qualifying total are excluded.':'Return every customer id and the count of matching orders as order_count, including customers with no orders. Count order ids, not NULL amounts; customers with the same name stay separate.';
 const discussion=topic==='indexing'?' Explain which index could support this join or grouping, what plan/cardinality evidence you would inspect, and what write costs an index adds; no plan is executed.':topic==='normalization'?' Explain how duplicated names differ from entity identity and discuss one schema-normalization trade-off without assuming names are unique.':topic==='alternatives'?' Compare this join-based query with an equivalent correlated-subquery formulation and discuss readability and likely optimizer trade-offs.' :'';
 const description=baseDescription+discussion;
 const cases=window?[
  {id:'sample',rows:[[1,20,1],[1,10,2],[2,null,1]]}, {id:'empty',rows:[]}, {id:'edge',rows:[[1,5,1],[1,5,1],[1,null,3]]}
 ]:aggregate?[
  {id:'sample',rows:[[1,30]]},{id:'empty',rows:[]},{id:'edge',rows:[]}
 ]:[{id:'sample',rows:[[1,2],[2,1],[3,0]]},{id:'empty',rows:[]},{id:'edge',rows:[[1,3],[2,0]]}];
 const fixtures=cases.map(c=>({...c,seed:schema+(c.id==='sample'?sample:c.id==='empty'?'':"INSERT INTO customers VALUES(1,'Same'),(2,'Same'); INSERT INTO orders VALUES(1,1,5),(2,1,5),(3,1,NULL);" )}));
 const value={version:sqlVersion,id:window?'order-ranking':aggregate?'customer-totals':'customer-order-count',topic,difficulty,title:window?'Rank customer orders':aggregate?'Qualifying customer totals':'Customers including unmatched rows',description,schema,sample,fixtures,columns:window?['customer_id','amount','rank']:aggregate?['id','total']:['id','order_count'],starter:'SELECT * FROM customers;',comparison:'UNORDERED_MULTISET',limits:{queryCharacters:3000,rows:100,columns:16,cellCharacters:2000,outputCharacters:16000,wallMs:1500,sqliteHeapBytes:16777216},provenance:'BROWSER_REPORTED_UNTRUSTED'};
 return{...value,fingerprint:sourceHash(value)};
}
export function sqlQuery(value:any){if(typeof value!=='string'||!value.trim()||value.length>3000)throw new WorkflowError(400,'SQL query must contain 1–3000 characters');return value;}
export function sqlResult(value:any){
 if(!value||Object.keys(value).some(k=>!['status','durationMs','matched','total','engine'].includes(k))||!['SUCCESS','SQL_ERROR','TIMEOUT','OUTPUT_LIMIT','UNAVAILABLE'].includes(value.status)||!Number.isFinite(value.durationMs)||value.durationMs<0||value.durationMs>120000||!Number.isInteger(value.matched)||value.matched<0||!Number.isInteger(value.total)||value.total!==3||value.matched>value.total||value.status!=='SUCCESS'&&value.matched!==0||value.engine!=='sql.js-1.15.2')throw new WorkflowError(400,'Invalid browser SQL observation');
 return{...value,provenance:'BROWSER_REPORTED_UNTRUSTED',authoritative:false};
}
export async function sqlWorkspace(owner:string,id:string){
 return prisma.$transaction(async tx=>{
  const s=await tx.interview.findUnique({where:{id,userId:owner}});if(!s)throw new WorkflowError(404,'Interview not found');
  const q=await tx.question.findFirst({where:{id:s.currentQuestionId??'',interviewId:id}});if(!sqlEnabled(s.blueprint)||q?.sectionName!=='SQL')return{enabled:false};
  const root=q.rootPrimaryId??q.id,ready=await tx.interviewEvent.findFirst({where:{interviewId:id,type:'question.ready',payload:{path:['questionId'],equals:root}}});
  const p=(ready?.payload as any)?.sqlProblem;if(!p)throw new WorkflowError(409,'SQL problem snapshot unavailable');
  const saved=await tx.interviewEvent.findMany({where:{interviewId:id,type:'sql.saved',payload:{path:['rootQuestionId'],equals:root}},orderBy:{sequence:'desc'},take:1});
  const attempts=await tx.interviewEvent.findMany({where:{interviewId:id,type:'sql.attempt',payload:{path:['rootQuestionId'],equals:root}},orderBy:{sequence:'desc'},take:30});
  return{enabled:true,rootQuestionId:root,questionId:q.id,workflowVersion:s.workflowVersion,problem:p,latest:saved[0]?{eventId:saved[0].id,...saved[0].payload as object}:null,attempts:attempts.map(e=>({eventId:e.id,...e.payload as object}))};
 });
}
