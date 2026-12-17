import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyPostnativeInitialObservation,POSTNATIVE_OBSERVED_FILES} from
 './b00106-postnative-initial-observer.mjs';
import {canonicalBytes,preparePostnativeGeneration} from './b00106-postnative-generation-contract.mjs';
import {sealPostnativeHandoff} from './b00106-postnative-root-stage.mjs';
import {makePostnativeNativeIntent} from './b00106-postnative-qa-child.mjs';
import {POSTNATIVE_OLD_FILE_HASHES} from './b00106-postnative-dell-stage.mjs';
import {fixture,now,gen,sha} from './b00106-postnative-generation-test-fixture.mjs';
import {runB006Qa} from './b00106-qa-operation.mjs';
import {projectB006Native,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {POSTNATIVE_RUN} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';

import {fixtureEvidence} from './b00106-postnative-observer-fixture.mjs';
const TEST_RUN='00000000-0000-4000-8000-000000000909';
const check=f=>verifyPostnativeInitialObservation(f.input,{observationAt:f.now});
test('real frozen QA parser exit 65 and genuine native projection creates only NO_GO independent evidence',async()=>{
 const f=await fixtureEvidence();
 const r=check(f);
 assert.equal(r.generationId,gen);assert.equal(r.modelOutcome,'FAILED');
 assert.equal(r.actualIndependentQaExitCode,65);
 assert.equal(r.nativeToolChildExitVerified,false);
 assert.equal(r.newNativeRunId,TEST_RUN);
 assert.equal(r.provisionalFailure,true);
 assert.ok(JSON.parse(f.input.instructionBytes).instructions
   .some(line=>line.includes('B00106_POSTNATIVE_INITIAL_REPORT')));

 assert.equal(r.releaseDecision,'NO_GO');
 for(const key of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
   assert.equal(r[key],false);
 assert.equal(Object.keys(r.evidenceHashes).length,9);
});
test('forensic QA cache after lease expiry is read-only NO_GO and never renews authority',async()=>{
 const f=await fixtureEvidence();
 const r=verifyPostnativeInitialObservation(f.input,{observationAt:now+1800000});
 assert.equal(r.forensicReadbackAfterLease,true);
 assert.equal(r.releaseDecision,'NO_GO');
 assert.equal(r.grantsClaim,false);
 assert.equal(r.grantsResult,false);
});
test('real BLOCKED model report remains BLOCKED and cannot be silently promoted to FAILED',async()=>{
 const f=await fixtureEvidence({outcome:'BLOCKED'});
 const r=check(f);
 assert.equal(r.modelOutcome,'BLOCKED');
 assert.equal(r.provisionalFailure,false);
 assert.equal(r.nativeToolChildExitVerified,false);
 assert.equal(r.releaseDecision,'NO_GO');
});
test('unknown native exec tool exit is represented as BLOCKED null, never invented as zero',async()=>{
 const f=await fixtureEvidence({outcome:'BLOCKED',nativeToolExitUnavailable:true});
 const r=check(f);
 assert.equal(r.modelOutcome,'BLOCKED');
 assert.equal(r.modelReportedExitCode,null);
 assert.equal(r.provisionalFailure,false);
 assert.equal(r.nativeToolChildExitVerified,false);
 assert.equal(r.releaseDecision,'NO_GO');
 for(const key of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(r[key],false);
});
const cases=[
 ['no actual prior QA file',f=>f.input.fileNames=f.input.fileNames.filter(n=>n!=='attempt1.json')],
 ['unexpected repair effect',f=>f.input.fileNames.push('repaired.json')],
 ['forged stdout bytes',f=>f.input.rawBytes=Buffer.from('{}')],
 ['mismatched native capture',f=>f.input.captureBytes=Buffer.from(f.input.captureBytes.toString().replace('B00106_NATIVE_CAPTURE','ALTERED'))],
 ['forged native receipt',f=>f.input.nativeReceiptBytes=Buffer.from('{}')],
 ['changed one-shot native intent',f=>f.input.nativeIntentBytes=Buffer.from('{}')],
 ['tampered old native original',f=>f.input.oldFileHashes['original.json']='f'.repeat(64)],
 ['recorded OS child code zero',f=>f.input.measuredQa.childExitCode=0],
 ['masked wrapper OS exit 65 as zero',f=>f.input.measuredQa.wrapperExitCode=0],
 ['probe not independently measured',f=>f.input.measuredQa.measurementSource='MODEL'],
 ['QA was not cached',f=>f.input.measuredQa.cached=false],
 ['independent QA changed files',f=>f.input.measuredQa.filesUnchanged=false],
 ['changed QA artifact hash',f=>f.input.measuredQa.artifactSha256='f'.repeat(64)],
 ['modified original BOM bytes',f=>f.input.originalBytes=Buffer.from('UNTRUSTED')],
 ['QA file tampered',f=>f.input.artifactBytes=Buffer.from('{}')],
 ['observation predates QA artifact',f=>f.now=now+10000],
 ['report outcome disguised as successful',f=>{
   const r=JSON.parse(f.input.rawBytes);
   const p=JSON.parse(r.result.payloads[0].text);p.outcome='PASS';
   r.result.payloads[0].text=JSON.stringify(p);
   f.input.rawBytes=Buffer.from(JSON.stringify(r));
 }],
 ['report missing exact native SHA',f=>{
   const r=JSON.parse(f.input.rawBytes);
   const p=JSON.parse(r.result.payloads[0].text);delete p.artifactSha256;
   r.result.payloads[0].text=JSON.stringify(p);
   f.input.rawBytes=Buffer.from(JSON.stringify(r));
 }]
];
for(const [label,mutate] of cases)test('fail closed: '+label,async()=>{
 const f=await fixtureEvidence();mutate(f);
 assert.throws(()=>check(f),/B00106_POSTNATIVE_/);
});
