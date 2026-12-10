// Creates an owned clean backend; never installs/generates into the working installation.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');const{spawnSync}=require('node:child_process');
const source=path.resolve(__dirname,'..'),project=path.dirname(source);const root=fs.mkdtempSync(path.join(os.tmpdir(),'interview-prisma-'));const token=crypto.randomBytes(16).toString('hex');fs.writeFileSync(path.join(root,'owner'),token,{flag:'wx'});
const target=path.join(root,'backend');fs.mkdirSync(target);
for(const name of ['src','tests','prisma','package.json','package-lock.json','tsconfig.json'])fs.cpSync(path.join(source,name),path.join(target,name),{recursive:true});
if(fs.existsSync(path.join(source,'prisma.config.ts')))fs.copyFileSync(path.join(source,'prisma.config.ts'),path.join(target,'prisma.config.ts'));
// Test references only: code/fixtures copied, existing Python/browser environments reused read-only.
const ai=path.join(root,'ai-service');fs.mkdirSync(ai);for(const name of ['app','tests'])fs.cpSync(path.join(project,'ai-service',name),path.join(ai,name),{recursive:true,filter:p=>!p.includes('__pycache__')});
fs.symlinkSync(path.join(project,'ai-service','.venv'),path.join(ai,'.venv'),'junction');
const web=path.join(root,'frontend');fs.mkdirSync(web);fs.symlinkSync(path.join(project,'frontend','node_modules'),path.join(web,'node_modules'),'junction');if(fs.existsSync(path.join(project,'frontend','dist')))fs.cpSync(path.join(project,'frontend','dist'),path.join(web,'dist'),{recursive:true});
require('./prisma-upgrade-candidate.cjs').apply(target);
const env={...process.env,NODE_ENV:'test',DATABASE_URL:'postgresql://unconfigured.invalid/unconfigured',CHECKPOINT_DISABLE:'1',PRISMA_HIDE_UPDATE_MESSAGE:'1'};
for(const name of Object.keys(env))if(/^(?:PG|GEMINI|DEEPGRAM|VOICE_|EMAIL_)/.test(name))delete env[name];delete env.TEST_DATABASE_URL;delete env.INTERVIEW_TEST_ISOLATION;delete env.AI_SERVICE_URL;
fs.writeFileSync(path.join(source,'tests/security/prisma-rehearsal-location.json'),JSON.stringify({root,token,source},null,2));
console.log('Owned Prisma rehearsal created; working dependencies unchanged.');
const run=(args)=>{const result=spawnSync(process.execPath,args,{cwd:target,env,stdio:'inherit',timeout:900000,windowsHide:true});if(result.error||result.status!==0)throw new Error('Rehearsal command failed; candidate preserved for inspection');};
const npm=path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
try{
 run([npm,'install','--ignore-scripts','--fetch-retries=0']);
 run(['node_modules/prisma/build/index.js','validate']);
 run(['node_modules/prisma/build/index.js','generate']);
 run([npm,'run','typecheck']);run([npm,'run','build']);run([npm,'test']);
 run(['tests/run-integration.cjs']);
 fs.writeFileSync(path.join(source,'tests/security/prisma-rehearsal-result.json'),JSON.stringify({version:'7.10.1',node:process.version,install:'clean temporary backend',generation:'passed',typecheck:'passed',build:'passed',nodeTests:'passed',databaseIntegration:'passed',workingInstallationChanged:false},null,2)+'\n');
 console.log('Prisma rehearsal passed. Candidate preserved; no development database accessed.');
}catch(e){console.error(e.message);process.exitCode=1;}
