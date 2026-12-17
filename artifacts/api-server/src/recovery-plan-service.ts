// Separate process. Never start app.ts, application schedulers, migrations or the worker.
import express, { type ErrorRequestHandler } from "express";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { planConfigured } from "./lib/b00106-recovery-plan";
import { checkPlanService, planDestination } from "./lib/recovery-plan-service-policy";

const dir = import.meta.dirname;
const build = path.join(dir, "build-sha");
const info = statSync(build);
if (!info.isFile() || info.uid !== 0 || (info.mode & 0o222) !== 0)
  throw Error("PLAN_SERVICE_BUILD_UNVERIFIED");
const enabled = checkPlanService(process.env, readFileSync(build, "utf8"));
const root = path.resolve(dir, "../../ai-task-center/dist/public");
const app = express();
app.disable("x-powered-by");
app.enable("case sensitive routing");
app.enable("strict routing");
app.get("/healthz", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ service: "recovery-plan", enabled, decision: "HOLD" });
});

if (enabled) {
  // Validation precedes loading the DB, the shared JWT middleware and auth router.
  if (!planConfigured(process.env) || !process.env.SUPABASE_ANON_KEY_DEV?.trim() ||
      !process.env.SESSION_SECRET?.trim() || process.env.SESSION_SECRET.trim().length < 32)
    throw Error("PLAN_SERVICE_CONFIG_REQUIRED");
  const tlsModes = new URL(process.env.SUPABASE_DATABASE_URL_DEV!).searchParams.getAll("sslmode");
  if (tlsModes.length !== 1 || tlsModes[0] !== "verify-full")
    throw Error("PLAN_SERVICE_TLS_REQUIRED");
  const { extractUser, registerRecoveryPlan } = await import("./recovery-plan-bindings");
  const router = express.Router({ strict: true, caseSensitive: true });
  registerRecoveryPlan(router);
  const index = readFileSync(path.join(root, "index.html"), "utf8");
  if (!index.includes('src="/b00106-plan-assets/')) throw Error("PLAN_SERVICE_ASSETS_REQUIRED");
  const assets = express.static(root, { index: false, redirect: false, dotfiles: "deny" });
  app.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer", "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'" });
    if (!planConfigured(process.env)) return void res.sendStatus(404);
    const target = planDestination(req.method, req.originalUrl, req.headers.host);
    if (target === "asset") return assets(req, res, next);
    if (target === "page") return void res.type("html").send(index);
    if (target !== "api") return void res.sendStatus(404);
    next();
  });
  app.use("/api", extractUser, express.json({ limit: "16kb", inflate: false }), router);
}
app.use((_req, res) => { res.set("Cache-Control", "no-store").sendStatus(404); });
const fail: ErrorRequestHandler = (_error, _req, res, _next) => {
  if (!res.headersSent) res.status(400).json({ error: "PLAN_REQUEST_REJECTED" });
};
app.use(fail);
app.listen(8080, "0.0.0.0");
