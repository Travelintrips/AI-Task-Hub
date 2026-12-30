import { createHash } from "node:crypto";
import { prepare as preparePr716Spawn } from "./b00106-openclaw-exit-forwarding-source.mjs";

export const OPENCLAW_VERSION = "2026.12.21";
export const TARGET_AGENT_ID = "pr699-native-e2e";
export const HANDLER_BASELINE = "0718853162aefe78986e2d6f1825baf73f0701778e7485c9e85452451b8c97ff";
export const HANDLER_CANDIDATE = "3a41a162c1e222aa56ef90708c249582631cc8bbc645063ffa3667a3c42cc67c";
export const SPAWN_BASELINE = "6305dc9f29490b24273a7a852d24b103f3a6c2fa03773cf96ac9e29fab997979";
export const SPAWN_CANDIDATE = "e7966a233644cfadd604be7501d4b4bbf239cfd51ffa332e6d75551891569bf8";
export const EXEC_IDENTITY_BASELINE = "2b478d6481449fec55f06ba5e8902e155031815c9c813e63d06dcb0a48c6317b";
export const EXEC_IDENTITY_CANDIDATE = "4870951bd1381fe44d80acf31b1aa6eef90c5eb26f6d0cde428e116073dd644e";
export const EXECUTE_BASELINE = "062bfb567c158564fa3bc88906f8cfdb86137bae11cf2324a1d00387118a657d";
export const EXECUTE_CANDIDATE = "c4de92bfec42e29f70ac32c84e3bf4dc15babf70efce1c118b861deb3a482396";
export const RUN_EXEC_BASELINE = "27afb1d1c6ff6eb129c0563aac816fd5e6f13c660b5cfbaa6061e0ec6ad1e534";
export const RUN_EXEC_CANDIDATE = "cb5c9df5ca53280986a8dfc3d40d43a3cfae813be0d73cc00bac65cf8861e84f";
export const RESOLVER_BASELINE = "a457f64a2b9d24568f9a7766719225aa5f3204ce237aa88724d17328dab3307f";
export const CALLER_IDENTITY_BASELINE = "6f64c4b06734ecb96c39b6c6a67d8bd7f357aa037f9636d0f21a7cc47719cada";
export const LAZY_EXEC_BASELINE = "2cb97d1d0558d63b5753d5409dec68cb3bfdd5e5e25f368cd365d5bb8c2adc0e";

const sha256 = (value) => createHash("sha256").update(value, "utf8").digest("hex");
export const countAnchorOccurrences = (source, anchor) => source.split(anchor).length - 1;
const count = countAnchorOccurrences;

const handlerAnchor = "const t=e.agentId??resolveSessionAgentId({sessionKey:e.sessionKey,config:e.cfg});";
const handlerReplacement = "if(typeof e.sessionKey!==\"string\"||e.sessionKey.length===0)return{text:\"B00106_EXEC_DENY_GATE_V1:SESSION_KEY_REQUIRED\"};let t;try{t=resolveSessionAgentId({sessionKey:e.sessionKey,config:e.cfg,agentId:e.agentId})}catch{return{text:\"B00106_EXEC_DENY_GATE_V1:SESSION_IDENTITY_MISMATCH\"}}if(typeof t!==\"string\"||t.length===0)return{text:\"B00106_EXEC_DENY_GATE_V1:SESSION_IDENTITY_UNRESOLVED\"};if(t===\"pr699-native-e2e\")return{text:\"B00106_EXEC_DENY_GATE_V1:DEDICATED_AGENT_EXEC_DISABLED\"};";

const spawnSignatureAnchor = "export async function prepareHostExecSpawn(params: {\n  command: string;\n  execCommand?: string;\n  workdir: string;\n  env: Record<string, string>;\n  shellPathBaseline?: string;\n  pathPrepend?: string[];\n  githubProfileDir?: string;\n  agentId?: string;\n  usePty: boolean;\n}) {\n";
const spawnSignatureReplacement = spawnSignatureAnchor + "  if (params.agentId === \"pr699-native-e2e\") {\n    throw new Error(\"B00106_EXEC_DENY_GATE_V1:DEDICATED_AGENT_EXEC_DISABLED\");\n  }\n";

const execIdentityAnchor = "const x=parseAgentSessionKey(e?.sessionKey);const S=e?.agentId??(x?resolveAgentIdFromSessionKey(e?.sessionKey):void 0);const C=createExecRequestPreparation({defaults:e,agentId:S,resolveHostForParams:t=>resolveExecHost(t,e)});";
const execIdentityReplacement = "const x=parseAgentSessionKey(e?.sessionKey);const b00106SessionAgentId=x?resolveAgentIdFromSessionKey(e.sessionKey):void 0;const b00106IdentityMismatch=Boolean(x&&(!b00106SessionAgentId||(e?.agentId&&e.agentId!==b00106SessionAgentId))&&(b00106SessionAgentId===\"pr699-native-e2e\"||e?.agentId===\"pr699-native-e2e\"));const S=b00106SessionAgentId===\"pr699-native-e2e\"?b00106SessionAgentId:(e?.agentId??b00106SessionAgentId);const C=createExecRequestPreparation({defaults:e,agentId:S,resolveHostForParams:t=>resolveExecHost(t,e)});";
const executeAnchor = "execute:async(a,o,x,w)=>{try{var T=_usingCtx();x?.throwIfAborted();";
const executeReplacement = "execute:async(a,o,x,w)=>{const b00106Caller=getGatewayToolCallerIdentity();const b00106CallerAgentId=b00106Caller?.agentId;if(!b00106CallerAgentId&&!S)throw new Error(\"B00106_EXEC_DENY_GATE_V1:EXEC_IDENTITY_REQUIRED\");if(b00106IdentityMismatch)throw new Error(\"B00106_EXEC_DENY_GATE_V1:AGENT_SESSION_MISMATCH\");if(b00106CallerAgentId===\"pr699-native-e2e\"||S===\"pr699-native-e2e\")throw new Error(\"B00106_EXEC_DENY_GATE_V1:DEDICATED_AGENT_EXEC_DISABLED\");if(b00106CallerAgentId&&S&&b00106CallerAgentId!==S&&(b00106CallerAgentId===\"pr699-native-e2e\"||S===\"pr699-native-e2e\"))throw new Error(\"B00106_EXEC_DENY_GATE_V1:AGENT_SESSION_MISMATCH\");try{var T=_usingCtx();x?.throwIfAborted();";
const runExecAnchor = "async function runExecProcess({startupSignal:e,onUpdate:t,beforeSpawn:n,approvalTransport:r,assertCurrent:i,initiateSpawn:a,releaseSpawn:o,onSettledBeforeNotify:s,...c}){const l=c.requestOwners??c.accessLossOwners;";
const runExecReplacement = "async function runExecProcess({startupSignal:e,onUpdate:t,beforeSpawn:n,approvalTransport:r,assertCurrent:i,initiateSpawn:a,releaseSpawn:o,onSettledBeforeNotify:s,...c}){const b00106Caller=getGatewayToolCallerIdentity();const b00106CallerAgentId=b00106Caller?.agentId;const b00106SessionShape=parseAgentSessionKey(c.sessionKey);const b00106SessionAgentId=b00106SessionShape?resolveAgentIdFromSessionKey(c.sessionKey):void 0;if(!b00106CallerAgentId&&!b00106SessionAgentId&&!c.agentId)throw new Error(\"B00106_EXEC_DENY_GATE_V1:EXEC_IDENTITY_REQUIRED\");const b00106IdentityMismatch=Boolean(b00106SessionShape&&c.agentId&&c.agentId!==b00106SessionAgentId&&(b00106SessionAgentId===\"pr699-native-e2e\"||c.agentId===\"pr699-native-e2e\"))||Boolean(b00106CallerAgentId&&c.agentId&&b00106CallerAgentId!==c.agentId&&(b00106CallerAgentId===\"pr699-native-e2e\"||c.agentId===\"pr699-native-e2e\"));if(b00106IdentityMismatch)throw new Error(\"B00106_EXEC_DENY_GATE_V1:AGENT_SESSION_MISMATCH\");const b00106ResolvedAgentId=b00106CallerAgentId??(b00106SessionAgentId===\"pr699-native-e2e\"?b00106SessionAgentId:(c.agentId??b00106SessionAgentId));if(b00106ResolvedAgentId===\"pr699-native-e2e\")throw new Error(\"B00106_EXEC_DENY_GATE_V1:DEDICATED_AGENT_EXEC_DISABLED\");const l=c.requestOwners??c.accessLossOwners;";

function assertSource(source, version, baseline, label) {
  if (version !== OPENCLAW_VERSION || typeof source !== "string" || sha256(source) !== baseline) {
    throw new Error(`B00106_DENY_GATE_${label}_BASELINE_DENIED`);
  }
}

export function prepareHandler(source, version) {
  assertSource(source, version, HANDLER_BASELINE, "HANDLER");
  if (count(source, handlerAnchor) !== 1) throw new Error("B00106_DENY_GATE_HANDLER_ANCHOR_DENIED");
  const patched = source.replace(handlerAnchor, handlerReplacement);
  if (sha256(patched) !== HANDLER_CANDIDATE) throw new Error("B00106_DENY_GATE_HANDLER_CANDIDATE_DENIED");
  return patched;
}

export function prepareSpawn(source, version) {
  assertSource(source, version, SPAWN_BASELINE, "SPAWN");
  const pr716Patched = preparePr716Spawn(source, version);
  if (count(pr716Patched, spawnSignatureAnchor) !== 1) throw new Error("B00106_DENY_GATE_SPAWN_ANCHOR_DENIED");
  const patched = pr716Patched.replace(spawnSignatureAnchor, spawnSignatureReplacement);
  if (sha256(patched) !== SPAWN_CANDIDATE) throw new Error("B00106_DENY_GATE_SPAWN_CANDIDATE_DENIED");
  return patched;
}

export function prepareExecToolIdentity(source, version) {
  assertSource(source, version, EXEC_IDENTITY_BASELINE, "EXEC_IDENTITY");
  if (count(source, execIdentityAnchor) !== 1) throw new Error("B00106_DENY_GATE_EXEC_IDENTITY_ANCHOR_DENIED");
  const patched = source.replace(execIdentityAnchor, execIdentityReplacement);
  if (sha256(patched) !== EXEC_IDENTITY_CANDIDATE) throw new Error("B00106_DENY_GATE_EXEC_IDENTITY_CANDIDATE_DENIED");
  return patched;
}

export function prepareExecToolExecute(source, version) {
  assertSource(source, version, EXECUTE_BASELINE, "EXECUTE");
  if (count(source, executeAnchor) !== 1) throw new Error("B00106_DENY_GATE_EXECUTE_ANCHOR_DENIED");
  const patched = source.replace(executeAnchor, executeReplacement);
  if (sha256(patched) !== EXECUTE_CANDIDATE) throw new Error("B00106_DENY_GATE_EXECUTE_CANDIDATE_DENIED");
  return patched;
}

export function prepareRunExecProcess(source, version) {
  assertSource(source, version, RUN_EXEC_BASELINE, "RUN_EXEC");
  if (count(source, runExecAnchor) !== 1) throw new Error("B00106_DENY_GATE_RUN_EXEC_ANCHOR_DENIED");
  const patched = source.replace(runExecAnchor, runExecReplacement);
  if (sha256(patched) !== RUN_EXEC_CANDIDATE) throw new Error("B00106_DENY_GATE_RUN_EXEC_CANDIDATE_DENIED");
  return patched;
}

export function prepareCandidate({ handlerSource, spawnSource, execIdentitySource, executeSource, runExecSource, version }) {
  return {
    handler: prepareHandler(handlerSource, version),
    execIdentity: prepareExecToolIdentity(execIdentitySource, version),
    execute: prepareExecToolExecute(executeSource, version),
    runExec: prepareRunExecProcess(runExecSource, version),
    spawn: prepareSpawn(spawnSource, version),
    policy: "DENY_ONLY",
    targetAgentId: TARGET_AGENT_ID,
  };
}

// Executable policy model for tests and audit; it never grants execution.
export function decideB00106DenyGate({ agentId, sessionKey }) {
  if (typeof sessionKey !== "string" || sessionKey.length === 0) return { decision: "DENY", reason: "SESSION_KEY_REQUIRED" };
  if (agentId === TARGET_AGENT_ID) return { decision: "DENY", reason: "DEDICATED_AGENT_EXEC_DISABLED" };
  return { decision: "NOT_APPLICABLE", reason: "NON_TARGET_AGENT" };
}

export function resolveAndDecideB00106DenyGate({ agentId, sessionKey, config, resolveSessionAgentId }) {
  if (typeof sessionKey !== "string" || sessionKey.length === 0) return { decision: "DENY", reason: "SESSION_KEY_REQUIRED" };
  if (typeof resolveSessionAgentId !== "function") return { decision: "DENY", reason: "SESSION_RESOLVER_REQUIRED" };
  let resolvedAgentId;
  try {
    resolvedAgentId = resolveSessionAgentId({ sessionKey, config, agentId });
  } catch {
    return { decision: "DENY", reason: "SESSION_IDENTITY_MISMATCH" };
  }
  if (typeof resolvedAgentId !== "string" || resolvedAgentId.length === 0) return { decision: "DENY", reason: "SESSION_IDENTITY_UNRESOLVED" };
  return { ...decideB00106DenyGate({ agentId: resolvedAgentId, sessionKey }), resolvedAgentId };
}
