import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { requireAuth, getCompanyIdForWrite } from '../middleware/auth';
import { supabasePool } from '../lib/supabase-db';
import { assertBatchRecord, type BatchRecord } from '../lib/autonomous-batch-contract';
import { matchServiceSecret } from '../lib/job-bridge-validation';

const router = Router();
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
    const jobs=await supabasePool.query('SELECT job_key,title,status,assigned_worker,ai_task_id,core_task_id,checkpoint,evidence,updated_at FROM autonomous_batch_jobs WHERE batch_id=$1 ORDER BY job_key',[batchId]);
    res.json({batch:batch.rows[0],jobs:jobs.rows});
  }catch{res.status(503).json({error:'BATCH_REGISTRY_NOT_READY'});}
});
// Explicitly link a pre-registered bridge job; no fabricated worker ACK or title matching.
router.post('/autonomous-batches/:id/jobs/:jobKey/bridge-link', requireAuth, async(req:Request,res:Response):Promise<void>=>{
 if(req.user?.role!=='super_admin'){res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return;}
 const batchId=req.params.id,jobKey=req.params.jobKey,bridgeJobId=req.body?.bridgeJobId,callbackId=req.body?.callbackId;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(typeof batchId!=='string'||!uuid.test(batchId)||typeof bridgeJobId!=='string'||!uuid.test(bridgeJobId)||typeof jobKey!=='string'||!jobKey.trim()||typeof callbackId!=='string'||callbackId.length<1||callbackId.length>180){res.status(400).json({error:'INVALID_BRIDGE_LINK'});return;}
 if(!supabasePool){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 const c=await supabasePool.connect().catch(()=>null);if(!c){res.status(503).json({error:'DATABASE_UNAVAILABLE'});return;}
 try{
  await c.query('BEGIN');
  const companyId=getCompanyIdForWrite(req);
  const job=await c.query(`SELECT j.job_key,j.bridge_job_id,j.bridge_callback_id FROM autonomous_batch_jobs j JOIN autonomous_batches b ON b.id=j.batch_id WHERE b.id=$1 AND b.company_id=$2 AND j.job_key=$3 FOR UPDATE OF j`,[batchId,companyId,jobKey]);
  if(!job.rowCount){await c.query('ROLLBACK');res.status(404).json({error:'JOB_NOT_FOUND'});return;}
  const old=job.rows[0];
  if(old.bridge_job_id && (old.bridge_job_id!==bridgeJobId||old.bridge_callback_id!==callbackId)){await c.query('ROLLBACK');res.status(409).json({error:'BRIDGE_LINK_ALREADY_SET'});return;}
  const bridge=await c.query(`SELECT id,source,external_id,status,callback_id FROM ai_task_bridge.jobs WHERE id=$1`,[bridgeJobId]);
  const b=bridge.rows[0];
  if(!b||b.source!=='OPENCLAW'||b.external_id!==`batch:${batchId}:job:${jobKey}`|| (b.callback_id!==null&&b.callback_id!==callbackId)) {await c.query('ROLLBACK');res.status(409).json({error:'BRIDGE_IDENTITY_NOT_VERIFIED'});return;}
  const updated=await c.query(`UPDATE autonomous_batch_jobs SET bridge_job_id=$3,bridge_callback_id=$4,updated_at=now() WHERE batch_id=$1 AND job_key=$2 AND (bridge_job_id IS NULL OR (bridge_job_id=$3 AND bridge_callback_id=$4)) RETURNING job_key,bridge_job_id`,[batchId,jobKey,bridgeJobId,callbackId]);
  await c.query('COMMIT');res.json({linked:true,job:updated.rows[0]});
 }catch(e){await c.query('ROLLBACK').catch(()=>undefined);res.status(503).json({error:'BRIDGE_LINK_UNAVAILABLE'});}finally{c.release();}
});
router.patch('/autonomous-batches/:id/jobs/:jobKey', requireAuth, async (req: Request, res: Response): Promise<void> => {
  if (req.user?.role !== 'super_admin') {res.status(403).json({error:'OWNER_SCOPE_REQUIRED'});return;}
  const batchId=req.params.id, jobKey=req.params.jobKey;
  if(typeof batchId!=='string'|| !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)||typeof jobKey!=='string'||!jobKey.trim()) {res.status(400).json({error:'INVALID_JOB_ID'});return;}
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
