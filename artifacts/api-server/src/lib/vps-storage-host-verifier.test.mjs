import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { verifyVpsStorageOwnerOnHost } from "./vps-storage-host-verifier.mjs";

const claims = {
  environment: "CST-DEV", category: "dev-artifacts",
  resourceId: "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985",
  resourceFingerprint: "a".repeat(64), previewDigest: "b".repeat(64),
  permitId: "90682414-ab8d-45c8-ad10-596608c7232c",
  nonce: "30764667-34f7-41f5-ac7e-bf552308b7aa",
};

async function fixture(response, inspectRequest) {
  const server = createServer(socket => {
    let data = "";
    socket.on("data", chunk => {
      data += chunk.toString("utf8");
      if (data.includes("\n")) {
        inspectRequest?.(JSON.parse(data.trim()));
        socket.end(JSON.stringify(response) + "\n");
      }
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const path = `/tmp/vps-storage-verifier-test-${process.pid}-${address.port}.sock`;
  server.close();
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
  return { path, close: () => new Promise(resolve => unix.close(resolve)) };
}

test("sends exact CST-DEV Owner claims and accepts verified no-op only", async () => {
  let observed;
  const f = await fixture({ ok: true, code: "OWNER_VERIFIED_NOOP", result: {
    status: "verified-noop-only", resourceOperations: 0, deletionEnabled: false,
  } }, request => { observed = request; });
  try {
    const result = await verifyVpsStorageOwnerOnHost({
      claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z", socketPath: f.path,
    });
    assert.equal(result.status, "verified-noop-only");
    assert.equal(result.resourceOperations, 0);
    assert.equal(result.deletionEnabled, false);
    assert.deepEqual(observed, {
      environment: claims.environment, category: claims.category, resourceId: claims.resourceId,
      resourceFingerprint: claims.resourceFingerprint, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z",
      previewDigest: claims.previewDigest, permitId: claims.permitId, nonce: claims.nonce,
    });
  } finally { await f.close(); }
});

test("rejects host denial, deletion claims, and malformed request scope", async () => {
  const f = await fixture({ ok: false, code: "OWNER_VERIFICATION_FAILED", resourceOperations: 0 });
  try {
    await assert.rejects(() => verifyVpsStorageOwnerOnHost({
      claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z", socketPath: f.path,
    }), /rejected/);
  } finally { await f.close(); }
  await assert.rejects(() => verifyVpsStorageOwnerOnHost({
    claims: { ...claims, environment: "PROD" }, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z",
  }), /invalid host verifier request/);
});

test("fails closed when socket is unavailable", async () => {
  await assert.rejects(() => verifyVpsStorageOwnerOnHost({
    claims, inventoryGeneratedAt: "2026-12-29T06:00:00.000Z",
    socketPath: "/tmp/no-such-vps-storage-verifier.sock",
  }), /unavailable/);
});
