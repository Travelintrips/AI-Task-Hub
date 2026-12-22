import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { Pool } from "pg";

// Registered canary ONLY. No business-job execution, generic receipt ingress,
// recovery authorization or model call. Default OFF on every existing deployment.
type Binding = { jobId: string; commandId: string; eventId: string };
type Env = NodeJS.ProcessEnv;
type Release = (binding: Binding) => Promise<unknown>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const event = /^qa-role-[a-z0-9-]{1,50}$/;

function readBinding(env: Env): Binding | null {
  const jobId = env.CST_SOP_READ_QA_JOB_ID ?? "";
  const commandId = env.CST_SOP_READ_QA_COMMAND_ID ?? "";
  const eventId = env.CST_SOP_READ_QA_EVENT_ID ?? "";
  if (!uuid.test(jobId) || !uuid.test(commandId) || !event.test(eventId)) return null;
  return { jobId, commandId, eventId };
}
function sameSecret(header: unknown, secret: string): boolean {
  if (typeof header !== "string") return false;
  const a = Buffer.from(header), b = Buffer.from("Bearer " + secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
function eligible(env: Env): boolean {
  return env.APP_ENV === "development" && env.NODE_ENV !== "production" &&
    env.CST_SOP_READ_REGISTERED_QA === "1" &&
    env.AI_DEV_SAFE_WORKERS_ENABLED === "false" && env.AI_DISPATCHER_ENABLED === "false";
}

// Deliberately does not import @workspace/db or use DATABASE_URL or a shared
// privileged Hub pool. The only destination is a disposable private QA network.
function createRelease(env: Env): Release | null {
  const password = env.CST_SOP_READ_QA_DB_PASSWORD ?? "";
  if (env.CST_SOP_READ_QA_DB_HOST !== "qa-db" ||
      env.CST_SOP_READ_QA_DB_USER !== "qa_gateway_login" ||
      !/^[a-f0-9]{64}$/.test(password)) return null;
  const pool = new Pool({ host: "qa-db", port: 5432, user: "qa_gateway_login",
    password, database: "postgres", max: 1, idleTimeoutMillis: 2000,
    allowExitOnIdle: true, connectionTimeoutMillis: 3000, statement_timeout: 3500 });
  return async ({jobId, commandId, eventId}) => {
    const result = await pool.query(
      "SELECT sop_entry_qa.authority_release($1::uuid,$2::uuid,$3::text) AS result",
      [jobId, commandId, eventId]);
    return result.rows[0]?.result;
  };
}

export function createSopReadQaRouter(env: Env = process.env, injectedRelease?: Release) {
  const router = Router();
  let release: Release | null | undefined;
  router.post("/bridge/sop-read/qa/release", async (req, res): Promise<void> => {
    res.set("Cache-Control", "no-store");
    if (!eligible(env)) { res.status(404).json({error: "NOT_FOUND"}); return; }
    const binding = readBinding(env);
    const secret = env.CST_SOP_READ_QA_TOKEN ?? "";
    if (!binding || !/^[a-f0-9]{64,128}$/.test(secret)) {
      res.status(503).json({error: "QA_AUTHORITY_UNAVAILABLE"}); return;
    }
    if (!req.secure) { res.status(403).json({error: "TLS_REQUIRED"}); return; }
    if (!sameSecret(req.headers.authorization, secret)) {
      res.status(401).json({error: "AUTH_REQUIRED"}); return;
    }
    const b: unknown = req.body;
    if (!b || typeof b !== "object" || Array.isArray(b) ||
      Object.keys(b).sort().join(",") !== "commandId,eventId,jobId") {
      res.status(400).json({error: "FIELDS_DENIED"}); return;
    }
    const supplied = b as Record<string, unknown>;
    if (supplied.jobId !== binding.jobId || supplied.commandId !== binding.commandId ||
      supplied.eventId !== binding.eventId) {
      res.status(403).json({error: "ASSIGNMENT_DENIED"}); return;
    }
    try {
      release ??= injectedRelease ?? createRelease(env);
      if (!release) { res.status(503).json({error: "QA_AUTHORITY_UNAVAILABLE"}); return; }
      const output = await release(binding);
      if (!output || typeof output !== "object") {
        res.status(503).json({error: "AUTHORITY_UNAVAILABLE"}); return;
      }
      const answer = output as Record<string, unknown>;
      if (answer.released !== true) { res.status(409).json({released: false}); return; }
      if (answer.instruction !== "QA_NOOP_READ_ONLY" || answer.eventId !== binding.eventId) {
        res.status(503).json({error: "RESULT_INVALID"}); return;
      }
      res.status(200).json({released: true, instruction: answer.instruction, eventId: binding.eventId});
    } catch {
      // No raw SQL, configuration, token or retry after uncertain commit.
      res.status(503).json({error: "AUTHORITY_UNAVAILABLE"});
    }
  });
  return router;
}
export default createSopReadQaRouter();
