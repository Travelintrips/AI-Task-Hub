import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {preparePostnativeGeneration,canonicalBytes,POSTNATIVE_DELL_GENERATIONS} from './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN,POSTNATIVE_SOURCE} from
 '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from
 '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {fixture,now,gen,token,ids,sha,iso} from './b00106-postnative-generation-test-fixture.mjs';
function run(f){
 return preparePostnativeGeneration({
  claimBytes:canonicalBytes(f.claim),readbackBytes:canonicalBytes(f.readback),
  rootReleaseBytes:canonicalBytes(f.release),planBytes:canonicalBytes(f.plan),now});
}
test('fourth claim yields token-free, separate-directory instruction bound to new session',()=>{
 const f=fixture(),v=run(f);
 assert.equal(v.instruction.kind,'B00106_POSTNATIVE_GENERATION_INSTRUCTION');
 assert.equal(v.generationId,gen);assert.equal(v.instruction.generationIndex,4);
 assert.ok(v.operationDir.startsWith(POSTNATIVE_DELL_GENERATIONS));
 assert.ok(v.operationDir.endsWith(gen));
 assert.ok(v.sessionKey.includes(gen));
 assert.notEqual(v.sessionKey,'batch-'+B006_RECLAIM_BATCH+'-B001-06-initial');
 assert.ok(v.instruction.instructions.some(s=>s.includes('status completed')&&s.includes('exitCode 65')));
 assert.ok(v.instruction.instructions.some(s=>s.includes('exitCode null')&&s.includes('NATIVE_TOOL_EXIT_UNAVAILABLE')));

 assert.equal(v.instruction.release.newLeaseFenceSha256,sha(token));
 assert.equal(v.instruction.release.ownerReceiptId,ids[2]);
 assert.equal(v.instruction.oldNativeRunId,POSTNATIVE_RUN);
 assert.equal(v.instruction.originalJournalSha256,POSTNATIVE_IMMUTABLE.postnativeJournalSha256);
 assert.ok(!v.instructionBytes.includes(Buffer.from(token)));
 assert.equal(v.grantsExecution,false);assert.equal(v.workerInvocations,0);
 assert.equal(v.dbMutations,0);assert.equal(v.ackIssued,0);
 const parsed=JSON.parse(v.instructionBytes);
 assert.deepEqual(parsed,v.instruction);
});
function syncRenewedRelease(f){
 // The separate root release must sign the exact refreshed readback bytes.
 f.release.dbReadbackSha256=sha(canonicalBytes(f.readback));
}
test('new native command explicitly forwards PowerShell child exit to OpenClaw',()=>{
 const v=run(fixture());
 const cmd=v.instruction.instructions.find(s=>s.startsWith('Native OpenClaw exec exact command: '));
 assert.ok(cmd,'pinned native command missing');
 assert.ok(cmd.startsWith('Native OpenClaw exec exact command: & powershell.exe '));
 assert.ok(cmd.endsWith('; exit $LASTEXITCODE'),'native status must be explicitly forwarded');
 assert.ok(cmd.includes(' -GenerationId '+gen+'; exit $LASTEXITCODE'));
 // The canonical QA executable/args and frozen child contract stay unchanged.
 assert.equal(v.instruction.qaCommand.executable,'powershell.exe');
 assert.equal(v.instruction.qaCommand.expectedChildExitCode,65);
 assert.ok(!v.instruction.qaCommand.args.includes('; exit $LASTEXITCODE'));
 assert.equal(v.grantsExecution,false);
 assert.equal(v.workerInvocations,0);
 assert.equal(v.ackIssued,0);
});
test('renewed exact 13-event history binds a new fourth claim handoff',()=>{
 const f=fixture();f.readback.historicalEventCount=13;
 syncRenewedRelease(f);
 const v=run(f);
 assert.equal(v.kind,'B00106_POSTNATIVE_HANDOFF_PREPARED');
 assert.equal(v.instruction.release.custodianReceiptId,f.claim.custodianReceiptId);
 assert.equal(v.instruction.release.ownerReceiptId,f.claim.ownerReceiptId);
 assert.equal(v.workerInvocations,0);
 assert.equal(v.dbMutations,0);
 assert.equal(v.ackIssued,0);
});
for(const count of [10,12,14,15])test('reject unsupported event count '+count,()=>{
 const f=fixture();f.readback.historicalEventCount=count;
 syncRenewedRelease(f);
 assert.throws(()=>run(f),/B00106_POSTNATIVE_GENERATION_/);
});
for(const field of ['custodianReceiptId','ownerReceiptId'])test('renewed 13-event claim rejects mismatched '+field,()=>{
 const f=fixture();f.readback.historicalEventCount=13;
 f.readback[field]='00000000-0000-4000-8000-000000000999';
 syncRenewedRelease(f);
 assert.throws(()=>run(f),/B00106_POSTNATIVE_GENERATION_/);
});
const cases=[
 ['unauthorized claim',f=>f.claim.accepted=false],
 ['missing post-native tag',f=>f.claim.postNative=false],
 ['old no-effect scope',f=>f.claim.scope='CST-DEV-B00106-RETRY1-NO-EFFECT'],
 ['stale old native run',f=>f.claim.priorNativeRunId=ids[0]],
 ['new lease too short',f=>f.claim.task.lease_until=iso(now+300000)],
 ['inconsistent server lease',f=>f.readback.leaseUntil=iso(now+700000)],
 ['forged server fence',f=>f.readback.leaseFenceSha256='f'.repeat(64)],
 ['missing server ACK check',f=>f.readback.ackRecorded=true],
 ['unexpected callback',f=>f.readback.callbackRecorded=true],
 ['wrong event count',f=>f.readback.historicalEventCount=8],
 ['wrong fourth claim event',f=>f.readback.claimEventId='claimed:old'],
 ['stale independent DB readback',f=>f.readback.observedAt=iso(now-35000)],
 ['reused original operation id as generation',f=>f.release.generationId=B006_RECLAIM_BRIDGE],
 ['root release expired',f=>f.release.expiresAt=iso(now-1)],
 ['root release too old',f=>f.release.issuedAt=iso(now-121000)],
 ['root release unpinned source',f=>f.release.frozenSourceCommit='f'.repeat(40)],
 ['root release altered journal',f=>f.release.previousJournalSha256='b'.repeat(64)],
 ['root release altered original capture',f=>f.release.protectedReadbackSha256='b'.repeat(64)],
 ['root release altered receipt hash',f=>f.release.claimSha256='b'.repeat(64)],
 ['root release new fence mismatch',f=>f.release.newLeaseFenceSha256='f'.repeat(64)],
 ['root release not matching Owner',f=>f.release.ownerReceiptId=ids[1]],
 ['no trusted reviewed tool commit',f=>f.release.reviewedToolCommit='UNPINNED'],
 ['plan source has changed',f=>f.plan.manifest.sourceCommit='f'.repeat(40)],
 ['frozen model changed',f=>f.plan.config.model='unapproved-cloud-model'],
 ['source file duplicated',f=>f.plan.manifest.files[1]=f.plan.manifest.files[0]],
 ['unexpected source manifest file',f=>f.plan.manifest.files.push({path:'injected',sha256:'f'.repeat(64)})]
];
for(const [label,mutate] of cases)test('fail closed: '+label,()=>{
 const f=fixture();mutate(f);
 assert.throws(()=>run(f),/B00106_POSTNATIVE_GENERATION_/);
});
