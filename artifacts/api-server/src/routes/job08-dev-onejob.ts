/** Dedicated CST-DEV one-job registration + independent receiver. No generic bridge, worker, notification or execution API. */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Router, type Request, type Response, type NextFunction } from "express";
import pg from "pg";
import { requireAuth, requireRole, getCompanyIdForWrite } from "../middleware/auth";
import { hasRecentVerifiedGpt02DevGoogleOperator } from "../lib/gpt02-google-auth-gate.mjs";
import { PURPOSE, ORIGIN, HOST, LOGIN, RECEIVER_LOGIN, UUID, HEX64, configuredScope,
  dedicatedDbConfig, verifiedDedicatedReceiver, exactBody, taskId, exactTime, assertSingleton,
  verifySourceSnapshot, verifySignedExit } from "../lib/job08-isolated-contract.mjs";

const router=Router();
const base="/job08/dev/onejob";
function readBuildSha(): string|undefined {
  try {return readFileSync(new URL("./build-sha",import.meta.url),"utf8").trim();} catch{return undefined;}
}
const buildSha=readBuildSha();
const coreSha=()=>process.env.JOB08_DEV_CORE_RELEASE_SHA??"";
const configuredJobId=()=>process.env.JOB08_DEV_JOB_ID??"";
function scoped(req:Request,res:Response,next:NextFunction):void {
  res.setHeader("Cache-Control","no-store");
  if(req.get("host")!==HOST||!configuredScope(process.env,req.hostname,buildSha)){res.sendStatus(404);return;}
  next();
}
function owner(req:Request,res:Response,next:NextFunction):void {
  if(process.env.JOB08_DEV_GITHUB_OWNER_PROOF_SHA256!==undefined||req.query.companyId!=="default"||getCompanyIdForWrite(req)!=="default"||req.user?.role!=="super_admin"||
    !hasRecentVerifiedGpt02DevGoogleOperator(req.user)||
    (req.method==="POST"&&req.get("origin")!==ORIGIN)) {
    res.status(403).json({error:"JOB08_FRESH_GOOGLE_OWNER_AND_DEV_SCOPE_REQUIRED"});return;
  }
  next();
}
function receiver(req:Request,res:Response,next:NextFunction):void {
  const status=verifiedDedicatedReceiver(process.env,req.get("authorization"));
  if(status!=="VERIFIED"){
    res.status(status==="UNCONFIGURED"?503:401).json({error:"JOB08_DEDICATED_RECEIVER_REQUIRED"});return;
  }
  next();
}
const ownerGuards=[scoped,requireAuth,requireRole("super_admin"),owner];
const receiverGuards=[scoped,receiver];
type Lane="hub"|"receiver";
async function usingDedicated<T>(lane:Lane,fn:(client:pg.Client)=>Promise<T>):Promise<T>{
  const cfg=dedicatedDbConfig(process.env,lane);
  if(!cfg)throw Error("JOB08_DB_LANE_UNAVAILABLE");
  const login=lane==="hub"?LOGIN:RECEIVER_LOGIN;
  const role=lane==="hub"?"job08_dev_hub":"job08_dev_receiver";
  const other=lane==="hub"?"job08_dev_receiver":"job08_dev_hub";
  const client=new pg.Client(cfg);
  try {
    await client.connect();
    // Recheck actual session role and narrow privileges. Never fall back to the
    // application DB pool, nor to a producer, worker or other receiver login.
    const r=await client.query(`SELECT current_user=$1 AND session_user=$1
      AND pg_catalog.pg_has_role(current_user,$2,'USAGE') AND NOT pg_catalog.pg_has_role(current_user,$3,'MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'job08_dev_worker','MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'aicore_dev_runtime','MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'pg_write_all_data','MEMBER')
      AND NOT pg_catalog.pg_has_role(current_user,'pg_read_all_data','MEMBER')
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)
      AND NOT pg_catalog.has_table_privilege(current_user,'public.ai_tasks','INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT pg_catalog.has_table_privilege(current_user,'public.ai_execution_jobs','INSERT,UPDATE,DELETE,TRUNCATE')
      -- The dedicated login intentionally has no USAGE on ai_task_bridge. Resolve the
      -- exact catalog relation OID, require it to exist, and check its ACL without granting USAGE.
      AND EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='ai_task_bridge' AND c.relname='jobs' AND c.relkind IN ('r','p')
        AND NOT pg_catalog.has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))
      AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.reservation','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.source_command','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND NOT pg_catalog.has_table_privilege(current_user,'job08_dev.hub_ack','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.register(uuid,text,text,text,timestamp with time zone)','EXECUTE')=$4::boolean)
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.read_singleton()','EXECUTE')=$4::boolean)
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.source_snapshot(uuid)','EXECUTE')=(NOT $4::boolean))
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.ack(uuid,bigint,uuid,text)','EXECUTE')=(NOT $4::boolean))
      AND (pg_catalog.has_function_privilege(current_user,'job08_dev.read_receipt(uuid)','EXECUTE')=(NOT $4::boolean)) AS allowed`,[login,role,other,lane==="hub"]);
    if(r.rows.length!==1||r.rows[0].allowed!==true)throw Error("JOB08_DB_PRIVILEGE_DENIED");
    return await fn(client);
  }finally{await client.end().catch(()=>undefined);}
}
async function singleton(client:pg.Client):Promise<unknown>{
  const r=await client.query("SELECT job08_dev.read_singleton() AS receipt");
  if(r.rows.length!==1)throw Error("JOB08_BINDING_INVALID");
  return r.rows[0].receipt;
}
function receiptShape(receipt:Record<string,unknown>|null,association:{jobId:string;hubTaskId:number;resultId:string;sourceDigest:string}){
  if(!receipt||receipt.job_id!==association.jobId||Number(receipt.hub_task_id)!==association.hubTaskId||
    receipt.result_id!==association.resultId||receipt.source_snapshot_sha256!==association.sourceDigest||
    typeof receipt.receipt_id!=="string"||!UUID.test(receipt.receipt_id)||receipt.ack_state!=="FINAL_ACK_PASS"||!exactTime(receipt.acknowledged_at))
    throw Error("JOB08_ACK_READBACK_INVALID");
  return {jobId:association.jobId,hubTaskId:association.hubTaskId,resultId:association.resultId,
    receiptId:receipt.receipt_id,sourceSnapshotSha256:association.sourceDigest,
    acknowledgedAt:receipt.acknowledged_at,ackState:"FINAL_ACK_PASS",finalAckVerified:true};
}
function ownerProjection(row:unknown,approver:string){
  const r=assertSingleton(row,buildSha!);
  if(r.job_id!==configuredJobId()||r.hub_approver!==approver||r.approver!==approver)throw Error("JOB08_BINDING_INVALID");
  let receipt=null;
  if(r.receipt!==null&&r.receipt!==undefined){
    const association=verifySourceSnapshot(r,r.job_id,Number(r.hub_task_id),r.result_id,buildSha!,coreSha());
    verifySignedExit(r,process.env);
    receipt=receiptShape(r.receipt,association);
  }
  // Owner only: ref is job-bound, short-lived consent material, not a service token.
  return {purpose:PURPOSE,jobId:r.job_id,hubTaskId:Number(r.hub_task_id),
    ownerApprovalRef:Date.parse(r.approval_deadline)>Date.now()&&r.source_state==="RESERVED"?r.owner_approval_ref:null,
    approvalDeadline:r.approval_deadline,hubReleaseSha:r.hub_release_sha,expectedCoreReleaseSha:coreSha(),coreTaskId:r.task_id??null,
    coreCommandId:r.command_id??null,sourceState:r.source_state,resultId:r.result_id??null,
    receipt,genericDispatchPermitted:false,modelRequestsPermitted:false};
}
function fail(res:Response,error:unknown){
  const code=error instanceof Error?error.message:"";
  // Do not expose SQL, raw evidence, signatures, credentials or connection errors.
  const semantic=/^JOB08_(BINDING_INVALID|SOURCE_INVALID|EVENT_CHAIN_INVALID|TIMELINE_INVALID|EXIT_DIGEST_INVALID|EXIT_PROOF_INVALID|EXIT_SIGNATURE_INVALID|EXIT_BINDING_INVALID|EXIT_TIMELINE_INVALID|ACK_READBACK_INVALID|OWNER_APPROVAL_EXPIRED)$/.test(code);
  res.status(semantic?409:503).json({error:semantic?code:"JOB08_LANE_UNAVAILABLE"});
}
router.get(base,...ownerGuards,async(req,res)=>{
  try{
    const r=await usingDedicated("hub",singleton);
    res.json({registration:r===null?null:ownerProjection(r,req.user!.authSupabaseId!)});
  }catch(error){fail(res,error);}
});
router.post(base+"/register",...ownerGuards,async(req,res)=>{
  if(!exactBody(req.body,["purpose","approve"])||req.body.purpose!==PURPOSE||req.body.approve!==true){
    res.status(400).json({error:"JOB08_EXACT_ONE_JOB_APPROVAL_REQUIRED"});return;
  }
  const approver=req.user!.authSupabaseId!;
  try{
    const result=await usingDedicated("hub",async client=>{
      const previous=await singleton(client);
      if(previous!==null)return {registration:ownerProjection(previous,approver),reused:true};
      // Security-definer SQL owns atomic exact-task creation + singleton binding.
      // The caller cannot supply task id, title, scope, SHA, deadline or approval ref.
      const ref=randomBytes(32).toString("hex");
      const activationDeadline=Date.parse(process.env.JOB08_DEV_ACTIVATION_DEADLINE??"");
      if(!Number.isFinite(activationDeadline)||activationDeadline<=Date.now())throw Error("JOB08_OWNER_APPROVAL_EXPIRED");
      const deadline=new Date(Math.min(Date.now()+10*60_000,activationDeadline)).toISOString();
      const r=await client.query("SELECT job08_dev.register($1::uuid,$2::text,$3::text,$4::text,$5::timestamptz) AS registration",[configuredJobId(),ref,approver,buildSha,deadline]);
      const persisted=await singleton(client);
      if(!r.rows[0]?.registration||persisted===null)throw Error("JOB08_BINDING_INVALID");
      const registration=ownerProjection(persisted,approver);
      if(registration.ownerApprovalRef!==ref||registration.jobId!==r.rows[0].registration.job_id)throw Error("JOB08_BINDING_INVALID");
      return {registration,reused:false};
    });
    res.status(result.reused?200:201).json(result);
  }catch(error){fail(res,error);}
});
// Only the separate receiver can request a result ACK; all identifiers are
// cross-checked against the independent canonical DB snapshot and the pinned
// supervisor's signed OS exit attestation. No worker-supplied status accepted.
router.post(base+"/receiver/ack",...receiverGuards,async(req,res)=>{
  if(!exactBody(req.body,["jobId","hubTaskId","resultId"])||typeof req.body.jobId!=="string"||req.body.jobId!==configuredJobId()||!UUID.test(req.body.jobId)||
    typeof req.body.hubTaskId!=="number"||!taskId(req.body.hubTaskId)||typeof req.body.resultId!=="string"||!UUID.test(req.body.resultId)){
    res.status(400).json({error:"JOB08_EXACT_ACK_ASSOCIATION_REQUIRED"});return;
  }
  const jobId=req.body.jobId,hubTaskId=req.body.hubTaskId,resultId=req.body.resultId;
  try{
    const result=await usingDedicated("receiver",async client=>{
      const r=await client.query("SELECT job08_dev.source_snapshot($1::uuid) AS source",[jobId]);
      const source=r.rows[0]?.source;
      const association=verifySourceSnapshot(source,jobId,hubTaskId,resultId,buildSha!,coreSha(),process.env.JOB08_DEV_GITHUB_OWNER_PROOF_SHA256);
      const exit=verifySignedExit(source,process.env);
      const prior=(await client.query("SELECT job08_dev.read_receipt($1::uuid) AS receipt",[jobId])).rows[0]?.receipt;
      if(prior)return {receipt:receiptShape(prior,association),reused:true,...exit};
      if(Date.parse(source.approval_deadline)<=Date.now())throw Error("JOB08_OWNER_APPROVAL_EXPIRED");
      const ack=(await client.query("SELECT job08_dev.ack($1::uuid,$2::bigint,$3::uuid,$4::text) AS receipt",
        [association.jobId,association.hubTaskId,association.resultId,association.sourceDigest])).rows[0]?.receipt;
      const receipt=receiptShape(ack,association);
      const persisted=(await client.query("SELECT job08_dev.read_receipt($1::uuid) AS receipt",[jobId])).rows[0]?.receipt;
      if(receiptShape(persisted,association).receiptId!==receipt.receiptId)throw Error("JOB08_ACK_READBACK_INVALID");
      return {receipt,reused:false,...exit};
    });
    res.json(result);
  }catch(error){fail(res,error);}
});
export default router;

