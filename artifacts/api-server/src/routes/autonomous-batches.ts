import { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { requireAuth, getCompanyIdForWrite } from '../middleware/auth';
import { supabasePool } from '../lib/supabase-db';
import { assertBatchRecord, type BatchRecord } from '../lib/autonomous-batch-contract';

const router = Router();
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
export default router;
