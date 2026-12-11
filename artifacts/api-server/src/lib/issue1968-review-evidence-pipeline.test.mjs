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
const bundleSha = "b".repeat(64);
const reviewText = JSON.stringify({
  kind: "ISSUE1968_REVIEW_RESULT_V1",
  verdict: "PASS_SCOPED_SOURCE_ONLY",
  reviewedSignerSourceSha: sourceSha,
  reviewedHeadSha: "f".repeat(40),
  repository: "Travelintrips/AI-Task-Hub",
  pullRequest: 360,
  changedFileCount: 44,
  reviewedDiffLines: 8695,
  reviewBundleSha256: bundleSha,
  findings: [],
});
const audit = {
  kind: "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V1",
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
  coverageState: "attribution-only",
  contextSha256: "c".repeat(64),
  startedAtMs: 1_800_000_001_000,
  finishedAtMs: 1_800_000_002_000,
  terminalAction: "agent.run.finished",
  terminalStatus: "succeeded",
  terminalEventSha256: "d".repeat(64),
};
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}";
  return JSON.stringify(value);
}
async function makeSocket() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "issue1968-pipeline-"));
  const socketPath = path.join(dir, "audit.sock");
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 4) return;
      const length = buffer.readUInt32BE(0);
      if (buffer.length < length + 4) return;
      const request = JSON.parse(buffer.subarray(4, length + 4).toString("utf8"));
      assert.equal(request.runId, runId);
      assert.equal(request.reviewerAgentId, "cst-engineering-reviewer");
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
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(dir, { recursive: true, force: true });
    },
  };
}

test("prepares one review evidence object across Gateway capture and native audit socket", async () => {
  const socket = await makeSocket();
  const gatewayCalls = [];
  const callGateway = async (request) => {
    gatewayCalls.push(request);
    if (request.method === "agent") {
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
      expected: {
        reviewerAgent: "cst-engineering-reviewer",
        sourceRepo: "Travelintrips/AI-Task-Hub",
        sourcePr: 360,
        sourceSha,
        sourceHeadSha: "f".repeat(40),
        changedFileCount: 44,
        reviewedDiffLines: 8695,
        bundleSha256: bundleSha,
      },
      reviewPrompt: "Review the pinned source bundle and return the required structured result.",
      sessionKey,
      timeoutMs: 120_000,
      idempotencyKey: "issue1968-pipeline-test-0001",
    });
    assert.equal(prepared.kind, "ISSUE1968_PREPARED_REVIEW_EVIDENCE_V1");
    assert.equal(prepared.evidence.runId, runId);
    assert.equal(prepared.evidence.executionId, audit.executionId);
    assert.equal(prepared.evidence.contextId, audit.contextId);
    assert.equal(prepared.evidence.reviewResultSha256, createHash("sha256").update(reviewText).digest("hex"));
    assert.deepEqual(gatewayCalls.map((call) => call.method), ["agent", "agent.wait", "chat.history"]);
  } finally {
    await socket.close();
  }
});
