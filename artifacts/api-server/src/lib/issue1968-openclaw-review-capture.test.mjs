import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { captureOpenClawReview } from "./issue1968-openclaw-review-capture.mjs";

const RUN = "resp_issue1968_capture_0001";
const SESSION = "agent:cst-engineering-reviewer:issue1968";
const RESULT = JSON.stringify({
  kind: "ISSUE1968_REVIEW_RESULT_V1",
  verdict: "PASS_SCOPED_SOURCE_ONLY",
  reviewedSignerSourceSha: "a".repeat(40),
  reviewBundleSha256: "b".repeat(64),
  findings: [],
});

function makeGateway({ accepted = {}, waited = {}, messages, fullMessage, calls = [] } = {}) {
  const assistant = {
    role: "assistant",
    content: [{ type: "text", text: RESULT }],
    __openclaw: { id: "assistant-1", runId: RUN },
  };
  return {
    calls,
    async callGateway(request) {
      calls.push(request);
      if (request.method === "agent") {
        return { status: "accepted", runId: RUN, agentId: "cst-engineering-reviewer", sessionKey: SESSION, ...accepted };
      }
      if (request.method === "agent.wait") {
        return { status: "ok", terminalReply: { disposition: "visible", text: RESULT.slice(0, 100) }, ...waited };
      }
      if (request.method === "chat.history") return { messages: messages ?? [assistant] };
      if (request.method === "chat.message.get") return fullMessage ?? { ok: true, message: assistant };
      throw new Error("unexpected_gateway_method:" + request.method);
    },
  };
}

function args(gateway) {
  return {
    callGateway: gateway.callGateway,
    reviewPrompt: "Review exact source bundle. Return a structured verdict.",
    sessionKey: SESSION,
    timeoutMs: 120_000,
    idempotencyKey: "issue1968-test-idempotency-0001",
  };
}

test("captures one successful reviewer run and exact stored assistant result", async () => {
  const gateway = makeGateway();
  const captured = await captureOpenClawReview(args(gateway));
  assert.equal(captured.runId, RUN);
  assert.equal(captured.reviewerAgent, "cst-engineering-reviewer");
  assert.equal(captured.resultText, RESULT);
  assert.equal(captured.resultSha256, createHash("sha256").update(RESULT).digest("hex"));
  assert.deepEqual(gateway.calls.map((x) => x.method), ["agent", "agent.wait", "chat.history"]);
  assert.equal(gateway.calls[1].params.runId, RUN);
  assert.equal(gateway.calls[2].params.agentId, "cst-engineering-reviewer");
});

test("rejects a non-accepted or wrong-agent run", async () => {
  const gateway = makeGateway({ accepted: { agentId: "main" } });
  await assert.rejects(captureOpenClawReview(args(gateway)), { code: "GATEWAY_REVIEW_RUN_NOT_ACCEPTED_EXACTLY" });
});

test("rejects an unsuccessful or non-visible terminal wait", async () => {
  const gateway = makeGateway({ waited: { status: "timeout" } });
  await assert.rejects(captureOpenClawReview(args(gateway)), { code: "GATEWAY_REVIEW_RUN_NOT_SUCCESSFUL_WITH_VISIBLE_REPLY" });
});

test("rejects an assistant message whose runId does not match", async () => {
  const gateway = makeGateway({
    messages: [{ role: "assistant", content: RESULT, __openclaw: { id: "other", runId: "resp_other" } }],
  });
  await assert.rejects(captureOpenClawReview(args(gateway)), { code: "GATEWAY_REVIEW_ASSISTANT_OCCURRENCE_NOT_UNIQUE" });
});

test("rejects ambiguous multiple assistant occurrences for one run", async () => {
  const gateway = makeGateway({
    messages: [
      { role: "assistant", content: RESULT, __openclaw: { id: "one", runId: RUN } },
      { role: "assistant", content: RESULT, __openclaw: { id: "two", runId: RUN } },
    ],
  });
  await assert.rejects(captureOpenClawReview(args(gateway)), { code: "GATEWAY_REVIEW_ASSISTANT_OCCURRENCE_NOT_UNIQUE" });
});

test("retrieves full text for a truncated matching assistant occurrence", async () => {
  const gateway = makeGateway({
    messages: [{ role: "assistant", content: "preview", __openclaw: { id: "assistant-1", runId: RUN, truncated: true } }],
    fullMessage: {
      ok: true,
      message: { role: "assistant", content: RESULT, __openclaw: { id: "assistant-1", runId: RUN } },
    },
  });
  const captured = await captureOpenClawReview(args(gateway));
  assert.equal(captured.resultText, RESULT);
  assert.deepEqual(gateway.calls.map((x) => x.method), ["agent", "agent.wait", "chat.history", "chat.message.get"]);
});

test("rejects full-message identity mismatch after truncated history", async () => {
  const gateway = makeGateway({
    messages: [{ role: "assistant", content: "preview", __openclaw: { id: "assistant-1", runId: RUN, truncated: true } }],
    fullMessage: {
      ok: true,
      message: { role: "assistant", content: RESULT, __openclaw: { id: "different", runId: RUN } },
    },
  });
  await assert.rejects(captureOpenClawReview(args(gateway)), { code: "GATEWAY_REVIEW_FULL_MESSAGE_IDENTITY_MISMATCH" });
});

test("rejects empty and oversized results", async () => {
  const empty = makeGateway({
    messages: [{ role: "assistant", content: "", __openclaw: { id: "assistant-1", runId: RUN } }],
  });
  await assert.rejects(captureOpenClawReview(args(empty)), { code: "GATEWAY_REVIEW_RESULT_EMPTY" });
  const oversized = makeGateway({
    messages: [{ role: "assistant", content: "x".repeat(256 * 1024 + 1), __openclaw: { id: "assistant-1", runId: RUN } }],
  });
  await assert.rejects(captureOpenClawReview(args(oversized)), { code: "GATEWAY_REVIEW_RESULT_TOO_LARGE" });
});

test("captures the unique final reply after 32 same-run tool-only messages", async () => {
  const toolMessages = Array.from({ length: 32 }, (_, i) => ({
    role: "assistant",
    content: [{ type: "toolCall", id: "call-" + i, name: "read", arguments: { offset: i * 400 + 1 } }],
    __openclaw: { id: "tool-" + i, runId: RUN },
  }));
  const final = { role: "assistant", content: [{ type: "text", text: RESULT }],
    __openclaw: { id: "assistant-1", runId: RUN } };
  const result = await captureOpenClawReview(args(makeGateway({ messages: [...toolMessages, final] })));
  assert.equal(result.assistantMessageId, "assistant-1");
  assert.equal(result.resultText, RESULT);
});
test("rejects a tool-only run even if it contains interim text", async () => {
  const messages = [{ role: "assistant", content: [{type:"text",text:RESULT},{type:"toolCall",name:"read"}],
    __openclaw: { id: "tool-1", runId: RUN } }];
  await assert.rejects(captureOpenClawReview(args(makeGateway({messages}))),
    {code:"GATEWAY_REVIEW_ASSISTANT_OCCURRENCE_NOT_UNIQUE"});
});
