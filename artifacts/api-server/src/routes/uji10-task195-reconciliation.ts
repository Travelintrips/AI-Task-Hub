import { Router, type Request, type Response, type NextFunction } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import { pool } from "@workspace/db";
import { requireAuth, requireRole, getCompanyIdForWrite } from "../middleware/auth";
import { configuredScope, reserveReconciliation, persistRecoveredSource,
  readReceiverEvidence, persistRecoveredAck, readReconciliation } from "../lib/uji10-task195-ledger.mjs";
import { verifyTrustConfiguration, verifySourceSignatureAdmission } from "../lib/uji10-task195-reconciliation.mjs";

const router = Router();
const base = "/ai-tasks/195/openclaw-reconciliation";
function trust() {
  const e = process.env;
  return {
    enabled: e.UJI10_TASK195_ENABLED === "true", environment: "CST-DEV", companyId: "default", taskId: 195,
    sessionId: e.UJI10_TASK195_SESSION_ID, runId: e.UJI10_TASK195_RUN_ID,
    resultSha256: e.UJI10_TASK195_RESULT_SHA256, sourceLogSha256: e.UJI10_TASK195_LOG_SHA256,
    sourcePublicKey: e.UJI10_TASK195_SOURCE_PUBLIC_KEY, sourceFingerprint: e.UJI10_TASK195_SOURCE_FINGERPRINT,
    receiverPublicKey: e.UJI10_TASK195_RECEIVER_PUBLIC_KEY, receiverFingerprint: e.UJI10_TASK195_RECEIVER_FINGERPRINT,
  };
}
function scoped(req: Request,res: Response,next: NextFunction) {
  res.setHeader("Cache-Control","no-store");
  if (!configuredScope(process.env,req.hostname)) {res.status(404).json({error:"NOT_FOUND"});return;}
  try { verifyTrustConfiguration(trust()); }
  catch {res.status(503).json({error:"UJI10_TRUST_NOT_CONFIGURED"});return;}
  next();
}
function owner(req: Request,res: Response,next: NextFunction) {
  if (getCompanyIdForWrite(req)!=="default" || req.user?.role!=="super_admin" ||
      req.user.authSource!=="supabase_google_identity" || !req.user.authSupabaseId) {
    res.status(403).json({error:"UJI10_VERIFIED_OWNER_REQUIRED"});return;
  }
  next();
}
const authorizedOwner = [scoped,requireAuth,requireRole("super_admin"),owner];
// The established official receiver credential is distinct from the bridge
// producer credential. Even it cannot finalize without the pinned receiver signature.
function receiver(req: Request,res: Response,next: NextFunction) {
  const expected=process.env.AI_TASK_BRIDGE_ACK_TOKEN;
  const presented=req.headers.authorization?.startsWith("Bearer ")?req.headers.authorization.slice(7):"";
  if (!expected || expected.length<32 || expected===process.env.AI_TASK_BRIDGE_TOKEN) {
    res.status(503).json({error:"UJI10_RECEIVER_AUTH_NOT_CONFIGURED"});return;
  }
  const hash=(s:string)=>createHash("sha256").update(s).digest();
  if (!presented || !timingSafeEqual(hash(expected),hash(presented))) {
    res.status(401).json({error:"UJI10_RECEIVER_AUTH_REQUIRED"});return;
  }
  next();
}
function failure(res:Response,error:unknown) {
  const code=error instanceof Error?error.message:"";
  // Do not expose raw DB, signature library, or configuration errors.
  const safe=/^(?:DEV_SCOPE_DENIED|TRUST_[A-Z_]+|LEDGER_[A-Z_]+|CHALLENGE_EXPIRED|INVALID_TIME|INVALID_PROOF_SHAPE|PROOF_[A-Z_]+|SIGNATURE_[A-Z_]+|SOURCE_[A-Z_]+|RECEIVER_[A-Z_]+|TASK_IDENTITY_DENIED|ORIGINAL_EXECUTION_ALREADY_EXISTS|OWNER_[A-Z_]+|BINDING_[A-Z_]+|ACK_WRITE_CONFLICT)$/.test(code);
  res.status(safe?409:503).json({error:safe?code:"UJI10_LEDGER_UNAVAILABLE"});
}
router.post(base+"/reserve",...authorizedOwner,async(req,res)=>{
  try {res.json({ledger:await reserveReconciliation(pool,trust(),String(req.user!.id))});}
  catch(error){failure(res,error);}
});
router.get(base,...authorizedOwner,async(_req,res)=>{
  try {res.json({reconciliation:await readReconciliation(pool,trust())});}
  catch(error){failure(res,error);}
});
// Source signature authenticates the exact task, scope, challenge and history.
// No general bridge credential is transferred to the DELL source.
router.post(base+"/source",scoped,async(req,res)=>{
  try {const t=trust();verifySourceSignatureAdmission(t,req.body);res.status(202).json({reconciliation:await persistRecoveredSource(pool,t,req.body)});}
  catch(error){failure(res,error);}
});
router.get(base+"/receiver-evidence",scoped,receiver,async(_req,res)=>{
  try {res.json(await readReceiverEvidence(pool,trust()));}
  catch(error){failure(res,error);}
});
router.post(base+"/ack",scoped,receiver,async(req,res)=>{
  try {res.json({reconciliation:await persistRecoveredAck(pool,trust(),req.body)});}
  catch(error){failure(res,error);}
});
export default router;
