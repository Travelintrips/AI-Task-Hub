import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  B00106_BATCH_ID, B00106_JOB_KEY, isB00106Job, isB00106Target, parseB00106Admission,
  canLinkB00106Bridge, canAcceptB00106Solution, readB00106OwnerContext, resolveB00106BridgeLink,
  isB00106FunctionalAcceptance, linkB00106ReviewedBridge, acceptB00106ReviewedSolution,
} from '../src/lib/b00106-owner-solution.ts';
import {
  RecordB00106OpenaiSolutionFailureBody, RecordB00106OpenaiSolutionPlanBody,
  RecordB00106OpenaiSolutionResultBody, ClaimB00106OpenaiSolutionBody,
  AcceptB00106FunctionalSolutionBody,
} from '../../../lib/api-zod/src/generated/api.ts';
import {
  initialFixture, fixtureFailureProof, solverFixture, fixtureSolutionProof, executionFixture,
} from '../../../scripts/dev/b00106-evidence-fixture.mjs';

// Synthetic UI/API test values only. No application endpoint is called.
const clone = value => structuredClone(value);
const bridgeId = randomUUID(), callbackId = 'b00106-owner-' + bridgeId;
const config = {
  releaseId: 'b00106-isolated-ui-fixture', sourceCommit: '6'.repeat(40), provider: 'openai', model: 'gpt-6-astra',
  node: 'C:\\Users\\user\\AppData\\Local\\OpenClaw\\deps\\node24-compatible\\node-v24.22.1-win-x64\\node.exe',
};
const admitted = { enabled: true, proposal: false, predecessorReady: true, config };
const disabled = { enabled: false, proposal: true, predecessorReady: false, config: null };
const pending = {
  hostname: 'dev-ai-task.cstlogistic.co.id', owner: true, batchId: B00106_BATCH_ID, jobKey: B00106_JOB_KEY,
  status: 'PENDING', bridgeJobId: null, callbackId: null, updatedAt: '2026-12-03T00:00:00.000Z', checkpoint: null,
};
const ready = {
  ...pending, status: 'FAILED', bridgeJobId: bridgeId, callbackId,
  checkpoint: 'EXECUTION_VERIFIED_B00106 synthetic-run; independent receiver pending',
};
const candidate = { bridgeJobId: bridgeId, callbackId };
const registry = () => ({ jobs: [{
  id: bridgeId, source: 'OPENCLAW', external_id: 'batch:' + B00106_BATCH_ID + ':job:B001-06',
  status: 'QUEUED', owner: null, callback_received_at: null, result_verified_at: null, title: 'Title is not identity',
}] });
const batch = context => ({
  batch: { id: B00106_BATCH_ID, company_id: 'default' },
  jobs: [{
    job_key: B00106_JOB_KEY, status: context.status, bridge_job_id: context.bridgeJobId,
    bridge_callback_id: context.callbackId, updated_at: context.updatedAt, checkpoint: context.checkpoint,
  }],
});
const accepted = () => ({ accepted: true, alreadyAccepted: false, jobKey: B00106_JOB_KEY, status: 'PASS', acceptanceKind: 'FUNCTIONAL', evidenceCount: 4 });
function harness(context = pending) {
  const review = { context: clone(context), admission: clone(admitted) };
  const state = {
    current: clone(review), admission: clone(admitted), batch: batch(context), registry: registry(),
    linkCalls: 0, acceptCalls: 0, batchReads: 0,
  };
  const api = {
    current: () => state.current,
    readAdmission: async () => state.admission,
    readBatch: async () => { state.batchReads++; return state.batch; },
    readRegistry: async () => state.registry,
    link: async request => {
      state.linkCalls++;
      state.batch = batch({ ...context, ...request });
      return { linked: true, job: { job_key: B00106_JOB_KEY, bridge_job_id: request.bridgeJobId } };
    },
    accept: async () => { state.acceptCalls++; return accepted(); },
  };
  return { review, state, api };
}

test('admission distinguishes disabled source, unfinished predecessor and a ready OpenAI release', () => {
  assert.deepEqual(parseB00106Admission(disabled), disabled);
  assert.deepEqual(parseB00106Admission({ ...admitted, enabled: false, predecessorReady: false }),
    { ...admitted, enabled: false, predecessorReady: false });
  assert.deepEqual(parseB00106Admission(admitted), admitted);
  for (const value of [null, {}, { ...admitted, enabled: 'true' }, { ...admitted, predecessorReady: false },
    { ...admitted, proposal: true }, { ...admitted, config: null }, { ...disabled, predecessorReady: true }])
    assert.throws(() => parseB00106Admission(value));
  for (const change of [{ provider: 'other' }, { model: 'gpt-codex' }, { model: 'gpt name' },
    { sourceCommit: 'not-a-commit' }, { node: 'node.exe' }, { releaseId: '' }])
    assert.throws(() => parseB00106Admission({ ...admitted, config: { ...config, ...change } }));
});

test('Owner controls require exact DEV scope, enabled predecessor and the matching phase', () => {
  assert.equal(isB00106Job(B00106_BATCH_ID, B00106_JOB_KEY), true);
  assert.equal(isB00106Target('dev-ai-task.cstlogistic.co.id', B00106_BATCH_ID, B00106_JOB_KEY), true);
  assert.equal(canLinkB00106Bridge(pending, admitted), true);
  assert.equal(canAcceptB00106Solution(ready, admitted), true);
  for (const change of [{ owner: false }, { hostname: 'ai-task.cstlogistic.co.id' }, { batchId: randomUUID() },
    { jobKey: 'B001-05' }, { updatedAt: 'invalid' }]) {
    assert.equal(canLinkB00106Bridge({ ...pending, ...change }, admitted), false);
    assert.equal(canAcceptB00106Solution({ ...ready, ...change }, admitted), false);
  }
  for (const admission of [disabled, undefined, { ...admitted, enabled: false, predecessorReady: false }]) {
    assert.equal(canLinkB00106Bridge(pending, admission), false);
    assert.equal(canAcceptB00106Solution(ready, admission), false);
  }
  for (const status of ['RUNNING', 'FAILED', 'PASS', 'PARTIAL']) assert.equal(canLinkB00106Bridge({ ...pending, status }, admitted), false);
  for (const change of [{ status: 'PENDING' }, { status: 'PASS' }, { checkpoint: 'CONTROLLED_FAILED_B00106 initial' },
    { checkpoint: 'SOLUTION_READY_B00106 solution' }, { checkpoint: null }, { callbackId: 'b00105-owner-' + bridgeId }])
    assert.equal(canAcceptB00106Solution({ ...ready, ...change }, admitted), false);
  assert.equal(canLinkB00106Bridge({ ...pending, bridgeJobId: bridgeId }, admitted), false);
});

test('bridge resolution uses one exact canonical identity and rejects changed or ambiguous candidates', () => {
  assert.deepEqual(resolveB00106BridgeLink(registry()), candidate);
  const unrelated = registry(); unrelated.jobs.push({ ...unrelated.jobs[0], id: randomUUID(), external_id: 'different', title: 'B001-06' });
  assert.deepEqual(resolveB00106BridgeLink(unrelated), candidate);
  const duplicate = registry(); duplicate.jobs.push({ ...duplicate.jobs[0], id: randomUUID() });
  assert.throws(() => resolveB00106BridgeLink(duplicate), /tidak unik/);
  for (const change of [{ id: 'fake' }, { source: 'AI_CORE' }, { external_id: 'batch:' + B00106_BATCH_ID + ':job:B001-05' },
    { status: 'RUNNING' }, { owner: 'gpt02-dev' }, { callback_received_at: pending.updatedAt }, { result_verified_at: pending.updatedAt }]) {
    const input = registry(); Object.assign(input.jobs[0], change);
    assert.throws(() => resolveB00106BridgeLink(input));
  }
  for (const input of [{}, { jobs: [] }, { jobs: Array(101).fill({}) }]) assert.throws(() => resolveB00106BridgeLink(input));
});

test('uppercase and mixed-case batch URLs keep dedicated controls and fresh-readback actions in the B6 scope', async () => {
  for (const batchId of [B00106_BATCH_ID.toUpperCase(), 'cCa69bBa-0582-474B-AeC8-1C478aFBf09e']) {
    assert.equal(isB00106Job(batchId, B00106_JOB_KEY), true);
    assert.equal(isB00106Target(pending.hostname, batchId, B00106_JOB_KEY), true);
    assert.equal(isB00106Job(batchId, 'B001-05'), false);
    const link = harness({ ...pending, batchId });
    assert.equal(canLinkB00106Bridge(link.review.context, admitted), true);
    assert.equal((await linkB00106ReviewedBridge(link.review, candidate, link.api)).linked, true);
    assert.equal(link.state.linkCalls, 1);
    const accept = harness({ ...ready, batchId });
    assert.equal(canAcceptB00106Solution(accept.review.context, admitted), true);
    assert.deepEqual(await acceptB00106ReviewedSolution(accept.review, accept.api), accepted());
    assert.equal(accept.state.acceptCalls, 1);
  }
});

test('current batch readback rejects wrong tenant, duplicate job and malformed state', () => {
  assert.deepEqual(readB00106OwnerContext(batch(ready), pending), ready);
  const wrongTenant = batch(ready); wrongTenant.batch.company_id = 'other';
  const wrongBatch = batch(ready); wrongBatch.batch.id = randomUUID();
  const duplicate = batch(ready); duplicate.jobs.push(clone(duplicate.jobs[0]));
  const malformed = batch(ready); malformed.jobs[0].updated_at = null;
  for (const input of [wrongTenant, wrongBatch, duplicate, malformed]) assert.throws(() => readB00106OwnerContext(input, pending));
});

test('link submits once only after fresh admission, batch and registry, then reads back the stored callback', async () => {
  const h = harness();
  assert.equal((await linkB00106ReviewedBridge(h.review, candidate, h.api)).linked, true);
  assert.equal(h.state.linkCalls, 1);
  assert.equal(h.state.batchReads, 2);
});

test('revoked or changed admission and stale batch revisions never submit a link', async () => {
  for (const mutate of [
    h => { h.state.admission = disabled; },
    h => { h.state.admission.config.sourceCommit = 'a'.repeat(40); },
    h => { h.state.batch.jobs[0].updated_at = '2026-12-03T00:01:00.000Z'; },
    h => { h.state.batch.jobs[0].status = 'RUNNING'; },
    h => { h.state.current.context.owner = false; },
    h => { h.state.registry.jobs[0].id = randomUUID(); },
  ]) {
    const h = harness(); mutate(h);
    await assert.rejects(linkB00106ReviewedBridge(h.review, candidate, h.api));
    assert.equal(h.state.linkCalls, 0);
  }
});

test('scope changes during a pending read prevent the delayed link', async () => {
  const h = harness(); let resume;
  h.api.readAdmission = () => new Promise(resolve => { resume = resolve; });
  const request = linkB00106ReviewedBridge(h.review, candidate, h.api);
  h.state.current.context.jobKey = 'B001-07';
  resume(admitted);
  await assert.rejects(request, /berubah/);
  assert.equal(h.state.linkCalls, 0);
});

test('unknown delivery is not retried and a mismatched post-write callback never reports confirmed linkage', async () => {
  const unknown = harness();
  unknown.api.link = async () => { unknown.state.linkCalls++; throw new Error('network result unknown'); };
  await assert.rejects(linkB00106ReviewedBridge(unknown.review, candidate, unknown.api), /unknown/);
  assert.equal(unknown.state.linkCalls, 1);
  const mismatch = harness(), write = mismatch.api.link;
  mismatch.api.link = async request => {
    const result = await write(request);
    mismatch.state.batch.jobs[0].bridge_callback_id = 'wrong';
    return result;
  };
  await assert.rejects(linkB00106ReviewedBridge(mismatch.review, candidate, mismatch.api), /Callback/);
  assert.equal(mismatch.state.linkCalls, 1);
});

test('functional acceptance requires fresh same-release execution state and an exact server response', async () => {
  const h = harness(ready);
  assert.deepEqual(await acceptB00106ReviewedSolution(h.review, h.api), accepted());
  assert.equal(h.state.acceptCalls, 1);
  for (const mutate of [
    x => { x.state.admission = disabled; },
    x => { x.state.admission.config.releaseId = 'different-release'; },
    x => { x.state.batch.jobs[0].checkpoint = 'SOLUTION_READY_B00106 not-executed'; },
    x => { x.state.current.context.callbackId = 'other'; },
  ]) {
    const invalid = harness(ready); mutate(invalid);
    await assert.rejects(acceptB00106ReviewedSolution(invalid.review, invalid.api));
    assert.equal(invalid.state.acceptCalls, 0);
  }
});

test('PASS labels reject audit acknowledgements, other jobs and malformed acceptance envelopes', async () => {
  assert.equal(isB00106FunctionalAcceptance(accepted()), true);
  assert.equal(isB00106FunctionalAcceptance({ ...accepted(), alreadyAccepted: true, evidenceCount: undefined }), true);
  for (const change of [{ accepted: false }, { accepted: 'true' }, { alreadyAccepted: undefined },
    { jobKey: 'B001-05' }, { acceptanceKind: 'AUDIT' }, { status: 'FAILED' }, { evidenceCount: 0 }, { evidenceCount: 1.5 }]) {
    const response = { ...accepted(), ...change };
    assert.equal(isB00106FunctionalAcceptance(response), false);
    const h = harness(ready); h.api.accept = async () => response;
    await assert.rejects(acceptB00106ReviewedSolution(h.review, h.api), /belum terkonfirmasi/);
  }
});

test('generated worker contracts accept isolated native shapes while bounding observations and lease duration', () => {
  const initial = initialFixture(), failure = fixtureFailureProof(initial), solver = solverFixture(failure);
  const solution = fixtureSolutionProof(solver, failure), execution = executionFixture(failure, solution);
  const input = value => ({ leaseToken: value.task.lease_token, workerRun: value.workerRun, observation: value.observation });
  for (const [schema, value] of [[RecordB00106OpenaiSolutionFailureBody, initial],
    [RecordB00106OpenaiSolutionPlanBody, solver], [RecordB00106OpenaiSolutionResultBody, execution]]) {
    assert.equal(schema.safeParse(input(value)).success, true);
    const missing = input(clone(value)); delete missing.workerRun.result.meta.agentMeta.terminalReceipt.effective.responseModel;
    assert.equal(schema.safeParse(missing).success, false);
    const oversized = input(clone(value)); oversized.workerRun.result.payloads[0].text = 'x'.repeat(16001);
    assert.equal(schema.safeParse(oversized).success, false);
  }
  assert.equal(RecordB00106OpenaiSolutionFailureBody.safeParse({ ...input(initial), observation: { ...initial.observation, artifactBytes: 'x'.repeat(32769) } }).success, false);
  assert.equal(RecordB00106OpenaiSolutionResultBody.safeParse({ ...input(execution), observation: { ...execution.observation, exitCode: 65 } }).success, false);
  for (const leaseSeconds of [30, 600, 900]) assert.equal(ClaimB00106OpenaiSolutionBody.safeParse({ leaseSeconds }).success, true);
  for (const leaseSeconds of [29, 901, 600.5]) assert.equal(ClaimB00106OpenaiSolutionBody.safeParse({ leaseSeconds }).success, false);
  assert.equal(AcceptB00106FunctionalSolutionBody.safeParse({ acceptanceKind: 'FUNCTIONAL' }).success, true);
  assert.equal(AcceptB00106FunctionalSolutionBody.safeParse({ acceptanceKind: 'AUDIT' }).success, false);
});
