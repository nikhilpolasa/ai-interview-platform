// Pure file transformations shared by the isolated rehearsal and reviewed adoption.
const fs=require('node:fs'),path=require('node:path');
function apply(root){
 const file=name=>path.join(root,name);
 const pkg=JSON.parse(fs.readFileSync(file('package.json'),'utf8'));
 if(pkg.dependencies['@prisma/client']==='7.10.1'&&pkg.devDependencies.prisma==='7.10.1'&&fs.existsSync(file('prisma.config.ts')))return;
 pkg.dependencies['@prisma/client']='7.10.1';pkg.dependencies['@prisma/adapter-pg']='7.10.1';pkg.devDependencies.prisma='7.10.1';pkg.engines={node:'>=24.0.0'};
 fs.writeFileSync(file('package.json'),JSON.stringify(pkg,null,2)+'\n');
 const schema=fs.readFileSync(file('prisma/schema.prisma'),'utf8').replace('provider = "prisma-client-js"','provider = "prisma-client-js"\n  engineType = "client"').replace(/\s+url\s+= env\("DATABASE_URL"\)/,'');fs.writeFileSync(file('prisma/schema.prisma'),schema);
 fs.writeFileSync(file('prisma.config.ts'),`import { defineConfig } from 'prisma/config';\n// CLI receives an explicit environment. Never discover a development .env in test harnesses.\nexport default defineConfig({schema:'prisma/schema.prisma',migrations:{path:'prisma/migrations'},datasource:{url:process.env.DATABASE_URL}});\n`);
 fs.writeFileSync(file('src/lib/prisma.ts'),`import { PrismaClient } from '@prisma/client';\nimport { PrismaPg } from '@prisma/adapter-pg';\n\nconst globalForPrisma=global as unknown as {prisma:PrismaClient};\n// Missing configuration must not fall back to a libpq-selected local database.\nconst url=process.env.DATABASE_URL??'postgresql://unconfigured.invalid/unconfigured';\nlet schema:string;\ntry{const parsed=new URL(url);if(!['postgresql:','postgres:'].includes(parsed.protocol))throw new Error();schema=parsed.searchParams.get('schema')??'public';}\ncatch{throw new Error('Invalid database connection configuration');}\nconst adapter=new PrismaPg({connectionString:url,max:10,connectionTimeoutMillis:5000,idleTimeoutMillis:30000},{schema});\nexport const prisma=globalForPrisma.prisma??new PrismaClient({adapter,log:[]});\nif(process.env.NODE_ENV!=='production')globalForPrisma.prisma=prisma;\n`);
 fs.writeFileSync(file('src/lib/load-env.ts'),`import { config } from 'dotenv';\n// Entry points load configuration before importing the driver-backed client.\nif(process.env.NODE_ENV!=='test')config({quiet:true});\n`);
 for(const name of ['src/index.ts','src/interviews/run-worker.ts','src/preparation/run-worker.ts']){
  const prefix=name==='src/index.ts'?'./lib/load-env':'../lib/load-env';let s=fs.readFileSync(file(name),'utf8');s=`import '${prefix}';\n`+s.replace(/import \* as dotenv from 'dotenv';\r?\n/,'').replace(/dotenv.config\([^\n]*\);\r?\n/,'');fs.writeFileSync(file(name),s);
 }
 const mail=file('src/mail/worker.ts');fs.writeFileSync(mail,`if(require.main===module)require('../lib/load-env');\n`+fs.readFileSync(mail,'utf8'));
 // A temporary config must resolve the candidate CLI, never the working install.
 const runner=file('tests/run-integration.cjs');let r=fs.readFileSync(runner,'utf8');
 r=r.replace("    const migrate = () => {",`    const configFile=path.join(root,'prisma.config.cjs');\n    fs.writeFileSync(configFile,'module.exports={schema:'+JSON.stringify(path.join(schemaRoot,'schema.prisma'))+',migrations:{path:'+JSON.stringify(migrationsRoot)+'},datasource:{url:process.env.DATABASE_URL}};');\n    const migrate = () => {`);
 r=r.replace("'migrate', 'deploy', '--schema', path.join(schemaRoot, 'schema.prisma')","'migrate', 'deploy', '--config', configFile");fs.writeFileSync(runner,r);
}
module.exports={apply};
