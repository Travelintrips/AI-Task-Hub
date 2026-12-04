// DEV-only post-native recovery. This is NOT another no-effect reclaim.
// Authentic independent custodian + separate Owner + producer. Two default-off
// flags: one for receipt preparation; another for the one-shot atomic claim.
import type {Router,Request,Response,RequestHandler} from 'express';
import type {PoolClient} from 'pg';
import {pool} from '@workspace/db';
import {getCompanyIdForWrite,requireAuth} from '../middleware/auth';
import {devBatchRecoveryBatchAllowed} from '../lib/dev-batch-recovery-auth';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_JOB} from '../lib/b00106-noeffect-reclaim.mjs';
import {enabledPostnative,postnativeCustodianIntent,postnativeOwnerIntent,
  postnativeClaimIntent,postnativeReadiness,POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,
  postnativeRefreshCustodianIntent,postnativeRefreshOwnerIntent,
  POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER} from
  '../lib/b00106-postnative-recovery.mjs';
import {inspectB006} from './b00106-noeffect-reclaim';

const bridge='/bridge/dev/batches/'+B006_RECLAIM_BATCH+'/jobs/'+B006_RECLAIM_JOB;
const owner='/autonomous-batches/'+B006_RECLAIM_BATCH+'/jobs/'+B006_RECLAIM_JOB;
function enabled() {
 return enabledPostnative(process.env)&&devBatchRecoveryBatchAllowed(process.env,B006_RECLAIM_BATCH);
}
// Re-evaluate evidence age AFTER inspectB006 acquired row locks. The initial
// transaction clock can become stale if competing custodian/Owner requests wait.
async function freshGuardClock(c:PoolClient):Promise<number>{
 const row=(await c.query('SELECT clock_timestamp() AS at')).rows[0];
 const date=row?.at;
 if(!(date instanceof Date)||!Number.isFinite(date.getTime()))
   throw Error('B00106_POSTNATIVE_DB_CLOCK_UNAVAILABLE');
 return date.getTime();
}
function checkOwner(req:Request,res:Response) {
 if(req.user?.role!=='super_admin'){
  res.status(403).json({error:'OWNER_REQUIRED'});return false;
 }
 if(getCompanyIdForWrite(req)!=='default'){
  res.status(404).json({error:'B00106_NOT_FOUND'});return false;
 }
 return true;
}
async function transaction(res:Response,fn:(c:PoolClient)=>Promise<unknown>) {
 if(!enabled()){
  res.status(404).json({error:'B00106_POSTNATIVE_DISABLED'});return;
 }
 const c=await pool.connect().catch(()=>null);
 if(!c){res.status(503).json({error:'B00106_POSTNATIVE_DATABASE_UNAVAILABLE'});return;}
 try {
  await c.query('BEGIN');
  const result=await fn(c);
  await c.query('COMMIT');
  res.json(result);
 }catch(error){
  await c.query('ROLLBACK').catch(()=>undefined);
  const e=error as Error&{code?:string,httpStatus?:number};
  const known=/^B00106_POSTNATIVE_[A-Z0-9_]+$/.test(e.message);
  res.status(e.httpStatus??(known||e.code==='23505'?409:503)).json({
   error:known?e.message:e.code==='23505'?'B00106_POSTNATIVE_DUPLICATE_EVENT':'B00106_POSTNATIVE_UNAVAILABLE'
  });
 }finally{c.release();}
}
export function attachB006PostnativeRoutes(router:Router,
 {requireProducer,requireCustodian}:{requireProducer:RequestHandler,requireCustodian:RequestHandler}) {
 router.get(owner+'/postnative-readiness',requireAuth,async(req:Request,res:Response)=>{
  if(!checkOwner(req,res))return;
  if(!enabled()){
   res.json({enabled:false,readiness:'POSTNATIVE_DISABLED',bridgeJobId:B006_RECLAIM_BRIDGE});return;
  }
  await transaction(res,async c=>{
   const {row,events,at}=await inspectB006(c);
   return postnativeReadiness(row,events,at);
  });
 });
 router.post(bridge+'/postnative-custodian-verify',requireCustodian,async(req:Request,res:Response)=>{
  await transaction(res,async c=>{
   const {row,events,at}=await inspectB006(c);
   const result=postnativeCustodianIntent(row,events,req.body,await freshGuardClock(c));
   const receipt=await c.query(
    "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
    "VALUES($1,$2,$3,'cst-dev-independent-source-verifier',$4::jsonb,clock_timestamp()) RETURNING id",
    [B006_RECLAIM_BRIDGE,'b00106-postnative-blocked-verified:'+B006_RECLAIM_BRIDGE,
     POSTNATIVE_CUSTODIAN,JSON.stringify(result.attestation)]);
   return {recorded:true,receiptId:receipt.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE,
     authorization:'CUSTODIAN_EVIDENCE_ONLY',grantsClaim:false,grantsExecution:false,grantsAck:false};
  });
 });
 router.post(owner+'/postnative-owner-approve',requireAuth,async(req:Request,res:Response)=>{
  if(!checkOwner(req,res))return;
  await transaction(res,async c=>{
   const {row,events,at}=await inspectB006(c);
   const valid=postnativeOwnerIntent(row,events,req.body,await freshGuardClock(c));
   const receipt=await c.query(
    "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
    "VALUES($1,$2,$3,'OWNER',$4::jsonb,clock_timestamp()) RETURNING id",
    [B006_RECLAIM_BRIDGE,'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,
      POSTNATIVE_OWNER,JSON.stringify({
       thirdClaimReceiptId:valid.third.id,custodianReceiptId:valid.custodian.id,
       evidenceSha256:valid.custodian.payload.evidenceSha256,
       ownerId:String(req.user?.id??'')
      })]);
   return {recorded:true,receiptId:receipt.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE,
     authorization:'OWNER_ONLY_NO_LEASE_OR_WORKER'};
  });
 });
 // Preserve the old 10 events; this is a distinct, single bounded renewal
 // of an EXPIRED independent custodian+Owner pair. It does not issue a lease.
 router.post(bridge+'/postnative-refresh-custodian-verify',requireCustodian,async(req:Request,res:Response)=>{
  await transaction(res,async c=>{
   const {row,events,at}=await inspectB006(c);
   const valid=postnativeRefreshCustodianIntent(row,events,req.body,await freshGuardClock(c));
   const receipt=await c.query(
    "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
    "VALUES($1,$2,$3,'cst-dev-independent-source-verifier',$4::jsonb,clock_timestamp()) RETURNING id",
    [B006_RECLAIM_BRIDGE,'b00106-postnative-custodian-refreshed-once:'+B006_RECLAIM_BRIDGE,
      POSTNATIVE_REFRESH_CUSTODIAN,JSON.stringify(valid.attestation)]);
   return {recorded:true,receiptId:receipt.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE,
     authorization:'REFRESHED_CUSTODIAN_EVIDENCE_ONLY',
     grantsClaim:false,grantsExecution:false,grantsAck:false};
  });
 });
 // The Owner must sign in again and explicitly accept THIS renewed receipt.
 router.post(owner+'/postnative-owner-reapprove',requireAuth,async(req:Request,res:Response)=>{
  if(!checkOwner(req,res))return;
  await transaction(res,async c=>{
   const {row,events,at}=await inspectB006(c);
   const valid=postnativeRefreshOwnerIntent(row,events,req.body,await freshGuardClock(c));
   const receipt=await c.query(
    "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
    "VALUES($1,$2,$3,'OWNER',$4::jsonb,clock_timestamp()) RETURNING id",
    [B006_RECLAIM_BRIDGE,'b00106-postnative-owner-reapproved-once:'+B006_RECLAIM_BRIDGE,
      POSTNATIVE_REFRESH_OWNER,JSON.stringify({
       thirdClaimReceiptId:valid.third.id,
       previousOwnerReceiptId:valid.old.owner.id,
       custodianReceiptId:valid.custodian.id,
       evidenceSha256:valid.custodian.payload.evidenceSha256,
       ownerId:String(req.user?.id??'')
      })]);
   return {recorded:true,receiptId:receipt.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE,
     authorization:'RENEWED_OWNER_ONLY_NO_LEASE_OR_WORKER'};
  });
 });
 router.post(bridge+'/postnative-claim',requireProducer,async(req:Request,res:Response)=>{
  if(!enabled()||process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='true'){
   res.status(404).json({error:'B00106_POSTNATIVE_CLAIM_DISABLED'});return;
  }
  await transaction(res,async c=>{
   const {row,events,at}=await inspectB006(c);
   const valid=postnativeClaimIntent(row,events,req.body,await freshGuardClock(c));
   const changed=await c.query(
    "UPDATE ai_task_bridge.jobs SET lease_token=gen_random_uuid(),"+
    "lease_until=clock_timestamp()+interval '900 seconds',updated_at=clock_timestamp() "+
    "WHERE id=$1 AND source='OPENCLAW' AND owner='gpt02-dev' AND status='RUNNING' "+
    "AND lease_token=$2::uuid AND lease_until<clock_timestamp() "+
    "AND callback_id IS NULL AND callback_received_at IS NULL AND result_verified_at IS NULL "+
    "AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.job_events e "+
    "WHERE e.job_id=$1 AND e.kind IN ('WORKER_FAILED','RESULT_RECORDED','CALLBACK_ACK')) "+
    "RETURNING id,owner,status,lease_token,lease_until",
    [B006_RECLAIM_BRIDGE,valid.oldLeaseToken]);
   if(changed.rowCount!==1)throw Error('B00106_POSTNATIVE_ATOMIC_FENCE_MISMATCH');
   const task=changed.rows[0];
   await c.query(
    "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
    "VALUES($1,$2,'JOB_CLAIMED','gpt02-dev',$3::jsonb,clock_timestamp())",
    [B006_RECLAIM_BRIDGE,'claimed:'+task.lease_token,JSON.stringify({
      b006PostNativeBlockedRecovery:true,
      originalNativeRunId:valid.custodian.payload.nativeRunId,
      thirdClaimReceiptId:valid.third.id,
      custodianReceiptId:valid.custodian.id,
      ownerReceiptId:valid.owner.id,
      evidenceSha256:valid.custodian.payload.evidenceSha256,
      protectedReadbackSha256:valid.custodian.payload.protectedReadbackSha256
    })]);
   return {accepted:true,scope:'CST-DEV-B00106-POSTNATIVE-BLOCKED',postNative:true,
     task:{id:task.id,owner:task.owner,status:task.status,
       lease_token:task.lease_token,lease_until:task.lease_until},
     thirdClaimReceiptId:valid.third.id,custodianReceiptId:valid.custodian.id,
     ownerReceiptId:valid.owner.id,
     priorNativeRunId:valid.custodian.payload.nativeRunId};
  });
 });
}
