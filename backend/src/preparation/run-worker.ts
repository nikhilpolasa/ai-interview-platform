import '../lib/load-env';
import { processPreparationBatch } from './worker';
import { prisma } from '../lib/prisma';

void(async()=>{
  let stopping=false;
  process.once('SIGTERM',()=>{stopping=true;});process.once('SIGINT',()=>{stopping=true;});
  do{
    const result=await processPreparationBatch();console.log(JSON.stringify(result));
    if(process.argv.includes('--once')){if(result.failed)process.exitCode=1;break;}
    if(!stopping)await new Promise(resolve=>setTimeout(resolve,1000));
  }while(!stopping);
})().catch(()=>{console.error('Preparation worker failed; check service availability and supervision.');process.exitCode=1;}).finally(()=>prisma.$disconnect());
