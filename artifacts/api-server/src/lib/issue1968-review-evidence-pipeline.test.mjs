import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { prepareOpenClawReviewEvidence } from "./issue1968-review-evidence-pipeline.mjs";

const runId = "resp_issue1968_pipeline_0001";
const sessionKey = "agent:cst-engineering-reviewer:issue1968";
const sourceSha = "a".repeat(40);
const headSha = "f".repeat(40);
const bundleSha = "b".repeat(64);
const bundlePath = "/home/node/.openclaw/workspace/cst-engineering-reviewer/review/PR360.diff";
const bundleLineCount = 9678;
const reviewText = JSON.stringify({
  kind: "ISSUE1968_REVIEW_RESULT_V1",
  verdict: "PASS_SCOPED_SOURCE_ONLY",
  reviewedSignerSourceSha: sourceSha,
  reviewedHeadSha: headSha,
  repository: "Travelintrips/AI-Task-Hub",
  pullRequest: 360,
  changedFileCount: 45,
  reviewedDiffLines: bundleLineCount,
  reviewBundleSha256: bundleSha,
  findings: [],
});
const audit = {
  kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V2",
  runId,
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
  contextSha256: "c".repeat(64),
  startedAtMs: 1_800_000_001_000,
  finishedAtMs: 1_800_000_002_000,
  terminalAction: "agent.run.finished",
  terminalStatus: "succeeded",
  terminalEventSha256: "d".repeat(64),
  bundlePathSha256: createHash("sha256").update(bundlePath, "utf8").digest("hex"),
  bundleSha256: bundleSha,
  bundleLineCount,
  readCoverageState: "complete",
  readCoverageSha256: "e".repeat(64),
  readEventCount: 25,
  readCoveredLineCount: bundleLineCount,
  readRanges: [{ startLine: 1, endLine: bundleLineCount }],
};
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
async function makeSocket() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "issue1968-pipeline-"));
  const socketPath = path.join(dir, "audit.sock");
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 4) return;
      const length = buffer.readUInt32BE(0);
      if (buffer.length < length + 4) return;
      const request = JSON.parse(buffer.subarray(4, length + 4).toString("utf8"));
      assert.deepEqual(request, {
        kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V2",
        runId,
        reviewerAgentId: "cst-engineering-reviewer",
        bundlePath,
        bundleSha256: bundleSha,
        bundleLineCount,
      });
      const body = Buffer.from(canonical(audit));
      const header = Buffer.alloc(4);
      header.writeUInt32BE(body.length);
      socket.end(Buffer.concat([header, body]));
    });
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, resolve);
  });
  return {
    socketPath,
    async close() {
      for (const socket of sockets) socket.destroy();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}
const expected = {
  reviewerAgent: "cst-engineering-reviewer",
  sourceRepo: "Travelintrips/AI-Task-Hub",
  sourcePr: 360,
  sourceSha,
  sourceHeadSha: headSha,
  changedFileCount: 45,
  reviewedDiffLines: bundleLineCount,
  bundlePath,
  bundleSha256: bundleSha,
};

test("prepares pinned review evidence across Gateway capture and independent full-read audit", async () => {
  const socket = await makeSocket();
  const gatewayCalls = [];
  const callGateway = async (request) => {
    gatewayCalls.push(request);
    if (request.method === "agent") {
      assert.match(request.params.message, /FINAL OUTPUT CONTRACT/);
      assert.match(request.params.message, new RegExp(bundleSha));
      assert.ok(request.params.message.includes(bundlePath));
      return { status: "accepted", runId, agentId: "cst-engineering-reviewer", sessionKey };
    }
    if (request.method === "agent.wait") {
      return { status: "ok", terminalReply: { disposition: "visible", text: reviewText.slice(0, 80) } };
    }
    if (request.method === "chat.history") {
      return {
        messages: [{
          role: "assistant",
          content: [{ type: "text", text: reviewText }],
          __openclaw: { id: "review-result-1", runId },
        }],
      };
    }
    throw new Error("UNEXPECTED_GATEWAY_METHOD");
  };
  try {
    const prepared = await prepareOpenClawReviewEvidence({
      callGateway,
      auditSocketPath: socket.socketPath,
      testOnlyAuditSocket: true,
      expected,
      reviewPrompt: "Review all 45 changed files in the pinned source bundle.",
      sessionKey,
      timeoutMs: 120_000,
      idempotencyKey: "issue1968-pipeline-test-0001",
    });
    assert.equal(prepared.kind, "ISSUE1968_PREPARED_REVIEW_EVIDENCE_V1");
    assert.equal(prepared.evidence.runId, runId);
    assert.equal(prepared.evidence.executionId, audit.executionId);
    assert.equal(prepared.evidence.contextId, audit.contextId);
    assert.equal(prepared.evidence.reviewedDiffLines, bundleLineCount);
    assert.equal(prepared.evidence.readCoverageState, "complete");
    assert.equal(prepared.evidence.readCoveredLineCount, bundleLineCount);
    assert.equal(prepared.evidence.readEventCount, 25);
    assert.equal(prepared.evidence.reviewResultSha256, createHash("sha256").update(reviewText).digest("hex"));
    assert.deepEqual(gatewayCalls.map((call) => call.method), ["agent", "agent.wait", "chat.history"]);
  } finally {
    await socket.close();
  }
});

test("refuses to start Gateway review without an exact bundle path pin", async () => {
  let called = false;
  await assert.rejects(
    prepareOpenClawReviewEvidence({
      callGateway: async () => { called = true; },
      auditSocketPath: "/run/test.sock",
      expected: { ...expected, bundlePath: "/etc/passwd" },
      reviewPrompt: "review",
      sessionKey,
    }),
    { code: "REVIEW_EXPECTED_SOURCE_PIN_INVALID" },
  );
  assert.equal(called, false);
});
