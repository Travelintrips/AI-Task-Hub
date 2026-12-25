import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  aiExecutionJobsTable, aiTasksTable, teamMembersTable, auditLogsTable, db,
} from "@workspace/db";
import { getCompanyIdForWrite, requireAuth } from "../middleware/auth";
import { logger } from "../lib/logger";
import {
  assessGpt02PreparationAdmission, assessGpt02HistoricalInstructionRepair, assessGpt02Task200FormatRepair,
} from "../lib/gpt02-preparation-admission.mjs";
import { createCoreTaskPreparer } from "../lib/gpt02-core-task-preparation.mjs";
import { assessGpt02PreparerCatalog } from "../lib/gpt02-preparer-readiness.mjs";
import { hasRecentVerifiedGpt02DevGoogleOperator, preparationReadinessForOperator } from "../lib/gpt02-google-auth-gate.mjs";

const router: IRouter = Router();

// Catalog inspection uses the server's authenticated DEV DB connection, not
// a role state claimed by a request body. No credential or password hash is
// returned to the UI; only fail-closed readiness metadata is exposed.
async function readDedicatedPreparerCatalog(){
 const result=await db.execute(sql`SELECT
   r.rolname AS "role",r.rolcanlogin AS "canLogin",
   a.rolpassword IS NOT NULL AS "passwordVerifierReady",
   r.rolconnlimit AS "connectionLimit",r.rolvaliduntil AS "validUntil",
   r.rolsuper AS "superuser",r.rolbypassrls AS "bypassRls",
   r.rolcreaterole AS "createRole",r.rolcreatedb AS "createDb",
   r.rolreplication AS "replication",r.rolinherit AS "inherit",
   (SELECT count(*)::integer FROM pg_stat_activity s
       WHERE s.usename=r.rolname AND s.state IS DISTINCT FROM 'idle')
       AS "activeSessions",
   (SELECT count(*)::integer FROM pg_stat_activity s
       WHERE s.usename=r.rolname AND s.state='idle'
         AND s.application_name='Supavisor') AS "knownPooledIdleSessions",
   (SELECT count(*)::integer FROM pg_stat_activity s
       WHERE s.usename=r.rolname AND s.state='idle'
         AND s.application_name IS DISTINCT FROM 'Supavisor') AS "unexpectedIdleSessions",
   (SELECT count(*)::integer FROM pg_auth_members m
       WHERE m.member=r.oid) AS "memberships",
   has_database_privilege(r.oid,current_database(),'CREATE') AS "canCreateDatabase"
   FROM pg_roles r LEFT JOIN pg_authid a ON a.oid=r.oid
   WHERE r.rolname='gpt02_core_prep_login'`);
 const row=result.rows[0]??null;
 return assessGpt02PreparerCatalog(row as Parameters<typeof assessGpt02PreparerCatalog>[0]);
}


// Shared server-derived readback: the GET readiness and POST admission must
// assess precisely the same persisted task, PIC and audit facts.
export async function readPreparationFacts(
  taskId: number, companyId: string,
  actor: {id: string|number;email: string;role: string}|null,
) {
  const [task]=await db.select({
    id:aiTasksTable.id,companyId:aiTasksTable.companyId,status:aiTasksTable.status,
    source:aiTasksTable.source,title:aiTasksTable.title,description:aiTasksTable.description,
    assignedToId:aiTasksTable.assignedToId,assignedTo:aiTasksTable.assignedTo,
  }).from(aiTasksTable)
    .where(and(eq(aiTasksTable.id,taskId),eq(aiTasksTable.companyId,companyId))).limit(1);
  if (!task) return null;
  const [member]=task.assignedToId
    ? await db.select({id:teamMembersTable.id,name:teamMembersTable.name,isActive:teamMembersTable.isActive})
      .from(teamMembersTable)
      .where(and(eq(teamMembersTable.id,task.assignedToId),
        eq(teamMembersTable.companyId,companyId))).limit(1)
    : [];
  const [audit]=await db.select({
    id:auditLogsTable.id,after:auditLogsTable.after,userEmail:auditLogsTable.userEmail,
  }).from(auditLogsTable)
    .where(and(eq(auditLogsTable.companyId,companyId),eq(auditLogsTable.entityId,taskId),
      eq(auditLogsTable.action,"gpt02_pic_assigned")))
    .orderBy(desc(auditLogsTable.createdAt),desc(auditLogsTable.id)).limit(1);
  const executions=await db.select({id:aiExecutionJobsTable.id}).from(aiExecutionJobsTable)
    .where(and(eq(aiExecutionJobsTable.companyId,companyId),
      eq(aiExecutionJobsTable.taskId,taskId))).limit(1);
  const facts={task,member:member??null,audit:audit??null,actor,companyId,
    existingExecutionCount:executions.length};
  let auditPayload:Record<string,unknown>|null=null;
  try { auditPayload=audit?.after ? JSON.parse(audit.after) as Record<string,unknown> : null; } catch { auditPayload=null; }
  const persisted={
    task:{id:task.id,companyId:task.companyId,status:task.status,source:task.source,
      title:task.title,description:task.description,assignedToId:task.assignedToId,
      assignedTo:task.assignedTo},
    member:member?{id:member.id,name:member.name,isActive:member.isActive}:null,
    audit:audit?{id:audit.id,userEmail:audit.userEmail,
      actorIdentity:(auditPayload?.actorIdentity as Record<string,unknown>|undefined)??null,
      memberId:auditPayload?.memberId??null,memberName:auditPayload?.memberName??null,
      taskId:auditPayload?.taskId??null,companyId:auditPayload?.companyId??null,
      operatorApprovalGranted:auditPayload?.operatorApprovalGranted??null,
      commandDispatched:auditPayload?.commandDispatched??null}:null,
    existingExecutionCount:executions.length,
  };
  return {
    preparation:assessGpt02PreparationAdmission(facts),
    historicalRepair:assessGpt02HistoricalInstructionRepair(facts),
    task200FormatRepair:assessGpt02Task200FormatRepair(facts),
    persisted,
  };
}


/** Task #200 Owner facts preview. GET-only, no decision/signature/grant/dispatch. */
router.get("/ai-tasks/200/gpt02-prepare-owner-preview",requireAuth,
 async(req:Request,res:Response):Promise<void>=>{
  res.setHeader("Cache-Control","no-store");
  if(process.env.NODE_ENV!=="development"||process.env.APP_ENV!=="development"){
   res.sendStatus(404);return;
  }
  if(!hasRecentVerifiedGpt02DevGoogleOperator(req.user)){
   res.status(403).json({error:"FRESH_GOOGLE_SUPER_ADMIN_REQUIRED",readOnly:true,dispatchPermitted:false});return;
  }
  if(getCompanyIdForWrite(req)!=="default"){
   res.status(403).json({error:"CST_DEV_COMPANY_SCOPE_REQUIRED",readOnly:true,dispatchPermitted:false});return;
  }
  try{
   const facts=await readPreparationFacts(200,"default",
    req.user?{id:req.user.id,email:req.user.email,role:req.user.role}:null);
   if(!facts){res.sendStatus(404);return;}
   const persisted=facts.persisted;
   if(!persisted){res.status(503).json({error:"TASK200_PERSISTED_FACTS_UNAVAILABLE",readOnly:true,dispatchPermitted:false});return;}
   const instruction=persisted.task.description??"";
   const instructionSha256=createHash("sha256").update(instruction,"utf8").digest("hex");
   const canonicalFacts={task:persisted.task,member:persisted.member,audit:persisted.audit,
    existingExecutionCount:persisted.existingExecutionCount,instructionSha256};
   const factsSha256=createHash("sha256").update(JSON.stringify(canonicalFacts),"utf8").digest("hex");
   res.status(200).json({taskId:200,companyId:"default",task:persisted.task,
    member:persisted.member,picAudit:persisted.audit,
    existingExecutionCount:persisted.existingExecutionCount,instructionSha256,factsSha256,
    preparationEligible:facts.preparation.eligible,reason:facts.preparation.reason,
    formatRepairAvailable:facts.task200FormatRepair.eligible,
    readOnly:true,decisionRecorded:false,ownerSignatureVerified:false,
    issuerSignatureVerified:false,grantIssued:false,dispatchPermitted:false,
    commandDispatched:false,finalAckVerified:false});
  }catch{
   res.status(503).json({error:"TASK200_OWNER_PREVIEW_UNAVAILABLE",readOnly:true,dispatchPermitted:false});
  }
 });

// Readiness is not a cryptographic grant: it returns no secrets or command
// authority, and cannot start a prepared task or alter any runtime state.
router.get("/ai-tasks/:id/gpt02-preparation-readiness", requireAuth,
  async (req: Request, res: Response): Promise<void> => {
  res.setHeader("Cache-Control","no-store");
  if (process.env.NODE_ENV!=="development" || process.env.APP_ENV!=="development") {
    res.sendStatus(404);return;
  }
  if (req.user?.role!=="super_admin") {
    res.status(403).json({error:"SUPER_ADMIN_REQUIRED",dispatchPermitted:false});return;
  }
  const taskId=Number(req.params.id);
  if (!Number.isSafeInteger(taskId) || taskId<=136) {
    res.status(400).json({error:"FRESH_DEV_TASK_ID_REQUIRED",dispatchPermitted:false});return;
  }
  try {
    const companyId=getCompanyIdForWrite(req);
    if (companyId!=="default") {
      res.status(403).json({error:"CST_DEV_COMPANY_SCOPE_REQUIRED",dispatchPermitted:false});return;
    }
    const facts=await readPreparationFacts(taskId,companyId,
      req.user?{id:req.user.id,email:req.user.email,role:req.user.role}:null);
    if (!facts) {res.sendStatus(404);return;}
    const featureEnabled=process.env.GPT02_CORE_PREPARATION_ENABLED==="true";
    const catalog=facts.preparation.eligible?await readDedicatedPreparerCatalog():
      {catalogReady:false,reason:facts.preparation.reason,dispatchPermitted:false};
    let dedicatedConnectionVerified=false;
    let connectionReason="GPT02_PREPARER_INDEPENDENT_AUTH_NOT_VERIFIED";
    // A feature flag and PostgreSQL catalog cannot prove that the *separate*
    // preparer credential is genuinely authenticated. Only a real pinned-TLS
    // READ ONLY identity/privilege proof enables the one-shot UI button.
    if(featureEnabled&&facts.preparation.eligible&&catalog.catalogReady){
      let factory:ReturnType<typeof createCoreTaskPreparer>|undefined;
      try{
        factory=createCoreTaskPreparer({env:process.env,PoolClass:Pool,taskId});
        const proof=await factory.preparer.verifyReadiness();
        dedicatedConnectionVerified=proof.verified===true&&
          proof.readOnly===true&&proof.dispatchPermitted===false;
      }catch(err){
        if (err instanceof Error && err.message==="GPT02_PREPARER_TASK_SCOPE_MISMATCH")
          connectionReason="GPT02_PREPARER_TASK_SCOPE_MISMATCH";
        dedicatedConnectionVerified=false;
      }finally{
        if(factory)await factory.close();
      }
    }
    const serviceReason = !facts.preparation.eligible?facts.preparation.reason:
        !catalog.catalogReady?catalog.reason:
        !featureEnabled?"GPT02_CORE_PREPARATION_NOT_ENABLED":
        !dedicatedConnectionVerified?connectionReason:
          "READY_FOR_PREPARATION_ONLY";
    const {reason, canRequestPreparation} = preparationReadinessForOperator(serviceReason, req.user);
    res.status(200).json({
      taskId,preparationEligible:facts.preparation.eligible,
      historicalRepairAvailable:facts.historicalRepair.eligible,
       task200FormatRepairAvailable:facts.task200FormatRepair.eligible && hasRecentVerifiedGpt02DevGoogleOperator(req.user),
      featureEnabled,preparerRoleReady:catalog.catalogReady,
      dedicatedConnectionVerified,canRequestPreparation,
      reason,
      readOnly:true,commandDispatched:false,operatorApprovalGranted:false,
      dispatchPermitted:false,issuerGrantReady:false,
    });
  } catch {
    logger.warn({taskId,code:"GPT02_PREPARATION_READINESS_UNAVAILABLE"},
      "GPT02 preparation readback unavailable");
    res.status(503).json({error:"GPT02_PREPARATION_READINESS_UNAVAILABLE",
      readOnly:true,dispatchPermitted:false});
  }
});

// A task-specific, explicitly requested PREPARATION only. Inactive by default.
// The dedicated PostgreSQL login can create a PENDING Core task/prepared Hub
// execution, but NEVER issues commands, operator approval, leases or dispatch.
router.post("/ai-tasks/:id/gpt02-prepare", requireAuth,
  async (req: Request, res: Response): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV !== "development" || process.env.APP_ENV !== "development") {
    res.sendStatus(404); return;
  }
  if (req.user?.role !== "super_admin") {
    res.status(403).json({error:"SUPER_ADMIN_REQUIRED",dispatchPermitted:false}); return;
  }
  // Old email-only DEV JWTs are not a verified Google Super Admin session.
  if (!hasRecentVerifiedGpt02DevGoogleOperator(req.user)) {
    res.status(403).json({error:"GPT02_FRESH_GOOGLE_OPERATOR_REQUIRED",dispatchPermitted:false});
    return;
  }
  const origin = req.get("origin"),host=req.get("host");
  try {
    const parsed=new URL(origin ?? "");
    if (!host || parsed.protocol!=="https:" || parsed.host!==host) {
      res.status(403).json({error:"SAME_ORIGIN_REQUIRED",dispatchPermitted:false}); return;
    }
  } catch {
    res.status(403).json({error:"SAME_ORIGIN_REQUIRED",dispatchPermitted:false}); return;
  }
  if (req.get("x-gpt02-intent") !== "prepare-only" ||
      !req.body || typeof req.body !== "object" || Array.isArray(req.body) ||
      Object.keys(req.body).length !== 1 || req.body.prepareOnly !== true) {
    res.status(400).json({error:"EXPLICIT_PREPARE_ONLY_INTENT_REQUIRED",dispatchPermitted:false});
    return;
  }
  const taskId=Number(req.params.id);
  if (!Number.isSafeInteger(taskId) || taskId<=136) {
    res.status(400).json({error:"FRESH_DEV_TASK_ID_REQUIRED",dispatchPermitted:false}); return;
  }
  try {
    const companyId=getCompanyIdForWrite(req);
    if (companyId!=="default") {
      res.status(403).json({error:"CST_DEV_COMPANY_SCOPE_REQUIRED",dispatchPermitted:false}); return;
    }
    const facts=await readPreparationFacts(taskId,companyId,
      req.user?{id:req.user.id,email:req.user.email,role:req.user.role}:null);
    if (!facts) {res.sendStatus(404);return;}
    const admission=facts.preparation;
    if (!admission.eligible || !admission.instruction) {
      res.status(409).json({
        error:admission.reason,prepared:false,
        operatorApprovalGranted:false,dispatchPermitted:false,
      }); return;
    }
    // Never grant preparation through the regular Hub DB login, including
    // service_role and the general app's pool. A dedicated role with TLS and
    // its own least-privilege credential is the only supported path.
    if (process.env.GPT02_CORE_PREPARATION_ENABLED !== "true") {
      res.status(503).json({
        error:"GPT02_CORE_PREPARATION_NOT_ENABLED",prepared:false,
        operatorApprovalGranted:false,dispatchPermitted:false,
      }); return;
    }
    let factory: ReturnType<typeof createCoreTaskPreparer> | undefined;
    try {
      factory=createCoreTaskPreparer({env:process.env,PoolClass:Pool,taskId});
      const prepared=await factory.preparer.prepare({
        companyId,hubTaskId:taskId,projectName:"GPT02 DEV coding lifecycle",
        repository:"Travelintrips/Core-AI-Foundation",branch:"develop",
        instruction:admission.instruction,
      });
      // A preparation reservation is not approval and never wakes a worker.
      res.status(200).json({
        ...prepared,taskId,auditId:admission.auditId,
        preparedOnly:true,operatorApprovalGranted:false,dispatchPermitted:false,
        continuationScheduled:false,commandDispatched:false,
      });
    } finally {
      if (factory) await factory.close();
    }
  } catch (err) {
    if (err instanceof Error && err.message==="GPT02_PREPARER_TASK_SCOPE_MISMATCH") {
      res.status(409).json({error:"GPT02_PREPARER_TASK_SCOPE_MISMATCH",prepared:false,
        operatorApprovalGranted:false,dispatchPermitted:false});
      return;
    }
    logger.warn({taskId,code:"GPT02_PREPARATION_UNAVAILABLE"},
      "Scoped GPT02 DEV preparation failed closed");
    res.status(503).json({
      error:"GPT02_PREPARATION_UNAVAILABLE",prepared:false,
      operatorApprovalGranted:false,dispatchPermitted:false,
    });
  }
});
// Explicit one-time repair for a verified historical command placeholder.
// This only updates the existing task's title and instruction, with an atomic
// audit record. It NEVER touches execution, Core commands, grants or workers.
router.post("/ai-tasks/:id/gpt02-replace-historical-reference", requireAuth,
  async (req: Request, res: Response): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV!=="development" || process.env.APP_ENV!=="development") {
    res.sendStatus(404);return;
  }
  if (req.user?.role!=="super_admin") {
    res.status(403).json({error:"SUPER_ADMIN_REQUIRED",dispatchPermitted:false});return;
  }
  if (!hasRecentVerifiedGpt02DevGoogleOperator(req.user)) {
    res.status(403).json({error:"GPT02_FRESH_GOOGLE_OPERATOR_REQUIRED",dispatchPermitted:false});
    return;
  }
  try {
    const origin=new URL(req.get("origin")??"");
    if (origin.protocol!=="https:" || !req.get("host") || origin.host!==req.get("host")) {
      res.status(403).json({error:"SAME_ORIGIN_REQUIRED",dispatchPermitted:false});return;
    }
  } catch {
    res.status(403).json({error:"SAME_ORIGIN_REQUIRED",dispatchPermitted:false});return;
  }
  if (req.get("x-gpt02-intent")!=="replace-historical-reference" ||
      !req.body || typeof req.body!=="object" || Array.isArray(req.body) ||
      Object.keys(req.body).length!==1 || req.body.replaceHistoricalReference!==true) {
    res.status(400).json({error:"EXPLICIT_REPLACEMENT_INTENT_REQUIRED",dispatchPermitted:false});return;
  }
  const taskId=Number(req.params.id), companyId=getCompanyIdForWrite(req);
  if (!Number.isSafeInteger(taskId) || taskId<=136 || companyId!=="default") {
    res.status(400).json({error:"FRESH_DEV_TASK_SCOPE_REQUIRED",dispatchPermitted:false});return;
  }
  try {
    const result=await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${companyId} || ':' || ${taskId}::text, 0))`);
      const [task]=await tx.select({
        id:aiTasksTable.id,companyId:aiTasksTable.companyId,status:aiTasksTable.status,
        source:aiTasksTable.source,title:aiTasksTable.title,description:aiTasksTable.description,
        assignedToId:aiTasksTable.assignedToId,assignedTo:aiTasksTable.assignedTo,
      }).from(aiTasksTable)
        .where(and(eq(aiTasksTable.id,taskId),eq(aiTasksTable.companyId,companyId))).limit(1);
      const [member]=task?.assignedToId
        ? await tx.select({id:teamMembersTable.id,name:teamMembersTable.name,isActive:teamMembersTable.isActive})
          .from(teamMembersTable)
          .where(and(eq(teamMembersTable.id,task.assignedToId),
            eq(teamMembersTable.companyId,companyId))).limit(1)
        : [];
      const [audit]=await tx.select({
        id:auditLogsTable.id,after:auditLogsTable.after,userEmail:auditLogsTable.userEmail,
      }).from(auditLogsTable)
        .where(and(eq(auditLogsTable.companyId,companyId),eq(auditLogsTable.entityId,taskId),
          eq(auditLogsTable.action,"gpt02_pic_assigned")))
        .orderBy(desc(auditLogsTable.createdAt),desc(auditLogsTable.id)).limit(1);
      const existing=await tx.select({id:aiExecutionJobsTable.id}).from(aiExecutionJobsTable)
        .where(and(eq(aiExecutionJobsTable.companyId,companyId),eq(aiExecutionJobsTable.taskId,taskId)))
        .limit(1);
      const accepted=assessGpt02HistoricalInstructionRepair({
        task:task??null,member:member??null,audit:audit??null,
        actor:req.user ? {id:req.user.id,email:req.user.email,role:req.user.role} : null,
        companyId,existingExecutionCount:existing.length,
      });
      if (!accepted.eligible || !accepted.title || !accepted.description || !task)
        return {updated:false,reason:accepted.reason};
      const [updated]=await tx.update(aiTasksTable)
        .set({title:accepted.title,description:accepted.description})
        .where(and(eq(aiTasksTable.id,taskId),eq(aiTasksTable.companyId,companyId),
          eq(aiTasksTable.title,task.title),
          eq(aiTasksTable.description,task.description ?? ""),
          eq(aiTasksTable.status,"new_inquiry"),
          eq(aiTasksTable.assignedToId,task.assignedToId!)))
        .returning({id:aiTasksTable.id});
      if (!updated)return {updated:false,reason:"TASK_MODIFIED_CONCURRENTLY"};
      await tx.insert(auditLogsTable).values({
        action:"gpt02_e2e_instruction_replaced",module:"ai_tasks",
        // Legacy audit_logs.user_id is INTEGER while Google Super Admin IDs
        // are text subjects. Never coerce the subject to a numeric FK.
        // Preserve the verified acting identity in the immutable audit body.
        entityType:"ai_task",entityId:taskId,companyId,userId:null,
        userEmail:req.user!.email,userName:req.user!.name,
        before:JSON.stringify({title:task.title,description:task.description}),
        after:JSON.stringify({
          actorIdentity:{version:1,id:String(req.user!.id),
            email:req.user!.email.trim().toLowerCase(),role:"super_admin"},
          title:accepted.title,description:accepted.description,
          picAssignmentAuditId:accepted.auditId,operatorApprovalGranted:false,
          dispatchPermitted:false,commandDispatched:false,
        }),
      });
      return {updated:true,reason:"HISTORICAL_REFERENCE_REPLACED",
        taskId,title:accepted.title,description:accepted.description,
        prepared:false,operatorApprovalGranted:false,dispatchPermitted:false,
        commandDispatched:false};
    });
    if (!result.updated) {
      res.status(409).json({error:result.reason,updated:false,dispatchPermitted:false});return;
    }
    res.status(200).json(result);
  } catch {
    logger.warn({taskId,code:"GPT02_INSTRUCTION_REPAIR_UNAVAILABLE"},
      "Scoped GPT02 task instruction repair failed closed");
    res.status(503).json({error:"GPT02_INSTRUCTION_REPAIR_UNAVAILABLE",
      updated:false,dispatchPermitted:false});
  }
});
// Separate DEV-only format edit; no historical placeholder conversion or dispatch.
router.post("/ai-tasks/:id/gpt02-normalize-task200-format", requireAuth,
  async (req: Request, res: Response): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  if (process.env.NODE_ENV!=="development" || process.env.APP_ENV!=="development") {
    res.sendStatus(404);return;
  }
  if (req.user?.role!=="super_admin") {
    res.status(403).json({error:"SUPER_ADMIN_REQUIRED",dispatchPermitted:false});return;
  }
  if (!hasRecentVerifiedGpt02DevGoogleOperator(req.user)) {
    res.status(403).json({error:"GPT02_FRESH_GOOGLE_OPERATOR_REQUIRED",dispatchPermitted:false});
    return;
  }
  try {
    const origin=new URL(req.get("origin")??"");
    if (origin.protocol!=="https:" || !req.get("host") || origin.host!==req.get("host")) {
      res.status(403).json({error:"SAME_ORIGIN_REQUIRED",dispatchPermitted:false});return;
    }
  } catch {
    res.status(403).json({error:"SAME_ORIGIN_REQUIRED",dispatchPermitted:false});return;
  }
  if (req.get("x-gpt02-intent")!=="normalize-task200-format" ||
      !req.body || typeof req.body!=="object" || Array.isArray(req.body) ||
      Object.keys(req.body).length!==1 || req.body.normalizeTask200Format!==true) {
    res.status(400).json({error:"EXPLICIT_TASK200_FORMAT_INTENT_REQUIRED",dispatchPermitted:false});return;
  }
  const taskId=Number(req.params.id), companyId=getCompanyIdForWrite(req);
  if (!Number.isSafeInteger(taskId) || taskId!==200 || companyId!=="default") {
    res.status(400).json({error:"TASK200_DEV_SCOPE_REQUIRED",dispatchPermitted:false});return;
  }
  try {
    const result=await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${companyId} || ':' || ${taskId}::text, 0))`);
      const [task]=await tx.select({
        id:aiTasksTable.id,companyId:aiTasksTable.companyId,status:aiTasksTable.status,
        source:aiTasksTable.source,title:aiTasksTable.title,description:aiTasksTable.description,
        assignedToId:aiTasksTable.assignedToId,assignedTo:aiTasksTable.assignedTo,
      }).from(aiTasksTable)
        .where(and(eq(aiTasksTable.id,taskId),eq(aiTasksTable.companyId,companyId))).limit(1);
      const [member]=task?.assignedToId
        ? await tx.select({id:teamMembersTable.id,name:teamMembersTable.name,isActive:teamMembersTable.isActive})
          .from(teamMembersTable)
          .where(and(eq(teamMembersTable.id,task.assignedToId),
            eq(teamMembersTable.companyId,companyId))).limit(1)
        : [];
      const [audit]=await tx.select({
        id:auditLogsTable.id,after:auditLogsTable.after,userEmail:auditLogsTable.userEmail,
      }).from(auditLogsTable)
        .where(and(eq(auditLogsTable.companyId,companyId),eq(auditLogsTable.entityId,taskId),
          eq(auditLogsTable.action,"gpt02_pic_assigned")))
        .orderBy(desc(auditLogsTable.createdAt),desc(auditLogsTable.id)).limit(1);
      const existing=await tx.select({id:aiExecutionJobsTable.id}).from(aiExecutionJobsTable)
        .where(and(eq(aiExecutionJobsTable.companyId,companyId),eq(aiExecutionJobsTable.taskId,taskId)))
        .limit(1);
      const accepted=assessGpt02Task200FormatRepair({
        task:task??null,member:member??null,audit:audit??null,
        actor:req.user ? {id:req.user.id,email:req.user.email,role:req.user.role} : null,
        companyId,existingExecutionCount:existing.length,
      });
      if (!accepted.eligible || !accepted.title || !accepted.description || !task)
        return {updated:false,reason:accepted.reason};
      const [updated]=await tx.update(aiTasksTable)
        .set({description:accepted.description})
        .where(and(eq(aiTasksTable.id,taskId),eq(aiTasksTable.companyId,companyId),
          eq(aiTasksTable.title,task.title),
          eq(aiTasksTable.description,task.description ?? ""),
          eq(aiTasksTable.status,"new_inquiry"),
           eq(aiTasksTable.source,"manual"),
          eq(aiTasksTable.assignedToId,task.assignedToId!),
           eq(aiTasksTable.assignedTo,task.assignedTo!)))
        .returning({id:aiTasksTable.id});
      if (!updated)return {updated:false,reason:"TASK_MODIFIED_CONCURRENTLY"};
      await tx.insert(auditLogsTable).values({
        action:"gpt02_task200_instruction_format_normalized",module:"ai_tasks",
        // Legacy audit_logs.user_id is INTEGER while Google Super Admin IDs
        // are text subjects. Never coerce the subject to a numeric FK.
        // Preserve the verified acting identity in the immutable audit body.
        entityType:"ai_task",entityId:taskId,companyId,userId:null,
        userEmail:req.user!.email,userName:req.user!.name,
        before:JSON.stringify({title:task.title,description:task.description}),
        after:JSON.stringify({
          actorIdentity:{version:1,id:String(req.user!.id),
            email:req.user!.email.trim().toLowerCase(),role:"super_admin"},
          title:accepted.title,description:accepted.description,
          picAssignmentAuditId:accepted.auditId,operatorApprovalGranted:false,
          dispatchPermitted:false,commandDispatched:false,
        }),
      });
      return {updated:true,reason:"TASK200_FORMAT_NORMALIZED",
        taskId,title:accepted.title,description:accepted.description,
        prepared:false,operatorApprovalGranted:false,dispatchPermitted:false,
        commandDispatched:false};
    });
    if (!result.updated) {
      res.status(409).json({error:result.reason,updated:false,dispatchPermitted:false});return;
    }
    res.status(200).json(result);
  } catch {
    logger.warn({taskId,code:"GPT02_TASK200_FORMAT_REPAIR_UNAVAILABLE"},
      "Scoped Task #200 format repair failed closed");
    res.status(503).json({error:"GPT02_TASK200_FORMAT_REPAIR_UNAVAILABLE",
      updated:false,dispatchPermitted:false});
  }
});
export default router;
