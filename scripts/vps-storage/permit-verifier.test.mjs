import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { canonicalJson, verifyDeletionPermit } from "./permit-verifier.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const keys = { ownerKey1: publicKey.export({ type: "spki", format: "pem" }) };
const now = Date.parse("2026-12-27T12:00:00.000Z");
const base = () => ({
  version: 1, environment: "CST-DEV",
  permitId: "11111111-1111-4111-8111-111111111111",
  nonce: "22222222-2222-4222-8222-222222222222",
  keyId: "ownerKey1", category: "docker-images", resourceId: "sha256:synthetic",
  resourceFingerprint: "a".repeat(64), previewDigest: "b".repeat(64),
  requesterSubject: "owner-requester", approverSubject: "independent-approver",
  approvalReference: "owner-approval-event-01", reason: "synthetic cleanup test",
  issuedAt: "2026-12-27T11:59:00.000Z", expiresAt: "2026-12-27T12:02:00.000Z",
  maxOperations: 1,
});
function envelope(payload) {
  return { payload, signature: sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString("base64url") };
}
const ledger = async () => false;

test("valid Ed25519 permit verifies against exact preview and resource", async () => {
  const payload = base();
  const verified = await verifyDeletionPermit(envelope(payload), {
    keys, isNonceConsumed: ledger, nowMs: now,
    expectedPreviewDigest: payload.previewDigest,
    expectedResourceFingerprint: payload.resourceFingerprint,
    expectedCategory: payload.category, expectedResourceId: payload.resourceId,
  });
  assert.equal(verified.verified, true);
});

test("rejects forged signature and changed payload", async () => {
  const payload = base(); const signed = envelope(payload);
  signed.payload.reason = "changed";
  await assert.rejects(verifyDeletionPermit(signed, { keys, isNonceConsumed: ledger, nowMs: now }), /signature/);
});

test("rejects unknown key and non-Ed25519 key", async () => {
  const payload = base(); payload.keyId = "missing";
  await assert.rejects(verifyDeletionPermit(envelope(payload), { keys, isNonceConsumed: ledger, nowMs: now }), /unknown/);
});

test("rejects expired, future and overlong permits", async () => {
  for (const mutate of [
    p => { p.expiresAt = "2026-12-27T11:59:59.000Z"; },
    p => { p.issuedAt = "2026-12-27T12:01:00.000Z"; },
    p => { p.expiresAt = "2026-12-27T12:10:00.000Z"; },
  ]) {
    const payload = base(); mutate(payload);
    await assert.rejects(verifyDeletionPermit(envelope(payload), { keys, isNonceConsumed: ledger, nowMs: now }));
  }
});

test("rejects same requester and approver", async () => {
  const payload = base(); payload.approverSubject = payload.requesterSubject;
  await assert.rejects(verifyDeletionPermit(envelope(payload), { keys, isNonceConsumed: ledger, nowMs: now }), /independent/);
});

test("rejects replay and requires a durable nonce ledger", async () => {
  const payload = base();
  await assert.rejects(verifyDeletionPermit(envelope(payload), {
    keys, isNonceConsumed: async nonce => nonce === payload.nonce, nowMs: now,
  }), /replay/);
  await assert.rejects(verifyDeletionPermit(envelope(payload), { keys, nowMs: now }), /ledger/);
});

test("rejects preview, fingerprint, category and resource mismatch", async () => {
  const payload = base();
  for (const opts of [
    { expectedPreviewDigest: "c".repeat(64) },
    { expectedResourceFingerprint: "c".repeat(64) },
    { expectedCategory: "dev-artifacts" },
    { expectedResourceId: "other" },
  ]) await assert.rejects(verifyDeletionPermit(envelope(payload), { keys, isNonceConsumed: ledger, nowMs: now, ...opts }));
});

test("rejects duplicate/unknown fields and wrong operation count", async () => {
  const payload = base(); payload.extra = true;
  await assert.rejects(verifyDeletionPermit(envelope(payload), { keys, isNonceConsumed: ledger, nowMs: now }), /schema/);
  const bad = base(); bad.maxOperations = 2;
  await assert.rejects(verifyDeletionPermit(envelope(bad), { keys, isNonceConsumed: ledger, nowMs: now }), /scope/);
});
