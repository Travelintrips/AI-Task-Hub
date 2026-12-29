import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canViewPlan, isPlanView, parsePlanResponse, readPlanStatus, PLAN_PATH } from "./b00106-recovery-plan.ts";
import {
  bindB00106FreshGoogleMemory, clearB00106OwnerOtpMemory, getB00106OwnerOtpMemoryState,
  approveRecoveryPlanFromFreshGoogle,
} from "./b00106-owner-otp-client.ts";
import { consumeB00106OtpStepup, stageB00106OtpStepup } from "./b00106-owner-otp-flow.ts";

const origin = "https://dev-ai-task.cstlogistic.co.id";
const api = "/api/auth/gpt02/b00106-recovery-plan";
const owner = { role: "super_admin", companyId: null };
const app = "synthetic-app-".repeat(5);
const provider = "synthetic-google-".repeat(3);
const requestId = "c".repeat(64);
const recordedAt = "2026-12-16T18:36:28.012Z";
const initial = {
  kind: "B00106_RECOVERY_PLAN_V1",
  environment: "CST-DEV",
  action: "APPROVE_B00106_DEV_RECOVERY_PLAN_ONLY",
  successorId: "279452c5-0ba9-4ddc-8666-b4bd6aa58819",
  scopeSha256: "0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae",
  decision: "HOLD", grantsExecution: false, grantsAck: false, requestId, recordedAt: null,
};
const recorded = { ...initial, recordedAt };
const actualFetch = globalThis.fetch;
const oldWindow = globalThis.window;
let calls;
function transport(handler) {
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return handler();
  };
}
function bind(nowMs = Date.now()) {
  assert.equal(bindB00106FreshGoogleMemory({ providerToken: provider, signedAppToken: app,
    ownerEmail: "qa@example.invalid", ownerRole: "super_admin", nowMs }), true);
}
beforeEach(() => {
  globalThis.window = { location: new URL(PLAN_PATH, origin) };
  calls = [];
  transport(() => { throw new Error("Unexpected request"); });
});
afterEach(() => {
  clearB00106OwnerOtpMemory();
  globalThis.fetch = actualFetch;
  if (oldWindow === undefined) delete globalThis.window;
  else globalThis.window = oldWindow;
});

test("only the global DEV Owner sees the decision", () => {
  assert.equal(canViewPlan(origin, owner), true);
  assert.equal(canViewPlan(origin, { ...owner, companyId: "default" }), true);
  for (const user of [undefined, { ...owner, role: "admin" }, { ...owner, companyId: "42" }, { role: "super_admin" }])
    assert.equal(canViewPlan(origin, user), false);
  assert.equal(canViewPlan(origin + ".invalid", owner), false);
});
test("Google return restores the plan view without auto-consent or an OTP", () => {
  const storage = new Map();
  const store = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  const host = window.location.hostname;
  assert.equal(isPlanView("?action=recovery-plan", "successor"), true);
  stageB00106OtpStepup({ host, storage: store });
  assert.equal(consumeB00106OtpStepup({ host, storage: store }), true);
  assert.equal(consumeB00106OtpStepup({ host, storage: store }), false);
  assert.equal(isPlanView("", "recovery-plan"), true);
  for (const mode of ["recovery","identity","consent","successor"]) {
    assert.equal(isPlanView("", mode), false);
    assert.equal(isPlanView("?action=" + mode, "recovery-plan"), false);
  }
  assert.equal(calls.length, 0);
});
test("status is a read with no ticket, Google proof, redirects or write", async () => {
  transport(() => Response.json(initial));
  assert.deepEqual(await readPlanStatus(app), { requestId, recordedAt: null });
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, api + "/status");
  assert.equal(options.method, "GET");
  assert.equal(options.body, undefined);
  assert.equal(options.headers.Authorization, "Bearer " + app);
  assert.equal(options.cache, "no-store");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.redirect, "error");
  transport(() => new Response(null, { status: 404 }));
  assert.equal(await readPlanStatus(app), null);
});
test("binding, no-grants, exact response shape and canonical times required", async () => {
  for (const change of [{ environment: "PROD" }, { kind: "OTHER" }, { successorId: "other" }, { action: "other" },
    { grantsAck: true }, { grantsExecution: true }, { decision: "PASS" }, { grantsWorker: false },
    { scopeSha256: "e".repeat(64) }, { requestId: "A".repeat(64) }, { requestId: null },
    { recordedAt: "2026-12-16" }, { recordedAt: "2026-02-30T01:02:03.000Z" }, { recordedAt: undefined }])
    await assert.rejects(parsePlanResponse(Response.json({ ...initial, ...change })));
  await assert.rejects(parsePlanResponse(new Response(JSON.stringify(initial))));
  await assert.rejects(parsePlanResponse(Response.json(recorded, {status: 403})));
  await assert.rejects(parsePlanResponse(Response.json(initial), requestId));
  await assert.rejects(parsePlanResponse(Response.json(recorded), "b".repeat(64)));
  assert.deepEqual(await parsePlanResponse(Response.json(recorded), requestId), { requestId, recordedAt });
});
test("wrong host, mixed actions, expired, missing or mismatched proof cannot POST", async () => {
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId));
  bind(Date.now() - 360000);
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId));
  bind();
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app + "invalid", requestId));
  bind();
  for (const target of [origin + ".invalid" + PLAN_PATH, origin + PLAN_PATH + "&action=identity",
    origin + "/gpt02/b00106-owner-otp?action=successor"]) {
    window.location = new URL(target);
    await assert.rejects(readPlanStatus(app));
    await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId));
  }
  assert.equal(calls.length, 0);
});
test("one click posts only the exact decision and consumes the in-memory proof", async () => {
  bind();
  transport(() => Response.json(recorded));
  const first = approveRecoveryPlanFromFreshGoogle(app, requestId);
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId));
  assert.deepEqual(await first, { requestId, recordedAt });
  assert.equal(getB00106OwnerOtpMemoryState().phase, "idle");
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId));
  assert.equal(calls.length, 1);
  const { url, options } = calls[0];
  assert.equal(url, api + "/approve");
  assert.equal(options.method, "POST");
  assert.equal(options.cache, "no-store");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.redirect, "error");
  assert.equal(options.headers.Authorization, "Bearer " + app);
  assert.equal(options.headers["X-B00106-Plan"], requestId);
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(options.body), { action: initial.action, requestId, googleAccessToken: provider });
});
test("unknown outcome does not retry or disclose service details, GET can reconcile", async () => {
  bind();
  transport(() => { throw new Error(provider); });
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId),
    e => !e.message.includes(provider) && e.message.includes("tanpa mengirim ulang"));
  await assert.rejects(approveRecoveryPlanFromFreshGoogle(app, requestId));
  transport(() => Response.json(recorded));
  assert.deepEqual(await readPlanStatus(app), { requestId, recordedAt });
  assert.deepEqual(calls.map(c => c.options.method), ["POST", "GET"]);
});
test("the plan is a separate view and posting is only wired to the explicit button", () => {
  const page = readFileSync(new URL("../pages/b00106-owner-otp.tsx", import.meta.url), "utf8");
  const view = readFileSync(new URL("../pages/b00106-recovery-plan.tsx", import.meta.url), "utf8");
  assert.match(page, /isPlanView[\s\S]+return <B00106RecoveryPlanPage[\s\S]+return <OwnerOtpActions/);
  assert.match(view, /onClick=\{approve\}/);
  assert.match(view, /submitted.current = status.requestId/);
  assert.equal(view.match(/approveRecoveryPlanFromFreshGoogle\(/g)?.length, 1);
  assert.doesNotMatch(view, /issueB00106|confirmB00106|googleAccessToken|localStorage|\.click\(/);
});
test("one automatic read after ambiguous POST only if the same session is still active", () => {
  const view = readFileSync(new URL("../pages/b00106-recovery-plan.tsx", import.meta.url), "utf8");
  const rejected = view.split("const result = await approveRecoveryPlanFromFreshGoogle")[1].split("} catch {")[1]
    .split("return <div")[0];
  assert.match(rejected, /if \(getStoredToken\(\) === session\) \{\s*setState\("checking"\);\s*setRefresh\(n => n \+ 1\)/);
  assert.equal(rejected.match(/setRefresh\(/g)?.length, 1);
  assert.doesNotMatch(rejected, /approveRecoveryPlan|approve\(/);
  assert.match(view, /submitted\.current && \(!result\?\.recordedAt \|\| result.requestId !== submitted\.current\)/);
});
