import type { Router,Request,Response,RequestHandler } from 'express';
import type { PoolClient } from 'pg';
import { createHash,randomUUID } from 'node:crypto';
import { pool } from '@workspace/db';
import { requireAuth,getCompanyIdForWrite } from '../middleware/auth';
import { safeUuid,requiredString,validLeaseSeconds } from '../lib/job-bridge-validation';
import { B005_BATCH,B005_JOB,B005_NORMAL,B005_RECOVERY,b005Admission,parseB005Failure,b005FailureReason,b005InputHash,makeB005Proof,readB005Proof,validateB005Summary } from '../lib/b00105-failed-recovery.mjs';

const ownerPath='/autonomous-batches/'+B005_BATCH+'/jobs/'+B005_JOB;
const workerPath='/bridge/dev/batches/'+B005_BATCH+'/jobs/'+B005_JOB;
function deny(code:string,status=409):never {throw Object.assign(Error(code),{httpStatus:status});}
const scope=(j:any)=>({batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:j.id,callbackId:j.expected_callback_id});
async function snapshot(c:PoolClient,lock=false) {
 const rows=await c.query("SELECT j.status AS batch_status,j.checkpoint,j.evidence,j.updated_at,j.bridge_callback_id AS expected_callback_id,b.id,b.source,b.external_id,b.status AS bridge_status,b.owner,b.lease_token,b.lease_until,b.callback_id,b.result_summary,b.result_verified_at,b.callback_received_at FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id=$1 AND a.company_id='default' AND j.job_key=$2"+(lock?' FOR UPDATE OF j,b':''),[B005_BATCH,B005_JOB]);
 const j=rows.rows[0];
 if(!j||j.source!=='OPENCLAW'||j.external_id!=='batch:'+B005_BATCH+':job:'+B005_JOB||!requiredString(j.expected_callback_id,180))deny('B00105_ORIGINAL_BRIDGE_REQUIRED');
 return j;
}
async function receipts(c:PoolClient,j:any,proof:any) {
 const rows=await c.query("SELECT id,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id",[j.id]);
 const events=rows.rows,normal=events.find(e=>e.id===proof.normalClaim.id),failure=events.find(e=>e.id===proof.failureReceipt.id);
 if(normal?.kind!=='JOB_CLAIMED'||normal.sender!==B005_NORMAL||!normal.event_id.startsWith('claimed:')||
  new Date(normal.received_at).toISOString()!==proof.normalClaim.receivedAt||
  failure?.kind!=='WORKER_FAILED'||failure.sender!==B005_NORMAL||failure.event_id!==proof.failureReceipt.eventId||
  failure.payload?.reason!==b005FailureReason(proof.workerRun,scope(j))||
  new Date(failure.received_at).toISOString()!==proof.failureReceipt.receivedAt||
  new Date(failure.received_at).getTime()<new Date(normal.received_at).getTime()||
  Date.parse(proof.recordedAt)<new Date(failure.received_at).getTime()||
  events.filter(e=>e.kind==='WORKER_FAILED').length!==1)deny('B00105_OFFICIAL_FAILURE_RECEIPT_REQUIRED');
 return events;
}
function ownClaim(events:any[],j:any,proof:any,admissionId:string) {
 const claim=events.find(e=>e.event_id==='b00105-recovery-claimed:'+j.lease_token);
 if(claim?.kind!=='JOB_CLAIMED'||claim.sender!==B005_RECOVERY||claim.payload?.failedRecovery!==true||
  claim.payload?.admissionId!==admissionId||claim.payload?.failureProofHash!==proof.failureProofHash||
  claim.payload?.batchId!==B005_BATCH||claim.payload?.jobKey!==B005_JOB||
  new Date(claim.received_at).getTime()<Date.parse(proof.recordedAt))deny('B00105_RECOVERY_CLAIM_REQUIRED');
 return claim;
}
function eligible(j:any,events:any[],proof:any,admissionId:string) {
 if(j.batch_status!=='FAILED'||j.callback_id||j.result_verified_at||j.callback_received_at||
  (j.lease_until&&new Date(j.lease_until).getTime()>Date.now())||
  events.some(e=>e.kind==='RESULT_RECORDED'||e.kind==='CALLBACK_ACK'))deny('B00105_FAILED_RECOVERY_NOT_ELIGIBLE');
 if(j.bridge_status==='FAILED'&&j.owner===B005_NORMAL)return;
 if(['RUNNING','SUSPECTED_STALL'].includes(j.bridge_status)&&j.owner===B005_RECOVERY){ownClaim(events,j,proof,admissionId);return;}
 deny('B00105_FAILED_RECOVERY_NOT_ELIGIBLE');
}
async function transaction(res:Response,work:(c:PoolClient,admissionId:string)=>Promise<any>) {
 const admissionId=b005Admission(process.env);
 if(!admissionId){res.status(404).json({error:'B00105_ADMISSION_DISABLED'});return;}
 const c=await pool.connect().catch(()=>null);if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 try{await c.query('BEGIN');const result=await work(c,admissionId);await c.query('COMMIT');res.json(result);}
 catch(error){await c.query('ROLLBACK').catch(()=>undefined);const e=error as Error&{httpStatus?:number};
  const known=e.httpStatus||/^B00105_[A-Z0-9_]+$/.test(e.message);
  res.status(e.httpStatus??(known?409:503)).json({error:known?e.message:'B00105_RECOVERY_UNAVAILABLE'});
 }finally{c.release();}
}
function owner(req:Request,res:Response):boolean {
 if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return false;}
 if(getCompanyIdForWrite(req)!=='default'){res.status(404).json({error:'JOB_NOT_FOUND'});return false;}return true;
}
export function attachB005OwnerRoutes(router:Router) {
 router.get(ownerPath+'/failed-recovery-admission',requireAuth,(req:Request,res:Response)=>{
  if(!owner(req,res))return;const admissionId=b005Admission(process.env);
  res.json({enabled:!!admissionId,proposal:!admissionId,admissionId});
 });
 router.post(ownerPath+'/failure-checkpoint',requireAuth,async(req:Request,res:Response)=>{
  if(!owner(req,res))return;
  await transaction(res,async(c,admissionId)=>{
   const input=req.body??{};
   if(!safeUuid(input.bridgeJobId)||!safeUuid(input.failureReceiptId)||!requiredString(input.callbackId,180)||
    typeof input.expectedUpdatedAt!=='string'||!Number.isFinite(Date.parse(input.expectedUpdatedAt)))deny('B00105_INVALID_CHECKPOINT',400);
   const s={batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:input.bridgeJobId,callbackId:input.callbackId};
   const parsed=parseB005Failure(input.workerRun,s),j=await snapshot(c,true);
   if(j.id!==input.bridgeJobId||j.expected_callback_id!==input.callbackId)deny('B00105_CORRELATION_MISMATCH');
   if(j.batch_status==='FAILED'){
    const old=readB005Proof(j.evidence,s,admissionId);
    if(old.inputHash!==b005InputHash(parsed.workerRun,s,input.failureReceiptId))deny('B00105_DIFFERENT_FAILURE_CHECKPOINT');
    return {recorded:true,duplicate:true,jobKey:B005_JOB,status:'FAILED',runId:parsed.workerRun.runId,failureProofHash:old.failureProofHash,evidenceCount:j.evidence.length,updatedAt:j.updated_at,admissionId};
   }
   if(!['PENDING','RUNNING'].includes(j.batch_status)||new Date(j.updated_at).getTime()!==Date.parse(input.expectedUpdatedAt))deny('B00105_BATCH_STATE_CHANGED');
   const dispatched=await c.query("SELECT 1 FROM autonomous_batch_dispatch_outbox WHERE batch_id=$1 AND job_key=$2 AND status='DELIVERED'",[B005_BATCH,B005_JOB]);
   if(j.bridge_status!=='FAILED'||j.owner!==B005_NORMAL||!j.lease_token||j.callback_id||j.result_verified_at||j.callback_received_at||dispatched.rowCount!==1)deny('B00105_REAL_FAILED_BRIDGE_REQUIRED');
   const all=await c.query("SELECT id,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1",[j.id]);
   const normal=all.rows.find(e=>e.kind==='JOB_CLAIMED'&&e.event_id==='claimed:'+j.lease_token&&e.sender===B005_NORMAL);
   const failed=all.rows.find(e=>e.id===input.failureReceiptId);
   const reason=b005FailureReason(parsed.workerRun,s);
   if(!normal||failed?.kind!=='WORKER_FAILED'||failed.sender!==B005_NORMAL||failed.event_id!=='b00105-worker-failed:'+parsed.workerRun.runId||
    failed.payload?.reason!==reason||j.result_summary!==reason||all.rows.filter(e=>e.kind==='WORKER_FAILED').length!==1||
    all.rows.some(e=>e.kind==='RESULT_RECORDED'||e.kind==='CALLBACK_ACK')||
    !Array.isArray(j.evidence)||j.evidence.some((x:unknown)=>typeof x!=='string'))deny('B00105_OFFICIAL_FAILURE_RECEIPT_REQUIRED');
   const stamp=await c.query('SELECT clock_timestamp() AS at');
   const proof=makeB005Proof({workerRun:parsed.workerRun,scope:s,admissionId,
    normalClaim:{id:normal.id,owner:normal.sender,receivedAt:new Date(normal.received_at).toISOString()},
    failureReceipt:{id:failed.id,eventId:failed.event_id,owner:failed.sender,receivedAt:new Date(failed.received_at).toISOString()},
    previousCheckpoint:j.checkpoint,recordedAt:new Date(stamp.rows[0].at).toISOString()});
   await receipts(c,j,proof);
   const evidence=[...j.evidence,JSON.stringify(proof),...parsed.report.evidence];
   const checkpoint='CONTROLLED_FAILED '+parsed.workerRun.runId+'; '+parsed.report.completedStep+' Next: '+parsed.report.remainingStep;
   const updated=await c.query("UPDATE autonomous_batch_jobs SET status='FAILED',checkpoint=$3,evidence=$4::jsonb,assigned_worker=$5,updated_at=now() WHERE batch_id=$1 AND job_key=$2 RETURNING updated_at",[B005_BATCH,B005_JOB,checkpoint,JSON.stringify(evidence),B005_NORMAL]);
   return {recorded:true,duplicate:false,jobKey:B005_JOB,status:'FAILED',runId:parsed.workerRun.runId,failureProofHash:proof.failureProofHash,evidenceCount:evidence.length,updatedAt:updated.rows[0].updated_at,admissionId};
  });
 });
 // Register before the generic audit path: disabled admission must never fall through.
 router.post(ownerPath+'/accept-verified-bridge',requireAuth,async(req:Request,res:Response)=>{
  if(!owner(req,res))return;
  await transaction(res,async(c,admissionId)=>{
   if(req.body?.acceptanceKind!=='FUNCTIONAL')deny('B00105_FUNCTIONAL_ACCEPTANCE_REQUIRED');
   const j=await snapshot(c,true),proof=readB005Proof(j.evidence,scope(j),admissionId),events=await receipts(c,j,proof);
   const result=validateB005Summary(j.result_summary,proof),claim=ownClaim(events,j,proof,admissionId);
   const results=events.filter(e=>e.kind==='RESULT_RECORDED'),acks=events.filter(e=>e.kind==='CALLBACK_ACK'),r=results[0],ack=acks[0];
   const hash=createHash('sha256').update(JSON.stringify([B005_BATCH,B005_JOB,B005_RECOVERY,j.lease_token,j.expected_callback_id,j.result_summary,admissionId])).digest('hex');
   if(!['FAILED','PASS'].includes(j.batch_status)||j.bridge_status!=='COMPLETED'||j.owner!==B005_RECOVERY||j.callback_id!==j.expected_callback_id||
    !j.result_verified_at||!j.callback_received_at||results.length!==1||acks.length!==1||
    r.event_id!=='b00105-recovery-result:'+result.runId||r.sender!==B005_RECOVERY||r.payload?.failedRecovery!==true||
    r.payload?.admissionId!==admissionId||r.payload?.failureProofHash!==proof.failureProofHash||r.payload?.resultHash!==hash||r.payload?.callbackId!==j.expected_callback_id||
    ack.sender===B005_NORMAL||ack.sender===B005_RECOVERY||ack.payload?.callbackId!==j.expected_callback_id||
    new Date(r.received_at).getTime()<new Date(claim.received_at).getTime()||new Date(ack.received_at).getTime()<new Date(r.received_at).getTime())deny('B00105_VERIFIED_RECEIPT_CHAIN_REQUIRED');
   if(j.batch_status==='PASS'){
    if(!j.checkpoint?.startsWith('FUNCTIONAL_COMPLETE_B00105 '))deny('B00105_ACCEPTANCE_HISTORY_REQUIRED');
    return {accepted:true,alreadyAccepted:true,status:'PASS',jobKey:B005_JOB,acceptanceKind:'FUNCTIONAL'};
   }
   const complete={kind:'B00105_FUNCTIONAL_ACCEPTANCE',admissionId,failureProofHash:proof.failureProofHash,failureRunId:proof.workerRun.runId,recoveryRunId:result.runId,resultReceiptId:r.id,ackReceiptId:ack.id,receiver:ack.sender,checks:result.checks,evidenceFile:result.evidenceFile,nativeReceiptFile:result.nativeReceiptFile};
   const evidence=[...j.evidence,JSON.stringify(complete)],checkpoint='FUNCTIONAL_COMPLETE_B00105 '+result.runId+'; original failure '+proof.workerRun.runId+'; independent receiver '+ack.sender+'. Previous checkpoint: '+j.checkpoint;
   const updated=await c.query("UPDATE autonomous_batch_jobs SET status='PASS',checkpoint=$3,evidence=$4::jsonb,assigned_worker=$5,updated_at=now() WHERE batch_id=$1 AND job_key=$2 AND status='FAILED' RETURNING updated_at",[B005_BATCH,B005_JOB,checkpoint,JSON.stringify(evidence),B005_RECOVERY]);
   if(updated.rowCount!==1)deny('B00105_BATCH_STATE_CHANGED');
   return {accepted:true,alreadyAccepted:false,status:'PASS',jobKey:B005_JOB,acceptanceKind:'FUNCTIONAL',evidenceCount:evidence.length,updatedAt:updated.rows[0].updated_at};
  });
 });
}
export function attachB005WorkerRoutes(router:Router,authentication:RequestHandler) {
 router.get(workerPath+'/failed-recovery-preflight',authentication,async(_req:Request,res:Response)=>{
  await transaction(res,async(c,admissionId)=>{
   let recoveryEligible=false,reason='B00105_FAILED_RECOVERY_NOT_ELIGIBLE';
   try{const j=await snapshot(c),p=readB005Proof(j.evidence,scope(j),admissionId),events=await receipts(c,j,p);eligible(j,events,p,admissionId);recoveryEligible=true;reason='B00105_FAILED_RECOVERY_ELIGIBLE';}catch(e){if(/^B00105_[A-Z0-9_]+$/.test((e as Error).message))reason=(e as Error).message;else throw e;}
   return {scope:'CST-DEV-B00105-FAILED-RECOVERY',batchId:B005_BATCH,jobKey:B005_JOB,workerId:B005_RECOVERY,admissionId,recoveryEligible,reason};
  });
 });
 router.post(workerPath+'/failed-recovery-claim',authentication,async(req:Request,res:Response)=>{
  await transaction(res,async(c,admissionId)=>{
   const seconds=validLeaseSeconds(req.body?.leaseSeconds??600);if(seconds===null)deny('B00105_INVALID_LEASE',400);
   const j=await snapshot(c,true),proof=readB005Proof(j.evidence,scope(j),admissionId),events=await receipts(c,j,proof);eligible(j,events,proof,admissionId);
   if(events.filter(e=>e.kind==='JOB_CLAIMED'&&e.payload?.failedRecovery===true).length>=2)deny('B00105_RECOVERY_ATTEMPT_LIMIT');
   const lease=randomUUID();
   // BEGIN may predate a checkpoint while this transaction waits for its row locks.
   // One post-lock DB timestamp orders the accepted lease and claim after the proof.
   const stamp=await c.query("SELECT clock_timestamp() AS at"),claimedAt=stamp.rows[0].at;
   const updated=await c.query("UPDATE ai_task_bridge.jobs SET status='RUNNING',owner=$2,lease_token=$3,lease_until=$5::timestamptz+($4 * interval '1 second'),updated_at=$5::timestamptz WHERE id=$1 RETURNING id,status,owner,lease_token,lease_until",[j.id,B005_RECOVERY,lease,seconds,claimedAt]);
   await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) VALUES($1,$2,'JOB_CLAIMED',$3,$4::jsonb,$5::timestamptz)",[j.id,'b00105-recovery-claimed:'+lease,B005_RECOVERY,JSON.stringify({failedRecovery:true,batchId:B005_BATCH,jobKey:B005_JOB,admissionId,failureProofHash:proof.failureProofHash}),claimedAt]);
   return {accepted:true,scope:'CST-DEV-B00105-FAILED-RECOVERY',admissionId,task:{...updated.rows[0],batch_id:B005_BATCH,job_key:B005_JOB,expected_callback_id:j.expected_callback_id,checkpoint:j.checkpoint,evidence:j.evidence}};
  });
 });
 router.post(workerPath+'/failed-recovery-result',authentication,async(req:Request,res:Response)=>{
  await transaction(res,async(c,admissionId)=>{
   const input=req.body??{},eventId=requiredString(input.eventId,180),callback=requiredString(input.callbackId,180),summary=requiredString(input.resultSummary,2000);
   if(!eventId||!callback||!summary||!safeUuid(input.leaseToken))deny('B00105_INVALID_RESULT',400);
   const j=await snapshot(c,true);
   if(callback!==j.expected_callback_id)deny('B00105_CORRELATION_MISMATCH');
   const proof=readB005Proof(j.evidence,scope(j),admissionId),result=validateB005Summary(summary,proof);
   if(eventId!=='b00105-recovery-result:'+result.runId)deny('B00105_RUN_EVENT_MISMATCH');
   const hash=createHash('sha256').update(JSON.stringify([B005_BATCH,B005_JOB,B005_RECOVERY,input.leaseToken,callback,summary,admissionId])).digest('hex');
   const old=await c.query("SELECT id,job_id,kind,sender,payload FROM ai_task_bridge.job_events WHERE event_id=$1",[eventId]),prior=old.rows[0];
   if(prior){
    if(prior.job_id!==j.id||prior.kind!=='RESULT_RECORDED'||prior.sender!==B005_RECOVERY||prior.payload?.failedRecovery!==true||
     prior.payload?.admissionId!==admissionId||prior.payload?.failureProofHash!==proof.failureProofHash||prior.payload?.callbackId!==callback||prior.payload?.resultHash!==hash||
     j.owner!==B005_RECOVERY||j.lease_token!==input.leaseToken||j.callback_id!==callback||j.result_summary!==summary||
     !['WAITING_FOR_ACK','COMPLETED'].includes(j.bridge_status)||!['FAILED','PASS'].includes(j.batch_status))deny('B00105_RESULT_REPLAY_MISMATCH');
    return {accepted:true,duplicate:true,status:j.bridge_status,receiptId:prior.id,callbackId:callback};
   }
   if(j.batch_status!=='FAILED'||j.bridge_status!=='RUNNING'||j.owner!==B005_RECOVERY||j.lease_token!==input.leaseToken||
    !j.lease_until||new Date(j.lease_until).getTime()<=Date.now()||j.callback_id||j.result_verified_at)deny('B00105_RECOVERY_LEASE_INVALID');
   const events=await receipts(c,j,proof);ownClaim(events,j,proof,admissionId);
   if(events.some(e=>e.kind==='RESULT_RECORDED'||e.kind==='CALLBACK_ACK'))deny('B00105_RESULT_ALREADY_RECORDED');
   const event=await c.query("INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload) VALUES($1,$2,'RESULT_RECORDED',$3,$4::jsonb) RETURNING id",[j.id,eventId,B005_RECOVERY,JSON.stringify({failedRecovery:true,admissionId,failureProofHash:proof.failureProofHash,callbackId:callback,resultHash:hash})]);
   await c.query("UPDATE ai_task_bridge.jobs SET status='WAITING_FOR_ACK',callback_id=$2,result_summary=$3,updated_at=now() WHERE id=$1",[j.id,callback,summary]);
   return {accepted:true,duplicate:false,status:'WAITING_FOR_ACK',receiptId:event.rows[0].id,callbackId:callback};
  });
 });
}
