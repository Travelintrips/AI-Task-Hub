import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { createOpenClawAuditDiscoveryReader } from "./issue1968-openclaw-audit-reader-socket-port.mjs";

const BUNDLE_PATH = "/home/node/.openclaw/workspace/cst-engineering-reviewer/review/PR360.diff";
const BUNDLE_SHA = "d".repeat(64);
const BUNDLE_LINES = 9678;
const response = {
  kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V2",
  runId: "resp_audit_socket_001",
  executionId: "11111111-1111-4111-8111-111111111111",
  contextId: "22222222-2222-4222-8222-222222222222",
  createdAtMs: 1_800_000_000_000,
  agentId: "cst-engineering-reviewer",
  agentPrincipalVerified: true,
  agentDefinitionVerified: true,
  runtimeInstanceKind: "embedded",
  gatewayTrustDomainKind: "gateway-cell",
  ingressKind: "gateway-client",
  ingressState: "present",
  coverageState: "unattributed",
  contextSha256: "a".repeat(64),
  startedAtMs: 1_800_000_001_000,
  finishedAtMs: 1_800_000_002_000,
  terminalAction: "agent.run.finished",
  terminalStatus: "succeeded",
  terminalEventSha256: "b".repeat(64),
  bundlePathSha256: createHash("sha256").update(BUNDLE_PATH, "utf8").digest("hex"),
  bundleSha256: BUNDLE_SHA,
  bundleLineCount: BUNDLE_LINES,
  readCoverageState: "complete",
  readCoverageSha256: "c".repeat(64),
  readEventCount: 25,
  readCoveredLineCount: BUNDLE_LINES,
  readRanges: [{ startLine: 1, endLine: BUNDLE_LINES }],
};
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
function send(socket, value) {
  const body = Buffer.from(canonical(value));
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  socket.end(Buffer.concat([header, body]));
}
async function serverFor(handler) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "issue1968-audit-"));
  const socketPath = path.join(dir, "audit.sock");
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    handler(socket);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, resolve);
  });
  return {
    socketPath,
    async close() {
      for (const socket of sockets) socket.destroy();
      server.closeAllConnections?.();
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
        });
      }
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}
function request(overrides = {}) {
  return {
    kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V2",
    runId: response.runId,
    reviewerAgentId: "cst-engineering-reviewer",
    bundlePath: BUNDLE_PATH,
    bundleSha256: BUNDLE_SHA,
    bundleLineCount: BUNDLE_LINES,
    ...overrides,
  };
}

test("sends exact bundle-pinned request and validates complete native read coverage", async () => {
  let received;
  const server = await serverFor((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 4) return;
      const length = buffer.readUInt32BE(0);
      if (buffer.length < length + 4) return;
      received = JSON.parse(buffer.subarray(4, length + 4).toString("utf8"));
      send(socket, response);
    });
  });
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: server.socketPath, testOnlySocket: true });
    const result = await read(request());
    assert.deepEqual(received, request());
    assert.deepEqual(result, response);
  } finally {
    await server.close();
  }
});

test("rejects native audit reader errors", async () => {
  const server = await serverFor((socket) => send(socket, {
    kind: "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_ERROR_V1",
    code: "OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_COVERAGE_INCOMPLETE",
  }));
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: server.socketPath, testOnlySocket: true });
    await assert.rejects(read(request()), {
      code: "AUDIT_READER_OPENCLAW_AUDIT_REVIEW_BUNDLE_READ_COVERAGE_INCOMPLETE",
    });
  } finally {
    await server.close();
  }
});

test("rejects extra response fields", async () => {
  const server = await serverFor((socket) => send(socket, { ...response, prompt: "must not pass" }));
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: server.socketPath, testOnlySocket: true });
    await assert.rejects(read(request()), { code: "AUDIT_DISCOVERY_RESPONSE_SHAPE_INVALID" });
  } finally {
    await server.close();
  }
});

test("rejects response bound to a different bundle digest", async () => {
  const server = await serverFor((socket) => send(socket, { ...response, bundleSha256: "e".repeat(64) }));
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: server.socketPath, testOnlySocket: true });
    await assert.rejects(read(request()), { code: "AUDIT_DISCOVERY_RESPONSE_SHAPE_INVALID" });
  } finally {
    await server.close();
  }
});

test("rejects response that reports incomplete coverage or a line gap", async () => {
  for (const altered of [
    { ...response, readCoverageState: "incomplete" },
    { ...response, readCoveredLineCount: BUNDLE_LINES - 1 },
    { ...response, readRanges: [{ startLine: 1, endLine: BUNDLE_LINES - 1 }] },
    { ...response, readEventCount: 0 },
  ]) {
    const server = await serverFor((socket) => send(socket, altered));
    try {
      const read = createOpenClawAuditDiscoveryReader({ socketPath: server.socketPath, testOnlySocket: true });
      await assert.rejects(read(request()), { code: "AUDIT_DISCOVERY_RESPONSE_SHAPE_INVALID" });
    } finally {
      await server.close();
    }
  }
});

test("rejects path traversal, paths outside the reviewer workspace and invalid bundle pins", async () => {
  const server = await serverFor((socket) => send(socket, response));
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: server.socketPath, testOnlySocket: true });
    for (const altered of [
      { bundlePath: "/etc/passwd" },
      { bundlePath: BUNDLE_PATH + "/../secret" },
      { bundlePath: BUNDLE_PATH + String.fromCharCode(92) + "other" },
      { bundleSha256: "not-a-digest" },
      { bundleLineCount: 0 },
    ]) {
      await assert.rejects(read(request(altered)), { code: "AUDIT_DISCOVERY_REQUEST_INVALID" });
    }
  } finally {
    await server.close();
  }
});

test("rejects arbitrary sockets without an explicit test-only override", async () => {
  const server=await serverFor(socket=>socket.destroy());
  try {
    assert.throws(()=>createOpenClawAuditDiscoveryReader({socketPath:server.socketPath}),
      {code:"AUDIT_SOCKET_PATH_NOT_PINNED"});
  } finally { await server.close(); }
});
test("rejects kernel peer UID mismatch before sending an audit request", async () => {
  let received=false;
  const server=await serverFor(socket=>socket.on("data",()=>{received=true;}));
  try {
    const read=createOpenClawAuditDiscoveryReader({socketPath:server.socketPath,
      testOnlySocket:true,testOnlyPeerUid:process.getuid()+1});
    await assert.rejects(read(request()),{code:"AUDIT_SOCKET_SERVER_PEER_MISMATCH"});
    assert.equal(received,false);
  } finally { await server.close(); }
});
