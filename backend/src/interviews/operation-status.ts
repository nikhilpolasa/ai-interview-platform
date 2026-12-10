// Read-only observations, not a heartbeat or an assertion that a worker is alive.
// Never claim/retry jobs while serving a snapshot.
export function operationStatus(job: { status:string; attempts:number; createdAt:Date; availableAt:Date; leaseExpiresAt:Date|null }, now:Date) {
  if(job.status==='FAILED')return 'FAILED';
  if(job.status==='RUNNING')return job.leaseExpiresAt&&job.leaseExpiresAt>now?'RUNNING':'LEASE_EXPIRED';
  if(job.status!=='PENDING')return job.status;
  if(job.availableAt>now)return job.attempts>0?'RETRY_SCHEDULED':'QUEUED';
  return now.getTime()-job.availableAt.getTime()>=15000?'DELAYED_UNCLAIMED':'QUEUED';
}
