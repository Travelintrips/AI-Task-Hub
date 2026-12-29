import { Router, type Request, type Response, type NextFunction } from "express";
import { createHash } from "node:crypto";
import { attachB005WorkerRoutes } from "./b00105-failed-recovery";
import { attachB006WorkerRoutes } from "./b00106-openai-solution";
import { createGeneration3BridgeHandler } from "../lib/b00106-generation3-runtime.mjs";
import { createGeneration3ObserverHandler } from "../lib/b00106-generation3-observer-runtime.mjs";
import { createB00106SuccessorBridgeHandler } from "../lib/b00106-successor-runtime.mjs";
import { attachB006NoEffectReclaimRoutes } from "./b00106-noeffect-reclaim";
import { attachB006PostnativeRoutes } from "./b00106-postnative-recovery";
import { attachB006Retry1Routes } from "./b00106-reclaim-retry1";
import { B006_BATCH, B006_JOB, b006Admission } from "../lib/b00106-openai-solution.mjs";
import { isB00104, B00104_RECOVERY_WORKER, readCheckpointProof, validateFunctionalSummary } from "../lib/b00104-worker-evidence.mjs";
import { pool } from "@workspace/db";
import { requireAuth, requireRole } from "../middleware/auth";
import {
  bridgeSources, sessionStates, requiredString, inList,
  safeUuid, isTerminal, matchServiceSecret, validLeaseSeconds,
  projectAiCoreObservedStatus, isReservedB00106SuccessorIdentifier,
  isReservedB00106SuccessorBridge, b00106SuccessorGenericWriteDeniedSql,
} from "../lib/job-bridge-validation";

import { attachBridgeCleanupRoutes } from "./job-bridge-admin-cleanup";
import { scopedDevLedgerRecoveryCommand, scopedDevLedgerRegistrationAllowed, scopedDevLedgerEventAllowed, SCOPED_DEV_PING_EVIDENCE_SQL, AUTO_DEV_PING_EVIDENCE_SQL, devLedgerEnvironmentAllowed, automaticDevPingSyncSince, canonicalDevPingId } from "../lib/dev-passive-ledger-recovery";
import { DEV_BRIDGE_SOURCE_GAP_SQL, projectDevBridgeSourceGap, unavailableDevBridgeSourceGap, type DevBridgeSourceGap } from "../lib/dev-bridge-source-gap";
import { attachBridgeDashboardVisibilityRoutes } from "./job-bridge-dashboard-visibility";
import {
  parseAiCoreExternalId,
  observeKind,
  verifyAndAckAiCoreSource,
} from "../lib/ai-core-source-verifier";
import { devBatchRecoveryConfigured, devBatchRecoveryCredentialMatches, devBatchRecoveryBatchAllowed, devBatchRecoveryWorkerId } from "../lib/dev-batch-recovery-auth";

const router = Router();
const schema = "ai_task_bridge";
const uuidParam = (req: Request) => String(req.params.id ?? "");

function serviceAuth(envName: "AI_TASK_BRIDGE_TOKEN" | "AI_TASK_BRIDGE_ACK_TOKEN") {
  return (req: Request, res: Response, next: NextFunction): void => {
    const expected = process.env[envName];
    if (!expected || expected.length < 32 ||
        (envName === "AI_TASK_BRIDGE_ACK_TOKEN" && expected === process.env.AI_TASK_BRIDGE_TOKEN)) {
      res.status(503).json({ error: "Bridge service not configured" });
      return;
    }
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : undefined;
    if (!matchServiceSecret(expected, token)) {
      res.status(401).json({ error: "Bridge authentication required" });
      return;
    }
    next();
  };
}
const requireBridge = serviceAuth("AI_TASK_BRIDGE_TOKEN");
const requireReceipt = serviceAuth("AI_TASK_BRIDGE_ACK_TOKEN");
const requireDevBatchRecovery = (req: Request, res: Response, next: NextFunction): void => {
  if (process.env.NODE_ENV === "production" || process.env.APP_ENV === "production") {
    res.status(404).json({ error: "DEV_ONLY" }); return;
  }
  if (!devBatchRecoveryConfigured(process.env)) {
    res.status(503).json({ error: "DEV_BATCH_RECOVERY_NOT_CONFIGURED" }); return;
  }
  const supplied = req.headers["x-ai-task-recovery-token"];
  const candidate = typeof supplied === "string" ? supplied : undefined;
  if (!devBatchRecoveryCredentialMatches(process.env, candidate)) {
    res.status(401).json({ error: "DEV_BATCH_RECOVERY_AUTH_REQUIRED" }); return;
  }
  next();
};
const adminOnly = [requireAuth, requireRole("super_admin")];

function queryError(res: Response, error: unknown): void {
  // Never disclose database schema, credentials or raw SQL in HTTP responses.
  console.error("AI Task job bridge database operation failed", error instanceof Error ? error.name : "unknown");
  res.status(503).json({ error: "Job registry temporarily unavailable" });
}

// Idempotency is scoped by source. A replay returns the original persisted job.
function registerBridgeJob(scoped: boolean | "automatic" = false) { return async (req: Request, res: Response): Promise<void> => {
  const input = req.body ?? {};
  const source = input.source;
  const externalId = requiredString(input.externalId);
  const key = requiredString(input.idempotencyKey, 180);
  const title = requiredString(input.title, 300);
  const sessionId = input.sessionId === undefined ? null : requiredString(input.sessionId, 180);
  if (!inList(source, bridgeSources) || !externalId || !key || !title ||
      (input.sessionId !== undefined && !sessionId)) {
    res.status(400).json({ error: "Invalid source, externalId, idempotencyKey, title or sessionId" });
    return;
  }
  if (isReservedB00106SuccessorIdentifier(externalId) || isReservedB00106SuccessorIdentifier(key)) {
    res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;
  }
  try {
    if (scoped) {
      const autoSince = scoped === "automatic" ? automaticDevPingSyncSince(process.env, req.hostname) : null;
      const pinned = scoped === "automatic" ? (autoSince ? canonicalDevPingId(externalId) : null) : scopedDevLedgerRecoveryCommand(process.env, req.hostname);
      if (!pinned || !scopedDevLedgerRegistrationAllowed(pinned, { source, externalId, key, title, sessionId })) {
        res.status(403).json({ error: "DEV passive recovery scope denied" }); return;
      }
      const evidence = autoSince
        ? await pool.query<{eligible: boolean}>(AUTO_DEV_PING_EVIDENCE_SQL, [pinned, autoSince])
        : await pool.query<{eligible: boolean}>(SCOPED_DEV_PING_EVIDENCE_SQL, [pinned]);
      if (evidence.rows[0]?.eligible !== true) {
        res.status(409).json({ error: "DEV passive recovery evidence missing" }); return;
      }
    }
    const inserted = await pool.query(
      `WITH created AS (
          INSERT INTO ${schema}.jobs (source, external_id, idempotency_key, title, source_session_id)
          VALUES ($1,$2,$3,$4,$5) ON CONFLICT (source, idempotency_key) DO NOTHING
          RETURNING id, source, external_id, status, created_at
        ), recorded AS (
          INSERT INTO ${schema}.job_events (job_id,event_id,kind,sender)
          SELECT id,'created:' || id::text,'JOB_CREATED',source FROM created
          RETURNING id
        ) SELECT * FROM created`,
      [source, externalId, key, title, sessionId],
    );
    const created = inserted.rows.length === 1;
    const job = created ? inserted.rows[0] :
      (await pool.query(
        `SELECT id, source, external_id, status, created_at FROM ${schema}.jobs
          WHERE source=$1 AND idempotency_key=$2`,
        [source, key],
      )).rows[0];
    if (!job) { res.status(409).json({ error: "Concurrent registration; retry with same idempotency key" }); return; }
    if (job.external_id !== externalId) {
      res.status(409).json({ error: "Idempotency key belongs to another external task" });
      return;
    }
    res.status(created ? 201 : 200).json({ accepted: true, created, task: job });
  } catch (error) { queryError(res, error); }
}; }
router.post("/bridge/jobs", requireBridge, registerBridgeJob());
router.post("/bridge/dev-passive-recovery/jobs", requireBridge, registerBridgeJob(true));
router.post("/bridge/dev-passive-sync/jobs", requireBridge, registerBridgeJob("automatic"));

// Source-verified lifecycle observation. AI Core remains the sole dispatcher.
// The receiver checks the persisted AI Core record and cannot be convinced
// that a job is finished by a producer-supplied status alone.
function observeBridgeSourceEvent(scoped: boolean | "automatic" = false) { return async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  const eventId = requiredString(req.body?.eventId, 180);
  const claimedStatus = requiredString(req.body?.status, 40);
  if (!safeUuid(id) || !eventId || !claimedStatus || !eventId.startsWith("ai-core:")) {
    res.status(400).json({ error: "Invalid source lifecycle event" }); return;
  }
  const autoSince = scoped === "automatic" ? automaticDevPingSyncSince(process.env, req.hostname) : null;
  let pinned = scoped === true ? scopedDevLedgerRecoveryCommand(process.env, req.hostname) : null;
  if (scoped && (!(pinned || autoSince) || claimedStatus !== "COMPLETED")) {
    res.status(403).json({ error: "DEV passive recovery scope denied" }); return;
  }
  const client = await pool.connect().catch(() => null);
  if (!client) { res.status(503).json({ error: "Job registry temporarily unavailable" }); return; }
  let callbackToVerify: string | null = null;
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      scoped
        ? `SELECT id,source,external_id,status,callback_id,idempotency_key,owner,lease_token,lease_until,source_session_id FROM ${schema}.jobs WHERE id=$1 FOR UPDATE`
        : `SELECT id,source,external_id,status,callback_id,idempotency_key FROM ${schema}.jobs WHERE id=$1 FOR UPDATE`, [id],
    );
    const job = locked.rows[0];
    if (isReservedB00106SuccessorBridge(job)) { await client.query("ROLLBACK"); res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return; }
    const key = job && job.source === "AI_CORE" ? parseAiCoreExternalId(job.external_id) : null;
    if (!key) {
      await client.query("ROLLBACK");
      res.status(404).json({ error: "AI Core source job not found" }); return;
    }
    if (scoped) {
      if (autoSince) pinned = canonicalDevPingId(job.external_id);
      if (!pinned || job.source_session_id !== null || !scopedDevLedgerEventAllowed(pinned, {
        source: job.source, externalId: job.external_id, key: job.idempotency_key,
        owner: job.owner, leaseToken: job.lease_token, leaseUntil: job.lease_until,
        status: job.status, eventId, callbackId: job.callback_id, jobId: id,
      })) {
        await client.query("ROLLBACK");
        res.status(403).json({ error: "DEV passive recovery scope denied" }); return;
      }
      const evidence = autoSince
        ? await client.query<{eligible:boolean}>(AUTO_DEV_PING_EVIDENCE_SQL, [pinned, autoSince])
        : await client.query<{eligible:boolean}>(SCOPED_DEV_PING_EVIDENCE_SQL, [pinned]);
      if (evidence.rows[0]?.eligible !== true) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "DEV passive recovery evidence missing" }); return;
      }
    }
    const previous = await client.query(
      `SELECT job_id,id FROM ${schema}.job_events WHERE event_id=$1`, [eventId],
    );
    if (previous.rows[0]) {
      if (previous.rows[0].job_id !== id) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "Event collision" }); return;
      }
      callbackToVerify = job.status === "WAITING_FOR_ACK" &&
        claimedStatus === "COMPLETED" && job.callback_id === "core-source:" + id
          ? job.callback_id : null;
      await client.query("COMMIT");
      res.json({ accepted: true, duplicate: true, status: job.status, receiptId: previous.rows[0].id });
    } else {
      const canonical = await client.query(
        key.kind === "coding-task"
          ? "SELECT status,result_summary FROM ai_platform.ai_coding_tasks WHERE id=$1"
          : key.kind === "coding-workstream"
            ? "SELECT status,worker_id,error_message FROM ai_platform.ai_coding_workstreams WHERE id=$1"
            : "SELECT status FROM ai_platform.ai_coding_bridge_commands WHERE id=$1",
        [key.id],
      );
      const record = canonical.rows[0];
      if (!record || record.status !== claimedStatus) {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "AI Core persisted status did not match lifecycle event" }); return;
      }
      // After a timeout or process restart, the producer may replay with a
      // different eventId. Recheck the canonical source and resume the
      // receiver-owned ACK rather than leaving WAITING_FOR_ACK stranded.
      if (job.status === "WAITING_FOR_ACK" && claimedStatus === "COMPLETED" &&
          job.callback_id === "core-source:" + id) {
        callbackToVerify = job.callback_id;
        await client.query("COMMIT");
        res.status(202).json({ accepted: true, replayed: true, status: "WAITING_FOR_ACK" });
      } else if (isTerminal(job.status) && job.status === claimedStatus) {
        await client.query("COMMIT");
        res.json({ accepted: true, duplicate: true, status: job.status });
      } else if (isTerminal(job.status) || job.status === "WAITING_FOR_ACK") {
        await client.query("ROLLBACK");
        res.status(409).json({ error: "Job already closing or terminal" }); return;
      } else {
      const worker = key.kind === "coding-workstream" && typeof record.worker_id === "string"
        ? record.worker_id.slice(0, 120) : null;
      const eventKind = key.kind === "coding-task" && ["CODING","RUNNING"].includes(claimedStatus) ? "SOURCE_PROGRESS" : observeKind(claimedStatus);
      const receipt = await client.query(
        `INSERT INTO ${schema}.job_events(job_id,event_id,kind,sender,payload)
         VALUES($1,$2,$3,'ai-core-source-observer',
         jsonb_build_object('status',$4::text,'worker',$5::text))
         RETURNING id`,
        [id,eventId,eventKind,claimedStatus,worker],
      );
      let finalStatus = job.status;
      if (claimedStatus === "COMPLETED") {
        callbackToVerify = "core-source:" + id;
        const summary = String(record.result_summary ?? "AI Core canonical source marked completed").slice(0,2000);
        await client.query(
          `UPDATE ${schema}.jobs SET status='WAITING_FOR_ACK',callback_id=$2,
           result_summary=$3,updated_at=now() WHERE id=$1`, [id,callbackToVerify,summary],
        );
        finalStatus = "WAITING_FOR_ACK";
      } else if (claimedStatus === "FAILED" || claimedStatus === "CANCELLED") {
        await client.query(
          `UPDATE ${schema}.jobs SET status='FAILED',result_summary=$2,updated_at=now()
           WHERE id=$1`,
          [id,String(record.error_message ?? record.result_summary ?? claimedStatus).slice(0,2000)],
        );
        finalStatus = "FAILED";
      } else {
        finalStatus = projectAiCoreObservedStatus(claimedStatus, job.status);
        await client.query(
          `UPDATE ${schema}.jobs SET status=$2,owner=COALESCE($3,owner),updated_at=now() WHERE id=$1`,
          [id,finalStatus,worker],
        );
      }
      await client.query("COMMIT");
      res.status(202).json({ accepted: true, status: finalStatus, receiptId: receipt.rows[0].id });
      }
    }
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    queryError(res, error);
  } finally { client.release(); }
  // Independently verify the canonical database after committing result.
  // This verifier cannot be controlled with only a worker-supplied result.
  if (callbackToVerify) {
    const ack = autoSince && pinned
      ? verifyAndAckAiCoreSource(id,callbackToVerify,{commandId:pinned,since:autoSince})
      : verifyAndAckAiCoreSource(id,callbackToVerify);
    void ack.catch((error: unknown) => {
      console.error("AI Core canonical ACK verification failed", error instanceof Error ? error.name : "unknown");
    });
  }
}; }
router.post("/bridge/jobs/:id/source-event", requireBridge, observeBridgeSourceEvent());
router.post("/bridge/dev-passive-recovery/jobs/:id/source-event", requireBridge, observeBridgeSourceEvent(true));
router.post("/bridge/dev-passive-sync/jobs/:id/source-event", requireBridge, observeBridgeSourceEvent("automatic"));

// DEV-only durable dispatch lease. Service token is separate from receiver ACK.
router.post("/bridge/dev/batches/:batchId/jobs/:jobKey/dispatch-claim",requireBridge,async(req:Request,res:Response):Promise<void>=>{
 if(process.env.AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED!=='true'||process.env.APP_ENV==='production'){res.status(404).json({error:'DEV_ONLY'});return;}
 const batchId=req.params.batchId,jobKey=req.params.jobKey,seconds=validLeaseSeconds(req.body?.leaseSeconds);
 if(typeof batchId!=='string'||!safeUuid(batchId)||typeof jobKey!=='string'||!/^B[0-9]{3}-[0-9]{2}$/.test(jobKey)||seconds===null){res.status(400).json({error:'INVALID_DISPATCH_CLAIM'});return;}
 if(jobKey===B006_JOB&&batchId.toLowerCase()!==B006_BATCH){res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;}
 try{const r=await pool.query(`SELECT autonomous_batch_claim_dispatch($1,$2,$3) AS lease_token`,[batchId,jobKey,seconds]);
  if(!r.rows[0]?.lease_token){res.status(409).json({error:'DISPATCH_NOT_CLAIMABLE'});return;}
  res.json({batchId,jobKey,leaseToken:r.rows[0].lease_token});
 }catch(e){queryError(res,e);}
});
router.post("/bridge/dev/batches/:batchId/jobs/:jobKey/dispatch-confirm",requireBridge,async(req:Request,res:Response):Promise<void>=>{
 if(process.env.AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED!=='true'||process.env.APP_ENV==='production'){res.status(404).json({error:'DEV_ONLY'});return;}
 const batchId=req.params.batchId,jobKey=req.params.jobKey,token=req.body?.leaseToken;
 if(typeof batchId!=='string'||!safeUuid(batchId)||typeof jobKey!=='string'||!/^B[0-9]{3}-[0-9]{2}$/.test(jobKey)||!safeUuid(token)){res.status(400).json({error:'INVALID_DISPATCH_CONFIRM'});return;}
 if(jobKey===B006_JOB&&batchId.toLowerCase()!==B006_BATCH){res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;}
 try{const r=await pool.query(`SELECT autonomous_batch_confirm_dispatch($1,$2,$3) AS confirmed`,[batchId,jobKey,token]);
  if(r.rows[0]?.confirmed!==true){res.status(409).json({error:'DISPATCH_NOT_VERIFIED'});return;}
  res.json({confirmed:true,batchId,jobKey});
 }catch(e){queryError(res,e);}
});
// Worker-facing discovery restricted to explicitly registered OPENCLAW batch jobs.
// Discovery does not claim a lease or grant a completion ACK.
router.get("/bridge/dev/openclaw-batch-queue", requireBridge, async (req:Request,res:Response):Promise<void>=>{
 if(process.env.AI_TASK_DEV_OPENCLAW_QUEUE_ENABLED!=='true'||process.env.APP_ENV==='production') {res.status(404).json({error:'DEV_ONLY'});return;}
 const batchId=req.query.batchId;
 if(typeof batchId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)){res.status(400).json({error:'INVALID_BATCH_UUID'});return;}
 try{
  const result=await pool.query(`SELECT b.id,b.external_id,b.title,b.status FROM ${schema}.jobs b
   JOIN autonomous_batch_jobs j ON j.bridge_job_id=b.id
   JOIN autonomous_batches a ON a.id=j.batch_id
   JOIN autonomous_batch_dispatch_outbox o ON o.batch_id=j.batch_id AND o.job_key=j.job_key
   WHERE o.status='DELIVERED' AND a.id=$1 AND a.company_id='default' AND b.source='OPENCLAW'
   AND b.external_id=('batch:' || a.id::text || ':job:' || j.job_key)
   AND NOT (${b00106SuccessorGenericWriteDeniedSql('b')})
   AND b.status IN ('QUEUED','WAITING_FOR_WORKER') AND j.status='PENDING'
   ORDER BY b.created_at ASC LIMIT 20`,[batchId]);
  res.json({jobs:result.rows});
 }catch(e){queryError(res,e);}
});
// Narrow recovery credential: read-only preflight for exactly one configured DEV batch.
router.get("/bridge/dev/recovery/batches/:batchId/preflight", requireDevBatchRecovery, async(req:Request,res:Response):Promise<void>=>{
 const batchId=req.params.batchId;
 if(typeof batchId!=="string"||!safeUuid(batchId)||!devBatchRecoveryBatchAllowed(process.env,batchId)){
  res.status(404).json({error:"RECOVERY_BATCH_OUT_OF_SCOPE"});return;
 }
 try{
  const result=await pool.query(`SELECT j.job_key,j.status AS batch_status,j.bridge_job_id AS linked_bridge_job_id,
   j.bridge_callback_id AS expected_callback_id,
   b.id AS bridge_job_id,b.source,b.external_id,b.status AS bridge_status,b.lease_until,b.callback_id,b.result_verified_at,
   o.status AS outbox_status
   FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id AND a.company_id='default'
   LEFT JOIN ${schema}.jobs b ON b.id=j.bridge_job_id
   LEFT JOIN autonomous_batch_dispatch_outbox o ON o.batch_id=j.batch_id AND o.job_key=j.job_key
   WHERE j.batch_id=$1 ORDER BY j.job_key`,[batchId]);
  res.json({batchId,scope:"CST-DEV-BATCH-RECOVERY-READ-ONLY",workerId:devBatchRecoveryWorkerId(process.env),jobs:result.rows.map((j:{job_key:string;batch_status:string;linked_bridge_job_id:string|null;expected_callback_id:string|null;bridge_job_id:string|null;source:string|null;external_id:string|null;bridge_status:string|null;lease_until:Date|null;callback_id:string|null;result_verified_at:Date|null;outbox_status:string|null})=>{
   const linked=!!j.linked_bridge_job_id&&j.linked_bridge_job_id===j.bridge_job_id;
   const identity=!!j.bridge_job_id&&j.source==="OPENCLAW"&&j.external_id===`batch:${batchId}:job:${j.job_key}`;
   const leaseAvailable=!j.lease_until||new Date(j.lease_until).getTime()<=Date.now();
   return {
    jobKey:j.job_key,batchStatus:j.batch_status,bridgeLinked:linked,identityValid:identity,
    bridgeStatus:j.bridge_status,leaseExpired:!!j.lease_until&&leaseAvailable,
    callbackRecorded:!!j.callback_id,verified:!!j.result_verified_at,outboxStatus:j.outbox_status,
    recoveryEligible:j.batch_status==="PARTIAL"&&linked&&identity&&!!requiredString(j.expected_callback_id,180)&&leaseAvailable&&
     ["QUEUED","WAITING_FOR_WORKER","RUNNING","SUSPECTED_STALL"].includes(String(j.bridge_status))&&!j.callback_id&&!j.result_verified_at
   };
  })});
 }catch(e){queryError(res,e);}
});

// Read-only DEV recovery preflight: no lease claim, queue promotion, or fabricated ACK.
router.get("/bridge/dev/batches/:batchId/recovery-preflight", requireBridge, async(req:Request,res:Response):Promise<void>=>{
 if(process.env.APP_ENV==='production'){res.status(404).json({error:'DEV_ONLY'});return;}
 const batchId=req.params.batchId;
 if(typeof batchId!=='string'||!safeUuid(batchId)){res.status(400).json({error:'INVALID_BATCH_UUID'});return;}
 try{
  const result=await pool.query(`SELECT j.job_key,j.status AS batch_status,j.bridge_job_id AS linked_bridge_job_id,b.id AS bridge_job_id,b.status AS bridge_status,
   b.lease_until,b.callback_id,b.result_verified_at,o.status AS outbox_status,
   (b.id IS NOT NULL AND b.source='OPENCLAW' AND b.external_id=('batch:' || j.batch_id::text || ':job:' || j.job_key)) AS identity_valid
   FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id AND a.company_id='default'
   LEFT JOIN ${schema}.jobs b ON b.id=j.bridge_job_id OR (b.source='OPENCLAW' AND b.external_id=('batch:' || j.batch_id::text || ':job:' || j.job_key))
   LEFT JOIN autonomous_batch_dispatch_outbox o ON o.batch_id=j.batch_id AND o.job_key=j.job_key
   WHERE j.batch_id=$1 ORDER BY j.job_key`,[batchId]);
  res.json({batchId,jobs:result.rows.map((j:{job_key:string;batch_status:string;linked_bridge_job_id:string|null;bridge_job_id:string|null;bridge_status:string|null;lease_until:Date|null;callback_id:string|null;result_verified_at:Date|null;outbox_status:string|null;identity_valid:boolean})=>({
   jobKey:j.job_key,batchStatus:j.batch_status,bridgeStatus:j.bridge_status,
   bridgeJobPresent:!!j.bridge_job_id,bridgeLinked:!!j.linked_bridge_job_id && j.linked_bridge_job_id===j.bridge_job_id,identityValid:j.identity_valid===true,
   leaseExpired:!!j.lease_until && new Date(j.lease_until).getTime()<=Date.now(),
   callbackRecorded:!!j.callback_id,verified:!!j.result_verified_at,outboxStatus:j.outbox_status,
   recoveryRequired:j.batch_status==='PARTIAL' && (!j.result_verified_at || j.bridge_status!=='COMPLETED')
  }))});
 }catch(e){queryError(res,e);}
});
// DEV recovery claim for an existing PARTIAL checkpoint. Does not change batch status,
// erase evidence, synthesize a callback, or bypass the independent receiver ACK.
router.post("/bridge/dev/batches/:batchId/jobs/:jobKey/recovery-claim", requireDevBatchRecovery, async(req:Request,res:Response):Promise<void>=>{
 if(process.env.AI_TASK_DEV_BATCH_RECOVERY_ENABLED!=="true"||process.env.APP_ENV==='production'){res.status(404).json({error:'DEV_ONLY'});return;}
 const batchId=req.params.batchId,jobKey=req.params.jobKey;
 const owner=devBatchRecoveryWorkerId(process.env),seconds=validLeaseSeconds(req.body?.leaseSeconds);
 if(typeof batchId!=='string'||!safeUuid(batchId)||!devBatchRecoveryBatchAllowed(process.env,batchId)||typeof jobKey!=='string'||!/^B[0-9]{3}-[0-9]{2}$/.test(jobKey)||!owner||seconds===null){res.status(400).json({error:'INVALID_RECOVERY_CLAIM'});return;}
 if(jobKey===B006_JOB){res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;}
 try{
  const result=await pool.query(`WITH claimed AS (
   UPDATE ${schema}.jobs b SET owner=$3,lease_token=gen_random_uuid(),lease_until=now()+($4 * interval '1 second'),status='RUNNING',updated_at=now()
   FROM autonomous_batch_jobs j JOIN autonomous_batches a ON a.id=j.batch_id
   WHERE a.id=$1 AND a.company_id='default' AND j.job_key=$2 AND j.status='PARTIAL'
    AND j.bridge_job_id=b.id AND j.bridge_callback_id IS NOT NULL
    AND length(j.bridge_callback_id) BETWEEN 1 AND 180 AND btrim(j.bridge_callback_id)<>''
    AND b.source='OPENCLAW' AND b.external_id=('batch:' || j.batch_id::text || ':job:' || j.job_key)
    AND NOT (${b00106SuccessorGenericWriteDeniedSql('b')})
    AND b.status IN ('QUEUED','WAITING_FOR_WORKER','RUNNING','SUSPECTED_STALL')
    AND (b.lease_until IS NULL OR b.lease_until<=now())
    AND b.callback_id IS NULL AND b.result_verified_at IS NULL
   RETURNING b.id,b.owner,b.lease_token,b.lease_until,b.status,j.batch_id,j.job_key,j.title,j.checkpoint,j.evidence,
    j.bridge_callback_id AS expected_callback_id
  ), recorded AS (
   INSERT INTO ${schema}.job_events(job_id,event_id,kind,sender,payload)
   SELECT id,'recovery-claimed:' || lease_token::text,'JOB_CLAIMED',owner,jsonb_build_object('batchId',$1::text,'jobKey',$2::text,'recovery',true) FROM claimed
   RETURNING id
  ) SELECT claimed.* FROM claimed JOIN recorded ON true`,[batchId,jobKey,owner,seconds]);
  if(!result.rows[0]){res.status(409).json({error:'RECOVERY_NOT_CLAIMABLE'});return;}
  res.json({accepted:true,recovery:true,scope:"CST-DEV-BATCH-RECOVERY",task:result.rows[0]});
 }catch(e){queryError(res,e);}
});
// Recovery worker may submit only the result for its own fenced PARTIAL-job lease.
// It cannot register jobs, dispatch other work, or issue the independent receiver ACK.
router.post("/bridge/dev/batches/:batchId/jobs/:jobKey/recovery-result", requireDevBatchRecovery, async(req:Request,res:Response):Promise<void>=>{
 const batchId=req.params.batchId,jobKey=req.params.jobKey,input=req.body??{};
 const eventId=requiredString(input.eventId,180),leaseToken=input.leaseToken,callbackId=requiredString(input.callbackId,180),summary=requiredString(input.resultSummary,2000);
 const worker=devBatchRecoveryWorkerId(process.env);
 if(typeof batchId!=="string"||!safeUuid(batchId)||!devBatchRecoveryBatchAllowed(process.env,batchId)||typeof jobKey!=="string"||!/^B[0-9]{3}-[0-9]{2}$/.test(jobKey)||!safeUuid(leaseToken)||!eventId||!callbackId||!summary||!worker){res.status(400).json({error:"INVALID_RECOVERY_RESULT"});return;}
 if(jobKey===B006_JOB){res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return;}
 const client=await pool.connect().catch(()=>null);
 if(!client){res.status(503).json({error:"Job registry temporarily unavailable"});return;}
 try{
  await client.query("BEGIN");
  // Lock the exact linked batch row as well, so callback linkage cannot change
  // between validation and result insertion. An exact persisted retry is read-only.
  const locked=await client.query(`SELECT b.id,b.status,b.owner,b.lease_token,b.lease_until,b.callback_id,b.result_verified_at,
    b.result_summary,j.status AS batch_status,j.bridge_callback_id AS expected_callback_id,j.evidence
   FROM ${schema}.jobs b JOIN autonomous_batch_jobs j ON j.bridge_job_id=b.id
   JOIN autonomous_batches a ON a.id=j.batch_id
   WHERE a.id=$1 AND a.company_id='default' AND j.job_key=$2
    AND b.source='OPENCLAW' AND b.external_id=('batch:' || j.batch_id::text || ':job:' || j.job_key)
    AND NOT (${b00106SuccessorGenericWriteDeniedSql('b')})
   FOR UPDATE OF j,b`,[batchId,jobKey]);
  const job=locked.rows[0];
  if(!job){await client.query("ROLLBACK");res.status(409).json({error:"RECOVERY_LEASE_NOT_VALID"});return;}
  if(!requiredString(job.expected_callback_id,180)||job.expected_callback_id!==callbackId){
   await client.query("ROLLBACK");res.status(409).json({error:"RECOVERY_CALLBACK_MISMATCH"});return;
  }
  // B004 cannot record a narrative PASS: it must carry the exact persisted checkpoint lineage.
  if(isB00104(batchId,jobKey)){
   try{
    const proof=readCheckpointProof(job.evidence,{batchId,jobKey,bridgeJobId:job.id,callbackId});
    const result=validateFunctionalSummary(summary,proof);
    if(worker!==B00104_RECOVERY_WORKER||eventId!=='recovery-result:'+result.runId)throw Error('B00104_RECOVERY_RUN_ID_MISMATCH');
   }catch(e){await client.query("ROLLBACK");res.status(409).json({error:"B00104_FUNCTIONAL_EVIDENCE_REQUIRED",reason:(e as Error).message});return;}
  }
  const resultHash=createHash("sha256").update(JSON.stringify([batchId,jobKey,worker,leaseToken,callbackId,summary])).digest("hex");
  const previous=await client.query(`SELECT id,job_id,kind,sender,payload FROM ${schema}.job_events WHERE event_id=$1`,[eventId]);
  const prior=previous.rows[0];
  if(prior){
   const exact=prior.job_id===job.id&&prior.kind==="RESULT_RECORDED"&&prior.sender===worker&&
    prior.payload?.recovery===true&&prior.payload?.callbackId===callbackId&&prior.payload?.resultHash===resultHash&&
    job.owner===worker&&job.lease_token===leaseToken&&job.callback_id===callbackId&&job.result_summary===summary&&
    ["WAITING_FOR_ACK","COMPLETED"].includes(job.status)&&["PARTIAL","PASS"].includes(job.batch_status);
   if(!exact){await client.query("ROLLBACK");res.status(409).json({error:"RECOVERY_RESULT_REPLAY_MISMATCH"});return;}
   await client.query("COMMIT");
   res.json({accepted:true,duplicate:true,status:job.status,receiptId:prior.id,callbackId});return;
  }
  if(job.batch_status!=="PARTIAL"||job.status!=="RUNNING"||job.owner!==worker||job.lease_token!==leaseToken||!job.lease_until||new Date(job.lease_until).getTime()<=Date.now()||job.callback_id||job.result_verified_at){
   await client.query("ROLLBACK");res.status(409).json({error:"RECOVERY_LEASE_NOT_VALID"});return;
  }
  const claimed=await client.query(`SELECT 1 FROM ${schema}.job_events WHERE job_id=$1 AND event_id=$2 AND kind='JOB_CLAIMED' AND sender=$3 AND payload->>'recovery'='true' AND payload->>'batchId'=$4 AND payload->>'jobKey'=$5`,[job.id,'recovery-claimed:'+leaseToken,worker,batchId,jobKey]);
  if(claimed.rowCount!==1){await client.query("ROLLBACK");res.status(409).json({error:"RECOVERY_CLAIM_RECEIPT_REQUIRED"});return;}
  const event=await client.query(`INSERT INTO ${schema}.job_events(job_id,event_id,kind,sender,payload) VALUES($1,$2,'RESULT_RECORDED',$3,jsonb_build_object('callbackId',$4::text,'recovery',true,'resultHash',$5::text)) RETURNING id`,[job.id,eventId,worker,callbackId,resultHash]);
  await client.query(`UPDATE ${schema}.jobs SET status='WAITING_FOR_ACK',callback_id=$2,result_summary=$3,updated_at=now() WHERE id=$1`,[job.id,callbackId,summary]);
  await client.query("COMMIT");res.status(202).json({accepted:true,status:"WAITING_FOR_ACK",receiptId:event.rows[0].id,callbackId});
 }catch(error){await client.query("ROLLBACK").catch(()=>undefined);if((error as {code?:string}).code==="23505")res.status(409).json({error:"Event ID already used"});else queryError(res,error);}
 finally{client.release();}
});

// Atomic leasing. A stale worker cannot update a job after another owner takes its lease.
router.post("/bridge/jobs/:id/claim", requireBridge, async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  const owner = requiredString(req.body?.owner, 120);
  const seconds = validLeaseSeconds(req.body?.leaseSeconds);
  if (!safeUuid(id) || !owner || seconds === null) {
    res.status(400).json({ error: "Invalid job ID, owner or leaseSeconds" }); return;
  }
  try {
    const identity = (await pool.query(`SELECT source,external_id,idempotency_key FROM ${schema}.jobs WHERE id=$1`,[id])).rows[0];
    if (isReservedB00106SuccessorBridge(identity)) { res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return; }
    const b006 = identity?.source==='OPENCLAW' && identity.external_id===`batch:${B006_BATCH}:job:${B006_JOB}`;
    // Non-B006 claims retain their original query and do not require the batch registry.
    const b006Guard = b006 ? `AND $4::boolean AND $2='gpt02-dev' AND status IN ('QUEUED','WAITING_FOR_WORKER')
      AND NOT EXISTS(SELECT 1 FROM ${schema}.job_events e WHERE e.job_id=${schema}.jobs.id AND e.kind='JOB_CLAIMED')
      AND EXISTS(SELECT 1 FROM autonomous_batch_jobs j JOIN autonomous_batch_dispatch_outbox o ON o.batch_id=j.batch_id AND o.job_key=j.job_key
        WHERE j.batch_id=$5::uuid AND j.job_key=$6 AND j.bridge_job_id=${schema}.jobs.id AND j.status='PENDING'
        AND j.bridge_callback_id=('b00106-owner-' || ${schema}.jobs.id::text) AND o.status='DELIVERED')
      AND EXISTS(SELECT 1 FROM autonomous_batch_jobs p WHERE p.batch_id=$5::uuid AND p.job_key='B001-05' AND p.status='PASS'
        AND p.checkpoint LIKE 'FUNCTIONAL_COMPLETE_B00105 %' AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(p.evidence) e
          WHERE e LIKE '%"kind":"B00105_FUNCTIONAL_ACCEPTANCE"%'))` : '';
    const result = await pool.query(
      `WITH claimed AS (
         UPDATE ${schema}.jobs
         SET owner=$2, lease_token=gen_random_uuid(), lease_until=now()+($3 * interval '1 second'),
             status='RUNNING', updated_at=now()
         WHERE id=$1 AND status IN ('QUEUED','WAITING_FOR_WORKER','RUNNING','SUSPECTED_STALL')
           AND (lease_until IS NULL OR lease_until <= now())
           AND NOT (${b00106SuccessorGenericWriteDeniedSql()})
           ${b006Guard}
         RETURNING id, owner, lease_token, lease_until, status
       ), recorded AS (
         INSERT INTO ${schema}.job_events (job_id,event_id,kind,sender)
         SELECT id,'claimed:' || lease_token::text,'JOB_CLAIMED',owner FROM claimed
         RETURNING id
       ) SELECT * FROM claimed`,
      b006 ? [id,owner,seconds,!!b006Admission(process.env),B006_BATCH,B006_JOB] : [id,owner,seconds],
    );
    if (!result.rows[0]) { res.status(409).json({ error: "Job owned by another worker or in terminal stage" }); return; }
    res.json({ accepted: true, task: result.rows[0] });
  } catch (error) { queryError(res, error); }
});

// Refresh a running lease without changing its fencing token.
router.post("/bridge/jobs/:id/renew", requireBridge, async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  const owner = requiredString(req.body?.owner, 120);
  const seconds = validLeaseSeconds(req.body?.leaseSeconds);
  if (!safeUuid(id) || !safeUuid(req.body?.leaseToken) || !owner || seconds === null) {
    res.status(400).json({ error: "Invalid renewal identity" }); return;
  }
  try {
    const result = await pool.query(
      `UPDATE ${schema}.jobs SET lease_until=now()+($4 * interval '1 second'),
       updated_at=now() WHERE id=$1 AND owner=$2 AND lease_token=$3
        AND status='RUNNING' AND lease_until>now()
        AND NOT(source='OPENCLAW' AND external_id=$5)
        AND NOT (${b00106SuccessorGenericWriteDeniedSql()}) RETURNING id,lease_until`,
      [id,owner,req.body.leaseToken,seconds,`batch:${B006_BATCH}:job:${B006_JOB}`],
    );
    if (!result.rows[0]) { res.status(409).json({ error: "Lease no longer owned by worker" }); return; }
    res.json({ accepted: true, lease: result.rows[0] });
  } catch (error) { queryError(res, error); }
});

// Worker reports a result, but this MUST NOT mark it complete until an
// independent receiving system submits the matching callback acknowledgement.
router.post("/bridge/jobs/:id/result", requireBridge, async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  const input = req.body ?? {};
  const eventId = requiredString(input.eventId, 180);
  const owner = requiredString(input.owner, 120);
  const callbackId = requiredString(input.callbackId, 180);
  const summary = requiredString(input.resultSummary, 2000);
  if (!safeUuid(id) || !safeUuid(input.leaseToken) || !eventId || !owner || !callbackId || !summary) {
    res.status(400).json({ error: "Invalid event identity, lease, callback or result" }); return;
  }
  const client = await pool.connect().catch(() => null);
  if (!client) { res.status(503).json({ error: "Job registry temporarily unavailable" }); return; }
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      `SELECT id, source, external_id, status, owner, lease_token, lease_until, idempotency_key FROM ${schema}.jobs WHERE id=$1 FOR UPDATE`, [id],
    );
    const job = locked.rows[0];
    if (isReservedB00106SuccessorBridge(job)) { await client.query("ROLLBACK"); res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return; }
    const previous = await client.query(
      `SELECT id, job_id FROM ${schema}.job_events WHERE event_id=$1`, [eventId],
    );
    if (previous.rows[0]) {
      await client.query("COMMIT");
      if (previous.rows[0].job_id !== id) { res.status(409).json({ error: "Event ID collision" }); return; }
      res.json({ accepted: true, duplicate: true, receiptId: previous.rows[0].id }); return;
    }

    if (job?.source === 'OPENCLAW' && job.external_id === `batch:${B006_BATCH}:job:${B006_JOB}`) {
      await client.query('ROLLBACK'); res.status(409).json({error:'B00106_GUARDED_RESULT_REQUIRED'}); return;
    }
    if (!job || isTerminal(job.status) || job.status === "WAITING_FOR_ACK" ||
        job.owner !== owner || job.lease_token !== input.leaseToken ||
        !job.lease_until || new Date(job.lease_until).getTime() <= Date.now()) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Job missing, lease expired or ownership lost" }); return;
    }
    const event = await client.query(
      `INSERT INTO ${schema}.job_events (job_id, event_id, kind, sender, payload)
       VALUES ($1,$2,'RESULT_RECORDED',$3,jsonb_build_object('callbackId',$4::text))
       RETURNING id`, [id, eventId, owner, callbackId],
    );
    await client.query(
      `UPDATE ${schema}.jobs SET status='WAITING_FOR_ACK', callback_id=$2,
       result_summary=$3, updated_at=now() WHERE id=$1`, [id, callbackId, summary],
    );
    await client.query("COMMIT");
    res.status(202).json({ accepted: true, status: "WAITING_FOR_ACK", receiptId: event.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Event ID already used" });
    } else { queryError(res, error); }
  } finally { client.release(); }
});

// Different credential from the worker sender: an ACK must come from the
// authorized receiver, not merely be declared by the producing worker.
router.post("/bridge/jobs/:id/ack", requireReceipt, async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  const eventId = requiredString(req.body?.eventId, 180);
  const callbackId = requiredString(req.body?.callbackId, 180);
  const receiver = requiredString(req.body?.receiver, 120);
  if (!safeUuid(id) || !eventId || !callbackId || !receiver || req.body?.accepted !== true) {
    res.status(400).json({ error: "A verified receiver acknowledgement is required" }); return;
  }
  const client = await pool.connect().catch(() => null);
  if (!client) { res.status(503).json({ error: "Job registry temporarily unavailable" }); return; }
  try {
    await client.query("BEGIN");
    // Lock first, THEN inspect post-native evidence in a separate SQL
    // statement. A new statement has a fresh READ COMMITTED snapshot after
    // any concurrent failure/result writer released its job-row lock.
    // The generic receiver credential is NOT enough to authenticate the
    // native result and may never ACK B001-06 post-native work.
    const current = await client.query(
      `SELECT source,external_id,status,callback_id,idempotency_key FROM ${schema}.jobs WHERE id=$1 FOR UPDATE`, [id],
    );
    if (isReservedB00106SuccessorBridge(current.rows[0])) { await client.query("ROLLBACK"); res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return; }
    if (current.rows[0]?.source === 'OPENCLAW' &&
        current.rows[0]?.external_id === `batch:${B006_BATCH}:job:${B006_JOB}`) {
      const found = await client.query(
        `SELECT EXISTS(SELECT 1 FROM ${schema}.job_events WHERE job_id=$1 ` +
        "AND kind='B00106_POSTNATIVE_NONCE_USED') AS postnative", [id],
      );
      if (found.rows?.length !== 1 || found.rows[0].postnative !== false) {
        await client.query('ROLLBACK');
        res.status(409).json({error:'B00106_POSTNATIVE_INDEPENDENT_ACK_REQUIRED'}); return;
      }
    }
    // The guard above is deliberately BEFORE the prior-event idempotency
    // return. A replayed callback can never bypass post-native custody.
    const prior = await client.query(`SELECT id, job_id FROM ${schema}.job_events WHERE event_id=$1`, [eventId]);
    if (prior.rows[0]) {
      await client.query("COMMIT");
      if (prior.rows[0].job_id !== id) { res.status(409).json({ error: "Event ID collision" }); return; }
      res.json({ accepted: true, duplicate: true, receiptId: prior.rows[0].id }); return;
    }
    if (current.rows[0]?.status !== "WAITING_FOR_ACK" || current.rows[0]?.callback_id !== callbackId) {
      await client.query("ROLLBACK");
      res.status(409).json({ error: "Result/callback not recorded or callback ID mismatch" }); return;
    }
    const receipt = await client.query(
      `INSERT INTO ${schema}.job_events (job_id,event_id,kind,sender,payload)
       VALUES ($1,$2,'CALLBACK_ACK',$3,jsonb_build_object('callbackId',$4::text))
       RETURNING id`, [id, eventId, receiver, callbackId],
    );
    await client.query(
      `UPDATE ${schema}.jobs SET status='COMPLETED', callback_received_at=now(),
       result_verified_at=now(), updated_at=now() WHERE id=$1`, [id],
    );
    await client.query("COMMIT");
    res.json({ accepted: true, status: "COMPLETED", receiptId: receipt.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Event ID already used" });
    } else { queryError(res, error); }
  } finally { client.release(); }
});

router.post("/bridge/jobs/:id/fail", requireBridge, async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  const eventId = requiredString(req.body?.eventId, 180);
  const owner = requiredString(req.body?.owner, 120);
  const reason = requiredString(req.body?.reason, 1000);
  if (!safeUuid(id) || !safeUuid(req.body?.leaseToken) || !eventId || !owner || !reason) {
    res.status(400).json({ error: "Invalid failure event or lease" }); return;
  }
  const client = await pool.connect().catch(() => null);
  if (!client) { res.status(503).json({ error: "Job registry temporarily unavailable" }); return; }
  try {
    await client.query("BEGIN");
    const current = await client.query(
      `SELECT source,external_id,status,owner,lease_token,lease_until,idempotency_key FROM ${schema}.jobs WHERE id=$1 FOR UPDATE`, [id],
    );
    const job = current.rows[0];
    if (isReservedB00106SuccessorBridge(job)) { await client.query("ROLLBACK"); res.status(409).json({error:'B00106_SUCCESSOR_DEDICATED_LIFECYCLE_REQUIRED'});return; }
    const prior = await client.query(`SELECT id,job_id FROM ${schema}.job_events WHERE event_id=$1`, [eventId]);
    if (prior.rows[0]) {
      await client.query("COMMIT");
      res.status(prior.rows[0].job_id === id ? 200 : 409).json(
        prior.rows[0].job_id === id ? { accepted: true, duplicate: true, receiptId: prior.rows[0].id } :
          { error: "Event ID collision" }); return;
    }
    if (job?.source === 'OPENCLAW' && job.external_id === `batch:${B006_BATCH}:job:${B006_JOB}`) {
      await client.query('ROLLBACK'); res.status(409).json({error:'B00106_GUARDED_FAILURE_REQUIRED'}); return;
    }
    if (!job || isTerminal(job.status) || job.status === "WAITING_FOR_ACK" ||
        job.owner !== owner || job.lease_token !== req.body.leaseToken ||
        !job.lease_until || new Date(job.lease_until).getTime() <= Date.now()) {
      await client.query("ROLLBACK"); res.status(409).json({ error: "Lost job lease" }); return;
    }
    const receipt = await client.query(
      `INSERT INTO ${schema}.job_events (job_id,event_id,kind,sender,payload)
       VALUES ($1,$2,'WORKER_FAILED',$3,jsonb_build_object('reason',$4::text))
       RETURNING id`, [id,eventId,owner,reason],
    );
    await client.query(
      `UPDATE ${schema}.jobs SET status='FAILED',result_summary=$2,updated_at=now() WHERE id=$1`,
      [id,reason],
    );
    await client.query("COMMIT");
    res.json({ accepted: true, status: "FAILED", receiptId: receipt.rows[0].id });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if ((error as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Event ID already used" });
    } else { queryError(res, error); }
  } finally { client.release(); }
});

router.post("/bridge/sessions/heartbeat", requireBridge, async (req: Request, res: Response): Promise<void> => {
  const source = req.body?.source;
  const sessionId = requiredString(req.body?.sessionId, 180);
  const owner = req.body?.owner === undefined ? null : requiredString(req.body?.owner, 120);
  const state = req.body?.state;
  const jobId = req.body?.jobId === undefined ? null : req.body.jobId;
  if (!inList(source, bridgeSources) || !sessionId || !inList(state, sessionStates) ||
      (req.body?.owner !== undefined && !owner) || (jobId !== null && !safeUuid(jobId))) {
    res.status(400).json({ error: "Invalid session heartbeat" }); return;
  }
  try {
    const result = await pool.query(
      `INSERT INTO ${schema}.sessions (source, session_id, owner, state, job_id)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (source,session_id) DO UPDATE SET owner=EXCLUDED.owner,
       state=EXCLUDED.state,job_id=EXCLUDED.job_id,last_seen_at=now()
       RETURNING source,session_id,state,last_seen_at`,
      [source,sessionId,owner,state,jobId],
    );
    res.json({ accepted: true, session: result.rows[0] });
  } catch (error) { queryError(res, error); }
});

// Human visibility is super-admin-only until proper multi-tenant support exists.
router.get("/bridge/admin/jobs", ...adminOnly, async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT id,source,external_id,source_session_id,title,status,owner,created_at,updated_at,
       callback_received_at,result_verified_at FROM ${schema}.jobs j
       WHERE ($1::boolean OR NOT EXISTS (
         SELECT 1 FROM ${schema}.job_events e
         WHERE e.job_id=j.id AND e.kind='DASHBOARD_ARCHIVED'
       ))
       ORDER BY created_at DESC LIMIT 100`,
      [req.query.includeArchived === "true"],
    );
    const hidden = await pool.query(
      "SELECT DISTINCT entity_id FROM public.audit_logs " +
      "WHERE action='dashboard_hidden' AND entity_type='ai_task' " +
      "AND entity_id ~ '^[0-9]+$' LIMIT 5000",
    );
    // DEV-only display enrichment. Never rewrite the canonical registry status,
    // claim a job, replay a command, or acknowledge a failed notification.
    let passiveEventClassification: "AVAILABLE" | "UNAVAILABLE" | undefined;
    const passiveIds = new Set<string>();
    if (process.env.NODE_ENV === "development" &&
        (process.env.APP_ENV === undefined || process.env.APP_ENV === "development") &&
        process.env.PUBLIC_APP_BASE_URL === "https://dev-ai-task.cstlogistic.co.id" &&
        process.env.SUPABASE_URL_DEV === "https://xssrfshdrtdfupgqwfdw.supabase.co") {
      try {
        const candidates = result.rows.filter(row => row.source === "AI_CORE" &&
          row.status === "QUEUED" && row.owner === null &&
          parseAiCoreExternalId(row.external_id)?.kind === "bridge-command");
        if (candidates.length) {
          const passive = await pool.query(
            `SELECT j.id FROM ai_task_bridge.jobs j
             JOIN ai_platform.ai_coding_bridge_commands c ON c.id=CASE
               WHEN j.external_id ~ '^bridge-command:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
               THEN split_part(j.external_id,':',2)::uuid ELSE NULL END
             WHERE j.id=ANY($1::uuid[]) AND j.source='AI_CORE' AND j.status='QUEUED'
               AND j.owner IS NULL AND j.lease_token IS NULL
               AND c.command_type='EVENT_BINDING' AND c.status='RECEIVED'
               AND coalesce(c.metadata_json->>'assignedClientId','')=''`,
            [candidates.map(row => row.id)],
          );
          for (const row of passive.rows) passiveIds.add(row.id);
        }
        passiveEventClassification = "AVAILABLE";
      } catch (error) {
        passiveIds.clear();
        passiveEventClassification = "UNAVAILABLE";
        console.warn("DEV passive event classification unavailable", error instanceof Error ? error.name : "unknown");
      }
    }
    let sourceSyncGap: DevBridgeSourceGap | undefined;
    if (devLedgerEnvironmentAllowed(process.env, req.hostname)) {
      try {
        const gap = await pool.query(DEV_BRIDGE_SOURCE_GAP_SQL);
        sourceSyncGap = projectDevBridgeSourceGap(gap.rows);
      } catch (error) {
        sourceSyncGap = unavailableDevBridgeSourceGap();
        console.warn("DEV source coverage unavailable", error instanceof Error ? error.name : "unknown");
      }
    }
    const jobs = result.rows.map(row => passiveIds.has(row.id)
      ? { ...row, queue_classification: "PASSIVE_EVENT" } : row);
    res.json({ jobs, hiddenTaskIds: hidden.rows.map(row => Number(row.entity_id)),
      ...(passiveEventClassification ? { passiveEventClassification } : {}),
      ...(sourceSyncGap ? { sourceSyncGap } : {}) });
  } catch (error) { queryError(res, error); }
});
router.get("/bridge/admin/sessions", ...adminOnly, async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT source,session_id,state,owner,job_id,last_seen_at,
       (last_seen_at > now()-interval '90 seconds') AS heartbeat_recent
       FROM ${schema}.sessions ORDER BY last_seen_at DESC LIMIT 100`,
    );
    res.json({ sessions: result.rows });
  } catch (error) { queryError(res, error); }
});
router.get("/bridge/admin/jobs/:id/events", ...adminOnly, async (req: Request, res: Response): Promise<void> => {
  const id = uuidParam(req);
  if (!safeUuid(id)) { res.status(400).json({ error: "Invalid job ID" }); return; }
  try {
    const result = await pool.query(
      `SELECT event_id,kind,sender,payload,received_at FROM ${schema}.job_events
       WHERE job_id=$1 ORDER BY received_at DESC LIMIT 100`, [id],
    );

    // CST-DEV only. Enrich a selected failed bridge-command with bounded
    // diagnostics from its own canonical source. Do not expose response text,
    // metadata, attestation, credentials or command instructions; no writes.
    let failureDiagnostic = null;
    if (process.env.NODE_ENV === "development" &&
        (process.env.APP_ENV === undefined || process.env.APP_ENV === "development") &&
        process.env.PUBLIC_APP_BASE_URL === "https://dev-ai-task.cstlogistic.co.id" &&
        process.env.SUPABASE_URL_DEV === "https://xssrfshdrtdfupgqwfdw.supabase.co" &&
        result.rows.some(row => row.kind === "WORKER_FAILED")) {
      try {
        const diagnostics = await pool.query(
          `SELECT
            CASE
              WHEN r.id IS NULL THEN 'NO_FAILED_RESPONSE'
              WHEN r.metadata_json->>'reason' = 'CDP_STAGE_NAVIGATION_UNKNOWN_NO_RETRY' THEN 'NAVIGATION_UNKNOWN_NO_RETRY'
              WHEN r.metadata_json->>'reason' = 'NATIVE_CAPTURE_RATE_LIMITED_RECONCILIATION_REQUIRED' THEN 'RATE_LIMITED_RECONCILIATION_REQUIRED'
              WHEN coalesce(r.metadata_json->>'reason','') ~* '(rate.?limit|too many requests|429)' THEN 'RATE_LIMITED'
              WHEN coalesce(r.metadata_json->>'reason','') ~* '(attest|challenge|signature|proof|verif)' THEN 'VERIFICATION_FAILED'
              WHEN coalesce(r.metadata_json->>'reason','') ~* '(timeout|timed out|deadline)' THEN 'TIMEOUT'
              WHEN coalesce(r.metadata_json->>'reason','') ~* '(browser|cdp|navigation|tab|playwright)' THEN 'BROWSER_UNCONFIRMED'
              WHEN coalesce(r.metadata_json->>'reason','') ~* '(auth|login|session|permission)' THEN 'AUTH_OR_SESSION'
              WHEN nullif(btrim(r.metadata_json->>'reason'),'') IS NULL THEN 'NOT_RECORDED'
              ELSE 'OTHER_RECORDED_REASON'
            END AS reason_category,
            coalesce(c.metadata_json->>'deliveryCode' = 'UNKNOWN_UNVERIFIED', false) AS delivery_unverified,
            coalesce(c.metadata_json->>'e2eCode' = 'UNKNOWN_UNVERIFIED', false) AS e2e_unverified,
            CASE
              WHEN r.id IS NULL THEN 'MISSING_FAILED_RESPONSE'
              WHEN (c.metadata_json->>'statusCode' = 'FAILED'
                AND r.metadata_json->>'statusCode' = 'FAILED'
                AND r.checkpoint_json->>'status' = 'FAILED'
                AND r.checkpoint_json->>'statusCode' = 'FAILED'
                AND c.metadata_json->>'deliveryCode' = 'UNKNOWN_UNVERIFIED'
                AND c.metadata_json->>'e2eCode' = 'UNKNOWN_UNVERIFIED'
                AND r.metadata_json->>'deliveryCode' = c.metadata_json->>'deliveryCode'
                AND r.metadata_json->>'e2eCode' = c.metadata_json->>'e2eCode'
                AND r.checkpoint_json->>'deliveryCode' = c.metadata_json->>'deliveryCode'
                AND r.checkpoint_json->>'e2eCode' = c.metadata_json->>'e2eCode') IS NOT TRUE
                THEN 'TERMINAL_EVIDENCE_UNCONFIRMED'
              WHEN r.metadata_json->'chatgptSubmitted' = 'true'::jsonb
                OR r.metadata_json->'modelInvoked' = 'true'::jsonb
                OR r.metadata_json->'browserConfirmed' = 'true'::jsonb
                OR r.metadata_json->'verifiedAssistantReply' = 'true'::jsonb
                OR r.metadata_json->'verified' = 'true'::jsonb
                THEN 'REPORTED_EXECUTION_SIGNAL'
              WHEN r.metadata_json->'chatgptSubmitted' = 'false'::jsonb
                AND r.metadata_json->'modelInvoked' = 'false'::jsonb
                AND r.metadata_json->'browserConfirmed' = 'false'::jsonb
                AND r.metadata_json->'verifiedAssistantReply' = 'false'::jsonb
                AND r.metadata_json->'verified' = 'false'::jsonb
                THEN 'REPORTED_NO_EXECUTION_SIGNAL'
              ELSE 'INCOMPLETE_STAGE_EVIDENCE'
            END AS reconciliation_category
          FROM ai_task_bridge.jobs j
          JOIN ai_platform.ai_coding_bridge_commands c ON c.id = CASE
            WHEN j.external_id ~ '^bridge-command:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
            THEN split_part(j.external_id, ':', 2)::uuid ELSE NULL END
          LEFT JOIN LATERAL (
            SELECT id, metadata_json, checkpoint_json FROM ai_platform.ai_coding_bridge_responses
            WHERE command_id=c.id AND kind='FAILED'
            ORDER BY created_at DESC, id DESC LIMIT 1
          ) r ON true
          WHERE j.id=$1 AND j.source='AI_CORE' AND j.status='FAILED' AND c.status='FAILED'
          LIMIT 1`, [id],
        );
        const row = diagnostics.rows[0];
        if (row) failureDiagnostic = {
          source: "canonical_bridge_response",
          reasonCategory: row.reason_category,
          deliveryUnverified: row.delivery_unverified === true,
          e2eUnverified: row.e2e_unverified === true,
          reconciliationCategory: row.reconciliation_category,
          retryAllowed: false,
        };
      } catch (error) {
        // Optional diagnostic never makes the existing event history unavailable.
        console.warn("AI Task bridge failure diagnostic unavailable", error instanceof Error ? error.name : "unknown");
      }
    }
    res.json({ events: result.rows, failureDiagnostic });
  } catch (error) { queryError(res, error); }
});

attachBridgeCleanupRoutes(router);
attachBridgeDashboardVisibilityRoutes(router);

attachB005WorkerRoutes(router,requireDevBatchRecovery);
attachB006WorkerRoutes(router,requireBridge);
// Fixed new-generation routes, using the existing producer service principal.
const successorBase="/bridge/dev/batches/"+B006_BATCH+"/jobs/"+B006_JOB+"/successor";
router.get(successorBase+"/generation3-disposition",requireBridge,createGeneration3ObserverHandler());
// Generation 3 has a fixed separate route family; default-OFF, root proof and
// authenticated one-use consent are mandatory for reserve.
const g3Base=successorBase+"/generation3";
router.post(g3Base+"/reserve",requireBridge,createGeneration3BridgeHandler("reserve"));
// Exact G3 producer only. Root independently supplies continuation admission.
router.post(g3Base+"/continue-native-noeffect",requireBridge,createGeneration3BridgeHandler("continue-native-noeffect"));
router.get(g3Base+"/continuation-readback",requireBridge,createGeneration3BridgeHandler("continuation-readback"));
router.get(g3Base+"/preflight",requireBridge,createGeneration3BridgeHandler("preflight"));
for(const phase of ["claim-initial","failure","claim-remedial","plan","result"] as const){
 router.post(g3Base+"/"+phase,requireBridge,createGeneration3BridgeHandler(phase));
}
router.post(g3Base+"/complete",requireReceipt,createGeneration3BridgeHandler("complete"));
router.get(g3Base+"/final-readback",requireReceipt,createGeneration3BridgeHandler("final-readback"));
router.get(successorBase+"/preflight",requireBridge,createB00106SuccessorBridgeHandler("preflight"));
for(const phase of ["reserve","claim-initial","failure","claim-remedial","plan","result"] as const){
 router.post(successorBase+"/"+phase,requireBridge,createB00106SuccessorBridgeHandler(phase));
}
// Separate receiver service principal; no producer token, request body or generic ACK fallback.
router.post(successorBase+"/complete",requireReceipt,createB00106SuccessorBridgeHandler("complete"));
router.get(successorBase+"/final-readback",requireReceipt,createB00106SuccessorBridgeHandler("final-readback"));
attachB006NoEffectReclaimRoutes(router,{requireProducer:requireBridge,requireCustodian:requireDevBatchRecovery});
attachB006PostnativeRoutes(router,{requireProducer:requireBridge,requireCustodian:requireDevBatchRecovery});
attachB006Retry1Routes(router,{requireProducer:requireBridge,requireCustodian:requireDevBatchRecovery});
export default router;
