import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, chmod, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, createHash, sign } from "node:crypto";
import { canonicalJson } from "./permit-verifier.mjs";
import { SyntheticVpsResourceStore, executeVerifiedSyntheticVpsOperation } from "./owner-synthetic-executor.mjs";

const NOW = Date.parse("2026-12-27T12:00:00.000Z");

async function fixture(category) {
  const root = await mkdtemp(join(tmpdir(), "vps-storage-synthetic-"));
  const trustDir = join(root, "trust");
  const resourceDir = join(root, "resources");
  const receiptDir = join(root, "receipts");
  await mkdir(trustDir, { mode: 0o750 }); await chmod(trustDir, 0o750);
  await mkdir(resourceDir, { mode: 0o700 }); await chmod(resourceDir, 0o700);
  await mkdir(receiptDir, { mode: 0o700 }); await chmod(receiptDir, 0o700);
  const pair = generateKeyPairSync("ed25519");
  const publicKeyPem = pair.publicKey.export({ type: "spki", format: "pem" });
  const fingerprintSha256 = createHash("sha256")
    .update(pair.publicKey.export({ type: "spki", format: "der" })).digest("hex");
  const trustConfigPath = join(trustDir, "trusted-keys.json");
  await (await import("node:fs/promises")).writeFile(trustConfigPath, JSON.stringify({
    version: 1, environment: "CST-DEV",
    keys: [{ keyId: "owner-vps-storage-v3", algorithm: "Ed25519", publicKeyPem, fingerprintSha256 }],
  }), { mode: 0o400 });
  await chmod(trustConfigPath, 0o400);
  const store = new SyntheticVpsResourceStore(root);
  const resourceId = category === "docker-images"
    ? store.addImage("sha256:" + "c".repeat(64))
    : await store.addArtifact("synthetic-a1b2c3d4.tmp", Buffer.from("synthetic-only-bytes"));
  const resourceFingerprint = category === "docker-images"
    ? store.imageFingerprint(resourceId)
    : await store.artifactFingerprint(resourceId);
  const payload = {
    version: 1, environment: "CST-DEV",
    permitId: "11111111-1111-4111-8111-111111111111",
    nonce: "22222222-2222-4222-8222-222222222222",
    keyId: "owner-vps-storage-v3", category, resourceId,
    resourceFingerprint, previewDigest: "b".repeat(64),
    requesterSubject: "owner-requester", approverSubject: "independent-approver",
    approvalReference: "synthetic-review-001", reason: "synthetic executor test",
    issuedAt: "2026-12-27T11:59:00.000Z", expiresAt: "2026-12-27T12:02:00.000Z",
    maxOperations: 1,
  };
  const envelope = {
    payload,
    signature: sign(null, Buffer.from(canonicalJson(payload)), pair.privateKey).toString("base64url"),
  };
  return { root, trustConfigPath, receiptDir, store, payload, envelope };
}

test("Ed25519 Owner permit removes only an in-memory synthetic image and writes two receipts", async () => {
  const f = await fixture("docker-images");
  try {
    let consumed = 0;
    const result = await executeVerifiedSyntheticVpsOperation(f.envelope, {
      trustConfigPath: f.trustConfigPath, receiptDir: f.receiptDir, store: f.store,
      expectedPreviewDigest: f.payload.previewDigest, expectedUid: process.getuid(), nowMs: NOW,
      consumeNonce: async claims => { assert.equal(claims.nonce, f.payload.nonce); consumed++; return consumed === 1; },
    });
    assert.equal(result.status, "synthetic-operation-complete");
    assert.equal(result.operationCount, 1);
    assert.equal(result.destructiveOperationsOnHost, 0);
    assert.equal(consumed, 1);
    assert.equal(await f.store.exists("docker-images", f.payload.resourceId), false);
    const names = await readdir(f.receiptDir); assert.equal(names.length, 2);
    const receipts = await Promise.all(names.map(n => readFile(join(f.receiptDir, n), "utf8").then(JSON.parse)));
    assert.deepEqual(receipts.map(x => x.phase).sort(), ["complete", "intent"]);
    assert.ok(receipts.every(x => x.mode === "synthetic-only"));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("Ed25519 Owner permit removes only a temporary synthetic artifact", async () => {
  const f = await fixture("dev-artifacts");
  try {
    const result = await executeVerifiedSyntheticVpsOperation(f.envelope, {
      trustConfigPath: f.trustConfigPath, receiptDir: f.receiptDir, store: f.store,
      expectedPreviewDigest: f.payload.previewDigest, expectedUid: process.getuid(), nowMs: NOW,
      consumeNonce: async () => true,
    });
    assert.equal(result.destructiveOperationsOnHost, 0);
    assert.equal(await f.store.exists("dev-artifacts", f.payload.resourceId), false);
    assert.equal((await readdir(f.receiptDir)).length, 2);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("changed resource fingerprint is rejected before nonce consumption", async () => {
  const f = await fixture("dev-artifacts");
  try {
    await (await import("node:fs/promises")).writeFile(f.payload.resourceId, "changed-by-test");
    let consumed = 0;
    await assert.rejects(executeVerifiedSyntheticVpsOperation(f.envelope, {
      trustConfigPath: f.trustConfigPath, receiptDir: f.receiptDir, store: f.store,
      expectedPreviewDigest: f.payload.previewDigest, expectedUid: process.getuid(), nowMs: NOW,
      consumeNonce: async () => { consumed++; return true; },
    }), /fingerprint mismatch/);
    assert.equal(consumed, 0);
    assert.equal((await readdir(f.receiptDir)).length, 0);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("invalid signature is rejected before nonce consumption and operation", async () => {
  const f = await fixture("docker-images");
  try {
    let consumed = 0;
    const bad = { ...f.envelope, signature: "A".repeat(86) };
    await assert.rejects(executeVerifiedSyntheticVpsOperation(bad, {
      trustConfigPath: f.trustConfigPath, receiptDir: f.receiptDir, store: f.store,
      expectedPreviewDigest: f.payload.previewDigest, expectedUid: process.getuid(), nowMs: NOW,
      consumeNonce: async () => { consumed++; return true; },
    }), /signature/);
    assert.equal(consumed, 0);
    assert.equal(await f.store.exists("docker-images", f.payload.resourceId), true);
    assert.equal((await readdir(f.receiptDir)).length, 0);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("PROD scope and replay are rejected", async () => {
  const f = await fixture("docker-images");
  try {
    const payload = { ...f.payload, environment: "PROD" };
    const { privateKey } = generateKeyPairSync("ed25519");
    const invalid = { payload, signature: sign(null, Buffer.from(canonicalJson(payload)), privateKey).toString("base64url") };
    let rejectedNonceCalls = 0;
    await assert.rejects(executeVerifiedSyntheticVpsOperation(invalid, {
      trustConfigPath: f.trustConfigPath, receiptDir: f.receiptDir, store: f.store,
      expectedPreviewDigest: f.payload.previewDigest, expectedUid: process.getuid(), nowMs: NOW,
      consumeNonce: async () => { rejectedNonceCalls++; return true; },
    }), /single-operation CST-DEV permit required/);
    assert.equal(rejectedNonceCalls, 0);
    assert.equal(await f.store.exists("docker-images", f.payload.resourceId), true);
    assert.equal((await readdir(f.receiptDir)).length, 0);
    let consumed = 0;
    const opts = {
      trustConfigPath: f.trustConfigPath, receiptDir: f.receiptDir, store: f.store,
      expectedPreviewDigest: f.payload.previewDigest, expectedUid: process.getuid(), nowMs: NOW,
      consumeNonce: async () => { consumed++; return consumed === 1; },
    };
    await executeVerifiedSyntheticVpsOperation(f.envelope, opts);
    // Restore only the in-memory synthetic image so replay reaches the nonce check.
    f.store.addImage(f.payload.resourceId);
    await assert.rejects(executeVerifiedSyntheticVpsOperation(f.envelope, opts), /permit nonce already consumed or ledger unavailable/);
    assert.equal(consumed, 2);
    assert.equal(await f.store.exists("docker-images", f.payload.resourceId), true);
    assert.equal((await readdir(f.receiptDir)).length, 2);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
