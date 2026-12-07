import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  canReadIssue1968Release,
  issue1968ReadOnlyPacket,
  ISSUE_1968_RELEASE,
} from "../../artifacts/api-server/src/lib/issue1968-release-readiness.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const now = Date.parse("2026-12-07T10:00:00Z");
const UID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const secret = "test-only-never-a-real-password-1234567890";
const env = () => ({
  APP_ENV: "development",
  CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED: "true",
  SESSION_SECRET: secret,
  CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS: UID,
});
const user = () => ({
  id: 1, email: "test@example.invalid", role: "super_admin",
  companyId: "test-only", name: "Test Owner",
  authSource: "supabase_google_identity",
  authSupabaseId: UID,
  authVerifiedAt: now - 5000,
});

test("valid, recent, explicitly allowlisted Google Super Admin can READ only", () => {
  assert.equal(canReadIssue1968Release(user(), env(), now), true);
});
const negatives = [
  ["feature disabled", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED: "false" })],
  ["flag absent", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_READINESS_ENABLED: undefined })],
  ["PROD environment", u => u, e => ({ ...e, APP_ENV: "production" })],
  ["missing environment", u => u, e => ({ ...e, APP_ENV: undefined })],
  ["weak JWT secret", u => u, e => ({ ...e, SESSION_SECRET: "weak" })],
  ["fallback JWT secret", u => u, e => ({ ...e, SESSION_SECRET: "fallback-secret-change-in-production" })],
  ["no signed session", u => undefined, e => e],
  ["non-super-admin", u => ({ ...u, role: "owner" }), e => e],
  ["passwordless DEV login", u => ({ ...u, authSource: undefined }), e => e],
  ["fake Google provider", u => ({ ...u, authSource: "google" }), e => e],
  ["missing Supabase ID", u => ({ ...u, authSupabaseId: undefined }), e => e],
  ["other Supabase ID", u => ({ ...u, authSupabaseId: OTHER }), e => e],
  ["malformed Supabase ID", u => ({ ...u, authSupabaseId: "owner" }), e => e],
  ["not allowlisted", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS: OTHER })],
  ["allowlist absent", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS: undefined })],
  ["allowlist duplicates", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS: UID + "," + UID })],
  ["allowlist malformed", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS: UID + ",fake" })],
  ["allowlist too many IDs", u => u, e => ({ ...e, CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS: [UID, OTHER, "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555"].join(",") })],
  ["stale Google assertion", u => ({ ...u, authVerifiedAt: now - 600001 }), e => e],
  ["future Google assertion", u => ({ ...u, authVerifiedAt: now + 30001 }), e => e],
  ["invalid Google assertion time", u => ({ ...u, authVerifiedAt: "2026-12-07" }), e => e],
  ["fractional Google assertion time", u => ({ ...u, authVerifiedAt: now - 0.5 }), e => e],
];
for (const [name, mutateUser, mutateEnv] of negatives) {
  test("deny " + name, () => assert.equal(
    canReadIssue1968Release(mutateUser(user()), mutateEnv(env()), now), false));
}
test("pinned manifest has exact limited DEV baseline and digest", () => {
  assert.equal(ISSUE_1968_RELEASE.environment, "CST-DEV");
  assert.equal(ISSUE_1968_RELEASE.issue, 1968);
  assert.equal(ISSUE_1968_RELEASE.baselineSha, "387c802f8b2d6e92d6653b88ccb72496fec16510");
  assert.equal(ISSUE_1968_RELEASE.candidateSha, "bd179706aa2ee578f01d630145249db7e4c28549");
  assert.equal(ISSUE_1968_RELEASE.archiveSha256, "640ea0e7e1af6ca1ff10cd63c77ec3b1235c16521c439e14ba311ae60860673c");
});
test("readiness cannot turn into release permission or Owner approval", () => {
  const receipt = issue1968ReadOnlyPacket();
  assert.equal(receipt.releaseDecision, "NO_GO");
  assert.equal(receipt.ownerDecisionRecorded, false);
  assert.equal(receipt.ownerOtpIssued, false);
  assert.equal(receipt.signatureVerified, false);
  assert.equal(receipt.independentReleaseReviewVerified, false);
  assert.equal(receipt.releaseAuthorized, false);
  assert.equal(receipt.workerDispatchAuthorized, false);
  assert.equal(receipt.canApprove, false);
  assert.equal(receipt.readOnly, true);
});
test("API exposes GET only; no approval/write endpoint", () => {
  const code = readFileSync(resolve(ROOT,"artifacts/api-server/src/routes/issue1968-release-readiness.ts"),"utf8");
  assert.match(code, /router\.get\(/);
  assert.doesNotMatch(code, /router\.(post|put|patch|delete)\s*\(/i);
  assert.doesNotMatch(code, /\b(INSERT|UPDATE|DELETE)\s+INTO\b/i);
});
test("client is display-only and never submits approval", () => {
  const code = readFileSync(resolve(ROOT,"artifacts/ai-task-center/src/pages/issue1968-release-review.tsx"),"utf8");
  assert.match(code, /releaseAuthorized\s*===\s*false/);
  assert.doesNotMatch(code, /method:\s*["'](POST|PATCH|PUT|DELETE)["']/i);
  assert.doesNotMatch(code, /\/approve["']/i);
});

test("contract-first OpenAPI and generated client are used, not ad hoc types", () => {
  const spec = readFileSync(resolve(ROOT,"lib/api-spec/openapi.yaml"),"utf8");
  const ui = readFileSync(resolve(ROOT,"artifacts/ai-task-center/src/pages/issue1968-release-review.tsx"),"utf8");
  const server = readFileSync(resolve(ROOT,"artifacts/api-server/src/routes/issue1968-release-readiness.ts"),"utf8");
  const client = readFileSync(resolve(ROOT,"lib/api-client-react/src/generated/api.ts"),"utf8");
  const zod = readFileSync(resolve(ROOT,"lib/api-zod/src/generated/api.ts"),"utf8");
  assert.match(spec, /operationId: getIssue1968ReleaseReadiness/);
  assert.match(spec, /Issue1968ReleaseReadiness:/);
  assert.match(ui, /useGetIssue1968ReleaseReadiness/);
  assert.doesNotMatch(ui, /type ReleaseReview\s*=/);
  assert.doesNotMatch(ui, /fetch\s*\(/);
  assert.match(client, /export function useGetIssue1968ReleaseReadiness/);
  assert.match(server, /GetIssue1968ReleaseReadinessResponse\.parse/);
  assert.match(zod, /GetIssue1968ReleaseReadinessResponse/);
});
