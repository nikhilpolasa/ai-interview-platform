// Reviewed adoption only after a successful clean rehearsal. No DB operation here.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const source=path.resolve(__dirname,'..');const evidence=JSON.parse(fs.readFileSync(path.join(__dirname,'security/prisma-rehearsal-result.json'),'utf8'));
if(evidence.version!=='7.10.1'||evidence.databaseIntegration!=='passed'||evidence.workingInstallationChanged!==false)throw new Error('Successful isolated rehearsal required');
const manifest=JSON.parse(fs.readFileSync(path.join(source,'package.json'),'utf8'));if(manifest.dependencies['@prisma/client']==='7.10.1')throw new Error('Candidate already adopted; do not overwrite the baseline backup');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'interview-prisma-rollback-')),token=crypto.randomBytes(16).toString('hex');fs.writeFileSync(path.join(root,'owner'),token,{flag:'wx'});
const files=['package.json','package-lock.json','prisma/schema.prisma','prisma.config.ts','src/lib/prisma.ts','src/lib/load-env.ts','src/index.ts','src/interviews/run-worker.ts','src/preparation/run-worker.ts','src/mail/worker.ts','tests/run-integration.cjs'];
const records=[];
for(const name of files){const from=path.join(source,name),to=path.join(root,'files',name);const exists=fs.existsSync(from);records.push({name,exists});if(exists){fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(from,to);}}
// Reading a loaded DLL is permitted if Windows allows it. No process termination/forced unlink.
fs.cpSync(path.join(source,'node_modules'),path.join(root,'node_modules'),{recursive:true});
fs.writeFileSync(path.join(root,'files.json'),JSON.stringify(records,null,2));
fs.writeFileSync(path.join(__dirname,'security/prisma-rollback-location.json'),JSON.stringify({root,token,source},null,2));
require('./prisma-upgrade-candidate.cjs').apply(source);
console.log('Reviewed candidate files applied after preserving original files/dependencies in an owned rollback directory.');
