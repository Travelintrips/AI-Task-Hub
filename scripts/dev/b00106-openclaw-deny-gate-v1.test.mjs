import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  OPENCLAW_VERSION,
  HANDLER_BASELINE,
  HANDLER_CANDIDATE,
  SPAWN_BASELINE,
  SPAWN_CANDIDATE,
  EXEC_IDENTITY_BASELINE,
  EXEC_IDENTITY_CANDIDATE,
  EXECUTE_BASELINE,
  EXECUTE_CANDIDATE,
  RUN_EXEC_BASELINE,
  RUN_EXEC_CANDIDATE,
  RESOLVER_BASELINE,
  CALLER_IDENTITY_BASELINE,
  LAZY_EXEC_BASELINE,
  TARGET_AGENT_ID,
  countAnchorOccurrences,
  prepareHandler,
  prepareSpawn,
  prepareExecToolIdentity,
  prepareExecToolExecute,
  prepareRunExecProcess,
  prepareCandidate,
  decideB00106DenyGate,
  resolveAndDecideB00106DenyGate,
} from "./b00106-openclaw-deny-gate-v1.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const handlerFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-bash-chat-handler.ts"), "utf8");
const spawnFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-bash-tools.exec-host-spawn.ts"), "utf8");
const execIdentityFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-exec-tool-identity.ts"), "utf8");
const executeFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-exec-tool-execute.ts"), "utf8");
const runExecFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-run-exec-process.ts"), "utf8");
const resolverFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-resolve-selected-session-agent.ts"), "utf8");
const callerIdentityFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-gateway-caller-identity.ts"), "utf8");
const lazyExecFixture = fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-lazy-exec-tool.ts"), "utf8");
const callsiteAudit = JSON.parse(fs.readFileSync(path.join(here, "fixtures", "openclaw-2026.12.21-exec-callsite-audit.json"), "utf8"));

test("pins exact OpenClaw 2026.12.21 handler and spawn fixtures", () => {
  assert.equal(prepareHandler(handlerFixture, OPENCLAW_VERSION).length > 0, true);
  assert.equal(prepareSpawn(spawnFixture, OPENCLAW_VERSION).length > 0, true);
  assert.equal(prepareExecToolIdentity(execIdentityFixture, OPENCLAW_VERSION).length > 0, true);
  assert.equal(prepareExecToolExecute(executeFixture, OPENCLAW_VERSION).length > 0, true);
  assert.equal(prepareRunExecProcess(runExecFixture, OPENCLAW_VERSION).length > 0, true);
  assert.notEqual(HANDLER_BASELINE, HANDLER_CANDIDATE);
  assert.notEqual(SPAWN_BASELINE, SPAWN_CANDIDATE);
  assert.notEqual(EXEC_IDENTITY_BASELINE, EXEC_IDENTITY_CANDIDATE);
  assert.notEqual(EXECUTE_BASELINE, EXECUTE_CANDIDATE);
  assert.notEqual(RUN_EXEC_BASELINE, RUN_EXEC_CANDIDATE);
  assert.equal(RESOLVER_BASELINE.length, 64);
});

test("handler always validates explicit agentId against the session resolver", () => {
  const patched = prepareHandler(handlerFixture, OPENCLAW_VERSION);
  assert.ok(patched.includes("resolveSessionAgentId({sessionKey:e.sessionKey,config:e.cfg,agentId:e.agentId})"));
  assert.ok(!patched.includes("e.agentId??resolveSessionAgentId"));
  assert.ok(patched.indexOf("SESSION_KEY_REQUIRED") < patched.indexOf("resolveSessionAgentId"));
  assert.ok(patched.includes("SESSION_IDENTITY_MISMATCH"));
  assert.ok(patched.includes("SESSION_IDENTITY_UNRESOLVED"));
  assert.ok(patched.includes(`if(t===\"${TARGET_AGENT_ID}\")return{text:\"B00106_EXEC_DENY_GATE_V1:DEDICATED_AGENT_EXEC_DISABLED\"};`));
});

test("spawn boundary denies the dedicated QA agent before shell preparation", () => {
  const patched = prepareSpawn(spawnFixture, OPENCLAW_VERSION);
  const deny = patched.indexOf("B00106_EXEC_DENY_GATE_V1:DEDICATED_AGENT_EXEC_DISABLED");
  const shell = patched.indexOf("await getShellConfig()");
  assert.ok(patched.includes("agentId?: string;"));
  assert.ok(deny >= 0 && deny < shell);
  assert.ok(patched.includes("exit $LASTEXITCODE"), "PR #716 source transform must remain intact beneath DENY-only v1");
  assert.ok(!patched.includes("ALLOW"));
});

test("exec tool derives agent identity from the session key and rejects spoofed explicit IDs", () => {
  const patched = prepareExecToolIdentity(execIdentityFixture, OPENCLAW_VERSION);
  assert.ok(patched.includes("const b00106SessionAgentId=x?resolveAgentIdFromSessionKey(e.sessionKey):void 0"));
  assert.ok(patched.includes("e.agentId!==b00106SessionAgentId"));
  assert.ok(patched.includes('b00106SessionAgentId===\"pr699-native-e2e\"||e?.agentId===\"pr699-native-e2e\"'));
  assert.ok(!patched.includes('e.agentId!==b00106SessionAgentId)throw'));
  assert.ok(!patched.includes("e?.agentId??(x?resolveAgentIdFromSessionKey"));
});

test("exec tool denies the dedicated agent before any host, node, approval or sandbox route", () => {
  const patched = prepareExecToolExecute(executeFixture, OPENCLAW_VERSION);
  assert.ok(patched.indexOf("DEDICATED_AGENT_EXEC_DISABLED") < patched.indexOf("_usingCtx()"));
  assert.ok(patched.includes("b00106IdentityMismatch"));
  assert.ok(patched.includes("getGatewayToolCallerIdentity()"));
  assert.ok(patched.includes(`b00106CallerAgentId===\"${TARGET_AGENT_ID}\"`));
  assert.ok(patched.includes(`S===\"${TARGET_AGENT_ID}\"`));
});

test("runExecProcess independently derives session identity and blocks approval replays", () => {
  const patched = prepareRunExecProcess(runExecFixture, OPENCLAW_VERSION);
  assert.ok(patched.indexOf("DEDICATED_AGENT_EXEC_DISABLED") < patched.indexOf("const l=c.requestOwners"));
  assert.ok(patched.includes("getGatewayToolCallerIdentity()"));
  assert.ok(patched.includes("EXEC_IDENTITY_REQUIRED"));
  assert.ok(patched.includes("b00106CallerAgentId"));
  assert.ok(patched.includes("parseAgentSessionKey(c.sessionKey)"));
  assert.ok(patched.includes("c.agentId!==b00106SessionAgentId"));
  assert.ok(patched.includes('b00106SessionAgentId===\"pr699-native-e2e\"||c.agentId===\"pr699-native-e2e\"'));
});

test("real resolver fixture is pinned and contains explicit mismatch and persisted-owner fail-closed checks", () => {
  assert.equal(createHash("sha256").update(resolverFixture, "utf8").digest("hex"), RESOLVER_BASELINE);
  assert.ok(resolverFixture.includes("if(s&&n&&n!==s)throw new AgentSelectionRequiredError"));
  assert.ok(resolverFixture.includes("resolvePersistedSessionStoreOwnerForKey(c,a)"));
  assert.ok(resolverFixture.includes("if(!s&&l.kind===`retired`)"));
  assert.ok(resolverFixture.includes("if(!s&&l.kind===`configured`&&u&&u!==l.agentId)"));
});

test("host caller identity is minted from admitted run context and propagated through AsyncLocalStorage", () => {
  assert.equal(createHash("sha256").update(callerIdentityFixture, "utf8").digest("hex"), CALLER_IDENTITY_BASELINE);
  assert.ok(callerIdentityFixture.includes("executionIdentityToken:e.admittedRunContext.executionIdentityToken"));
  assert.ok(callerIdentityFixture.includes("operationalRunInstance:e.admittedRunContext.operationalRunInstance"));
  assert.ok(callerIdentityFixture.includes("agentId:t,sessionKey:n"));
  assert.ok(callerIdentityFixture.includes("gatewayToolCallerStorage.getStore()"));
  assert.ok(callerIdentityFixture.includes("withGatewayToolCallerIdentity(r,()=>"));
  assert.ok(callerIdentityFixture.includes("admittedRunContext:e.admittedRunContext,agentId:e.agentId,sessionKey:e.sessionKey"));
});

test("model-visible lazy exec tool passes host identity context into the guarded createExecTool", () => {
  assert.equal(createHash("sha256").update(lazyExecFixture, "utf8").digest("hex"), LAZY_EXEC_BASELINE);
  assert.ok(lazyExecFixture.includes("withExecRequestOwners({...e,processToolAvailabilityRef:i,sessionsYieldAvailabilityRef:a},r)"));
  assert.ok(lazyExecFixture.includes("loadTool()).execute(e,t,n,r)"));
  assert.ok(lazyExecFixture.includes("name:`exec`"));
});

test("pinned callsite audit covers exec, approval replay, spawn and alternate node routing", () => {
  assert.equal(callsiteAudit.openclawVersion, OPENCLAW_VERSION);
  assert.equal(callsiteAudit.counts.prepareHostExecSpawn_definition, 1);
  assert.equal(callsiteAudit.counts.prepareHostExecSpawn_callsite, 1);
  assert.equal(callsiteAudit.counts.runExecProcess_definition, 1);
  assert.equal(callsiteAudit.counts.runExecProcess_callsite_excluding_definition, 3);
  assert.equal(callsiteAudit.counts.createExecTool_definition, 1);
  assert.equal(callsiteAudit.counts.createExecTool_callsite, 3);
  assert.equal(callsiteAudit.counts.bash_constructor_agentId_t, 1);
  assert.equal(callsiteAudit.counts.diagnostics_constructor_agentId_a, 1);
  assert.equal(callsiteAudit.counts.trajectory_constructor_agentId_e, 1);
  assert.equal(callsiteAudit.counts.hostApprovalParams_agentId_S, 1);
  assert.equal(callsiteAudit.counts.runExecProcess_approval_agentId_e, 1);
  assert.equal(callsiteAudit.counts.runExecProcess_sessionKey_approval, 1);
  assert.ok(callsiteAudit.callsiteSnippets.every(item => item.found && item.snippet.length > 0));
  assert.equal(callsiteAudit.counts.approval_replay_agentId_e, 1);
  assert.ok(callsiteAudit.scopeNotes.some(note => note.includes("approval-resume")));
  assert.ok(callsiteAudit.scopeNotes.some(note => note.includes("node-host")));
  assert.equal(callsiteAudit.counts.lazy_exec_tool_definition, 1);
  assert.equal(callsiteAudit.counts.lazy_exec_tool_loads_bash_tools, 1);
  assert.equal(callsiteAudit.counts.lazy_exec_tool_delegates_execute, 1);
  assert.equal(callsiteAudit.counts.caller_identity_factory_definition, 1);
  assert.equal(callsiteAudit.counts.caller_identity_getter_definition, 1);
  assert.equal(callsiteAudit.counts.caller_identity_als_wrapper_definition, 1);
  assert.equal(callsiteAudit.counts.embedded_admitted_identity_callsite, 1);
  assert.equal(callsiteAudit.counts.cli_admitted_identity_callsite, 1);
  assert.ok(callsiteAudit.scopeNotes.some(note => note.includes("shared-store owner")));
});

test("anchor duplication is tested independently of the pinned baseline hash", () => {
  const anchor = "const t=e.agentId??resolveSessionAgentId({sessionKey:e.sessionKey,config:e.cfg});";
  assert.equal(countAnchorOccurrences(handlerFixture, anchor), 1);
  assert.equal(countAnchorOccurrences(handlerFixture.replace(anchor, anchor + anchor), anchor), 2);
});

test("candidate contains only the two pinned, fail-closed source transforms", () => {
  const candidate = prepareCandidate({ handlerSource: handlerFixture, spawnSource: spawnFixture, execIdentitySource: execIdentityFixture, executeSource: executeFixture, runExecSource: runExecFixture, version: OPENCLAW_VERSION });
  assert.equal(candidate.policy, "DENY_ONLY");
  assert.equal(candidate.targetAgentId, TARGET_AGENT_ID);
  assert.ok(candidate.handler.includes("DEDICATED_AGENT_EXEC_DISABLED"));
  assert.ok(candidate.spawn.includes("DEDICATED_AGENT_EXEC_DISABLED"));
  assert.ok(candidate.execIdentity.includes("b00106SessionAgentId"));
  assert.ok(candidate.execute.includes("DEDICATED_AGENT_EXEC_DISABLED"));
  assert.ok(candidate.runExec.includes("DEDICATED_AGENT_EXEC_DISABLED"));
});

test("wrong version, changed source and duplicate anchors fail closed", () => {
  assert.throws(() => prepareHandler(handlerFixture, "2026.12.20"), /BASELINE_DENIED/);
  assert.throws(() => prepareHandler(handlerFixture + "\\n// drift", OPENCLAW_VERSION), /BASELINE_DENIED/);
  assert.throws(() => prepareSpawn(spawnFixture + "\\n// drift", OPENCLAW_VERSION), /BASELINE_DENIED/);
  assert.throws(() => prepareHandler(handlerFixture + "\n// drift", OPENCLAW_VERSION), /BASELINE_DENIED/);
});

test("session resolver is called even when explicit agentId is present", () => {
  let calls = 0;
  const result = resolveAndDecideB00106DenyGate({
    agentId: TARGET_AGENT_ID,
    sessionKey: `agent:${TARGET_AGENT_ID}:session-1`,
    config: { marker: "test" },
    resolveSessionAgentId(input) { calls += 1; assert.equal(input.agentId, TARGET_AGENT_ID); return TARGET_AGENT_ID; },
  });
  assert.equal(calls, 1);
  assert.equal(result.decision, "DENY");
  assert.equal(result.reason, "DEDICATED_AGENT_EXEC_DISABLED");
});

test("mismatched or unresolved session identity is denied", () => {
  const mismatch = resolveAndDecideB00106DenyGate({ agentId: TARGET_AGENT_ID, sessionKey: "agent:other:session-1", resolveSessionAgentId() { throw new Error("mismatch"); } });
  const unresolved = resolveAndDecideB00106DenyGate({ agentId: TARGET_AGENT_ID, sessionKey: "agent:unknown:session-1", resolveSessionAgentId() { return undefined; } });
  const missing = resolveAndDecideB00106DenyGate({ agentId: TARGET_AGENT_ID, sessionKey: "", resolveSessionAgentId() { throw new Error("must not call"); } });
  assert.deepEqual([mismatch.decision, mismatch.reason], ["DENY", "SESSION_IDENTITY_MISMATCH"]);
  assert.deepEqual([unresolved.decision, unresolved.reason], ["DENY", "SESSION_IDENTITY_UNRESOLVED"]);
  assert.deepEqual([missing.decision, missing.reason], ["DENY", "SESSION_KEY_REQUIRED"]);
});

test("non-target agents are NOT_APPLICABLE and never receive an ALLOW decision", () => {
  const result = resolveAndDecideB00106DenyGate({ agentId: "main", sessionKey: "agent:main:session-1", resolveSessionAgentId: () => "main" });
  assert.deepEqual(result, { decision: "NOT_APPLICABLE", reason: "NON_TARGET_AGENT", resolvedAgentId: "main" });
  assert.notEqual(result.decision, "ALLOW");
  assert.deepEqual(decideB00106DenyGate({ agentId: "main", sessionKey: "session-1" }), { decision: "NOT_APPLICABLE", reason: "NON_TARGET_AGENT" });
  assert.deepEqual(decideB00106DenyGate({ agentId: TARGET_AGENT_ID, sessionKey: "session-1" }), { decision: "DENY", reason: "DEDICATED_AGENT_EXEC_DISABLED" });
});
