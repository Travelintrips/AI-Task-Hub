import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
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

// Linux native peer credentials are checked on the same connected descriptor
// used for the framed exchange. Node's net API does not expose SO_PEERCRED.
// No shell, environment credentials, new listener or service is required.
const LIVE_SOCKET = "/run/cst1968-audit/read.sock";
const NATIVE_EXCHANGE = String.raw`
import os, socket, stat, struct, sys
p, mode, timeout, uid, gid = sys.argv[1:]
uid, gid = int(uid), int(gid)
def deny(code):
    sys.stderr.write(code)
    raise SystemExit(1)
def exact_read(sock,n):
    b=b""
    while len(b)<n:
        q=sock.recv(n-len(b))
        if not q: deny("AUDIT_SOCKET_RESPONSE_TRUNCATED")
        b+=q
    return b
try:
    parent=os.path.dirname(p)
    a=os.lstat(parent)
    b=os.lstat(p)
    if not stat.S_ISDIR(a.st_mode) or not stat.S_ISSOCK(b.st_mode):
        deny("AUDIT_SOCKET_CUSTODY_INVALID")
    if os.path.realpath(p)!=p:
        deny("AUDIT_SOCKET_CUSTODY_INVALID")
    if mode=="live":
        run=os.lstat("/run")
        if not stat.S_ISDIR(run.st_mode) or run.st_uid!=0 or stat.S_IMODE(run.st_mode)&0o022:
            deny("AUDIT_SOCKET_CUSTODY_INVALID")
        if (b.st_uid,b.st_gid,stat.S_IMODE(b.st_mode))!=(972,971,0o660):
            deny("AUDIT_SOCKET_CUSTODY_INVALID")
        custody=(a.st_uid,a.st_gid,stat.S_IMODE(a.st_mode))
        if custody==(972,971,0o710):
            peer=(972,971)
        elif custody==(0,971,0o750):
            # A root-owned systemd socket can be passed to the service UID.
            # Both the immutable endpoint metadata and kernel listener UID/GID
            # must match the installed custody pattern.
            peer=(0,0)
        else:
            deny("AUDIT_SOCKET_CUSTODY_INVALID")
    elif mode=="test":
        if (a.st_uid,a.st_gid,stat.S_IMODE(a.st_mode))!=(os.geteuid(),os.getegid(),0o700):
            deny("AUDIT_SOCKET_CUSTODY_INVALID")
        if b.st_uid!=os.geteuid() or b.st_gid!=os.getegid():
            deny("AUDIT_SOCKET_CUSTODY_INVALID")
        peer=(uid,gid)
    else:
        deny("AUDIT_SOCKET_CUSTODY_INVALID")
    request=sys.stdin.buffer.read(8197)
    if len(request)<6 or len(request)>8196 or struct.unpack("!I",request[:4])[0]!=len(request)-4:
        deny("AUDIT_SOCKET_REQUEST_FRAME_INVALID")
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as sock:
        sock.settimeout(float(timeout)/1000)
        sock.connect(p)
        pid,peer_uid,peer_gid=struct.unpack("3i",sock.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
        after=os.lstat(p)
        if pid<=0 or (peer_uid,peer_gid)!=peer:
            deny("AUDIT_SOCKET_SERVER_PEER_MISMATCH")
        if (after.st_dev,after.st_ino,after.st_uid,after.st_gid,after.st_mode)!=(b.st_dev,b.st_ino,b.st_uid,b.st_gid,b.st_mode):
            deny("AUDIT_SOCKET_CUSTODY_INVALID")
        sock.sendall(request)
        size=struct.unpack("!I",exact_read(sock,4))[0]
        if not 2<=size<=8192:
            deny("AUDIT_SOCKET_RESPONSE_FRAME_INVALID")
        payload=exact_read(sock,size)
        if sock.recv(1):
            deny("AUDIT_SOCKET_RESPONSE_EXTRA_DATA")
        sys.stdout.buffer.write(payload)
except socket.timeout:
    deny("AUDIT_SOCKET_TIMEOUT")
except OSError:
    deny("AUDIT_SOCKET_CONNECT_FAILED")
`;

function socketPolicy(socketPath, testOnlySocket, testOnlyPeerUid) {
  if (process.platform !== "linux") deny("AUDIT_SOCKET_LINUX_REQUIRED");
  if (socketPath === LIVE_SOCKET && !testOnlySocket && testOnlyPeerUid === undefined)
    return { mode: "live", uid: 972, gid: 971 };
  const dir = path.dirname(socketPath);
  const name = path.basename(dir);
  if (testOnlySocket === true && process.env.NODE_TEST_CONTEXT &&
      process.env.NODE_ENV !== "production" &&
      path.dirname(dir) === os.tmpdir() &&
      (name.startsWith("issue1968-audit-") || name.startsWith("issue1968-pipeline-")) &&
      path.basename(socketPath) === "audit.sock" &&
      (testOnlyPeerUid === undefined || (Number.isSafeInteger(testOnlyPeerUid) && testOnlyPeerUid >= 0))) {
    return { mode: "test", uid: testOnlyPeerUid ?? process.getuid(), gid: process.getgid() };
  }
  deny("AUDIT_SOCKET_PATH_NOT_PINNED");
}

function exchange(socketPath, request, timeoutMs, policy) {
  return new Promise((resolve, reject) => {
    const child = spawn("/usr/bin/python3", ["-I", "-B", "-c", NATIVE_EXCHANGE,
      socketPath, policy.mode, String(timeoutMs), String(policy.uid), String(policy.gid)],
      { stdio: ["pipe", "pipe", "pipe"], env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" } });
    let output=Buffer.alloc(0), errors=Buffer.alloc(0), finished=false;
    const error = (code) => Object.assign(new Error(code), {code});
    const finish = (err,value) => {
      if(finished)return;finished=true;clearTimeout(timer);
      if(err){child.kill();reject(err);}else resolve(value);
    };
    const timer=setTimeout(()=>finish(error("AUDIT_SOCKET_TIMEOUT")),timeoutMs+1000);
    child.once("error",()=>finish(error("AUDIT_SOCKET_CONNECT_FAILED")));
    child.stdin.on("error",()=>{});
    child.stdout.on("data",chunk=>{
      output=Buffer.concat([output,chunk]);
      if(output.length>MAX_FRAME)finish(error("AUDIT_SOCKET_RESPONSE_FRAME_INVALID"));
    });
    child.stderr.on("data",chunk=>{
      errors=Buffer.concat([errors,chunk]);
      if(errors.length>1024)finish(error("AUDIT_SOCKET_CONNECT_FAILED"));
    });
    child.once("close",code=>{
      if(finished)return;
      if(code!==0){
        const msg=errors.toString("utf8");
        finish(error(/^AUDIT_SOCKET_[A-Z_]{1,60}$/.test(msg)?msg:"AUDIT_SOCKET_CONNECT_FAILED"));return;
      }
      const raw=output.toString("utf8");
      let value;
      try{value=JSON.parse(raw);}catch{finish(error("AUDIT_SOCKET_RESPONSE_JSON_INVALID"));return;}
      if(canonical(value)!==raw){finish(error("AUDIT_SOCKET_RESPONSE_NONCANONICAL"));return;}
      finish(null,value);
    });
    try{child.stdin.end(frame(request));}catch(e){finish(e);}
  });
}

export function createOpenClawAuditDiscoveryReader({ socketPath, timeoutMs = 3_000, testOnlySocket = false, testOnlyPeerUid }) {
  if (typeof socketPath !== "string" || !socketPath.startsWith("/") || socketPath.includes(String.fromCharCode(0))) {
    deny("AUDIT_SOCKET_PATH_INVALID");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10_000) {
    deny("AUDIT_SOCKET_TIMEOUT_INVALID");
  }
  const policy = socketPolicy(socketPath, testOnlySocket, testOnlyPeerUid);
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
    const response = await exchange(socketPath, request, timeoutMs, policy);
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
