import { createHash, randomUUID } from "node:crypto";

const REVIEWER_AGENT = "cst-engineering-reviewer";
const MAX_HISTORY = 200;
const MAX_RESULT_BYTES = 256 * 1024;

function deny(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function readOpenClawMeta(message) {
  return isRecord(message) && isRecord(message.__openclaw) ? message.__openclaw : undefined;
}

function extractVisibleAssistantText(message) {
  if (!isRecord(message) || message.role !== "assistant") return undefined;
  if (typeof message.text === "string") return message.text;
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return undefined;
  const blocks = message.content
    .filter((block) => isRecord(block) && block.type === "text" && typeof block.text === "string")
    .map((block) => block.text);
  return blocks.length ? blocks.join("") : undefined;
}

/**
 * Capture the completed review result from one Gateway run.
 * This function never signs or persists a receipt. It returns only after the
 * same runId is confirmed by agent.wait and the stored assistant message.
 */
export async function captureOpenClawReview({
  callGateway,
  reviewPrompt,
  sessionKey,
  timeoutMs = 120_000,
  idempotencyKey = randomUUID(),
}) {
  if (typeof callGateway !== "function") deny("GATEWAY_CALL_REQUIRED");
  if (typeof reviewPrompt !== "string" || !reviewPrompt.trim()) deny("REVIEW_PROMPT_REQUIRED");
  if (typeof sessionKey !== "string" || !sessionKey.trim()) deny("REVIEW_SESSION_KEY_REQUIRED");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600_000) deny("REVIEW_TIMEOUT_INVALID");
  if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) deny("REVIEW_IDEMPOTENCY_KEY_REQUIRED");

  const accepted = await callGateway({
    method: "agent",
    params: {
      agentId: REVIEWER_AGENT,
      message: reviewPrompt,
      sessionKey,
      idempotencyKey,
      deliver: false,
    },
  });
  if (!isRecord(accepted) || accepted.status !== "accepted" ||
      accepted.agentId !== REVIEWER_AGENT || accepted.sessionKey !== sessionKey ||
      typeof accepted.runId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/.test(accepted.runId)) {
    deny("GATEWAY_REVIEW_RUN_NOT_ACCEPTED_EXACTLY");
  }
  const runId = accepted.runId;

  const waited = await callGateway({
    method: "agent.wait",
    params: { runId, timeoutMs },
  });
  if (!isRecord(waited) || waited.status !== "ok" ||
      !isRecord(waited.terminalReply) || waited.terminalReply.disposition !== "visible") {
    deny("GATEWAY_REVIEW_RUN_NOT_SUCCESSFUL_WITH_VISIBLE_REPLY");
  }

  const history = await callGateway({
    method: "chat.history",
    params: { sessionKey, agentId: REVIEWER_AGENT, limit: MAX_HISTORY },
  });
  if (!isRecord(history) || !Array.isArray(history.messages)) deny("GATEWAY_REVIEW_HISTORY_INVALID");

  const matching = history.messages.filter((message) => {
    const meta = readOpenClawMeta(message);
    // Tool-call-only assistant messages share the same native runId.
    // Keep only a visible final reply candidate; never select a tool call.
    const content = message?.content;
    const hasToolCall = Array.isArray(content) && content.some(
      (block) => isRecord(block) && ["toolCall", "tool_use", "tool_call"].includes(block.type)
    );
    return message?.role === "assistant" && meta?.runId === runId &&
      !hasToolCall && (extractVisibleAssistantText(message) !== undefined || meta?.truncated === true);
  });
  if (matching.length !== 1) deny("GATEWAY_REVIEW_ASSISTANT_OCCURRENCE_NOT_UNIQUE");

  let message = matching[0];
  let meta = readOpenClawMeta(message);
  if (meta?.truncated === true) {
    if (typeof meta.id !== "string" || !meta.id) deny("GATEWAY_REVIEW_TRUNCATED_MESSAGE_ID_MISSING");
    const full = await callGateway({
      method: "chat.message.get",
      params: { sessionKey, agentId: REVIEWER_AGENT, messageId: meta.id },
    });
    if (!isRecord(full) || full.ok !== true || !isRecord(full.message)) {
      deny("GATEWAY_REVIEW_FULL_MESSAGE_UNAVAILABLE");
    }
    message = full.message;
    meta = readOpenClawMeta(message);
    if (message.role !== "assistant" || meta?.runId !== runId ||
        meta?.id !== matching[0].__openclaw.id || meta?.truncated === true) {
      deny("GATEWAY_REVIEW_FULL_MESSAGE_IDENTITY_MISMATCH");
    }
  }

  const resultText = extractVisibleAssistantText(message);
  if (typeof resultText !== "string" || !resultText.trim()) deny("GATEWAY_REVIEW_RESULT_EMPTY");
  if (Array.isArray(message.content) && message.content.some(
    (block) => isRecord(block) && ["toolCall", "tool_use", "tool_call"].includes(block.type)
  )) deny("GATEWAY_REVIEW_FINAL_MESSAGE_CONTAINS_TOOL_CALL");
  const bytes = Buffer.byteLength(resultText, "utf8");
  if (bytes > MAX_RESULT_BYTES) deny("GATEWAY_REVIEW_RESULT_TOO_LARGE");

  return Object.freeze({
    kind: "ISSUE1968_OPENCLAW_REVIEW_CAPTURE_V1",
    reviewerAgent: REVIEWER_AGENT,
    sessionKey,
    runId,
    waitStatus: waited.status,
    terminalDisposition: waited.terminalReply.disposition,
    assistantMessageId: meta.id,
    resultText,
    resultSha256: sha256(resultText),
    resultBytes: bytes,
  });
}
