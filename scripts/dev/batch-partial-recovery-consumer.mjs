#!/usr/bin/env node
// One-shot DELL DEV recovery only. Records a worker report; never verifies or ACKs it.
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { isB00104, B00104_EVIDENCE_DIRECTORY, canonicalJson, evidenceHash, projectNativeWorkerRun, readCheckpointProof, parseFunctionalWorkerRun, buildFunctionalSummary } from '../../artifacts/api-server/src/lib/b00104-worker-evidence.mjs';

export const DELL_RECOVERY_WORKER = 'gpt02-dev-recovery';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Parent-approved source location and fixed local regression command; never arbitrary worker instructions.
export function b00104ContinuationPlan({batchId,jobKey,sourceRoot,sourceCommit,node} = {}) {
  if (!isB00104(batchId,jobKey)) throw Error('B00104_CONTINUATION_SCOPE_MISMATCH');
  const directory = 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-source\\';
  if (!/^[a-f0-9]{40}$/.test(sourceCommit ?? '') || sourceRoot !== directory + sourceCommit ||
      typeof node !== 'string' || !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(node)) throw Error('B00104_APPROVED_CONTINUATION_REQUIRED');
  const tests = ['scripts/dev/batch-partial-recovery-consumer.test.mjs','artifacts/api-server/tests/b00104-worker-evidence.test.mjs'];
  return {kind:'B00104_APPROVED_CONTINUATION',batchId,jobKey,sourceRoot,sourceCommit,
    manifest:sourceRoot+'\\source-manifest.json',
    requiredFiles:['scripts/dev/batch-partial-recovery-consumer.mjs',...tests,
      'artifacts/api-server/src/lib/b00104-worker-evidence.mjs','scripts/dev/b00104-evidence-fixture.mjs'],
    command:{executable:node,args:['--test',...tests],cwd:sourceRoot}};
}

export function recoveryConfiguration(env, batchId, jobKey) {
  if (!UUID.test(batchId ?? '') || !/^B[0-9]{3}-[0-9]{2}$/.test(jobKey ?? '')) throw Error('INVALID_BATCH_IDENTITY');
  if (env.NODE_ENV === 'production' || env.APP_ENV === 'production' || env.AI_TASK_DEV_RECOVERY_EXECUTE !== 'true') throw Error('RECOVERY_EXECUTION_NOT_ENABLED');
  // Preserve the existing explicit submission opt-in; it does not replace a verified receiver ACK.
  if (env.AI_TASK_DEV_RECOVERY_RESULT_APPROVED !== 'true') throw Error('INDEPENDENT_RESULT_APPROVAL_REQUIRED');
  if (env.AI_TASK_DEV_BATCH_RECOVERY_BATCH_ID !== batchId || env.AI_TASK_DEV_BATCH_RECOVERY_WORKER_ID !== DELL_RECOVERY_WORKER) throw Error('DELL_RECOVERY_SCOPE_NOT_CONFIGURED');
  const token = env.AI_TASK_DEV_BATCH_RECOVERY_TOKEN;
  if (!token || token.length < 32 || [env.AI_TASK_BRIDGE_TOKEN, env.AI_TASK_BRIDGE_ACK_TOKEN, env.AI_TASK_DEV_BATCH_READ_TOKEN].includes(token)) throw Error('DEDICATED_RECOVERY_CREDENTIAL_REQUIRED');
  if (!env.OPENCLAW_NODE_BIN || !env.OPENCLAW_CLI_PATH) throw Error('RECOVERY_RUNTIME_NOT_CONFIGURED');
  let endpoint;
  try { endpoint = new URL(env.AI_TASK_DEV_BRIDGE_BASE_URL); } catch { throw Error('RECOVERY_ENDPOINT_INVALID'); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      !(endpoint.protocol === 'https:' && endpoint.hostname === 'dev-ai-task.cstlogistic.co.id') &&
      !(loopback && env.AI_TASK_DEV_RECOVERY_ALLOW_LOOPBACK === 'true' && ['http:', 'https:'].includes(endpoint.protocol))) throw Error('RECOVERY_ENDPOINT_NOT_AUTHORIZED');
  const continuationPlan = isB00104(batchId,jobKey) ? b00104ContinuationPlan({batchId,jobKey,
    sourceRoot:env.AI_TASK_DEV_RECOVERY_SOURCE_ROOT,sourceCommit:env.AI_TASK_DEV_RECOVERY_SOURCE_COMMIT,node:env.OPENCLAW_NODE_BIN}) : undefined;
  return { base: endpoint.origin, token, node: env.OPENCLAW_NODE_BIN, cli: env.OPENCLAW_CLI_PATH, owner: DELL_RECOVERY_WORKER,continuationPlan };
}

// Receipt proves which OpenClaw run produced the report, not that its findings are verified.
export function parseRecoveryReport(report) {
  const receipt = report?.result?.meta?.agentMeta?.terminalReceipt;
  if (report?.status !== 'ok' || !UUID.test(report?.runId ?? '') ||
      receipt?.runId !== report.runId || receipt?.turnId !== report.runId ||
      !UUID.test(receipt?.sessionId ?? '') || receipt?.terminalDisposition !== 'visible' ||
      receipt?.rerouted !== false || !Array.isArray(receipt?.successfulToolNames) ||
      !receipt.successfulToolNames.some(name => typeof name === 'string' && name.length > 0)) throw Error('OPENCLAW_WORKER_RECEIPT_REQUIRED');
  const text = report.result?.payloads?.map(item => item.text).filter(value => typeof value === 'string').join('\n');
  let output;
  try { output = JSON.parse(text); } catch { throw Error('STRUCTURED_WORKER_OUTCOME_REQUIRED'); }
  if (!['PASS', 'PARTIAL', 'BLOCKED', 'FAILED'].includes(output?.outcome) ||
      typeof output.summary !== 'string' || !output.summary.trim() ||
      !Array.isArray(output.evidence) || !output.evidence.length ||
      output.evidence.some(item => typeof item !== 'string' || !item.trim())) throw Error('WORKER_EVIDENCE_REQUIRED');
  return { ...output, runId: report.runId, sessionId: receipt.sessionId };
}

export async function executeRecovery({ batchId, jobKey, config, request, runOpenClaw, recordNativeReceipt = saveNativeReceipt, now = Date.now }) {
  const controlled = isB00104(batchId,jobKey);
  // Validate before preflight/claim, including injected adapters. Rebuild fixed command fields.
  const continuationPlan = controlled ? b00104ContinuationPlan({...config.continuationPlan,node:config.node}) : null;
  const prefix = '/api/bridge/dev/batches/' + batchId + '/jobs/' + jobKey;
  const preflight = await request('GET', '/api/bridge/dev/recovery/batches/' + batchId + '/preflight');
  if (preflight?.batchId !== batchId || preflight?.scope !== 'CST-DEV-BATCH-RECOVERY-READ-ONLY' || preflight?.workerId !== config.owner) throw Error('RECOVERY_WORKER_IDENTITY_NOT_AUTHORIZED');
  const candidates = preflight.jobs?.filter(row => row.jobKey === jobKey) ?? [];
  if (candidates.length !== 1 || candidates[0].batchStatus !== 'PARTIAL' || candidates[0].recoveryEligible !== true) throw Error('RECOVERY_NOT_ELIGIBLE');
  const agents = await runOpenClaw(['agents', 'list', '--json']);
  if (!Array.isArray(agents) || !agents.some(agent => agent.id === 'gpt02-dev' && typeof agent.model === 'string' && agent.model.startsWith('openai/'))) throw Error('GPT02_DEV_AGENT_NOT_AVAILABLE');
  // Exactly one claim attempt. An unknown mutation result needs reconciliation, not another execution.
  const claim = await request('POST', prefix + '/recovery-claim', { leaseSeconds: 600 });
  const task = claim?.task;
  if (claim?.accepted !== true || claim?.scope !== 'CST-DEV-BATCH-RECOVERY' ||
      !UUID.test(task?.id ?? '') || !UUID.test(task?.lease_token ?? '') ||
      task?.owner !== config.owner || task?.batch_id !== batchId || task?.job_key !== jobKey ||
      task?.status !== 'RUNNING' || !Array.isArray(task?.evidence) ||
      typeof task?.expected_callback_id !== 'string' || !task.expected_callback_id.trim() ||
      task.expected_callback_id.length > 180 ||
      !Number.isFinite(Date.parse(task?.lease_until)) || Date.parse(task.lease_until) - now() < 450000) throw Error('INVALID_RECOVERY_CLAIM_RECEIPT');
  const scope = { batchId, jobKey, bridgeJobId: task.id, callbackId: task.expected_callback_id };
  const proof = controlled ? readCheckpointProof(task.evidence, scope) : null;
  const prompt = JSON.stringify({
    scope: 'CST-DEV ONLY', batchId, jobKey, bridgeJobId: task.id,
    callbackId: task.expected_callback_id, title: task.title,
    checkpoint: task.checkpoint, existingEvidence: task.evidence,
    ...(controlled ? { continuationPlan, functionalResultContract: {
      kind:'B00104_FUNCTIONAL_RESULT',outcome:'PASS',...scope,
      checkpointProofHash:proof.checkpointProofHash,initialSourceCommit:proof.report.sourceCommit,
      sourceCommit:continuationPlan.sourceCommit,completedStep:'actual continuation, <=300 characters',
      evidenceFile:{path:B00104_EVIDENCE_DIRECTORY+'a-new-phase2-file.json',sha256:'actual SHA256 of actual file bytes'},
      checks:{checkpointRead:true,priorEvidenceSha256:proof.report.evidenceFile.sha256,continuationExitCode:0,passedTests:'actual positive count',failedTests:0}
    }, controlledResumeInstructions:[
      'Read the persisted checkpoint and phase1 evidence file, recompute its SHA256 and compare with the stored proof before continuing.',
      'Use continuationPlan.sourceRoot only. Read its source-manifest.json and verify the declared commit and required file hashes. If anything differs or is missing, return BLOCKED; do not fetch or substitute another source.',
      'Run exactly continuationPlan.command using the supplied executable, args and cwd. This is the remaining bounded local regression work. Record actual command, exit code, counts, source commit and measured initial file hash in a new phase2 JSON evidence file.',
      'Return the functionalResultContract with actual measured values only if all checks succeed. Do not invent a run/session ID; the runtime receipt supplies those.',
      'The template is a required shape, not an observation. Missing authority, a failed command or hash mismatch must produce BLOCKED or FAILED, never PASS.'
    ] } : {}),
    instructions: [
      'Resume only this already claimed PARTIAL job from the stored checkpoint.',
      'Desktop Commander is the outer orchestrator. Inside this OpenClaw session, use native read/exec tools for the approved local DEV evidence and regression commands; do not require a Desktop Commander connector.',
      'Use only authorized DEV tools; preserve prior evidence and do not rerun completed effects.',
      'Do not modify credentials, permissions, infrastructure, PROD, batch status, or send receiver ACK.',
      controlled ? 'Return exactly one functionalResultContract JSON object for PASS; for PARTIAL/BLOCKED/FAILED return outcome, summary and concrete evidence instead.' : 'Return exactly one JSON object with outcome PASS/PARTIAL/BLOCKED/FAILED, summary, and evidence (concrete reference strings).',
      'PASS means the requested work is complete with tool-backed evidence. This report is still subject to independent receiver verification.',
      'If required authority or evidence is missing, return PARTIAL or BLOCKED. Never invent an identifier or receipt.'
    ]
  });
  const raw = await runOpenClaw(['agent', '--agent', 'gpt02-dev', '--session-key', 'batch-' + batchId + '-' + jobKey + '-recovery', '--message', prompt, '--timeout', '420', '--json']);
  let result, summary;
  if (controlled) {
    const native = projectNativeWorkerRun(raw);
    const outcome = JSON.parse(native.result.payloads[0].text)?.outcome;
    if (outcome !== 'PASS') {
      result = parseRecoveryReport(raw);
      return { jobKey, bridgeJobId:task.id,runId:result.runId,status:'PARTIAL_EVIDENCE_ONLY',workerOutcome:result.outcome,leaseClaimed:true,recorded:false,receiverAckRequired:true };
    }
    const parsed = parseFunctionalWorkerRun(native, proof, scope);
    if (parsed.result.sourceCommit !== continuationPlan.sourceCommit) throw Error('B00104_CONTINUATION_SOURCE_MISMATCH');
    const nativeReceiptFile = await recordNativeReceipt(parsed.workerRun);
    summary = buildFunctionalSummary({...parsed,proof,nativeReceiptFile});
    result = {runId:native.runId};
  } else {
    result = parseRecoveryReport(raw);
    if (result.outcome !== 'PASS') return { jobKey, bridgeJobId: task.id, runId: result.runId, status: 'PARTIAL_EVIDENCE_ONLY', workerOutcome: result.outcome, leaseClaimed: true, recorded: false, receiverAckRequired: true };
    summary = JSON.stringify({ outcome: result.outcome, openclawRunId: result.runId, openclawSessionId: result.sessionId, workerId: config.owner, summary: result.summary, evidence: result.evidence });
  }
  if (summary.length > 2000) throw Error('WORKER_EVIDENCE_EXCEEDS_RECEIPT_LIMIT');
  if (Date.parse(task.lease_until) <= now()) throw Error('RECOVERY_LEASE_EXPIRED_BEFORE_RESULT');
  // Stable event and exact payload for bounded delivery retries; never execute the worker again here.
  const recorded = await request('POST', prefix + '/recovery-result', {
    eventId: 'recovery-result:' + result.runId, leaseToken: task.lease_token,
    callbackId: task.expected_callback_id, resultSummary: summary
  }, { retryResult: true });
  if (recorded?.accepted !== true || !['WAITING_FOR_ACK', 'COMPLETED'].includes(recorded?.status) ||
      recorded?.callbackId !== task.expected_callback_id || !UUID.test(recorded?.receiptId ?? '')) throw Error('RECOVERY_RESULT_RECEIPT_INVALID');
  return { jobKey, bridgeJobId: task.id, runId: result.runId, recorded: true, status: recorded.status, receiptId: recorded.receiptId, receiverAckRequired: recorded.status !== 'COMPLETED' };
}

export function workerEnvironment(env) {
  // Parent HTTP authority never reaches OpenClaw or its tool children.
  // Preserve official OPENCLAW/OPENAI auth and profile settings already approved on DELL.
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^(AI_TASK_|SUPABASE_|DATABASE_URL$|SESSION_SECRET$|PGPASSWORD$)/i.test(key)));
}
export async function saveNativeReceipt(value) {
  if (process.platform !== 'win32') throw Error('B00104_DELL_RECEIPT_STORAGE_REQUIRED');
  const workerRun = projectNativeWorkerRun(value);
  const bytes = canonicalJson(workerRun) + '\n';
  const path = B00104_EVIDENCE_DIRECTORY + workerRun.runId + '.receipt.json';
  await mkdir(B00104_EVIDENCE_DIRECTORY, {recursive:true});
  try { await writeFile(path, bytes, {flag:'wx',mode:0o600}); }
  catch (error) {
    if (error?.code !== 'EEXIST' || await readFile(path,'utf8') !== bytes) throw Error('B00104_NATIVE_RECEIPT_STORAGE_FAILED');
  }
  return {path,sha256:evidenceHash(bytes)};
}
function openClawRunner(config) {
  return args => new Promise((resolve, reject) => {
    const child = spawn(config.node, [config.cli, ...args], { env:workerEnvironment(process.env),shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => { child.kill(); finish(Error('OPENCLAW_TIMEOUT')); }, args[0] === 'agent' ? 445000 : 30000);
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 1024 * 1024) { child.kill(); finish(Error('OPENCLAW_OUTPUT_LIMIT')); } });
    // Do not forward stderr: runtime diagnostics may contain credential or private configuration details.
    child.stderr.resume();
    child.on('error', () => finish(Error('OPENCLAW_PROCESS_FAILED')));
    child.on('close', code => {
      if (code !== 0) return finish(Error('OPENCLAW_EXIT_' + code));
      try { finish(null, JSON.parse(output)); } catch { finish(Error('OPENCLAW_RESULT_NOT_JSON')); }
    });
  });
}

export function apiClient(config, { fetchImpl = fetch, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  return async (method, path, body, { retryResult = false } = {}) => {
    const serialized = body === undefined ? undefined : JSON.stringify(body);
    for (let attempt = 0; attempt < (retryResult ? 3 : 1); attempt++) {
      try {
        const response = await fetchImpl(new URL(path, config.base), {
          method, redirect: 'manual', headers: { 'x-ai-task-recovery-token': config.token, 'Content-Type': 'application/json' },
          ...(serialized === undefined ? {} : { body: serialized }), signal: AbortSignal.timeout(15000)
        });
        // Inspect status before parsing: HTML permission denials and redirects are final.
        // Never forward the dedicated header to another origin.
        if (response.ok) return await response.json();
        if (!retryResult || ![502, 503, 504].includes(response.status) || attempt === 2) throw Object.assign(Error('RECOVERY_HTTP_' + response.status), { final: true });
      } catch (error) {
        if (error?.final || !retryResult || attempt === 2) throw error;
      }
      await sleep(1000 * (attempt + 1));
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [batchId, jobKey] = process.argv.slice(2);
    const config = recoveryConfiguration(process.env, batchId, jobKey);
    const result = await executeRecovery({ batchId, jobKey, config, request: apiClient(config), runOpenClaw: openClawRunner(config) });
    console.log(JSON.stringify(result));
    if (!result.recorded) process.exitCode = 2;
  } catch (error) {
    // Do not print raw HTTP/runtime errors or secrets.
    console.error(JSON.stringify({ status: 'RECOVERY_BLOCKED', error: /^[A-Z0-9_]+$/.test(error?.message ?? '') ? error.message : 'RECOVERY_EXECUTION_OR_DELIVERY_UNCERTAIN' }));
    process.exitCode = 1;
  }
}
