// Uses only the existing app audit log. No bridge/OTP table, protected
// authorization file, scheduling, or runtime side effect is part of this API.
import type { IRouter, Request, Response } from "express";
import { and, eq, sql } from "drizzle-orm";
import { db, auditLogsTable } from "@workspace/db";
import { requireAuth, type AuthUser } from "../middleware/auth";
import { ACTION, BATCH, ORIGIN, PARENT, PLAN, planConfigured, planFor,
  readPlan, recordPlanOnce, validPlanInput } from "../lib/b00106-recovery-plan";

const route = "/auth/gpt02/b00106-recovery-plan";
const moduleName = "b00106_recovery_plan";
const auditKey = and(eq(auditLogsTable.companyId,"default"),
  eq(auditLogsTable.module,moduleName),eq(auditLogsTable.action,ACTION),
  eq(auditLogsTable.entityType,PLAN.successorId));
const columns = {id:auditLogsTable.id, after:auditLogsTable.after, createdAt:auditLogsTable.createdAt};
const readCommitted = () => db.select(columns).from(auditLogsTable).where(auditKey).limit(2);

function gate(req: Request, res: Response): AuthUser | null {
  res.setHeader("Cache-Control","no-store");
  if (!planConfigured(process.env) || req.hostname !== new URL(ORIGIN).hostname) {
    res.status(404).json({error:"PLAN_DISABLED"}); return null;
  }
  const owner = req.user;
  if (!owner || owner.role !== "super_admin" || (owner.companyId !== null && owner.companyId !== "default") ||
      Object.keys(req.query).length !== 0) {
    res.status(403).json({error:"OWNER_REQUIRED"}); return null;
  }
  return owner;
}

async function save(owner:AuthUser, after:string) {
  return recordPlanOnce(after, {
    readCommitted,
    commitOnce: expected => db.transaction(async tx => {
      // Serialize decisions for this exact request across instances. The
      // original batch, user, claims, ledger and worker history are read-only.
      await tx.execute(sql`SET LOCAL lock_timeout = '2s'`);
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${PLAN.successorId}, 0))`);
      const existing = readPlan(await tx.select(columns).from(auditLogsTable)
        .where(auditKey).limit(2),expected);
      if (existing) return existing;
      const valid = await tx.execute(sql`
        SELECT 1 FROM public.autonomous_batch_jobs j
        JOIN public.autonomous_batches a ON a.id = j.batch_id
        JOIN public.users u ON u.id::text = ${String(owner.id)}
        WHERE a.company_id='default' AND a.id=${BATCH} AND j.job_key='B001-06'
          AND j.status='PENDING' AND j.bridge_job_id=${PARENT}
          AND j.bridge_callback_id=${"b00106-owner-"+PARENT}
          AND u.role='super_admin' AND u.status='active' AND u.is_active IS TRUE
          AND u.company_id IS NOT DISTINCT FROM ${owner.companyId}
          AND lower(btrim(u.email))=${owner.email.trim().toLowerCase()}
        LIMIT 2 FOR SHARE OF u, j, a`);
      if (valid.rows.length !== 1 || !planConfigured(process.env)) throw Error("PLAN_CHANGED");
      const row = readPlan(await tx.insert(auditLogsTable).values({
        companyId:"default",action:ACTION,module:moduleName,entityType:PLAN.successorId,
        after:expected
      }).returning(columns),expected);
      if (!row) throw Error("PLAN_NOT_RECORDED");
      return row;
    },{isolationLevel:"read committed"})
  });
}

export function attachRecoveryPlanRoutes(router:IRouter,
  verifyOwner:(req:Request,googleAccessToken:string)=>Promise<AuthUser>) {
  router.get(route+"/status",requireAuth,async (req:Request,res:Response):Promise<void>=>{
    const owner=gate(req,res); if (!owner) return;
    try {
      const {requestId,after}=planFor(owner);
      const row=readPlan(await readCommitted(),after);
      res.json({...PLAN,requestId,recordedAt:row?.createdAt.toISOString() ?? null});
    } catch { res.status(503).json({error:"PLAN_READBACK_REQUIRED"}); }
  });
  router.post(route+"/approve",requireAuth,async (req:Request,res:Response):Promise<void>=>{
    const owner=gate(req,res); if (!owner) return;
    if (req.get("origin") !== ORIGIN || req.get("sec-fetch-site") !== "same-origin" ||
        !req.is("application/json")) { res.status(403).json({error:"PLAN_ORIGIN_REQUIRED"});return; }
    try {
      const {requestId,after}=planFor(owner);
      if (!validPlanInput(req.body,requestId,req.get("x-b00106-plan"))) {
        res.status(400).json({error:"PLAN_MISMATCH"});return;
      }
      // Identity is verified anew for each deliberate click. No prior OTP
      // decision and no caller-provided identity can authorize this route.
      const verified=await verifyOwner(req,req.body.googleAccessToken).catch(()=>null);
      if (!verified || verified !== owner || planFor(verified).after !== after) {
        res.status(403).json({error:"FRESH_OWNER_REQUIRED"});return;
      }
      const recordedAt=await save(verified,after);
      res.json({...PLAN,requestId,recordedAt});
    } catch { res.status(503).json({error:"PLAN_READBACK_REQUIRED"}); }
  });
}
