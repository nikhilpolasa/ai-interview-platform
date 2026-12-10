'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { assertDatabase, assertCleanup } = require('./db-safety.cjs');

const backend = path.resolve(__dirname, '..');
const bin = process.env.PG_BIN || (process.platform === 'win32' ? 'C:\\Program Files\\PostgreSQL\\16\\bin' : '');
const executable = name => bin ? path.join(bin, name + (process.platform === 'win32' ? '.exe' : '')) : name;
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 120000, windowsHide: true, ...options });
  if (result.error || result.status !== 0) {
    // Do not echo environment, URLs, or development configuration on failures.
    throw new Error(`${path.basename(command)} failed: ${result.error?.code || result.status}\n${result.stdout || ''}${result.stderr || ''}`);
  }
  return result.stdout;
}
async function main(isolatedPilot) {
  if (process.env.TEST_DATABASE_URL || process.env.INTERVIEW_TEST_ISOLATION) {
    throw new Error('Caller database overrides are forbidden; the runner provisions its own cluster');
  }
  run(executable('initdb'), ['--version']);
  run(executable('pg_ctl'), ['--version']);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'interview-pg-'));
  const token = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(path.join(root, 'owner'), token, { flag: 'wx' });
  const dataDir = path.join(root, 'data');
  // PostgreSQL also reserves this random loopback port; startup fails on a race.
  const reservation = net.createServer();
  await new Promise((resolve, reject) => { reservation.once('error', reject); reservation.listen(0, '127.0.0.1', resolve); });
  const port = reservation.address().port;
  const isolation = { root, dataDir, port, token };
  const password = isolatedPilot ? crypto.randomBytes(24).toString('hex') : '';
  const databaseUrl = `postgresql://interview_test${password?':'+password:''}@127.0.0.1:${port}/interview_test?schema=public`;
  assertDatabase(databaseUrl, isolation,password);
  // Strip inherited database and provider settings; do not read .env files.
  const env = { ...process.env, NODE_ENV: 'test', DATABASE_URL: databaseUrl,
    INTERVIEW_TEST_ISOLATION: JSON.stringify(isolation), TS_NODE_TRANSPILE_ONLY: 'true',
    CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1', APP_ORIGINS: 'http://localhost:3000', PUBLIC_APP_ORIGIN: 'http://localhost:3000' };
  delete env.TEST_DATABASE_URL;
  delete env.AI_SERVICE_URL;
  delete env.APERTURE_PILOT_DEEPGRAM_INPUT;
  delete env.GEMINI_API_KEY;
  delete env.DEEPGRAM_API_KEY;
  delete env.VOICE_ENABLED;
  delete env.APERTURE_VOICE_AUTHORIZATION;
  for (const key of ['EMAIL_DELIVERY', 'EMAIL_HTTP_URL', 'EMAIL_HTTP_TOKEN', 'EMAIL_FROM']) delete env[key];
  // Ignore inherited libpq service/options/password configuration as well.
  for (const key of Object.keys(env)) if (key.toUpperCase().startsWith('PG')) delete env[key];
  fs.writeFileSync(path.join(root, 'empty-pgpass'), '');
  env.PGPASSFILE = path.join(root, 'empty-pgpass');
  const passwordFile=path.join(root,'cluster-password');
  if(password)env.PGPASSWORD=password;
  let startAttempted = false;
  let stopped = true;
  try {
    if(password)fs.writeFileSync(passwordFile,password+'\n',{flag:'wx',mode:0o600});
    try{run(executable('initdb'), ['-D', dataDir, '-U', 'interview_test', ...(password?['--auth=scram-sha-256','--pwfile',passwordFile]:['--auth=trust']), '--no-locale', '--encoding=UTF8'], { cwd: root, env });}
    finally{if(password)fs.unlinkSync(passwordFile);}
    // This marker proves the responding server is THIS fresh data directory.
    fs.appendFileSync(path.join(dataDir, 'postgresql.conf'), `\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\nport = ${port}\ntimezone = 'Asia/Kolkata'\ninterview_test.token = '${token}'\n`);
    await new Promise(resolve => reservation.close(resolve));
    // Do not give daemon children inherited pipes: on Windows an inherited pipe
    // keeps spawnSync waiting even after pg_ctl exits successfully.
    startAttempted = true;
    run(executable('pg_ctl'), ['-D', dataDir, '-l', path.join(root, 'postgres.log'), '-w', 'start'], { cwd: root, env, stdio: 'ignore' });
    // Use psql before any migration to verify server identity and empty cluster.
    const identity = run(executable('psql'), ['-X', '-h', '127.0.0.1', '-p', String(port), '-U', 'interview_test', '-d', 'postgres', '-At', '-c',
      "SELECT current_setting('interview_test.token'), current_setting('data_directory'), (SELECT count(*) FROM pg_database WHERE datname = 'interview_test')"], { cwd: root, env }).trim();
    const [seenToken, seenDirectory, databaseCount] = identity.split('|');
    if (seenToken !== token || path.resolve(seenDirectory) !== path.resolve(dataDir) || databaseCount !== '0') {
      throw new Error('Fresh cluster identity check failed; no migrations performed');
    }
    run(executable('createdb'), ['-h', '127.0.0.1', '-p', String(port), '-U', 'interview_test', 'interview_test'], { cwd: root, env });
    // Copy only schema/migrations so Prisma cannot discover development .env files.
    const schemaRoot = path.join(root, 'prisma');
    fs.mkdirSync(schemaRoot);
    fs.copyFileSync(path.join(backend, 'prisma/schema.prisma'), path.join(schemaRoot, 'schema.prisma'));
    const migrationsRoot = path.join(schemaRoot, 'migrations');
    fs.mkdirSync(migrationsRoot);
    fs.copyFileSync(path.join(backend, 'prisma/migrations/migration_lock.toml'), path.join(migrationsRoot, 'migration_lock.toml'));
    for (const name of ['20260513111822_init', '20261019061331_interview_session_tracking']) {
      fs.cpSync(path.join(backend, 'prisma/migrations', name), path.join(migrationsRoot, name), { recursive: true });
    }
    const configFile=path.join(root,'prisma.config.cjs');
    fs.writeFileSync(configFile,'module.exports={schema:'+JSON.stringify(path.join(schemaRoot,'schema.prisma'))+',migrations:{path:'+JSON.stringify(migrationsRoot)+'},datasource:{url:process.env.DATABASE_URL}};');
    const migrate = () => {
      const output = run(process.execPath, [path.join(backend, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--config', configFile], { cwd: root, env });
      if (!output.includes('All migrations have been successfully applied')) throw new Error('Migration deployment not confirmed');
    };
    const sql = statement => run(executable('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(port), '-U', 'interview_test', '-d', 'interview_test', '-At', '-c', statement], { cwd: root, env }).trim();
    const verifySchema=()=>{
      const cli=path.join(backend,'node_modules/prisma/build/index.js');
      const status=run(process.execPath,[cli,'migrate','status','--config',configFile],{cwd:root,env});
      if(!status.includes('Database schema is up to date'))throw new Error('Migration history status not confirmed');
      const diff=run(process.execPath,[cli,'migrate','diff','--from-config-datasource','--to-schema',path.join(schemaRoot,'schema.prisma'),'--exit-code','--config',configFile],{cwd:root,env});
      if(!diff.includes('No difference detected'))throw new Error('Schema equivalence not confirmed');
      console.log('Prisma migration status and applied database/schema equivalence verified.');
    };
    if(isolatedPilot){
      const source=path.join(backend,'prisma/migrations');
      for(const entry of fs.readdirSync(source,{withFileTypes:true}))if(entry.isDirectory()&&!fs.existsSync(path.join(migrationsRoot,entry.name)))
        fs.cpSync(path.join(source,entry.name),path.join(migrationsRoot,entry.name),{recursive:true});
      migrate();verifySchema();
      if(sql('SELECT (SELECT count(*) FROM "User") + (SELECT count(*) FROM "Interview")')!=='0')throw new Error('Pilot database contains existing accounts or interviews');
      await isolatedPilot({env,isolation,password});return;
    }
    migrate();
    // Seed synthetic pre-auth data, then prove the additive migration preserves it.
    sql(`INSERT INTO "User" (id,email,name) VALUES ('legacy-user','Legacy@Example.invalid','Synthetic legacy'), ('legacy-case-collision','legacy@example.invalid','Synthetic legacy collision');
      INSERT INTO "Interview" (id,"userId","jobTitle","resumeText",status) VALUES ('legacy-interview','legacy-user','Legacy role','Synthetic preserved text','IN_PROGRESS');
      INSERT INTO "Question" (id,"interviewId",content,"answerText",feedback,score,evaluation,sequence) VALUES ('legacy-question','legacy-interview','Synthetic question','Synthetic answer','Synthetic feedback',7,'{"total_score":7}',1);`);
    const snapshotQuery = `SELECT json_build_object('users',(SELECT json_agg(u) FROM (SELECT id,email,name,"createdAt" FROM "User" ORDER BY id) u),'interviews',(SELECT json_agg(i) FROM "Interview" i),'questions',(SELECT json_agg(q) FROM "Question" q))`;
    const before = sql(snapshotQuery);
    const authMigration = '20261027000100_password_sessions';
    fs.cpSync(path.join(backend, 'prisma/migrations', authMigration), path.join(migrationsRoot, authMigration), { recursive: true });
    migrate();
    if (sql(snapshotQuery) !== before || sql(`SELECT count(*) FROM "User" WHERE "passwordHash" IS NOT NULL OR "normalizedEmail" IS NOT NULL`) !== '0') {
      throw new Error('Auth migration legacy-data preservation check failed');
    }
    const salt = Buffer.alloc(16, 1);
    const grandfatherHash = `scrypt$131072$8$1$${salt.toString('hex')}$${crypto.scryptSync('Synthetic grandfather passphrase 123!', salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }).toString('hex')}`;
    sql(`INSERT INTO "User" (id,email,"normalizedEmail","passwordHash") VALUES ('grandfather-user','grandfather@example.invalid','grandfather@example.invalid','${grandfatherHash}');
      INSERT INTO "AuthSession" ("tokenHash","userId","expiresAt") VALUES ('${crypto.randomBytes(32).toString('hex')}','grandfather-user',NOW() + INTERVAL '8 hours');`);
    const credentialSnapshot = sql(`SELECT json_build_object('users',(SELECT json_agg(u) FROM (SELECT id,email,name,"createdAt","passwordHash","normalizedEmail" FROM "User" ORDER BY id) u),'sessions',(SELECT json_agg(s) FROM "AuthSession" s))`);
    const beforeRecovery = sql(snapshotQuery);
    const recoveryMigration = '20261027000200_email_recovery';
    fs.cpSync(path.join(backend, 'prisma/migrations', recoveryMigration), path.join(migrationsRoot, recoveryMigration), { recursive: true });
    migrate();
    if (sql(snapshotQuery) !== beforeRecovery || credentialSnapshot !== sql(`SELECT json_build_object('users',(SELECT json_agg(u) FROM (SELECT id,email,name,"createdAt","passwordHash","normalizedEmail" FROM "User" ORDER BY id) u),'sessions',(SELECT json_agg(s) FROM "AuthSession" s))`) ||
        sql(`SELECT count(*) FROM "User" WHERE "emailVerificationRequired" OR "emailVerifiedAt" IS NOT NULL OR "credentialVersion" <> 0`) !== '0') {
      throw new Error('Email migration credential/session preservation check failed');
    }
    const durableSnapshotQuery = `SELECT jsonb_build_object('users',(SELECT jsonb_agg(u) FROM "User" u),
      'sessions',(SELECT jsonb_agg(s) FROM "AuthSession" s),
      'interviews',(SELECT jsonb_agg(to_jsonb(i)-ARRAY['workflowManaged','workflowVersion','workflowEpoch','workflowPhase','eventSequence','currentQuestionId','pendingJobId','durationSeconds','activeElapsedMs','responseStartedAt','maxFollowups','finishRequested','summary']) FROM "Interview" i),
      'questions',(SELECT jsonb_agg(to_jsonb(q)-ARRAY['workflowPrimaryIndex','sectionIndex','rootPrimaryId','decision']) FROM "Question" q))`;
    const beforeDurable = sql(durableSnapshotQuery);
    const durableMigration = '20261027000300_durable_interviews';
    fs.cpSync(path.join(backend, 'prisma/migrations', durableMigration), path.join(migrationsRoot, durableMigration), { recursive: true });
    migrate();
    if (sql(durableSnapshotQuery) !== beforeDurable || sql(`SELECT count(*) FROM "Interview" WHERE "workflowManaged" OR "workflowVersion" <> 0 OR "pendingJobId" IS NOT NULL OR "currentQuestionId" IS NOT NULL`) !== '0') {
      throw new Error('Durable interview migration preservation check failed');
    }
    const rephraseMigration = '20261027000400_rephrase_jobs';
    const beforeRephrase = sql(durableSnapshotQuery);
    fs.cpSync(path.join(backend, 'prisma/migrations', rephraseMigration), path.join(migrationsRoot, rephraseMigration), { recursive: true });
    migrate();
    if (sql(durableSnapshotQuery) !== beforeRephrase) throw new Error('Rephrase migration preservation check failed');
    const groundedMigration = '20261101000100_grounded_preparation';
    const beforeGrounded=sql(durableSnapshotQuery);
    fs.cpSync(path.join(backend,'prisma/migrations',groundedMigration),path.join(migrationsRoot,groundedMigration),{recursive:true});
    migrate();
    if(sql(durableSnapshotQuery)!==beforeGrounded)throw new Error('Preparation migration preservation check failed');
    const practiceMigration='20261106000100_general_practice';
    const beforePractice=sql(durableSnapshotQuery);
    // Exercise upgrade with existing source-linked preparation data, not only empty tables.
    sql(`INSERT INTO "PreparationDocument" (id,"ownerId",kind,"uploadKey","inputHash") VALUES ('migration-resume','legacy-user','RESUME','migration-source','synthetic');
      INSERT INTO "PreparationVersion" (id,"documentId","ownerId",revision,"editKey","inputHash","sourceText",profile,claims,status,confirmed)
      VALUES ('migration-version','migration-resume','legacy-user',1,'migration-review','synthetic','Synthetic historical source retained by the upgrade.','{"skills":[]}','[]','READY',true);
      INSERT INTO "InterviewPreparation" ("interviewId","ownerId","creationKey","inputHash","resumeVersionId",snapshot)
      VALUES ('legacy-interview','legacy-user','migration-binding','synthetic','migration-version','{"schemaVersion":1,"resume":{"versionId":"migration-version"}}');`);
    const preparationSnapshot=`SELECT jsonb_build_object('documents',(SELECT jsonb_agg(d ORDER BY d.id) FROM "PreparationDocument" d),'versions',(SELECT jsonb_agg(v ORDER BY v.id) FROM "PreparationVersion" v),'bindings',(SELECT jsonb_agg(b ORDER BY b."interviewId") FROM "InterviewPreparation" b))`;
    const beforePracticeSources=sql(preparationSnapshot);
    fs.cpSync(path.join(backend,'prisma/migrations',practiceMigration),path.join(migrationsRoot,practiceMigration),{recursive:true});
    migrate();
    if(sql(durableSnapshotQuery)!==beforePractice)throw new Error('General practice migration preservation check failed');
    if(sql(preparationSnapshot)!==beforePracticeSources)throw new Error('General practice migration changed existing source versions/bindings');
    const preferenceMigration = '20261207000100_preparation_preferences';
    const beforePreferences = sql(preparationSnapshot.replace('jsonb_agg(d ORDER BY d.id)', "jsonb_agg(to_jsonb(d) - 'filename' ORDER BY d.id)"));
    fs.cpSync(path.join(backend,'prisma/migrations',preferenceMigration),path.join(migrationsRoot,preferenceMigration),{recursive:true});
    migrate();
    if(sql(preparationSnapshot.replace('jsonb_agg(d ORDER BY d.id)', "jsonb_agg(to_jsonb(d) - 'filename' ORDER BY d.id)"))!==beforePreferences ||
      sql(durableSnapshotQuery)!==beforePractice || sql('SELECT count(*) FROM "PreparationPreference"').trim()!=='0') throw new Error('Preference migration changed historical data');
    verifySchema();
    console.log('Verified disposable PostgreSQL identity; applied all migrations and preserved pre-auth user/interview/question/answer/evaluation fixtures.');
    if (process.argv.includes('--serve') || process.argv.includes('--load-only')) {
      Object.assign(process.env, {
        NODE_ENV: env.NODE_ENV, DATABASE_URL: env.DATABASE_URL, INTERVIEW_TEST_ISOLATION: env.INTERVIEW_TEST_ISOLATION,
        VOICE_ENABLED: '0', EMAIL_DELIVERY: '',
      });
      for (const key of ['GEMINI_API_KEY', 'DEEPGRAM_API_KEY', 'INTERVIEW_PROVIDER_TOKEN',
        'APERTURE_PRIVATE_COMPATIBILITY_PROVIDER', 'APERTURE_VOICE_AUTHORIZATION', 'EMAIL_HTTP_TOKEN']) delete process.env[key];
      await require('./offline-dev.cjs').serve({
        load: process.argv.includes('--load-only'), browserSmoke: process.argv.includes('--browser-smoke'),
        browserQuality: process.argv.includes('--browser-quality'),
        browserSetup: process.argv.includes('--browser-setup'),
        browserReport: process.argv.includes('--browser-report'),
        browserVoice: process.argv.includes('--browser-voice'),
      });
      return;
    }
    if(process.argv.includes('--modes-only')){
      const modes=spawnSync(process.execPath,['--test','tests/modes.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});if(modes.error||modes.status!==0)throw new Error('Practice mode tests failed');
      const python=process.env.AI_SERVICE_PYTHON||path.resolve(backend,'..','ai-service','.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
      console.log(run(python,['-B','tests/contract_reference.py',path.join(root,'captures.json'),'--practice-modes'],{cwd:path.resolve(backend,'..','ai-service'),env}).trim());return;
    }
    if(process.argv.includes('--intelligence-only')){
      const result=spawnSync(process.execPath,['--test','tests/intelligence.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});if(result.error||result.status!==0)throw new Error('Adaptive intelligence tests failed');
      const python=process.env.AI_SERVICE_PYTHON||path.resolve(backend,'..','ai-service','.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');console.log(run(python,['-B','tests/contract_reference.py',path.join(root,'captures.json'),'--adaptive-v2'],{cwd:path.resolve(backend,'..','ai-service'),env}).trim());return;
    }
    if (process.argv.includes('--web-only')) {
      if(process.argv.includes('--sql-only')&&process.argv.includes('--coding-only'))throw new Error('Select one focused browser journey');
      const webEnv=process.argv.includes('--workflow-only')?{...env,INTERVIEW_WORKFLOW_JOURNEY_ONLY:'1'}:process.argv.includes('--sql-only')?{...env,INTERVIEW_SQL_JOURNEY_ONLY:'1'}:process.argv.includes('--coding-only')?{...env,INTERVIEW_CODING_JOURNEY_ONLY:'1'}:env;
      const web = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'tests/web.test.cjs'], { cwd: backend, env:webEnv, stdio: 'inherit', timeout: 330000 });
      if (web.error || web.status !== 0) throw new Error('Browser integration tests failed or timed out');
      return;
    }
    if(process.argv.includes('--preparation-only')){
      const p=spawnSync(process.execPath,['--test','tests/preparation.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});
      if(p.error||p.status!==0)throw new Error('Preparation tests failed');return;
    }
    if(process.argv.includes('--voice-only')){
      const v=spawnSync(process.execPath,['--test','tests/voice.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});
      if(v.error||v.status!==0)throw new Error('Voice tests failed');return;
    }
    if(process.argv.includes('--interactive-only')){
      const result=spawnSync(process.execPath,['--test','tests/interactive.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});if(result.error||result.status!==0)throw new Error('Interactive tests failed');return;
    }
    const tests = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'tests/workflow.test.cjs'], { cwd: backend, env, stdio: 'inherit', timeout: 180000 });
    if (tests.error || tests.status !== 0) throw new Error('Integration tests failed or timed out');
    const recoveryTests = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'tests/recovery.test.cjs'], { cwd: backend, env, stdio: 'inherit', timeout: 180000 });
    if (recoveryTests.error || recoveryTests.status !== 0) throw new Error('Recovery integration tests failed or timed out');
    const orchestrationTests = spawnSync(process.execPath, ['--test', '--test-concurrency=1', 'tests/orchestration.test.cjs'], { cwd: backend, env, stdio: 'inherit', timeout: 180000 });
    if (orchestrationTests.error || orchestrationTests.status !== 0) throw new Error('Durable interview integration tests failed or timed out');
    const preparationTests=spawnSync(process.execPath,['--test','--test-concurrency=1','tests/preparation.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});
    if(preparationTests.error||preparationTests.status!==0)throw new Error('Grounded preparation integration tests failed or timed out');
    const voiceTests=spawnSync(process.execPath,['--test','tests/voice.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});
    if(voiceTests.error||voiceTests.status!==0)throw new Error('Voice integration tests failed');
    const interactive=spawnSync(process.execPath,['--test','tests/interactive.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});if(interactive.error||interactive.status!==0)throw new Error('Interactive tests failed');
    const modes=spawnSync(process.execPath,['--test','tests/modes.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});if(modes.error||modes.status!==0)throw new Error('Practice mode integration tests failed');
    const intelligence=spawnSync(process.execPath,['--test','tests/intelligence.test.cjs'],{cwd:backend,env,stdio:'inherit',timeout:180000});if(intelligence.error||intelligence.status!==0)throw new Error('Adaptive intelligence tests failed');
    const python = process.env.AI_SERVICE_PYTHON || path.resolve(backend, '..', 'ai-service', '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    console.log(run(python, ['-B', 'tests/contract_reference.py', path.join(root, 'captures.json')], {
      cwd: path.resolve(backend, '..', 'ai-service'), env,
    }).trim());
  } finally {
    reservation.close();
    if (startAttempted) {
      stopped = false;
      const status = spawnSync(executable('pg_ctl'), ['-D', dataDir, 'status'], { cwd: root, env, stdio: 'ignore', timeout: 10000 });
      if (status.status === 0) {
        run(executable('pg_ctl'), ['-D', dataDir, '-m', 'fast', '-w', 'stop'], { cwd: root, env, stdio: 'ignore' });
        stopped = true;
      } else if (status.status === 3 && !fs.existsSync(path.join(dataDir, 'postmaster.pid'))) {
        stopped = true;
      } else {
        throw new Error('Cluster stop status uncertain; preserving temporary directory for recovery');
      }
    }
    // Resolve and verify the exact recursive-delete target before deletion.
    if (stopped) {
      assertCleanup(root, os.tmpdir(), token, fs.readFileSync(path.join(root, 'owner'), 'utf8'));
      // Windows can briefly retain handles after pg_ctl confirms shutdown.
      // Retry only this already identity-checked, owned temporary directory.
      fs.rmSync(path.resolve(root), { recursive: true, maxRetries: 5, retryDelay: 250 });
      console.log('Stopped and removed owned disposable PostgreSQL cluster.');
    }
  }
}
if(require.main===module)main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports={withIsolatedPilot:main};
