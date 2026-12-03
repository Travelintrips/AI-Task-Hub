import type {Router,Request,Response,RequestHandler} from 'express';
import type {PoolClient} from 'pg';
import {pool} from '@workspace/db';
import {requireAuth,getCompanyIdForWrite} from '../middleware/auth';
import {devBatchRecoveryBatchAllowed} from '../lib/dev-batch-recovery-auth';
import {enabledB006Reclaim,verifyCustodianIntent,verifyOwnerIntent,verifyReclaimIntent,
  B006_RECLAIM_BATCH,B006_RECLAIM_JOB,B006_RECLAIM_BRIDGE} from '../lib/b00106-noeffect-reclaim.mjs';

const prefix='/bridge/dev/batches/'+B006_RECLAIM_BATCH+'/jobs/'+B006_RECLAIM_JOB;
const ownerPrefix='/autonomous-batches/'+B006_RECLAIM_BATCH+'/jobs/'+B006_RECLAIM_JOB;
type Row=Record<string,any>;
const deny=(code:string,status=409):never=>{throw Object.assign(new Error('B00106_RECLAIM_'+code),{httpStatus:status});};
const date=(v:any)=>v instanceof Date?v.toISOString():v===null?null:typeof v==='string'?v:null;

export async function inspectB006(c:PoolClient){
  const at=(await c.query('SELECT clock_timestamp() AS at')).rows[0].at as Date;
  const rows=await c.query(
    "SELECT j.batch_id::text,j.job_key,j.status AS batch_status,j.evidence,j.bridge_callback_id AS expected_callback_id,"+
    "b.id::text,b.source,b.external_id,b.status AS bridge_status,b.owner,b.lease_token::text,b.lease_until,"+
    "b.callback_id,b.callback_received_at,b.result_verified_at "+
    "FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id AND a.company_id='default' "+
    "JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id WHERE a.id=$1 AND j.job_key=$2 FOR UPDATE OF j,b",
    [B006_RECLAIM_BATCH,B006_RECLAIM_JOB]
  );
  if(rows.rowCount!==1)deny('ORIGINAL_BRIDGE_NOT_FOUND');
  const row:Row=rows.rows[0];
  row.lease_until=date(row.lease_until);
  row.callback_received_at=date(row.callback_received_at);
  row.result_verified_at=date(row.result_verified_at);
  const previous=await c.query("SELECT status,checkpoint,evidence FROM autonomous_batch_jobs WHERE batch_id=$1 AND job_key='B001-05'",[B006_RECLAIM_BATCH]);
  const p=previous.rows[0];
  if(p?.status!=='PASS'||!String(p?.checkpoint??'').startsWith('FUNCTIONAL_COMPLETE_B00105 ')||
    !Array.isArray(p.evidence)||!p.evidence.some((s:unknown)=>{
      if(typeof s!=='string')return false;
      try{return JSON.parse(s)?.kind==='B00105_FUNCTIONAL_ACCEPTANCE';}catch{return false;}
    }))deny('PREDECESSOR_NOT_VERIFIED');
  const outbox=await c.query("SELECT status FROM autonomous_batch_dispatch_outbox WHERE batch_id=$1 AND job_key=$2",[B006_RECLAIM_BATCH,B006_RECLAIM_JOB]);
  if(outbox.rowCount!==1||outbox.rows[0].status!=='DELIVERED')deny('OUTBOX_NOT_VERIFIED');
  const history=await c.query("SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 12",[B006_RECLAIM_BRIDGE]);
  const events:Row[]=history.rows.map((e:Row)=>({...e,received_at:date(e.received_at)}));
  return {row,events,at:at.getTime()};
}
export async function b006Transaction(res:Response,handler:(c:PoolClient)=>Promise<unknown>){
  if(!enabledB006Reclaim(process.env)||!devBatchRecoveryBatchAllowed(process.env,B006_RECLAIM_BATCH)){res.status(404).json({error:'B00106_RECLAIM_DISABLED'});return;}
  const c=await pool.connect().catch(()=>null);
  if(!c){res.status(503).json({error:'B00106_DATABASE_UNAVAILABLE'});return;}
  try{
    await c.query('BEGIN');
    const outcome=await handler(c);
    await c.query('COMMIT');
    res.json(outcome);
  }catch(error){
    await c.query('ROLLBACK').catch(()=>undefined);
    const e=error as Error&{httpStatus?:number};
    const known=/^B00106_RECLAIM_[A-Z0-9_]+$/.test(e.message);
    res.status(e.httpStatus??(known?409:503)).json({error:known?e.message:'B00106_RECLAIM_UNAVAILABLE'});
  }finally{c.release();}
}
export function attachB006NoEffectReclaimRoutes(router:Router,{requireProducer,requireCustodian}:{requireProducer:RequestHandler,requireCustodian:RequestHandler}){
  // Owner-only readback. Never issues approval, a lease, or native execution.
  router.get(ownerPrefix+'/no-effect-reclaim-readiness',requireAuth,async(req:Request,res:Response)=>{
    if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_REQUIRED'});return;}
    if(getCompanyIdForWrite(req)!=='default'){res.status(404).json({error:'B00106_NOT_FOUND'});return;}
    if(!enabledB006Reclaim(process.env)||!devBatchRecoveryBatchAllowed(process.env,B006_RECLAIM_BATCH)){
      res.json({enabled:false,readiness:'DISABLED',bridgeJobId:B006_RECLAIM_BRIDGE});return;
    }
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      if(row.id!==B006_RECLAIM_BRIDGE)return {enabled:true,readiness:'IDENTITY_MISMATCH'};
      if(events.length===2)return {enabled:true,readiness:'WAITING_CUSTODIAN',bridgeJobId:row.id,checkedAt:new Date(at).toISOString()};
      if(events.length===3){
        const claim=events[1],custodian=events[2];
        try{
          verifyOwnerIntent(row,events,{originalClaimReceiptId:claim.id,
            custodianReceiptId:custodian.id,evidenceSha256:custodian.payload?.evidenceSha256},at);
        }catch{return {enabled:true,readiness:'EVIDENCE_EXPIRED_OR_CHANGED',bridgeJobId:row.id};}
        return {enabled:true,readiness:'READY_OWNER_APPROVAL',bridgeJobId:row.id,
          originalClaimReceiptId:claim.id,custodianReceiptId:custodian.id,
          evidenceSha256:custodian.payload.evidenceSha256,checkedAt:new Date(at).toISOString()};
      }
      if(events.length===4&&events[3].kind==='B00106_NO_EFFECT_OWNER_APPROVED'&&events[3].sender==='OWNER'){
        return {enabled:true,readiness:'OWNER_APPROVED',bridgeJobId:row.id};
      }
      if(events.length===5&&events[4].kind==='JOB_CLAIMED'&&events[4].sender==='gpt02-dev'&&
          events[4].payload?.b006NoEffectReclaim===true&&
          events[4].payload?.originalClaimReceiptId===events[1]?.id&&
          events[4].payload?.custodianReceiptId===events[2]?.id&&
          events[4].payload?.ownerReceiptId===events[3]?.id){
        return {enabled:true,readiness:'LEASE_RECLAIMED',bridgeJobId:row.id};
      }
      return {enabled:true,readiness:'RECONCILIATION_REQUIRED',bridgeJobId:row.id};
    });
  });
  // Independent scoped credential. It attests a verified DELL observation; it cannot claim a lease.
  router.post(prefix+'/no-effect-verify',requireCustodian,async(req:Request,res:Response)=>{
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      const proof=verifyCustodianIntent(row,events,req.body,at);
      const inserted=await c.query(
        "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
        "VALUES($1,$2,'B00106_NO_EFFECT_VERIFIED','cst-dev-independent-source-verifier',$3::jsonb,clock_timestamp()) RETURNING id",
        [B006_RECLAIM_BRIDGE,'b00106-noeffect-verified:'+B006_RECLAIM_BRIDGE,
          JSON.stringify({originalClaimReceiptId:proof.claim.id,originalFenceSha256:proof.oldFenceSha256,
            evidenceSha256:proof.evidenceSha256,instructionSha256:req.body.instructionSha256,
            deviceObservedAt:req.body.deviceObservedAt})]);
      return {recorded:true,receiptId:inserted.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE};
    });
  });
  // Owner approval must come from the actual signed-in Owner/Super Admin session.
  router.post(ownerPrefix+'/no-effect-reclaim-approve',requireAuth,async(req:Request,res:Response)=>{
    if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_REQUIRED'});return;}
    if(getCompanyIdForWrite(req)!=='default'){res.status(404).json({error:'B00106_NOT_FOUND'});return;}
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      const {claim,custodian}=verifyOwnerIntent(row,events,req.body,at);
      const inserted=await c.query(
        "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
        "VALUES($1,$2,'B00106_NO_EFFECT_OWNER_APPROVED','OWNER',$3::jsonb,clock_timestamp()) RETURNING id",
        [B006_RECLAIM_BRIDGE,'b00106-noeffect-owner-approved:'+B006_RECLAIM_BRIDGE,
          JSON.stringify({originalClaimReceiptId:claim.id,custodianReceiptId:custodian.id,
            evidenceSha256:custodian.payload.evidenceSha256,ownerId:String(req.user?.id??'')})]);
      return {recorded:true,receiptId:inserted.rows[0].id,bridgeJobId:B006_RECLAIM_BRIDGE};
    });
  });
  // Producer may claim exactly one new fenced lease only after both approvals.
  router.post(prefix+'/no-effect-reclaim',requireProducer,async(req:Request,res:Response)=>{
    await b006Transaction(res,async c=>{
      const {row,events,at}=await inspectB006(c);
      const verified=verifyReclaimIntent(row,events,req.body,at);
      const updated=await c.query(
        "UPDATE ai_task_bridge.jobs SET lease_token=gen_random_uuid(),lease_until=clock_timestamp()+interval '600 seconds',"+
        "updated_at=clock_timestamp() WHERE id=$1 AND status='RUNNING' AND owner='gpt02-dev' "+
        "AND lease_token=$2::uuid AND lease_until<clock_timestamp() AND callback_id IS NULL AND result_verified_at IS NULL "+
        "AND callback_received_at IS NULL RETURNING id,owner,status,lease_token,lease_until",
        [B006_RECLAIM_BRIDGE,verified.oldLeaseToken]
      );
      if(updated.rowCount!==1)deny('ATOMIC_FENCE_MISMATCH');
      const task=updated.rows[0];
      await c.query(
        "INSERT INTO ai_task_bridge.job_events(job_id,event_id,kind,sender,payload,received_at) "+
        "VALUES($1,$2,'JOB_CLAIMED','gpt02-dev',$3::jsonb,clock_timestamp())",
        [B006_RECLAIM_BRIDGE,'claimed:'+task.lease_token,
          JSON.stringify({b006NoEffectReclaim:true,originalClaimReceiptId:verified.claim.id,
            custodianReceiptId:verified.custodian.id,ownerReceiptId:verified.owner.id,
            evidenceSha256:verified.evidenceSha256})]
      );
      return {accepted:true,reclaim:true,scope:'CST-DEV-B00106-NO-EFFECT-RECOVERY',
        task:{id:task.id,owner:task.owner,status:task.status,lease_token:task.lease_token,lease_until:task.lease_until},
        originalClaimReceiptId:verified.claim.id,custodianReceiptId:verified.custodian.id,ownerReceiptId:verified.owner.id};
    });
  });
}
