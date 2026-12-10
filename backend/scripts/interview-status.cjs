'use strict';
// Operator-only loopback diagnostics. Never imports a worker or prints content.
require('dotenv').config({quiet:true});
async function main(){
 const id=process.argv[2];if(process.argv.length>3||(id&&!/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error('INVALID_INTERVIEW_ID');
 const url=new URL(process.env.DATABASE_URL||'');
 if(process.env.NODE_ENV==='production'||!['postgresql:','postgres:'].includes(url.protocol)||!['localhost','127.0.0.1'].includes(url.hostname))throw Error('LOCAL_DEVELOPMENT_ONLY');
 require('ts-node/register/transpile-only');const{prisma}=require('../src/lib/prisma');const{operationStatus}=require('../src/interviews/operation-status');
 try{const report=await prisma.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  if (!id) {
    const queue = await tx.interviewJob.groupBy({ by: ['status', 'kind'], _count: true });
    const [usage] = await tx.$queryRaw`SELECT
      COALESCE(SUM((input->'localProviderBudget'->>'requests')::integer),0)::integer AS "reservedRequests",
      COALESCE(SUM((input->'localProviderBudget'->>'operations')::integer),0)::integer AS "reservedOperations"
      FROM "InterviewJob" WHERE input ? 'localProviderBudget'`;
    const [health] = await tx.$queryRaw`SELECT
      COUNT(*) FILTER (WHERE status='RUNNING' AND "leaseExpiresAt" < timezone('UTC', NOW()))::integer AS "expiredLeases",
      MIN("availableAt") FILTER (WHERE status='PENDING') AS "oldestPendingAt"
      FROM "InterviewJob"`;
    const failures = await tx.interviewJob.groupBy({ where: { status: 'FAILED' }, by: ['errorCode'], _count: true });
    return { queue, usage, health, failures, readOnly: true, providerCalls: 0 };
  }
  const session=await tx.interview.findUnique({where:{id},select:{id:true,status:true,workflowVersion:true,workflowPhase:true,pendingJobId:true,currentPrimaryIndex:true,currentQuestionId:true,durationSeconds:true,eventSequence:true,blueprint:true}});
  if(!session)throw Error('INTERVIEW_NOT_FOUND');
  const jobs=await tx.interviewJob.findMany({where:{interviewId:id},orderBy:{createdAt:'asc'},select:{id:true,kind:true,status:true,attempts:true,createdAt:true,availableAt:true,leaseExpiresAt:true,completedAt:true,errorCode:true,input:true}});
  const pending=jobs.find(j=>j.id===session.pendingJobId),practice=session.blueprint?.practice||pending?.input?.practice;
  const binding=await tx.interviewPreparation.findUnique({where:{interviewId:id},select:{resumeVersionId:true,jdVersionId:true}});
  const {blueprint,...metadata}=session;
  return{...metadata,mode:practice?.mode??null,answerMode:practice?.answerMode??null,planPresent:!!blueprint,resumeAttached:!!binding?.resumeVersionId,jdAttached:!!binding?.jdVersionId,questionCount:await tx.question.count({where:{interviewId:id}}),jobs:jobs.map(({input,...j})=>({...j,observation:operationStatus(j,new Date())})),readOnly:true,providerCalls:0};
 });console.log(JSON.stringify(report,null,2));}finally{await prisma.$disconnect();}
}
main().catch(error=>{console.error(['INVALID_INTERVIEW_ID','LOCAL_DEVELOPMENT_ONLY','INTERVIEW_NOT_FOUND'].includes(error.message)?error.message:'READ_ONLY_DIAGNOSTIC_FAILED');process.exitCode=1;});
