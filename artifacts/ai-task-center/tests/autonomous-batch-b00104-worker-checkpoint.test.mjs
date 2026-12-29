import test from 'node:test';
import assert from 'node:assert/strict';
import { B00104_BATCH_ID, B00104_JOB_KEY } from '../src/lib/b00104-owner-bridge-link.ts';
import { canRecordB00104Checkpoint, prepareB00104WorkerCheckpoint, isB00104CheckpointRecorded, isB00104FunctionalAcceptance, isB00104FunctionalTarget } from '../src/lib/b00104-worker-checkpoint.ts';

// Synthetic unit fixture only; no job, worker, or persisted evidence is created.
const hostname = 'dev-ai-task.cstlogistic.co.id';
const bridgeJobId = '11111111-1111-4111-8111-111111111111';
const runId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
const context = { bridgeJobId, callbackId: `b00104-owner-${bridgeJobId}`, expectedUpdatedAt: '2026-12-03T07:00:00.000Z' };
function payload() {
  return { kind: 'B00104_CONTROLLED_CHECKPOINT', outcome: 'PARTIAL', batchId: B00104_BATCH_ID, jobKey: B00104_JOB_KEY,
    bridgeJobId, callbackId: context.callbackId, sourceCommit: 'a'.repeat(40),
    completedStep: 'Inspected the scoped source in the synthetic unit fixture.',
    remainingStep: 'Compare the recorded evidence during the synthetic continuation.',
    evidenceFile: { path: 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-evidence\\fixture.json', sha256: 'b'.repeat(64) },
    evidence: ['Synthetic evidence for validation only.'] };
}
function report() {
  return { status: 'ok', runId, elapsedMs: 1000, result: {
    payloads: [{ text: JSON.stringify(payload(), null, 2), irrelevantNativeField: 'not submitted' }],
    meta: { model: 'not submitted', agentMeta: { extra: 'not submitted', terminalReceipt: {
      runId, sessionId, turnId: runId, terminalDisposition: 'visible', rerouted: false,
      successfulToolNames: ['read_file', 'write_file'], extra: 'not submitted',
    } } },
  } };
}
const prepare = value => prepareB00104WorkerCheckpoint(JSON.stringify(value), context);
function mutatePayload(change) {
  const value = report(); const content = payload(); change(content);
  value.result.payloads[0].text = JSON.stringify(content); return value;
}

test('functional controls identify the canonical DEV target, preserving other batches and jobs', () => {
  assert.equal(isB00104FunctionalTarget(hostname, B00104_BATCH_ID, B00104_JOB_KEY), true);
  for (const [host, batch, job] of [['ai-task.cstlogistic.co.id', B00104_BATCH_ID, B00104_JOB_KEY],
    [hostname, bridgeJobId, B00104_JOB_KEY], [hostname, B00104_BATCH_ID, 'B001-03']])
    assert.equal(isB00104FunctionalTarget(host, batch, job), false);
});

test('checkpoint entry stays scoped to the linked active B001-04 and DEV Owner', () => {
  const can = (host = hostname, owner = true, batch = B00104_BATCH_ID, job = B00104_JOB_KEY, status = 'PENDING', bridge = bridgeJobId, callback = context.callbackId) =>
    canRecordB00104Checkpoint(host, owner, batch, job, status, bridge, callback);
  assert.equal(can(), true);
  assert.equal(can(hostname, true, B00104_BATCH_ID, B00104_JOB_KEY, 'RUNNING'), true);
  for (const host of ['ai-task.cstlogistic.co.id', 'localhost', `${hostname}.example.com`]) assert.equal(can(host), false);
  assert.equal(can(hostname, false), false);
  assert.equal(can(hostname, true, bridgeJobId), false);
  for (const job of ['B001-01', 'B001-02', 'B001-03', 'B001-05']) assert.equal(can(hostname, true, B00104_BATCH_ID, job), false);
  for (const status of ['PARTIAL', 'PASS', 'FAILED', 'BLOCKED', 'pending']) assert.equal(can(hostname, true, B00104_BATCH_ID, B00104_JOB_KEY, status), false);
  for (const bridge of [null, '', 'invalid']) assert.equal(can(hostname, true, B00104_BATCH_ID, B00104_JOB_KEY, 'PENDING', bridge), false);
  for (const callback of [null, '', ' ', 'a'.repeat(181)]) assert.equal(can(hostname, true, B00104_BATCH_ID, B00104_JOB_KEY, 'PENDING', bridgeJobId, callback), false);
});

test('projects native values unchanged, keeps original payload bytes, and drops unrelated report fields', () => {
  const original = report(); const result = prepare(original);
  assert.deepEqual(result.request, { ...context, workerRun: { status: 'ok', runId, result: {
    payloads: [{ text: original.result.payloads[0].text }], meta: { agentMeta: { terminalReceipt: {
      runId, sessionId, turnId: runId, terminalDisposition: 'visible', rerouted: false,
      successfulToolNames: ['read_file', 'write_file'],
    } } },
  } } });
  assert.equal(result.runId, runId); assert.equal(result.sessionId, sessionId);
  for (const key of ['completedStep', 'remainingStep', 'sourceCommit', 'evidenceFile', 'evidence']) assert.deepEqual(result[key], payload()[key]);
  assert.equal(original.result.meta.agentMeta.terminalReceipt.extra, 'not submitted');
});

test('incomplete or changed native receipts cannot be imported as a completed initial run', () => {
  const mutations = [r => { r.status = 'error'; }, r => { r.runId = 'not-a-uuid'; },
    r => { r.result.meta.agentMeta.terminalReceipt.runId = sessionId; },
    r => { r.result.meta.agentMeta.terminalReceipt.turnId = sessionId; },
    r => { r.result.meta.agentMeta.terminalReceipt.sessionId = 'invalid'; },
    r => { r.result.meta.agentMeta.terminalReceipt.terminalDisposition = 'silent'; },
    r => { r.result.meta.agentMeta.terminalReceipt.rerouted = true; },
    r => { delete r.result.meta.agentMeta.terminalReceipt; },
    r => { r.result.meta.agentMeta.terminalReceipt.successfulToolNames = []; },
    r => { r.result.meta.agentMeta.terminalReceipt.successfulToolNames = Array(21).fill('read_file'); },
    r => { r.result.meta.agentMeta.terminalReceipt.successfulToolNames = ['x'.repeat(101)]; },
    r => { r.result.meta.agentMeta.terminalReceipt.successfulToolNames = [' ']; },
    r => { r.result.meta.agentMeta.terminalReceipt.successfulToolNames = ['read file']; }];
  for (const change of mutations) { const value = report(); change(value); assert.throws(() => prepare(value), /Receipt native/); }
});

test('invalid JSON, oversize input, and ambiguous payloads fail closed', () => {
  for (const raw of ['', '{', 'x'.repeat(262145)]) assert.throws(() => prepareB00104WorkerCheckpoint(raw, context));
  for (const value of [null, [], {}]) assert.throws(() => prepare(value));
  for (const payloads of [[], [{ text: '{}' }, { text: '{}' }], [{ text: '{' }], [{ text: 'x'.repeat(6001) }]]) {
    const value = report(); value.result.payloads = payloads; assert.throws(() => prepare(value));
  }
  assert.throws(() => prepareB00104WorkerCheckpoint(JSON.stringify(report()), { ...context, expectedUpdatedAt: 'invalid' }), /versi batch/);
});

test('native report must identify the stored bridge and callback for the exact controlled checkpoint', () => {
  for (const [key, value] of [['kind', 'SOME_OTHER_REPORT'], ['outcome', 'PASS'], ['batchId', bridgeJobId],
    ['jobKey', 'B001-03'], ['bridgeJobId', sessionId], ['callbackId', 'unrelated-callback']])
    assert.throws(() => prepare(mutatePayload(content => { content[key] = value; })));
});

test('checkpoint needs bounded factual work and a safe DELL evidence-file reference', () => {
  const mutations = [p => { p.completedStep = ''; }, p => { p.remainingStep = ' '; },
    p => { p.completedStep = 'x'.repeat(501); }, p => { p.remainingStep = 'x'.repeat(501); },
    p => { p.completedStep = ' completed '; }, p => { p.evidence = [' evidence ']; },
    p => { p.sourceCommit = 'unverified'; }, p => { p.evidence = []; },
    p => { p.evidence = Array(6).fill('entry'); }, p => { p.evidence = ['x'.repeat(241)]; },
    p => { p.evidenceFile.sha256 = 'unknown'; },
    p => { p.evidenceFile.path = '/tmp/evidence.json'; },
    p => { p.evidenceFile.path = 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-evidence\\..\\outside.json'; },
    p => { p.evidenceFile.path = 'C:\\Users\\user\\AppData\\Local\\AI-Core\\b00104-evidence\\fixture.ps1'; }];
  for (const change of mutations) assert.throws(() => prepare(mutatePayload(change)), /bukti faktual/);
});

test('checkpoint payload fields must match the narrow contract instead of silently discarding additions', () => {
  assert.throws(() => prepare(mutatePayload(content => { content.unexpected = 'extra'; })), /di luar kontrak/);
  assert.throws(() => prepare(mutatePayload(content => { content.evidenceFile.unexpected = 'extra'; })), /di luar kontrak/);
});

test('HTTP success needs a matching canonical checkpoint receipt', () => {
  const valid = { recorded: true, duplicate: false, jobKey: B00104_JOB_KEY, status: 'PARTIAL', runId,
    checkpointProofHash: 'c'.repeat(64), evidenceCount: 1, updatedAt: context.expectedUpdatedAt };
  assert.equal(isB00104CheckpointRecorded(valid, runId), true);
  assert.equal(isB00104CheckpointRecorded({ ...valid, duplicate: true }, runId), true);
  for (const value of [null, {}, '<html>app shell</html>', { ...valid, recorded: false }, { ...valid, duplicate: undefined },
    { ...valid, jobKey: 'B001-03' }, { ...valid, status: 'PASS' }, { ...valid, runId: sessionId },
    { ...valid, checkpointProofHash: 'unknown' }, { ...valid, evidenceCount: 0 }, { ...valid, updatedAt: 'invalid' }])
    assert.equal(isB00104CheckpointRecorded(value, runId), false);
});

test('an audit or unrelated acceptance cannot be reported as functional B001-04 PASS', () => {
  const valid = { accepted: true, jobKey: B00104_JOB_KEY, status: 'PASS', acceptanceKind: 'FUNCTIONAL' };
  assert.equal(isB00104FunctionalAcceptance(valid), true);
  for (const value of [null, {}, { ...valid, accepted: false }, { ...valid, jobKey: 'B001-03' },
    { ...valid, status: 'PARTIAL' }, { ...valid, acceptanceKind: 'AUDIT' }, { ...valid, acceptanceKind: undefined }])
    assert.equal(isB00104FunctionalAcceptance(value), false);
});
