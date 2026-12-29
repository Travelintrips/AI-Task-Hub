// Only the DEV presentation service uses this policy. No live job or release inputs.
const host = "dev-ai-task.cstlogistic.co.id";
const api = "/api/auth/gpt02/b00106-recovery-plan";
const page = "/gpt02/b00106-owner-otp?action=recovery-plan";
const stopped = [
  "AI_TASK_DEV_B00106_WORKER_EXECUTE", "AI_TASK_DEV_B00106_EXECUTE",
  "AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED", "B00106_SUCCESSOR_COORDINATOR_ENABLED",
  "B00106_SUCCESSOR_RECEIVER_EXECUTE", "AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED",
  "AI_CORE_JOB_WA_ENABLED", "GPT02_CORE_PREPARATION_ENABLED", "RUN_STARTUP_MIGRATIONS",
];

export function checkPlanService(env: NodeJS.ProcessEnv, build: string) {
  const expected = env.B00106_PLAN_EXPECTED_SHA;
  if (!expected || !/^[0-9a-f]{40}$/.test(expected) || build !== expected + "\n" ||
      env.NODE_ENV !== "development" || env.APP_ENV !== "development" ||
      env.PUBLIC_APP_BASE_URL !== "https://" + host ||
      env.DISABLE_BACKGROUND_SCHEDULERS !== "true" ||
      stopped.some(key => env[key] !== "false")) throw Error("PLAN_SERVICE_DEV_ONLY");

  // Do not accept a copy of the main application's environment or its service accounts.
  for (const [key, value] of Object.entries(env)) {
    if (key === "B00106_RECOVERY_PLAN_ENABLED") continue;
    if ((key.startsWith("B00106_") || key.startsWith("AI_TASK_DEV_") ||
        key.startsWith("ISSUE1947_") || key.startsWith("ISSUE1968_")) &&
        key !== "B00106_PLAN_EXPECTED_SHA" && value !== "false")
      throw Error("PLAN_SERVICE_UNRELATED_CAPABILITY");
    if (/^(NODE_TLS_REJECT_UNAUTHORIZED$|AI_TASK_BRIDGE_|SUPABASE_SERVICE_ROLE|SUPABASE_DATABASE_URL$|SUPABASE_URL$|SUPABASE_ANON_KEY$|OPENAI_|SMTP_|FONNTE_|PROD_)/.test(key))
      throw Error("PLAN_SERVICE_UNRELATED_CREDENTIAL");
  }
  const flag = env.B00106_RECOVERY_PLAN_ENABLED ?? "false";
  if (flag !== "true" && flag !== "false") throw Error("PLAN_SERVICE_BAD_SWITCH");
  return flag === "true";
}

export function planDestination(method: string, url: string, authority?: string) {
  if (authority !== host && authority !== host + ":443") return null;
  if (method === "GET" && url === api + "/status") return "api";
  if (method === "POST" && url === api + "/approve") return "api";
  if (method !== "GET" && method !== "HEAD") return null;
  // The existing Google flow lands on / or /login. It navigates in the same
  // document, preserving the short-lived proof exclusively in memory.
  if (url === page || ["/", "/login"].includes(url.split("?", 1)[0]!)) return "page";
  if (/^\/b00106-plan-assets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(js|css|woff2?|svg|png|webp)$/.test(url))
    return "asset";
  return null;
}
