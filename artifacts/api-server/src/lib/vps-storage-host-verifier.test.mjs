import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executeVpsStorageOwnerWorktreeRemoval } from "./vps-storage-host-verifier.mjs";

const claims = {
  environment: "CST-DEV", category: "dev-artifacts",
  resourceId: "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985",
  resourceFingerprint: "a".repeat(64), previewDigest: "b".repeat(64),
  permitId: "90682414-ab8d-45c8-ad10-596608c7232c",
  nonce: "30764667-34f7-41f5-ac7e-bf552308b7aa",
};

async function fixture(response, inspectRequest) {
  const directory = mkdtempSync(join(tmpdir(), "vps-storage-executor-test-"));
  const path = join(directory, "verifier.sock");
  const unix = createServer(socket => {
    let data = "";
    socket.on("data", chunk => {
      data += chunk.toString("utf8");
      if (data.includes("\n")) {
        inspectRequest?.(JSON.parse(data.trim()));
        socket.end(JSON.stringify(response) + "\n");
      }
    });
  });
  await new Promise((resolve, reject) => unix.listen(path, error => error ? reject(error) : resolve()));
  return { path, close: () => new Promise(resolve => unix.close(() => { rmSync(directory, { recursive: true, force: true }); resolve(); })) };
}

test("sends exact CST-DEV Owner claims and accepts only the one-target worktree removal result", async () => {
  let observed;
  const f = await fixture({ ok: true, code: "OWNER_WORKTREE_REMOVED", result: {
    status: "owner-confirmed-worktree-removed", resourceId: claims.resourceId,
    resourceOperations: 1, deletionEnabled: true,
  } }, request => { observed = request; });
  try {
    const result = await executeVpsStorageOwnerWorktreeRemoval({
      claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z", identityCompany: "@NULL@", socketPath: f.path,
    });
    assert.equal(result.status, "owner-confirmed-worktree-removed");
    assert.equal(result.resourceOperations, 1);
    assert.equal(result.deletionEnabled, true);
    assert.deepEqual(observed, {
      environment: claims.environment, category: claims.category, resourceId: claims.resourceId,
      resourceFingerprint: claims.resourceFingerprint, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z",
      previewDigest: claims.previewDigest, permitId: claims.permitId, nonce: claims.nonce,
      identityCompany: "@NULL@",
    });
  } finally { await f.close(); }
});

test("rejects host denial, a different resource result, and malformed request scope", async () => {
  const denied = await fixture({ ok: false, code: "OWNER_VERIFICATION_FAILED", resourceOperations: 0 });
  try {
    await assert.rejects(() => executeVpsStorageOwnerWorktreeRemoval({
      claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z", identityCompany: "@NULL@", socketPath: denied.path,
    }), /rejected/);
  } finally { await denied.close(); }

  const wrong = await fixture({ ok: true, code: "OWNER_WORKTREE_REMOVED", result: {
    status: "owner-confirmed-worktree-removed", resourceId: "/etc/passwd",
    resourceOperations: 1, deletionEnabled: true,
  } });
  try {
    await assert.rejects(() => executeVpsStorageOwnerWorktreeRemoval({
      claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z", identityCompany: "@NULL@", socketPath: wrong.path,
    }), /rejected/);
  } finally { await wrong.close(); }

  await assert.rejects(() => executeVpsStorageOwnerWorktreeRemoval({
    claims: { ...claims, environment: "PROD" }, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z", identityCompany: "@NULL@",
  }), /invalid host verifier request/);
});

test("fails closed when socket is unavailable", async () => {
  await assert.rejects(() => executeVpsStorageOwnerWorktreeRemoval({
    claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z",
    socketPath: "/tmp/no-such-vps-storage-verifier.sock", identityCompany: "@NULL@",
  }), /unavailable/);
});
