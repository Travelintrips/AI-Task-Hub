import net from "node:net";
import { createHash } from "node:crypto";

const MAX_FRAME = 8 * 1024;
const REQUEST_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_REQUEST_V2";
const RESPONSE_KIND = "ISSUE1968_OPENCLAW_COMPLETED_REVIEW_DISCOVERY_READBACK_V2";
const ERROR_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_ERROR_V1";
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const REVIEWER_WORKSPACE_ROOT = "/home/node/.openclaw/workspace/cst-engineering-reviewer/";
const MAX_BUNDLE_LINES = 1_000_000;
const MAX_READ_EVENTS = 2_000;

function deny(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value !== null && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function exact(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).sort().join("|") === [...keys].sort().join("|");
}
function frame(value) {
  const body = Buffer.from(canonical(value), "utf8");
  if (body.length < 2 || body.length > MAX_FRAME) deny("AUDIT_SOCKET_REQUEST_FRAME_INVALID");
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length);
  return Buffer.concat([header, body]);
}
function isAuditError(value) {
  return exact(value, ["kind", "code"]) && value.kind === ERROR_KIND &&
    typeof value.code === "string" && /^[A-Z0-9_]{1,80}$/.test(value.code);
}

function validateBundlePin(request) {
  const path = request.bundlePath;
  if (
    typeof path !== "string" ||
    path.length > 1024 ||
    !path.startsWith(REVIEWER_WORKSPACE_ROOT) ||
    path.includes(String.fromCharCode(0)) ||
    path.includes(String.fromCharCode(92)) ||
    path.split("/").slice(1).some((part) => !part || part === "." || part === "..") ||
    typeof request.bundleSha256 !== "string" ||
    !HEX64.test(request.bundleSha256) ||
    !Number.isSafeInteger(request.bundleLineCount) ||
    request.bundleLineCount < 1 ||
    request.bundleLineCount > MAX_BUNDLE_LINES
  ) {
    deny("AUDIT_DISCOVERY_REQUEST_INVALID");
  }
}

function exchange(socketPath, request, timeoutMs) {
  return new Promise((resolve, reject) => {
    let socket;
    let buffer = Buffer.alloc(0);
    let expected = null;
    let finished = false;
    const finish = (error, value) => {
      if (finished) return;
      finished = true;
      socket?.destroy();
      if (error) reject(error); else resolve(value);
    };
    socket = net.createConnection({ path: socketPath });
    socket.setTimeout(timeoutMs, () => finish(Object.assign(new Error("AUDIT_SOCKET_TIMEOUT"), { code: "AUDIT_SOCKET_TIMEOUT" })));
    socket.once("error", () => finish(Object.assign(new Error("AUDIT_SOCKET_CONNECT_FAILED"), { code: "AUDIT_SOCKET_CONNECT_FAILED" })));
    socket.once("connect", () => {
      try { socket.write(frame(request)); } catch (error) { finish(error); }
    });
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (expected === null && buffer.length >= 4) {
        expected = buffer.readUInt32BE(0);
        if (expected < 2 || expected > MAX_FRAME) {
          finish(Object.assign(new Error("AUDIT_SOCKET_RESPONSE_FRAME_INVALID"), { code: "AUDIT_SOCKET_RESPONSE_FRAME_INVALID" }));
          return;
        }
      }
      if (expected !== null && buffer.length >= expected + 4) {
        if (buffer.length !== expected + 4) {
          finish(Object.assign(new Error("AUDIT_SOCKET_RESPONSE_EXTRA_DATA"), { code: "AUDIT_SOCKET_RESPONSE_EXTRA_DATA" }));
          return;
        }
        const raw = buffer.subarray(4).toString("utf8");
        let value;
        try { value = JSON.parse(raw); } catch {
          finish(Object.assign(new Error("AUDIT_SOCKET_RESPONSE_JSON_INVALID"), { code: "AUDIT_SOCKET_RESPONSE_JSON_INVALID" }));
          return;
        }
        if (canonical(value) !== raw) {
          finish(Object.assign(new Error("AUDIT_SOCKET_RESPONSE_NONCANONICAL"), { code: "AUDIT_SOCKET_RESPONSE_NONCANONICAL" }));
          return;
        }
        finish(null, value);
      }
    });
    socket.once("end", () => {
      if (!finished) finish(Object.assign(new Error("AUDIT_SOCKET_RESPONSE_TRUNCATED"), { code: "AUDIT_SOCKET_RESPONSE_TRUNCATED" }));
    });
  });
}

export function createOpenClawAuditDiscoveryReader({ socketPath, timeoutMs = 3_000 }) {
  if (typeof socketPath !== "string" || !socketPath.startsWith("/") || socketPath.includes(String.fromCharCode(0))) {
    deny("AUDIT_SOCKET_PATH_INVALID");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10_000) {
    deny("AUDIT_SOCKET_TIMEOUT_INVALID");
  }
  return async function readAuditDiscovery(request) {
    if (
      !exact(request, [
        "kind", "runId", "reviewerAgentId",
        "bundlePath", "bundleSha256", "bundleLineCount",
      ]) ||
      request.kind !== REQUEST_KIND ||
      request.reviewerAgentId !== "cst-engineering-reviewer" ||
      typeof request.runId !== "string" ||
      !RUN_ID.test(request.runId)
    ) {
      deny("AUDIT_DISCOVERY_REQUEST_INVALID");
    }
    validateBundlePin(request);
    const response = await exchange(socketPath, request, timeoutMs);
    if (isAuditError(response)) deny("AUDIT_READER_" + response.code);
    const keys = [
      "kind", "runId", "executionId", "contextId", "createdAtMs", "agentId",
      "agentPrincipalVerified", "agentDefinitionVerified", "runtimeInstanceKind", "gatewayTrustDomainKind",
      "ingressKind", "ingressState", "coverageState", "contextSha256",
      "startedAtMs", "finishedAtMs", "terminalAction", "terminalStatus",
      "terminalEventSha256", "bundlePathSha256", "bundleSha256", "bundleLineCount",
      "readCoverageState", "readCoverageSha256", "readEventCount",
      "readCoveredLineCount", "readRanges",
    ];
    const expectedPathSha = createHash("sha256").update(request.bundlePath, "utf8").digest("hex");
    if (
      !exact(response, keys) ||
      response.kind !== RESPONSE_KIND ||
      response.runId !== request.runId ||
      response.bundlePathSha256 !== expectedPathSha ||
      response.bundleSha256 !== request.bundleSha256 ||
      response.bundleLineCount !== request.bundleLineCount ||
      response.readCoverageState !== "complete" ||
      typeof response.readCoverageSha256 !== "string" ||
      !HEX64.test(response.readCoverageSha256) ||
      !Number.isSafeInteger(response.readEventCount) ||
      response.readEventCount < 1 ||
      response.readEventCount > MAX_READ_EVENTS ||
      response.readCoveredLineCount !== request.bundleLineCount ||
      !Array.isArray(response.readRanges) ||
      response.readRanges.length !== 1 ||
      !exact(response.readRanges[0], ["startLine", "endLine"]) ||
      response.readRanges[0].startLine !== 1 ||
      response.readRanges[0].endLine !== request.bundleLineCount
    ) {
      deny("AUDIT_DISCOVERY_RESPONSE_SHAPE_INVALID");
    }
    return response;
  };
}
