import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, chmod, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, generateKeyPairSync, createHash, sign } from "node:crypto";
import { Client } from "pg";
import { canonicalJson } from "../../../../scripts/vps-storage/permit-verifier.mjs";
import { verifyOwnerVpsStoragePermit } from "../../../../scripts/vps-storage/owner-permit-verifier.mjs";
import { consumeVpsDeletionPermitNonce } from "./vps-storage-nonce-ledger.mjs";
import { recordSyntheticPermitSimulation } from "../../../../scripts/vps-storage/synthetic-receipts.mjs";

const client = new Client({
  host: process.env.VPS_STORAGE_PG_HOST,
  port: Number(process.env.VPS_STORAGE_PG_PORT),
  user: process.env.VPS_STORAGE_PG_USER,
  password: process.env.VPS_STORAGE_PG_PASSWORD,
  database: process.env.VPS_STORAGE_PG_DATABASE,
  connectionTimeoutMillis: 5000,
});

function makePayload() {
  const now = Date.now();
  return {
    version: 1,
    environment: "CST-DEV",
    permitId: randomUUID(),
    nonce: randomUUID(),
    keyId: "owner-vps-storage-pg17-test",
    category: "docker-images",
    resourceId: "sha256:synthetic-pg17-only",
    resourceFingerprint: "b".repeat(64),
    previewDigest: "a".repeat(64),
    requesterSubject: "synthetic-requester",
    approverSubject: "synthetic-independent-owner",
    approvalReference: "synthetic-pg17-approval",
    reason: "PG17 one-use nonce and no-op receipt test",
    issuedAt: new Date(now - 1000).toISOString(),
    expiresAt: new Date(now + 120000).toISOString(),
    maxOperations: 1,
  };
}

async function createTrustFixture(root) {
  const dir = join(root, "trust");
  await mkdir(dir, { mode: 0o750 });
  await chmod(dir, 0o750);
  const pair = generateKeyPairSync("ed25519");
  const publicKeyPem = pair.publicKey.export({ type: "spki", format: "pem" });
  const fingerprintSha256 = createHash("sha256")
    .update(pair.publicKey.export({ type: "spki", format: "der" })).digest("hex");
  const path = join(dir, "trusted-keys.json");
  await writeFile(path, JSON.stringify({ version: 1, environment: "CST-DEV", keys: [{
    keyId: "owner-vps-storage-pg17-test", algorithm: "Ed25519", publicKeyPem, fingerprintSha256,
  }] }), { mode: 0o400 });
  await chmod(path, 0o400);
  return { pair, path };
}

test("PostgreSQL 17 consumes one signed Owner permit once and records no-op receipts", async () => {
  const root = await mkdtemp(join(tmpdir(), "vps-storage-pg17-e2e-"));
  const receiptDir = join(root, "receipts");
  await mkdir(receiptDir, { mode: 0o700 });
  await chmod(receiptDir, 0o700);
  const trust = await createTrustFixture(root);
  const payload = makePayload();
  const envelope = { payload, signature: sign(null, Buffer.from(canonicalJson(payload)), trust.pair.privateKey).toString("base64url") };
  await client.connect();
  try {
    const options = {
      trustConfigPath: trust.path,
      expectedUid: process.getuid(),
      expectedPreviewDigest: payload.previewDigest,
      expectedResourceFingerprint: payload.resourceFingerprint,
      expectedCategory: payload.category,
      expectedResourceId: payload.resourceId,
      consumeNonce: claims => consumeVpsDeletionPermitNonce(client, claims),
    };
    const verified = await verifyOwnerVpsStoragePermit(envelope, options);
    assert.equal(verified.nonceConsumed, true);
    const result = await recordSyntheticPermitSimulation(verified, { receiptDir, expectedUid: process.getuid() });
    assert.equal(result.operationCount, 0);
    assert.equal(result.status, "simulation-recorded");
    const receipts = await readdir(receiptDir);
    assert.equal(receipts.length, 2);
    const rows = await Promise.all(receipts.map(name => readFile(join(receiptDir, name), "utf8").then(JSON.parse)));
    assert.deepEqual(rows.map(row => row.phase).sort(), ["complete", "intent"]);
    assert.ok(rows.every(row => row.result === "SIMULATION_ONLY" || row.result === "NO_RESOURCE_OPERATION"));
    await assert.rejects(verifyOwnerVpsStoragePermit(envelope, options), /already consumed|ledger unavailable/);
    assert.equal((await readdir(receiptDir)).length, 2);
  } finally {
    await client.end();
    await rm(root, { recursive: true, force: true });
  }
});
