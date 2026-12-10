'use strict';
// Back up/read the configured loopback DB. Migrate ONLY a verified disposable
// restore. Live apply requires the separately operator-authorized flag and a
// checksum-verified, previously restored backup report, followed by fresh checks.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net');
const{spawnSync}=require('node:child_process');
const{assertDatabase,assertCleanup}=require('../tests/db-safety.cjs');
const backend=path.resolve(__dirname,'..'),workspace=path.dirname(backend);
const names=['20260513111822_init','20261019061331_interview_session_tracking','20261027000100_password_sessions','20261027000200_email_recovery','20261027000300_durable_interviews','20261027000400_rephrase_jobs','20261101000100_grounded_preparation','20261106000100_general_practice'];
const bin=process.env.PG_BIN||(process.platform==='win32'?'C:\\Program Files\\PostgreSQL\\16\\bin':'');
const exe=n=>bin?path.join(bin,n+(process.platform==='win32'?'.exe':'')):n;
function command(file,args,env,options={}){const r=spawnSync(file,args,{env,cwd:backend,encoding:'utf8',timeout:180000,windowsHide:true,maxBuffer:16*1024*1024,...options});if(r.error||r.status!==0)throw Error(path.basename(file)+' failed (diagnostic redacted; exit '+r.status+')');return r.stdout;}
function protect(dir){fs.mkdirSync(dir,{recursive:true,mode:0o700});if(process.platform==='win32'){const id=command('whoami',['/user','/fo','csv','/nh'],process.env).match(/S-1-[0-9-]+/);if(!id)throw Error('Cannot identify backup owner');command('icacls',[dir,'/inheritance:r','/grant:r','*'+id[0]+':(OI)(CI)F'],process.env);}else fs.chmodSync(dir,0o700);}
function pgEnv(url){const u=new URL(url);if(!['postgresql:','postgres:'].includes(u.protocol)||!['localhost','127.0.0.1'].includes(u.hostname)||u.searchParams.get('schema')&&u.searchParams.get('schema')!=='public')throw Error('Only the configured loopback public-schema DB is supported');const e={...process.env};for(const k of Object.keys(e))if(k.toUpperCase().startsWith('PG'))delete e[k];Object.assign(e,{PGHOST:u.hostname,PGPORT:u.port||'5432',PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:decodeURIComponent(u.pathname.slice(1)),PGCONNECT_TIMEOUT:'5'});return e;}
const sql=(env,text)=>command(exe('psql'),['-X','-v','ON_ERROR_STOP=1','-At','-c',text],env).trim();
function snapshot(env){return Object.fromEntries(['User','Interview','Question'].map(table=>{const columns=JSON.parse(sql(env,`SELECT json_agg(column_name ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='${table}'`));return[table,{columns,value:sql(env,`SELECT json_build_array(count(*),md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id)::text,'[]'))) FROM (SELECT ${columns.map(c=>'"'+c.replaceAll('"','""')+'"').join(',')} FROM "${table}") t`)}];}));}
function legacySnapshot(env,before){return Object.fromEntries(Object.entries(before).map(([table,{columns}])=>[table,{columns,value:sql(env,`SELECT json_build_array(count(*),md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id)::text,'[]'))) FROM (SELECT ${columns.map(c=>'"'+c.replaceAll('"','""')+'"').join(',')} FROM "${table}") t`)}]));}
async function main(){
 const args=process.argv.slice(2),apply=args.length===2&&args[0]==='--apply-reviewed';
 if(!apply&&args.join(' ')!=='--prepare')throw Error('Usage: --prepare or --apply-reviewed <private-readiness-report> (explicit operator authorization required)');
 require('dotenv').config({path:path.join(backend,'.env'),quiet:true});
 const liveUrl=process.env.DATABASE_URL;if(!liveUrl)throw Error('DATABASE_URL missing');if(process.env.NODE_ENV==='production')throw Error('Refusing production environment');const live=pgEnv(liveUrl);
 if(/prod/i.test(live.PGDATABASE))throw Error('Refusing a database named as production');
 const applied=JSON.parse(sql(live,'SELECT json_agg(row_to_json(m) ORDER BY migration_name) FROM (SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations") m'));
 if(!Array.isArray(applied)||applied.length!==2||applied.some((m,i)=>m.migration_name!==names[i]||!m.finished_at||m.rolled_back_at||crypto.createHash('sha256').update(fs.readFileSync(path.join(backend,'prisma/migrations',m.migration_name,'migration.sql'))).digest('hex')!==m.checksum))throw Error('Migration history/checksums differ from the inspected two-migration baseline');
 const original=snapshot(live);const privateRoot=path.join(workspace,'.local');protect(privateRoot);
 let approved;
 if(apply){const reportPath=path.resolve(args[1]);if(!reportPath.startsWith(privateRoot+path.sep)||path.basename(reportPath)!=='readiness.json')throw Error('Approved report must be in the private workspace directory');approved=JSON.parse(fs.readFileSync(reportPath,'utf8'));if(['archiveReadable','restoreVerified','baselineDriftFree','migrationsRehearsed','legacyDataPreserved','cleanupVerified'].some(k=>approved[k]!==true)||approved.liveDatabaseModified!==false||path.resolve(approved.backup)!==path.join(path.dirname(reportPath),'before-upgrade.dump')||crypto.createHash('sha256').update(fs.readFileSync(approved.backup)).digest('hex')!==approved.backupSha256)throw Error('Approved backup is missing, changed, or not previously verified');}
 const out=fs.mkdtempSync(path.join(privateRoot,apply?'apply-':'upgrade-'));protect(out);const backup=apply?approved.backup:path.join(out,'before-upgrade.dump');
 const report={backup,backupSha256:null,archiveReadable:false,restoreVerified:false,baselineDriftFree:false,migrationsRehearsed:false,legacyDataPreserved:false,cleanupVerified:false,liveDatabaseModified:false,pending:names.slice(2)};
 const reportFile=path.join(out,'readiness.json');const record=()=>fs.writeFileSync(reportFile,JSON.stringify(report,null,2),{mode:0o600});record();
 if(!apply)command(exe('pg_dump'),['--format=custom','--no-password','--file',backup],{...live,PGOPTIONS:'-c default_transaction_read_only=on'});
 report.backupSha256=crypto.createHash('sha256').update(fs.readFileSync(backup)).digest('hex');command(exe('pg_restore'),['--list',backup],process.env);report.archiveReadable=true;record();
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'interview-pg-'));protect(root);const token=crypto.randomBytes(16).toString('hex');fs.writeFileSync(path.join(root,'owner'),token);const dataDir=path.join(root,'data');let started=false;
 const reservation=net.createServer();await new Promise((r,j)=>{reservation.once('error',j);reservation.listen(0,'127.0.0.1',r);});const port=reservation.address().port;
 const isolation={root,dataDir,port,token},cloneUrl=`postgresql://interview_test@127.0.0.1:${port}/interview_test?schema=public`;assertDatabase(cloneUrl,isolation);
 const clone=pgEnv(cloneUrl);Object.assign(clone,{NODE_ENV:'test',DATABASE_URL:cloneUrl});delete clone.GEMINI_API_KEY;delete clone.DEEPGRAM_API_KEY;
 try{
  command(exe('initdb'),['-D',dataDir,'-U','interview_test','--auth=trust','--no-locale','--encoding=UTF8'],clone,{cwd:root});
  fs.appendFileSync(path.join(dataDir,'postgresql.conf'),`\nlisten_addresses='127.0.0.1'\nport=${port}\ninterview_test.token='${token}'\nlog_min_messages=PANIC\nlog_min_error_statement=PANIC\n`);
  await new Promise(r=>reservation.close(r));started=true;command(exe('pg_ctl'),['-D',dataDir,'-l',path.join(root,'server.log'),'-w','start'],clone,{cwd:root,stdio:'ignore'});
  const admin={...clone,PGDATABASE:'postgres'};const identity=sql(admin,"SELECT current_setting('interview_test.token')||'|'||current_setting('data_directory')").split('|');if(identity[0]!==token||path.resolve(identity[1])!==path.resolve(dataDir))throw Error('Disposable server identity mismatch');
  command(exe('createdb'),['interview_test'],admin);command(exe('createdb'),['interview_baseline'],admin);
  const baseline={...clone,PGDATABASE:'interview_baseline',DATABASE_URL:cloneUrl.replace('/interview_test?','/interview_baseline?')};
  for(const n of names.slice(0,2))command(exe('psql'),['-X','-v','ON_ERROR_STOP=1','-f',path.join(backend,'prisma/migrations',n,'migration.sql')],baseline);
  const schemaRoot=path.join(out,'prisma');fs.mkdirSync(schemaRoot);fs.copyFileSync(path.join(backend,'prisma/schema.prisma'),path.join(schemaRoot,'schema.prisma'));fs.mkdirSync(path.join(schemaRoot,'migrations'));
  fs.copyFileSync(path.join(backend,'prisma/migrations/migration_lock.toml'),path.join(schemaRoot,'migrations/migration_lock.toml'));for(const n of names)fs.cpSync(path.join(backend,'prisma/migrations',n),path.join(schemaRoot,'migrations',n),{recursive:true});
  const config=path.join(out,'prisma.config.cjs');fs.writeFileSync(config,'module.exports={schema:'+JSON.stringify(path.join(schemaRoot,'schema.prisma'))+',migrations:{path:'+JSON.stringify(path.join(schemaRoot,'migrations'))+'},datasource:{url:process.env.DATABASE_URL}};');
  const cli=path.join(backend,'node_modules/prisma/build/index.js');const prisma=(args,env)=>command(process.execPath,[cli,...args,'--config',config],env,{cwd:out});
  const baselineSchema=path.join(out,'baseline.prisma');fs.writeFileSync(baselineSchema,prisma(['db','pull','--print'],baseline));
  prisma(['migrate','diff','--from-config-datasource','--to-schema',baselineSchema,'--exit-code'],{...live,DATABASE_URL:liveUrl});report.baselineDriftFree=true;record();
  command(exe('pg_restore'),['--exit-on-error','--single-transaction','--no-owner','--no-privileges','--dbname','interview_test',backup],clone);
  if(JSON.stringify(snapshot(clone))!==JSON.stringify(original))throw Error('Restored backup data did not match the source snapshot; possible concurrent writes');report.restoreVerified=true;record();
  prisma(['migrate','deploy'],clone);report.migrationsRehearsed=true;
  if(JSON.stringify(legacySnapshot(clone,original))!==JSON.stringify(original))throw Error('Rehearsal changed legacy user/interview/question fields');report.legacyDataPreserved=true;
  prisma(['migrate','diff','--from-config-datasource','--to-schema',path.join(schemaRoot,'schema.prisma'),'--exit-code'],clone);
  if(JSON.stringify(snapshot(live))!==JSON.stringify(original))throw Error('Source data changed concurrently; repeat the check during a quiet maintenance window');record();
  if(apply){
   report.applyStartedAt=new Date().toISOString();report.liveDatabaseModified=true;record();
   prisma(['migrate','deploy'],{...live,DATABASE_URL:liveUrl});
   const history=JSON.parse(sql(live,'SELECT json_agg(row_to_json(m) ORDER BY migration_name) FROM (SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations") m'));
   if(history.length!==names.length||history.some((m,i)=>m.migration_name!==names[i]||!m.finished_at||m.rolled_back_at||crypto.createHash('sha256').update(fs.readFileSync(path.join(backend,'prisma/migrations',m.migration_name,'migration.sql'))).digest('hex')!==m.checksum))throw Error('Post-upgrade migration history mismatch');
   if(JSON.stringify(legacySnapshot(live,original))!==JSON.stringify(original))throw Error('Post-upgrade legacy data mismatch');
   prisma(['migrate','status'],{...live,DATABASE_URL:liveUrl});prisma(['migrate','diff','--from-config-datasource','--to-schema',path.join(schemaRoot,'schema.prisma'),'--exit-code'],{...live,DATABASE_URL:liveUrl});
   report.liveLegacyDataPreserved=true;report.liveSchemaVerified=true;report.applied=names.slice(2);record();
  }
 }finally{
  if(reservation.listening)await new Promise(r=>reservation.close(r));
  let stopped=!started;if(started){const status=spawnSync(exe('pg_ctl'),['-D',dataDir,'status'],{env:clone,stdio:'ignore',timeout:10000,windowsHide:true});if(status.status===0){command(exe('pg_ctl'),['-D',dataDir,'-m','fast','-w','stop'],clone,{stdio:'ignore'});stopped=true;}else stopped=status.status===3&&!fs.existsSync(path.join(dataDir,'postmaster.pid'));}
  if(stopped){assertCleanup(root,os.tmpdir(),token,fs.readFileSync(path.join(root,'owner'),'utf8'));fs.rmSync(path.resolve(root),{recursive:true,maxRetries:5,retryDelay:250});report.cleanupVerified=true;}record();
  if(!stopped)throw Error('Disposable cleanup uncertain; preserve owned temporary directory for operator reconciliation');
 }
 console.log('Private backup and rehearsal report: '+reportFile);console.log(apply?'Six approved local migrations applied; migration checksums/schema verified; original data preserved; disposable clone removed.':'Backup restored; baseline drift absent; six migrations rehearsed; legacy fields preserved; disposable cluster removed. Live database unchanged.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
