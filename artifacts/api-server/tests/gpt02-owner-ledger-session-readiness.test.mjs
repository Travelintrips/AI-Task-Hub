import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyExistingGpt02GoogleAppSession as operatorStatus,
  classifyGpt02OwnerLedgerGoogleSession as ledgerStatus,
} from "../src/lib/gpt02-google-session-status.mjs";
import { hasRecentVerifiedGpt02DevGoogleOperator as operatorAdmission } from "../src/lib/gpt02-google-auth-gate.mjs";

const now = 1_800_000_000_000;
const env = {
  NODE_ENV: "development", APP_ENV: "development",
  SESSION_SECRET: "synthetic-unit-only-session-key-never-used-live",
};
const owner = {
  id: "google_owner123456", email: "owner@example.invalid", role: "super_admin",
  authSource: "supabase_google_identity",
  authSupabaseId: "11111111-2222-4333-8444-555555555555",
  authVerifiedAt: now,
};
const fresh = "SIGNED_SESSION_GOOGLE_PROOF_FRESH";
const expired = "SIGNED_SESSION_GOOGLE_PROOF_EXPIRED";

// Exercise the exact registered handler without importing the application or DB.
const auth = readFileSync(new URL("../src/routes/auth.ts", import.meta.url), "utf8");
const begin = auth.indexOf('router.get("/auth/gpt02/operator-session-readiness"');
const end = auth.indexOf("\n  });", begin);
assert.ok(begin >= 0 && end > begin);
const route = auth.slice(begin, end + "\n  });".length)
  .replace("(req: Request, res: Response): void =>", "(req, res) =>");
function readExistingReadiness(user, runtime = env) {
  let handler;
  let classifierCalls = 0;
  const authMiddleware = () => {};
  const router = { get(path, middleware, callback) {
    assert.equal(path, "/auth/gpt02/operator-session-readiness");
    assert.equal(middleware, authMiddleware);
    handler = callback;
  } };
  const evaluate = new Function("router", "requireAuth", "classifyGpt02OwnerLedgerGoogleSession", "process", route);
  evaluate(router, authMiddleware, (value) => {
    classifierCalls++;
    return ledgerStatus(value, runtime, now);
  }, { env: runtime });
  const result = { status: 200, headers: {}, body: undefined };
  const res = {
    setHeader(key, value) { result.headers[key] = value; },
    status(value) { result.status = value; return res; },
    sendStatus(value) { result.status = value; return res; },
    json(value) { result.body = value; return res; },
  };
  handler({ user }, res);
  return { ...result, classifierCalls };
}

test("existing readiness accepts the exact five-minute Core boundary", () => {
  const user = { ...owner, authVerifiedAt: now - 300_000 };
  assert.equal(ledgerStatus(user, env, now), fresh);
  const result = readExistingReadiness(user);
  assert.equal(result.status, 200);
  assert.equal(result.headers["Cache-Control"], "no-store");
  assert.deepEqual(result.body, {
    googleProofFresh: true, googleProofStatus: fresh, requiresFreshGoogleLogin: false,
    proofSource: "signed_app_session", readOnly: true, operatorApprovalRecorded: false,
    commandBoundConsentVerified: false, issuerLeaseGranted: false, dispatchPermitted: false,
    resumePermitted: false, statusChanged: false,
  });
});

for (const ageMs of [300_001, 451_561, 600_000]) {
  test(`existing readiness requests Google login at ${ageMs} ms without granting authority`, () => {
    const user = { ...owner, authVerifiedAt: now - ageMs };
    assert.equal(ledgerStatus(user, env, now), expired);
    const result = readExistingReadiness(user);
    assert.equal(result.status, 200);
    assert.equal(result.body.googleProofFresh, false);
    assert.equal(result.body.googleProofStatus, expired);
    assert.equal(result.body.requiresFreshGoogleLogin, true);
    for (const field of ["operatorApprovalRecorded", "commandBoundConsentVerified", "issuerLeaseGranted",
      "dispatchPermitted", "resumePermitted", "statusChanged"]) assert.equal(result.body[field], false);
    assert.equal(result.body.readOnly, true);
    for (const field of ["id", "email", "authVerifiedAt", "authSupabaseId", "token", "accessToken"])
      assert.equal(Object.hasOwn(result.body, field), false);
  });
}

test("the existing operator admission and status still retain their ten-minute policy", () => {
  for (const ageMs of [300_001, 451_561, 600_000]) {
    const user = { ...owner, authVerifiedAt: now - ageMs };
    assert.equal(operatorAdmission(user, env, now), true);
    assert.equal(operatorStatus(user, env, now), fresh);
    assert.equal(ledgerStatus(user, env, now), expired);
  }
  const beyond = { ...owner, authVerifiedAt: now - 600_001 };
  assert.equal(operatorAdmission(beyond, env, now), false);
  assert.equal(operatorStatus(beyond, env, now), expired);
});

test("invalid provenance, timestamps and unsafe runtime remain closed under the narrower readiness", () => {
  for (const user of [null, { ...owner, authSource: "passwordless_email" },
    { ...owner, authVerifiedAt: now + 30_001 }, { ...owner, authVerifiedAt: NaN },
    { ...owner, authSupabaseId: "invalid" }]) {
    assert.notEqual(ledgerStatus(user, env, now), fresh);
    assert.equal(ledgerStatus(user, env, now), operatorStatus(user, env, now));
  }
  assert.equal(ledgerStatus({ ...owner, authVerifiedAt: now + 30_000 }, env, now), fresh);
  const production = readExistingReadiness(owner, { ...env, NODE_ENV: "production" });
  assert.equal(production.status, 404);
  assert.equal(production.classifierCalls, 0);
  const staff = readExistingReadiness({ ...owner, role: "staff" });
  assert.equal(staff.status, 403);
  assert.equal(staff.classifierCalls, 0);
});

test("checking readiness cannot refresh or mutate the existing authentication evidence", () => {
  const user = Object.freeze({ ...owner, authVerifiedAt: now - 451_561 });
  const runtime = Object.freeze({ ...env });
  const originalVerifiedAt = user.authVerifiedAt;
  for (let i = 0; i < 2; i++) assert.equal(readExistingReadiness(user, runtime).body.googleProofFresh, false);
  assert.equal(user.authVerifiedAt, originalVerifiedAt);
  assert.equal(operatorStatus(user, runtime, now), fresh);
});
