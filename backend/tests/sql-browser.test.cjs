const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
test('real Chromium SQLite WASM isolation, results, limits and fresh databases',{timeout:90000},async t=>{
 require('ts-node/register/transpile-only');const {sqlProblem}=require('../src/exercises/sql');
 const {createServer}=await import('../../frontend/node_modules/vite/dist/node/index.js');const {chromium}=require('../../frontend/node_modules/@playwright/test');
 const vite=await createServer({root:path.resolve(__dirname,'../../frontend'),server:{host:'127.0.0.1',port:0},logLevel:'error'});await vite.listen();const base='http://127.0.0.1:'+vite.httpServer.address().port;let browser;
 t.after(async()=>{await browser?.close();await vite.close();});browser=await chromium.launch({headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/sql-runner.html');await page.goto(base+'/');const workerBaseline=page.workers().length;
 await page.route('**/api/**',route=>route.fulfill({status:401,contentType:'application/json',body:'{"message":"Not signed in"}'}));
 const run=(query,topic='joins')=>page.evaluate(async({query,problem})=>{const {executeSql}=await import('/src/sql-execution.ts');return executeSql(problem,query);},{query,problem:sqlProblem(topic,'medium')});
 let r=await run('SELECT c.id, COUNT(o.id) AS order_count FROM customers c LEFT JOIN orders o ON o.customer_id=c.id GROUP BY c.id');assert.equal(r.status,'SUCCESS',JSON.stringify(r));assert.equal(r.matched,3);assert.deepEqual(r.rows,[[1,2],[2,1],[3,0]]);assert.ok(r.durationMs>=0&&r.durationMs<1500);
 await t.test('joins, HAVING, subqueries, CTEs and window functions execute genuinely',async()=>{
  for(const q of ['WITH counts AS (SELECT c.id, COUNT(o.id) AS order_count FROM customers c LEFT JOIN orders o ON o.customer_id=c.id GROUP BY c.id) SELECT * FROM counts','SELECT c.id,(SELECT COUNT(*) FROM orders o WHERE o.customer_id=c.id) AS order_count FROM customers c'])assert.equal((await run(q)).matched,3);
  assert.equal((await run('SELECT customer_id AS id,SUM(amount) AS total FROM orders GROUP BY customer_id HAVING SUM(amount)>=20','aggregation')).matched,3);
  assert.equal((await run('SELECT customer_id,amount,RANK() OVER (PARTITION BY customer_id ORDER BY amount DESC) AS rank FROM orders','window functions')).matched,3);
 });
 await t.test('incorrect, empty and malformed queries return distinct useful observations',async()=>{
  assert.equal((await run('SELECT id,0 AS order_count FROM customers')).matched,1);
  const empty=await run('SELECT id FROM customers WHERE 0');assert.equal(empty.status,'SUCCESS');assert.deepEqual(empty.rows,[]);assert.equal(empty.matched,0);
  const bad=await run('SELECT missing FROM customers');assert.equal(bad.status,'SQL_ERROR');assert.match(bad.error,/missing/);
 });
 await t.test('mutation, output amplification and expensive recursion fail without corrupting later runs',async()=>{
  for(const q of ['DELETE FROM orders','SELECT 1; DROP TABLE orders',"ATTACH DATABASE '/etc/passwd' AS host",'SELECT load_extension(1)','SELECT randomblob(999999999)'])assert.equal((await run(q)).status,'SQL_ERROR');
  assert.equal((await run('WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<101) SELECT x FROM n')).status,'OUTPUT_LIMIT');
  const memory=await run("SELECT printf('%100000000s','x')");assert.equal(memory.status,'SQL_ERROR');assert.match(memory.error,/memory/i);
  const timeout=await run('WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n) SELECT SUM(x) FROM n');assert.equal(timeout.status,'TIMEOUT');assert.ok(timeout.durationMs>=1500&&timeout.durationMs<5000);console.log(JSON.stringify({measurement:'REAL_CHROMIUM_SQLITE_WASM_SYNTHETIC_QUERY',timeoutMs:timeout.durationMs}));
  assert.equal((await run('SELECT COUNT(*) FROM customers')).rows[0][0],3);assert.equal(await page.locator('iframe[title="Isolated SQL execution"]').count(),0);for(let i=0;i<100&&page.workers().length>workerBaseline;i++)await new Promise(r=>setTimeout(r,20));assert.equal(page.workers().length,workerBaseline);
 });
 await t.test('opaque sandbox denies parent state and network; cancellation terminates without later results',async()=>{
  await page.evaluate(()=>{const f=document.createElement('iframe');f.id='isolation-probe';f.sandbox='allow-scripts';f.src='/sql-runner.html';document.body.append(f);});
  const child=await (await page.locator('#isolation-probe').elementHandle()).contentFrame();await child.waitForLoadState();
  const controls=await child.evaluate(async()=>{let parentDenied=false,networkDenied=false;try{void parent.document.cookie;}catch{parentDenied=true;}try{await fetch('/api/auth/me',{credentials:'include'});}catch{networkDenied=true;}return{parentDenied,networkDenied,origin:self.origin};});assert.deepEqual(controls,{parentDenied:true,networkDenied:true,origin:'null'});await page.locator('#isolation-probe').evaluate(f=>f.remove());
  const cancelled=await page.evaluate(async problem=>{const {executeSql}=await import('/src/sql-execution.ts'),controller=new AbortController();setTimeout(()=>controller.abort(),150);return executeSql(problem,'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n) SELECT SUM(x) FROM n',controller.signal);},sqlProblem('joins','medium'));assert.equal(cancelled.status,'UNAVAILABLE');assert.equal(await page.locator('iframe[title="Isolated SQL execution"]').count(),0);for(let i=0;i<100&&page.workers().length>workerBaseline;i++)await new Promise(r=>setTimeout(r,20));assert.equal(page.workers().length,workerBaseline);
 });
 assert.deepEqual(errors,[]);
});
