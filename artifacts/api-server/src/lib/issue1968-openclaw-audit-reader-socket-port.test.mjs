import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { createOpenClawAuditDiscoveryReader } from "./issue1968-openclaw-audit-reader-socket-port.mjs";

const response = {
  kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V1",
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
  coverageState: "attribution-only",
  contextSha256: "a".repeat(64),
  startedAtMs: 1_800_000_001_000,
  finishedAtMs: 1_800_000_002_000,
  terminalAction: "agent.run.finished",
  terminalStatus: "succeeded",
  terminalEventSha256: "b".repeat(64),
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

test("sends exact discovery request over framed AF_UNIX and validates native response", async () => {
  let request;
  const srv = await serverFor((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 4) return;
      const length = buffer.readUInt32BE(0);
      if (buffer.length < length + 4) return;
      request = JSON.parse(buffer.subarray(4, length + 4).toString("utf8"));
      send(socket, response);
    });
  });
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: srv.socketPath });
    const result = await read({
      kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V1",
      runId: response.runId,
      reviewerAgentId: "cst-engineering-reviewer",
    });
    assert.equal(request.runId, response.runId);
    assert.equal(request.reviewerAgentId, "cst-engineering-reviewer");
    assert.deepEqual(result, response);
  } finally {
    await srv.close();
  }
});

test("rejects audit reader error response", async () => {
  const srv = await serverFor((socket) => send(socket, {
    kind: "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_ERROR_V1",
    code: "OPENCLAW_AUDIT_RUN_CONTEXT_NOT_UNIQUE",
  }));
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: srv.socketPath });
    await assert.rejects(read({
      kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V1",
      runId: response.runId,
      reviewerAgentId: "cst-engineering-reviewer",
    }), { code: "AUDIT_READER_OPENCLAW_AUDIT_RUN_CONTEXT_NOT_UNIQUE" });
  } finally {
    await srv.close();
  }
});

test("rejects extra response fields and invalid request", async () => {
  const srv = await serverFor((socket) => send(socket, { ...response, prompt: "must not pass" }));
  try {
    const read = createOpenClawAuditDiscoveryReader({ socketPath: srv.socketPath });
    await assert.rejects(read({
      kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V1",
      runId: response.runId,
      reviewerAgentId: "main",
    }), { code: "AUDIT_DISCOVERY_REQUEST_INVALID" });
  } finally {
    await srv.close();
  }
});
