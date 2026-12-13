import { Router, type Request, type Response } from 'express';
import { attachB005OwnerRoutes } from './b00105-failed-recovery';
import { attachB006OwnerRoutes } from './b00106-openai-solution';
import { isB006, B006_BATCH, B006_JOB } from '../lib/b00106-openai-solution.mjs';
import { isB005 } from '../lib/b00105-failed-recovery.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { requireAuth, getCompanyIdForWrite } from '../middleware/auth';
import { supabasePool } from '../lib/supabase-db';
import { assertBatchRecord, type BatchRecord } from '../lib/autonomous-batch-contract';
import { matchServiceSecret, isReservedB00106SuccessorBridge } from '../lib/job-bridge-validation';
import { evaluateVerifiedAutonomousBatchAcceptance } from '../lib/verified-autonomous-batch-accept.mjs';
import { isB00104, B00104_NORMAL_WORKER, B00104_RECOVERY_WORKER, parseControlledCheckpoint, checkpointInputHash, makeCheckpointProof, readCheckpointProof, validateFunctionalSummary } from '../lib/b00104-worker-evidence.mjs';

// Reserved job family: ordinary batch routes must never admit a new B001-06 scope.
const reservedB006JobKey = (value: unknown): boolean =>
  typeof value === 'string' && value.trim().toUpperCase() === B006_JOB;
const router = Router();
attachB005OwnerRoutes(router);
attachB006OwnerRoutes(router);
// Scoped DEV readback for OpenClaw; not an Owner JWT or a write credential.
router.get('/autonomous-batches/dev/worker-readback/:id',async(req:Request,res:Response):Promise<void>=>{
 const id=req.params.id;
 if(process.env.APP_ENV==='production'||process.env.AI_TASK_DEV_BATCH_WORKER_READ_ENABLED!=='true'||
   !process.env.AI_TASK_DEV_BATCH_WORKER_ID||id!==process.env.AI_TASK_DEV_BATCH_WORKER_ID){res.status(404).json({error:'DEV_READBACK_DISABLED'});return;}
 // Dedicated read-only secret: never accept the producer or receiver ACK token here.
 const expected=process.env.AI_TASK_DEV_BATCH_READ_TOKEN;
 if(!expected||expected.length<32){res.status(503).json({error:'READBACK_CREDENTIAL_NOT_CONFIGURED'});return;}
 const authorization=req.headers.authorization??'';
 if(!matchServiceSecret(expected,authorization.startsWith('Bearer ')?authorization.slice(7):undefined)){
  res.status(401).json({error:'SERVICE_AUTH_REQUIRED'});return;
 }
 if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 try{
  const batch=await supabasePool.query('SELECT id,label,company_id FROM autonomous_batches WHERE id=$1 AND company_id=$2',[id,'default']);
  if(!batch.rowCount){res.status(404).json({error:'BATCH_NOT_FOUND'});return;}
  const jobs=await supabasePool.query('SELECT job_key,status,checkpoint,evidence,bridge_job_id,updated_at FROM autonomous_batch_jobs WHERE batch_id=$1 ORDER BY job_key',[id]);
  res.json({batch:batch.rows[0],jobs:jobs.rows});
 }catch{res.status(503).json({error:'READBACK_UNAVAILABLE'});}
});
router.get('/autonomous-batches', requireAuth, async (req: Request, res: Response): Promise<void> => {
  if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
  try {
    const companyId=getCompanyIdForWrite(req);
    const result=await supabasePool.query(`SELECT b.id,b.label,b.created_at,count(j.job_key)::integer AS job_count,count(j.job_key) FILTER(WHERE j.status='PASS')::integer AS pass_count FROM autonomous_batches b LEFT JOIN autonomous_batch_jobs j ON j.batch_id=b.id WHERE b.company_id=$1 GROUP BY b.id,b.label,b.created_at ORDER BY b.created_at DESC LIMIT 100`,[companyId]);
    res.json(result.rows);
  }catch{res.status(503).json({error:'BATCH_REGISTRY_NOT_READY'});}
});
router.post('/autonomous-batches', requireAuth, async (req: Request, res: Response): Promise<void> => {
  if (req.user?.role !== 'super_admin') { res.status(403).json({error:'OWNER_SCOPE_REQUIRED'}); return; }
  const companyId = getCompanyIdForWrite(req);
  const label = req.body?.label;
  const jobs = req.body?.jobs;
  if (typeof label !== 'string' || !Array.isArray(jobs) || jobs.length < 1 || jobs.length > 50 || jobs.some((j: unknown) => typeof j !== 'object' || j === null || typeof (j as {jobKey?:unknown}).jobKey !== 'string' || typeof (j as {title?:unknown}).title !== 'string')) {res.status(400).json({error:'INVALID_BATCH_PAYLOAD'});return;}
  if (jobs.some((j: {jobKey:string}) => reservedB006JobKey(j.jobKey))) {res.status(409).json({error:'B00106_DEDICATED_REGISTRATION_REQUIRED'});return;}
  const batch: BatchRecord = {batchId:randomUUID(),label,companyId,jobs:jobs.map((j:{jobKey:string;title:string})=>({jobKey:j.jobKey,title:j.title,status:'PENDING',assignedWorker:null,aiTaskId:null,coreTaskId:null,checkpoint:null,evidence:[]}))};
  try {assertBatchRecord(batch);} catch(e) {res.status(400).json({error:String(e)});return;}
  if (!supabasePool) {res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
  const client = await supabasePool.connect();
  try {
    await client.query('BEGIN');
    const inserted = await client.query('INSERT INTO autonomous_batches(id,company_id,label) VALUES($1,$2,$3) ON CONFLICT(company_id,label) DO NOTHING RETURNING id',[batch.batchId,companyId,label]);
    if (!inserted.rowCount) {await client.query('ROLLBACK');res.status(409).json({error:'BATCH_ALREADY_EXISTS'});return;}
    for (const j of batch.jobs) await client.query('INSERT INTO autonomous_batch_jobs(batch_id,job_key,title,status) VALUES($1,$2,$3,$4)',[batch.batchId,j.jobKey,j.title,j.status]);
    await client.query('COMMIT');res.status(201).json(batch);
  } catch(e) {await client.query('ROLLBACK');res.status(503).json({error:'BATCH_REGISTRY_NOT_READY'});} finally {client.release();}
});
router.get('/autonomous-batches/:id',requireAuth,async(req:Request,res:Response):Promise<void>=>{
  const batchId = req.params.id;
  if(typeof batchId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)){res.status(400).json({error:'INVALID_BATCH_UUID'});return;}
  if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
  try {
    const companyId=getCompanyIdForWrite(req);
    const batch=await supabasePool.query('SELECT id,label,company_id,created_at FROM autonomous_batches WHERE id=$1 AND company_id=$2',[batchId,companyId]);
    if(!batch.rowCount){res.status(404).json({error:'BATCH_NOT_FOUND'});return;}
    const jobs=await supabasePool.query('SELECT job_key,title,status,assigned_worker,ai_task_id,core_task_id,checkpoint,evidence,bridge_job_id,bridge_callback_id,updated_at FROM autonomous_batch_jobs WHERE batch_id=$1 ORDER BY job_key',[batchId]);
    res.json({batch:batch.rows[0],jobs:jobs.rows});
  }catch{res.status(503).json({error:'BATCH_REGISTRY_NOT_READY'});}
});
// Explicitly link a pre-registered bridge job; no fabricated worker ACK or title matching.
router.post('/autonomous-batches/:id/jobs/:jobKey/bridge-link', requireAuth, async(req:Request,res:Response):Promise<void>=>{
 if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return;}
 const batchId=req.params.id,jobKey=req.params.jobKey,bridgeJobId=req.body?.bridgeJobId,callbackId=req.body?.callbackId;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(typeof batchId!=='string'||!uuid.test(batchId)||typeof bridgeJobId!=='string'||!uuid.test(bridgeJobId)||typeof jobKey!=='string'||!jobKey.trim()||typeof callbackId!=='string'||callbackId.length<1||callbackId.length>180){res.status(400).json({error:'INVALID_BRIDGE_LINK'});return;}
 if(reservedB006JobKey(jobKey)&&!isB006(batchId,jobKey)){res.status(409).json({error:'B00106_DEDICATED_REGISTRATION_REQUIRED'});return;}
 if(isB006(batchId,jobKey)&&(batchId!==B006_BATCH||callbackId!=='b00106-owner-'+bridgeJobId)){res.status(400).json({error:'B00106_CANONICAL_SCOPE_REQUIRED'});return;}
 if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 const c=await supabasePool.connect().catch(()=>null);if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 try{
  await c.query('BEGIN');
  const companyId=getCompanyIdForWrite(req);
  const job=await c.query(`SELECT j.job_key,j.bridge_job_id,j.bridge_callback_id FROM autonomous_batch_jobs j JOIN autonomous_batches b ON b.id=j.batch_id WHERE b.id=$1 AND b.company_id=$2 AND j.job_key=$3 FOR UPDATE OF j`,[batchId,companyId,jobKey]);
  if(!job.rowCount){await c.query('ROLLBACK');res.status(404).json({error:'JOB_NOT_FOUND'});return;}
  const old=job.rows[0];
  if(old.bridge_job_id && (old.bridge_job_id!==bridgeJobId||old.bridge_callback_id!==callbackId)){await c.query('ROLLBACK');res.status(409).json({error:'BRIDGE_LINK_ALREADY_SET'});return;}
  const bridge=await c.query(`SELECT id,source,external_id,status,callback_id,idempotency_key FROM ai_task_bridge.jobs WHERE id=$1`,[bridgeJobId]);
  const b=bridge.rows[0];
  if(isReservedB00106SuccessorBridge(b)){await c.query('ROLLBACK');res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;}
  if(!b||b.source!=='OPENCLAW'||b.external_id!==`batch:${batchId}:job:${jobKey}`|| (b.callback_id!==null&&b.callback_id!==callbackId)) {await c.query('ROLLBACK');res.status(409).json({error:'BRIDGE_IDENTITY_NOT_VERIFIED'});return;}
  const updated=await c.query(`UPDATE autonomous_batch_jobs SET bridge_job_id=$3,bridge_callback_id=$4,updated_at=now() WHERE batch_id=$1 AND job_key=$2 AND (bridge_job_id IS NULL OR (bridge_job_id=$3 AND bridge_callback_id=$4)) RETURNING job_key,bridge_job_id`,[batchId,jobKey,bridgeJobId,callbackId]);
  await c.query('COMMIT');res.json({linked:true,job:updated.rows[0]});
 }catch(e){await c.query('ROLLBACK').catch(()=>undefined);res.status(503).json({error:'BRIDGE_LINK_UNAVAILABLE'});}finally{c.release();}
});

// A controlled PARTIAL is admitted only after normal dispatch, lease and actual Owner-observed work.
router.post('/autonomous-batches/:id/jobs/:jobKey/worker-checkpoint', requireAuth, async(req:Request,res:Response):Promise<void>=>{
 if(process.env.NODE_ENV!=='development'||process.env.APP_ENV==='production'){res.status(404).json({error:'DEV_ONLY'});return;}
 if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return;}
 const batchId=req.params.id,jobKey=req.params.jobKey;
 if(!isB00104(batchId,jobKey)){res.status(404).json({error:'B00104_SCOPE_REQUIRED'});return;}
 const {bridgeJobId,callbackId,expectedUpdatedAt,workerRun}=req.body??{};
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
 if(typeof bridgeJobId!=='string'||!uuid.test(bridgeJobId)||typeof callbackId!=='string'||!callbackId.trim()||callbackId.length>180||
    typeof expectedUpdatedAt!=='string'||!Number.isFinite(Date.parse(expectedUpdatedAt))){
  res.status(400).json({error:'INVALID_WORKER_CHECKPOINT'});return;
 }
 const scope={batchId:String(batchId),jobKey:String(jobKey),bridgeJobId,callbackId};
 let parsed;
 try{parsed=parseControlledCheckpoint(workerRun,scope);}catch(e){res.status(400).json({error:(e as Error).message});return;}
 if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 const c=await supabasePool.connect().catch(()=>null);if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 try{
  await c.query('BEGIN');
  const companyId=getCompanyIdForWrite(req);
  const found=await c.query("SELECT j.status,j.checkpoint,j.evidence,j.bridge_job_id,j.bridge_callback_id,j.updated_at FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id WHERE a.id=$1 AND a.company_id=$2 AND a.company_id='default' AND j.job_key=$3 FOR UPDATE OF j",[batchId,companyId,jobKey]);
  const job=found.rows[0];
  if(!job){await c.query('ROLLBACK');res.status(404).json({error:'JOB_NOT_FOUND'});return;}
  if(job.bridge_job_id!==bridgeJobId||job.bridge_callback_id!==callbackId){
   await c.query('ROLLBACK');res.status(409).json({error:'B00104_WORKER_CORRELATION_MISMATCH'});return;
  }
  if(job.status==='PARTIAL'){
   let proof;try{proof=readCheckpointProof(job.evidence,scope);}catch{}
   if(proof?.inputHash===checkpointInputHash(parsed.workerRun,scope)){
    await c.query('COMMIT');res.json({recorded:true,duplicate:true,jobKey,status:'PARTIAL',runId:parsed.workerRun.runId,
      checkpointProofHash:proof.checkpointProofHash,evidenceCount:job.evidence.length,updatedAt:job.updated_at});return;
   }
   await c.query('ROLLBACK');res.status(409).json({error:'B00104_DIFFERENT_CHECKPOINT_ALREADY_RECORDED'});return;
  }
  if(!['PENDING','RUNNING'].includes(job.status)||new Date(job.updated_at).getTime()!==Date.parse(expectedUpdatedAt)){
   await c.query('ROLLBACK');res.status(409).json({error:'BATCH_STATE_CHANGED'});return;
  }
  const bridge=await c.query('SELECT id,source,external_id,status,owner,lease_token,callback_id,result_verified_at,callback_received_at FROM ai_task_bridge.jobs WHERE id=$1 FOR UPDATE',[bridgeJobId]);
  const b=bridge.rows[0];
  const dispatched=await c.query("SELECT 1 FROM autonomous_batch_dispatch_outbox WHERE batch_id=$1 AND job_key=$2 AND status='DELIVERED'",[batchId,jobKey]);
  if(!b||b.source!=='OPENCLAW'||b.external_id!=='batch:'+batchId+':job:'+jobKey||
     !['RUNNING','SUSPECTED_STALL'].includes(b.status)||b.owner!==B00104_NORMAL_WORKER||!b.lease_token||
     b.callback_id||b.result_verified_at||b.callback_received_at||dispatched.rowCount!==1){
   await c.query('ROLLBACK');res.status(409).json({error:'B00104_NORMAL_WORKER_CLAIM_REQUIRED'});return;
  }
  const normal=await c.query("SELECT id,sender,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 AND event_id=$2 AND kind='JOB_CLAIMED' AND sender=$3",[bridgeJobId,'claimed:'+b.lease_token,B00104_NORMAL_WORKER]);
  const finals=await c.query("SELECT 1 FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind IN ('RESULT_RECORDED','CALLBACK_ACK') LIMIT 1",[bridgeJobId]);
  if(normal.rowCount!==1||finals.rowCount!==0||!Array.isArray(job.evidence)||job.evidence.some((x:unknown)=>typeof x!=='string')){
   await c.query('ROLLBACK');res.status(409).json({error:'B00104_NORMAL_WORKER_CLAIM_REQUIRED'});return;
  }
  const stamp=await c.query('SELECT clock_timestamp() AS at'),when=new Date(stamp.rows[0].at).toISOString();
  const proof=makeCheckpointProof({workerRun:parsed.workerRun,scope,
    normalClaim:{receiptId:normal.rows[0].id,owner:normal.rows[0].sender,receivedAt:new Date(normal.rows[0].received_at).toISOString()},
    previousCheckpoint:job.checkpoint,recordedAt:when});
  const evidence=[...job.evidence,JSON.stringify(proof),...parsed.report.evidence];
  const checkpoint='CONTROLLED_PARTIAL at '+when+'; actual run '+parsed.workerRun.runId+'. Completed: '+parsed.report.completedStep+' Remaining: '+parsed.report.remainingStep;
  const updated=await c.query("UPDATE autonomous_batch_jobs SET status='PARTIAL',checkpoint=$3,evidence=$4::jsonb,assigned_worker=$5,updated_at=now() WHERE batch_id=$1 AND job_key=$2 RETURNING updated_at",
    [batchId,jobKey,checkpoint,JSON.stringify(evidence),B00104_NORMAL_WORKER]);
  await c.query('COMMIT');
  res.json({recorded:true,duplicate:false,jobKey,status:'PARTIAL',runId:parsed.workerRun.runId,
    checkpointProofHash:proof.checkpointProofHash,evidenceCount:evidence.length,updatedAt:updated.rows[0].updated_at});
 }catch{await c.query('ROLLBACK').catch(()=>undefined);res.status(503).json({error:'WORKER_CHECKPOINT_UNAVAILABLE'});}
 finally{c.release();}
});

/**
 * CST-DEV only: Owner acceptance of an independently verified original bridge.
 * This action reuses existing worker result + receiver ACK, never synthesizes either.
 */
router.post('/autonomous-batches/:id/jobs/:jobKey/accept-verified-bridge', requireAuth, async(req:Request,res:Response):Promise<void>=>{
 if(process.env.APP_ENV==='production'||process.env.NODE_ENV==='production'){
  res.status(404).json({error:'DEV_ONLY'});return;
 }
 if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return;}
 const batchId=req.params.id,jobKey=req.params.jobKey;
 const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
 if(typeof batchId!=='string'||!uuid.test(batchId)||typeof jobKey!=='string'||!/^B[0-9]{3}-[0-9]{2}$/.test(jobKey)){
  res.status(400).json({error:'INVALID_BATCH_JOB_ID'});return;
 }
 if(reservedB006JobKey(jobKey)){res.status(409).json({error:'B00106_DEDICATED_ACCEPTANCE_REQUIRED'});return;}
 if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 const c=await supabasePool.connect().catch(()=>null);
 if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 try{
  await c.query('BEGIN');
  const companyId=getCompanyIdForWrite(req);
  const rows=await c.query(`SELECT j.job_key,j.title,j.status,j.checkpoint,j.evidence,j.assigned_worker,
    j.bridge_job_id,j.bridge_callback_id,b.company_id
    FROM autonomous_batch_jobs j JOIN autonomous_batches b ON b.id=j.batch_id
    WHERE b.id=$1 AND b.company_id=$2 AND j.job_key=$3 FOR UPDATE OF j`,[batchId,companyId,jobKey]);
  const job=rows.rows[0];
  if(!job){await c.query('ROLLBACK');res.status(404).json({error:'JOB_NOT_FOUND'});return;}
  if(!job.bridge_job_id || !job.bridge_callback_id){
   await c.query('ROLLBACK');res.status(409).json({error:'VERIFIED_BRIDGE_LINK_REQUIRED'});return;
  }
  const found=await c.query(`SELECT id,source,external_id,status,owner,callback_id,
    result_verified_at,callback_received_at,result_summary,lease_token,idempotency_key
    FROM ai_task_bridge.jobs WHERE id=$1 FOR SHARE`,[job.bridge_job_id]);
  const bridge=found.rows[0]??null;
  if(isReservedB00106SuccessorBridge(bridge)){await c.query('ROLLBACK');res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;}
  if(!bridge){await c.query('ROLLBACK');res.status(409).json({error:'ORIGINAL_BRIDGE_NOT_FOUND'});return;}
  const receipt=await c.query(`SELECT
    COUNT(*) FILTER(WHERE kind='RESULT_RECORDED' AND payload->>'callbackId'=$2 AND sender=$3)::integer AS result_count,
    COUNT(*) FILTER(WHERE kind='CALLBACK_ACK' AND payload->>'callbackId'=$2 AND sender<>$3)::integer AS ack_count,
    COUNT(*) FILTER(WHERE kind='RESULT_RECORDED')::integer AS all_results,
    COUNT(*) FILTER(WHERE kind='CALLBACK_ACK')::integer AS all_acks
    FROM ai_task_bridge.job_events WHERE job_id=$1`,
    [bridge.id,job.bridge_callback_id,bridge.owner]);
  const counts=receipt.rows[0];
  const events={resultCount:Number(counts?.result_count),ackCount:Number(counts?.ack_count),
    receiverIndependent:counts?.ack_count===1 && counts?.all_acks===1 && counts?.all_results===1};
  const verified=evaluateVerifiedAutonomousBatchAcceptance({
   devOnly:true,batchId,jobKey,tenant:job.company_id,companyId,
   batchStatus:job.status,evidence:job.evidence,bridgeJobId:job.bridge_job_id,
   bridgeCallbackId:job.bridge_callback_id,bridge,events
  });
  // This specific audit must retain its original DELL run provenance; the
  // historical PC worker probe cannot satisfy this acceptance.
  if(!verified.allowed || (jobKey==='B001-01' && (
     bridge.callback_id!=='b00101-dell-audit-48b344a8-e27f-4ec5-a67b-bda036229960' ||
     typeof bridge.result_summary!=='string' ||
     !bridge.result_summary.includes('AUDIT_COMPLETE') ||
     !bridge.result_summary.includes('48b344a8-e27f-4ec5-a67b-bda036229960')))){
   await c.query('ROLLBACK');
   res.status(409).json({error:'SOURCE_RECEIPT_NOT_VERIFIED',reason:verified.reason});return;
  }
  if(isB00104(batchId,jobKey)){
   if(req.body?.acceptanceKind!=='FUNCTIONAL'){
    await c.query('ROLLBACK');res.status(409).json({error:'B00104_FUNCTIONAL_ACCEPTANCE_REQUIRED'});return;
   }
   let proof,result;
   try{
    proof=readCheckpointProof(job.evidence,{batchId,jobKey,bridgeJobId:bridge.id,callbackId:job.bridge_callback_id});
    result=validateFunctionalSummary(bridge.result_summary,proof);
   }catch(e){await c.query('ROLLBACK');res.status(409).json({error:'B00104_FUNCTIONAL_EVIDENCE_REQUIRED',reason:(e as Error).message});return;}
   const sources=await c.query("SELECT id,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind IN ('JOB_CLAIMED','RESULT_RECORDED','CALLBACK_ACK')",[bridge.id]);
   const normal=sources.rows.find(e=>e.id===proof.normalClaim.receiptId);
   const recovery=sources.rows.find(e=>e.event_id==='recovery-claimed:'+bridge.lease_token);
   const workerResult=sources.rows.find(e=>e.kind==='RESULT_RECORDED');
   const receiverAck=sources.rows.find(e=>e.kind==='CALLBACK_ACK');
   const resultHash=createHash('sha256').update(JSON.stringify([batchId,jobKey,B00104_RECOVERY_WORKER,bridge.lease_token,bridge.callback_id,bridge.result_summary])).digest('hex');
   const receiptChain=bridge.owner===B00104_RECOVERY_WORKER&&
    normal?.kind==='JOB_CLAIMED'&&normal.sender===B00104_NORMAL_WORKER&&normal.event_id.startsWith('claimed:')&&normal.payload?.recovery!==true&&
    new Date(normal.received_at).toISOString()===proof.normalClaim.receivedAt&&
    new Date(normal.received_at).getTime()<=Date.parse(proof.recordedAt)&&
    recovery?.kind==='JOB_CLAIMED'&&recovery.sender===B00104_RECOVERY_WORKER&&recovery.payload?.recovery===true&&
    recovery.payload?.batchId===batchId&&recovery.payload?.jobKey===jobKey&&new Date(recovery.received_at).getTime()>=Date.parse(proof.recordedAt)&&
    workerResult?.event_id==='recovery-result:'+result.runId&&workerResult.sender===B00104_RECOVERY_WORKER&&
    workerResult.payload?.recovery===true&&workerResult.payload?.callbackId===bridge.callback_id&&workerResult.payload?.resultHash===resultHash&&
    new Date(workerResult.received_at).getTime()>=new Date(recovery.received_at).getTime()&&
    receiverAck?.sender!==B00104_NORMAL_WORKER&&receiverAck?.sender!==B00104_RECOVERY_WORKER&&
    receiverAck?.payload?.callbackId===bridge.callback_id&&new Date(receiverAck.received_at).getTime()>=new Date(workerResult.received_at).getTime();
   if(!receiptChain){await c.query('ROLLBACK');res.status(409).json({error:'B00104_FUNCTIONAL_RECEIPTS_REQUIRED'});return;}
   if(job.status==='PASS'){
    if(typeof job.checkpoint!=='string'||!job.checkpoint.startsWith('FUNCTIONAL_COMPLETE ')){
     await c.query('ROLLBACK');res.status(409).json({error:'B00104_FUNCTIONAL_ACCEPTANCE_HISTORY_REQUIRED'});return;
    }
    await c.query('COMMIT');res.json({accepted:true,alreadyAccepted:true,jobKey,status:'PASS',acceptanceKind:'FUNCTIONAL'});return;
   }
   if(job.status!=='PARTIAL'){await c.query('ROLLBACK');res.status(409).json({error:'B00104_CONTROLLED_PARTIAL_REQUIRED'});return;}
   const when=new Date().toISOString();
   const functionalEvidence={kind:'B00104_FUNCTIONAL_ACCEPTANCE',acceptedAt:when,checkpointProofHash:proof.checkpointProofHash,
     initialRunId:proof.workerRun.runId,recoveryRunId:result.runId,sourceCommit:result.sourceCommit,
     resultReceiptId:workerResult.id,ackReceiptId:receiverAck.id,receiver:receiverAck.sender,
     evidenceFile:result.evidenceFile,nativeReceiptFile:result.nativeReceiptFile,checks:result.checks};
   const evidence=[...job.evidence,JSON.stringify(functionalEvidence),
     '[Verified '+when+'] Controlled PARTIAL resumed by actual DELL worker under a separate recovery lease; original checkpoint and evidence retained. One correlated recovery RESULT_RECORDED and one independently authenticated receiver CALLBACK_ACK.'];
   const checkpoint='FUNCTIONAL_COMPLETE at '+when+'; controlled PARTIAL run '+proof.workerRun.runId+' resumed by '+result.runId+
     '; checkpoint proof '+proof.checkpointProofHash+'; independent receiver '+receiverAck.sender+'. Previous checkpoint: '+job.checkpoint;
   const update=await c.query("UPDATE autonomous_batch_jobs SET status='PASS',checkpoint=$3,evidence=$4::jsonb,assigned_worker=$5,updated_at=now() WHERE batch_id=$1 AND job_key=$2 AND status='PARTIAL' AND bridge_job_id=$6 RETURNING updated_at",
     [batchId,jobKey,checkpoint,JSON.stringify(evidence),B00104_RECOVERY_WORKER,bridge.id]);
   if(update.rowCount!==1){await c.query('ROLLBACK');res.status(409).json({error:'BATCH_STATE_CHANGED'});return;}
   await c.query('COMMIT');res.json({accepted:true,alreadyAccepted:false,jobKey,status:'PASS',acceptanceKind:'FUNCTIONAL',
     receiptVerified:true,checkpointProofHash:proof.checkpointProofHash,evidenceCount:evidence.length,updatedAt:update.rows[0].updated_at});return;
  }
  if(job.status==='PASS'){
   await c.query('COMMIT');
   res.json({accepted:true,alreadyAccepted:true,jobKey,status:'PASS'});return;
  }
  const historical=job.evidence as string[];
  const when=new Date().toISOString();
  const newEvidence=[
   ...historical,
   `[Verified ${when}] Original bridge ${bridge.id} COMPLETED, callback ${bridge.callback_id}; one real worker RESULT_RECORDED, one independently authenticated receiver CALLBACK_ACK.`,
   `[Verified ${when}] Receiver result_verified_at=${new Date(bridge.result_verified_at).toISOString()}, callback_received_at=${new Date(bridge.callback_received_at).toISOString()}; worker findings remain in source report.`,
   `[Owner ${when}] Accepted only audit deliverable through authenticated DEV Super Admin and guarded server receipt verification; historical evidence preserved. No PROD or other batch status changes.`
  ];
  const old=typeof job.checkpoint==='string'?job.checkpoint:'';
  const checkpoint=`AUDIT_COMPLETE_WITH_FINDINGS accepted by Owner at ${when}; original bridge ${bridge.id}, callback ${bridge.callback_id}, verified receiver ACK. Operational findings remain open. Previous checkpoint: ${old}`;
  const updated=await c.query(`UPDATE autonomous_batch_jobs SET status='PASS',checkpoint=$4,
    evidence=$5::jsonb,updated_at=now() WHERE batch_id=$1 AND job_key=$2 AND status IN ('PENDING','PARTIAL')
    AND bridge_job_id=$3 RETURNING job_key,status,updated_at`,
    [batchId,jobKey,bridge.id,checkpoint,JSON.stringify(newEvidence)]);
  if(updated.rowCount!==1){
   await c.query('ROLLBACK');res.status(409).json({error:'BATCH_STATE_CHANGED'});return;
  }
  await c.query('COMMIT');
  res.json({accepted:true,alreadyAccepted:false,jobKey,status:'PASS',
   evidenceCount:newEvidence.length,receiptVerified:true,updatedAt:updated.rows[0].updated_at});
 }catch(e){
  await c.query('ROLLBACK').catch(()=>undefined);
  res.status(503).json({error:'VERIFIED_ACCEPTANCE_UNAVAILABLE'});
 }finally{c.release();}
});

router.patch('/autonomous-batches/:id/jobs/:jobKey', requireAuth, async (req: Request, res: Response): Promise<void> => {
  if (req.user?.role !== 'super_admin') {res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return;}
  const batchId=req.params.id, jobKey=req.params.jobKey;
  if(typeof batchId!=='string'|| !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)||typeof jobKey!=='string'||!jobKey.trim()) {res.status(400).json({error:'INVALID_JOB_ID'});return;}
  // B004 progress and PASS require the dedicated source-proof paths; generic PATCH cannot erase proof history.
  if(isB00104(batchId,jobKey)){res.status(409).json({error:'B00104_GUARDED_PROGRESS_REQUIRED'});return;}
  if(isB005(batchId,jobKey)){res.status(409).json({error:'B00105_GUARDED_PROGRESS_REQUIRED'});return;}
  if(reservedB006JobKey(jobKey)){res.status(409).json({error:'B00106_GUARDED_PROGRESS_REQUIRED'});return;}
  const {status,checkpoint,evidence,assignedWorker}=req.body??{};
  if(!['PENDING','RUNNING','PARTIAL','FAILED','BLOCKED','PASS'].includes(status)||!Array.isArray(evidence)||evidence.some((e:unknown)=>typeof e!=='string')||(status==='PASS'&&evidence.length===0)|| (checkpoint!==undefined&&checkpoint!==null&&typeof checkpoint!=='string')||(assignedWorker!==undefined&&assignedWorker!==null&&typeof assignedWorker!=='string')) {res.status(400).json({error:'INVALID_JOB_PROGRESS'});return;}
  if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
  try {
    const companyId=getCompanyIdForWrite(req);
    const result=await supabasePool.query(`UPDATE autonomous_batch_jobs AS j SET status=$3,checkpoint=$4,evidence=$5::jsonb,assigned_worker=$6,updated_at=now() FROM autonomous_batches AS b WHERE j.batch_id=b.id AND b.id=$1 AND b.company_id=$2 AND j.job_key=$7 RETURNING j.job_key,j.status,j.updated_at`,[batchId,companyId,status,checkpoint??null,JSON.stringify(evidence),assignedWorker??null,jobKey]);
    if(!result.rowCount){res.status(404).json({error:'JOB_NOT_FOUND'});return;}
    res.json(result.rows[0]);
  }catch{res.status(503).json({error:'BATCH_REGISTRY_NOT_READY'});}
});
export default router;
