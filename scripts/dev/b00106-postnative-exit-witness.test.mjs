import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
import {verifyPostnativeOsExitWitness as verify} from './b00106-postnative-exit-witness.mjs';
import {POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const source=readFileSync(fileURLToPath(new URL('./b00106-postnative-exit-wrapper.ps1',import.meta.url)),'utf8');
async function valid(){
 const f=await fixtureEvidence();
 const ins=JSON.parse(f.input.instructionBytes),qa=JSON.parse(f.input.artifactBytes);
 const witness={
  kind:'B00106_POSTNATIVE_DIRECT_CHILD_EXIT_WITNESS',version:1,
  generationId:ins.generationId,bridgeJobId:ins.bridgeJobId,
  sourceCommit:ins.sourceCommit,oldNativeRunId:POSTNATIVE_RUN,
  sessionKey:ins.sessionKey,rootReleaseSha256:ins.release.rootReleaseSha256,
  instructionSha256:sha(f.input.instructionBytes),
  qaArtifactSha256:sha(f.input.artifactBytes),
  originalSha256:sha(f.input.originalBytes),
  recordedAt:new Date(Date.parse(qa.recordedAt)+1000).toISOString(),
  childExitCode:65,wrapperPlannedExitCode:65,
  measurementSource:'PINNED_WINDOWS_POWERSHELL_WRAPPER',
  nativeToolExecExitVerified:false,grantsClaim:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO'
 };
 return {witness,inputs:{
  witnessBytes:Buffer.from(JSON.stringify(witness)+'\n'),
  instructionBytes:f.input.instructionBytes,artifactBytes:f.input.artifactBytes,
  originalBytes:f.input.originalBytes,observedAt:f.now
 }};
}
test('direct Windows child exit witness stays non-authorizing and hash-bound',async()=>{
 const {inputs,witness}=await valid();
 const r=verify(inputs);
 assert.equal(r.kind,'B00106_POSTNATIVE_DIRECT_QA_EXIT_VERIFIED');
 assert.equal(r.generationId,witness.generationId);
 assert.equal(r.directChildExitCode,65);
 assert.equal(r.nativeToolExecExitVerified,false);
 assert.equal(r.workerResultAccepted,false);
 for(const p of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[p],false);
 assert.equal(r.releaseDecision,'NO_GO');
});
const attacks=[
 ['fake tool status',x=>x.nativeToolExecExitVerified=true],
 ['fabricated worker claim',x=>x.grantsClaim=true],
 ['fabricated result',x=>x.grantsResult=true],
 ['fabricated ack',x=>x.grantsAck=true],
 ['false outcome',x=>x.releaseDecision='PASS'],
 ['wrapper masks exit zero',x=>x.wrapperPlannedExitCode=0],
 ['actual QA exit zero',x=>x.childExitCode=0],
 ['foreign generation',x=>x.generationId='00000000-0000-4000-8000-000000000099'],
 ['foreign old run',x=>x.oldNativeRunId='00000000-0000-4000-8000-000000000099'],
 ['wrong instruction hash',x=>x.instructionSha256='f'.repeat(64)],
 ['wrong QA hash',x=>x.qaArtifactSha256='f'.repeat(64)],
 ['wrong original input hash',x=>x.originalSha256='f'.repeat(64)],
 ['fake session key',x=>x.sessionKey='unrelated-session'],
 ['fake source',x=>x.sourceCommit='f'.repeat(40)],
 ['new field attempts authorization',x=>x.canPostWorkerResult=true],
 ['QA witness predates artifact',x=>x.recordedAt='2026-12-03T00:00:00.000Z'],
 ['stale witness after QA',x=>x.recordedAt='2026-12-03T23:00:00.000Z']
];
for(const [name,attack] of attacks)test('deny '+name,async()=>{
 const {inputs,witness}=await valid();
 attack(witness);inputs.witnessBytes=Buffer.from(JSON.stringify(witness)+'\n');
 assert.throws(()=>verify(inputs),/B00106_POSTNATIVE_OS_WITNESS_/);
});
test('pinned Windows wrapper preserves actual child exit after witness and never invokes another agent',()=>{
 assert.match(source,/& \$node \$child initial \$GenerationId\s+\$actualChildExit = \$LASTEXITCODE/);
 assert.match(source,/if \(\$actualChildExit -ne 65\)/);
 assert.match(source,/\[IO\.FileMode\]::CreateNew/);
 assert.match(source,/B00106_POSTNATIVE_WITNESS_BASE_UNSAFE/);
 assert.match(source,/B00106_POSTNATIVE_WITNESS_ROOT_UNSAFE/);
 assert.match(source,/icacls\.exe \$witnessRoot/);
 assert.match(source,/icacls\.exe \$witnessPath/);
 assert.match(source,/Confirm-B00106PrivateAcl -Path \$witnessRoot/);
 assert.match(source,/Confirm-B00106PrivateAcl -Path \$witnessPath/);

 assert.match(source,/exit \$actualChildExit/);
 assert.match(source,/nativeToolExecExitVerified=\$false/);
 const after=source.slice(source.indexOf('$actualChildExit = $LASTEXITCODE'));
 assert.doesNotMatch(after,/openclaw\.mjs|--agent|captureNativeOnce|WORKER_FAILED|RESULT_RECORDED|CALLBACK_ACK/);
});
