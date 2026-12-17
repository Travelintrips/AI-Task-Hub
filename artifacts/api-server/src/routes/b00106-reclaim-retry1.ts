// DEV-only B001-06 one-more-reclaim routes. Distinct from the original
// one-time reclaim; never infer a second authorization from the first Owner click.
import type {Router,Request,Response,RequestHandler} from 'express';
import {getCompanyIdForWrite,requireAuth} from '../middleware/auth';
import {devBatchRecoveryBatchAllowed} from '../lib/dev-batch-recovery-auth';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_JOB} from '../lib/b00106-noeffect-reclaim.mjs';
import {enabledRetry1,retry1CustodianIntent,retry1OwnerIntent,retry1ClaimIntent,
  retry1Readiness,RETRY_VERIFY_KIND,RETRY_OWNER_KIND} from '../lib/b00106-reclaim-retry1.mjs';
import {inspectB006,b006Transaction} from './b00106-noeffect-reclaim';

const prefix='/bridge/dev/batches/'+B006_RECLAIM_BATCH+'/jobs/'+B006_RECLAIM_JOB;
const ownerPrefix='/autonomous-batches/'+B006_RECLAIM_BATCH+'/jobs/'+B006_RECLAIM_JOB;
const disabled=(req:Request,res:Response)=> {
  if(!enabledRetry1(process.env)||
    !devBatchRecoveryBatchAllowed(process.env,B006_RECLAIM_BATCH)) {
    res.status(404).json({error:'B00106_RECLAIM_RETRY_DISABLED'});return true;
  }
  return false;
};
const checkOwner=(req:Request,res:Response)=> {
  if(req.user?.role!=='super_admin') {res.status(403).json({error:'OWNER_REQUIRED'});return false;}
  if(getCompanyIdForWrite(req)!=='default') {res.status(404).json({error:'B00106_NOT_FOUND'});return false;}
  return true;
};
export function attachB006Retry1Routes(router:Router,
 {requireProducer,requireCustodian}:{requireProducer:RequestHandler,requireCustodian:RequestHandler}) {
  router.get(ownerPrefix+'/no-effect-retry1-readiness',requireAuth,async(req:Request,res:Response)=>{
    if(!checkOwner(req,res))return;
    if(!enabledRetry1(process.env)||!devBatchRecoveryBatchAllowed(process.env,B006_RECLAIM_BATCH)) {
      res.json({enabled:false,readiness:'RETRY_DISABLED',bridgeJobId:B006_RECLAIM_BRIDGE});return;
    }
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      return retry1Readiness(row,events,at);
    });
  });
  router.post(prefix+'/no-effect-retry1-verify',requireCustodian,async(req:Request,res:Response)=>{
    if(disabled(req,res))return;
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      const proof=retry1CustodianIntent(row,events,req.body,at);
      const inserted=await c.query(
        "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
        "VALUES($1,$2,$3,'cst-dev-independent-source-verifier',$4::jsonb,clock_timestamp()) RETURNING id",
        [B006_RECLAIM_BRIDGE,'b00106-noeffect-retry1-verified:'+B006_RECLAIM_BRIDGE,
          RETRY_VERIFY_KIND,JSON.stringify({
            originalClaimReceiptId:proof.first.id,currentClaimReceiptId:proof.current.id,
            currentFenceSha256:proof.currentFenceSha256,
            evidenceSha256:proof.evidenceSha256,successorJournalSha256:proof.successorJournalSha256,
            instructionSha256:req.body.instructionSha256,deviceObservedAt:req.body.deviceObservedAt
          })]);
      return {recorded:true,receiptId:inserted.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE};
    });
  });
  router.post(ownerPrefix+'/no-effect-retry1-owner-approve',requireAuth,async(req:Request,res:Response)=>{
    if(!checkOwner(req,res)||disabled(req,res))return;
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      const proof=retry1OwnerIntent(row,events,req.body,at);
      const inserted=await c.query(
        "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
        "VALUES($1,$2,$3,'OWNER',$4::jsonb,clock_timestamp()) RETURNING id",
        [B006_RECLAIM_BRIDGE,'b00106-noeffect-retry1-owner-approved:'+B006_RECLAIM_BRIDGE,
          RETRY_OWNER_KIND,JSON.stringify({
            currentClaimReceiptId:proof.current.id,custodianReceiptId:proof.custodian.id,
            evidenceSha256:proof.custodian.payload.evidenceSha256,ownerId:String(req.user?.id??'')
          })]);
      return {recorded:true,receiptId:inserted.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE};
    });
  });
  router.post(prefix+'/no-effect-retry1-claim',requireProducer,async(req:Request,res:Response)=>{
    if(disabled(req,res))return;
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      const approval=retry1ClaimIntent(row,events,req.body,at);
      const changed=await c.query(
        "UPDATE ai_task_bridge.jobs SET lease_token=gen_random_uuid(),"+
        "lease_until=clock_timestamp()+interval '600 seconds',updated_at=clock_timestamp() "+
        "WHERE id=$1 AND owner='gpt02-dev' AND status='RUNNING' "+
        "AND lease_token=$2::uuid AND lease_until<clock_timestamp() "+
        "AND callback_id IS NULL AND callback_received_at IS NULL AND result_verified_at IS NULL "+
        "RETURNING id,owner,status,lease_token,lease_until",
        [B006_RECLAIM_BRIDGE,approval.oldLeaseToken]);
      if(changed.rowCount!==1)throw Error('B00106_RECLAIM_RETRY_ATOMIC_FENCE_MISMATCH');
      const task=changed.rows[0];
      await c.query(
        "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
        "VALUES($1,$2,'JOB_CLAIMED','gpt02-dev',$3::jsonb,clock_timestamp())",
        [B006_RECLAIM_BRIDGE,'claimed:'+task.lease_token,JSON.stringify({
          b006NoEffectRetry1:true,
          originalClaimReceiptId:approval.first.id,currentClaimReceiptId:approval.current.id,
          custodianReceiptId:approval.custodian.id,ownerReceiptId:approval.owner.id,
          evidenceSha256:approval.custodian.payload.evidenceSha256,
          successorJournalSha256:approval.custodian.payload.successorJournalSha256
        })]);
      return {accepted:true,reclaim:true,scope:'CST-DEV-B00106-RETRY1-NO-EFFECT',
        task:{id:task.id,owner:task.owner,status:task.status,
          lease_token:task.lease_token,lease_until:task.lease_until},
        originalClaimReceiptId:approval.first.id,currentClaimReceiptId:approval.current.id,
        custodianReceiptId:approval.custodian.id,ownerReceiptId:approval.owner.id,
        evidenceSha256:approval.custodian.payload.evidenceSha256,
        attestedSuccessorJournalSha256:approval.custodian.payload.successorJournalSha256};
    });
  });
}
