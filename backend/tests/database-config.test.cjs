const{test}=require('node:test'),assert=require('node:assert/strict');const{spawnSync}=require('node:child_process');
test('invalid database configuration fails without printing credential-bearing input',()=>{
 const result=spawnSync(process.execPath,['-r','ts-node/register/transpile-only','-e',"require('./src/lib/prisma')"],{cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8',env:{...process.env,NODE_ENV:'test',DATABASE_URL:'malformed synthetic-private-credential'},windowsHide:true});
 assert.notEqual(result.status,0);assert.match(result.stderr,/Invalid database connection configuration/);assert.doesNotMatch(result.stderr,/synthetic-private-credential/);
});
