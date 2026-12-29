// Synthetic V3 tests only: neither test keys nor profile confer live authority.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {inspectArchivalEvidenceCandidateV3 as inspect} from './b00106-archival-openclaw-review-candidate.mjs';
const now=Date.now(),h=()=>randomBytes(32).toString('hex'),hash=b=>createHash('sha256').update(b).digest('hex');
const no={nativeOriginAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false};
const binding={headSha:h().slice(0,40),policySha256:h(),scopeSha256:h(),successorId:randomUUID(),archiveFileSha256:h(),journalFileSha256:h(),jobSha256:h(),eventsSha256:h(),confirmationRecordSha256:h(),nonceSha256:h()};
const observerKey=randomBytes(32),examinerKey=randomBytes(32);
const bytes=c=>c.kind+'\0'+JSON.stringify(c);
const sign=(claims,key)=>({claims,mac:createHmac('sha256',key).update(bytes(claims)).digest('hex')});
function fixture(examinerId='cst-dev-deterministic-fixture',change=()=>{}){
 const profile={kind:'CST_B00106_ARCHIVAL_EXAMINER_PROFILE_CANDIDATE_V3',environment:'CST-DEV',
 policySha256:binding.policySha256,observerId:'cst-dev-observer-fixture',examinerId,
 examinerImplementationSha256:h(),observerKeySha256:hash(observerKey),examinerKeySha256:hash(examinerKey),enabled:true};
 const profileSha256=hash(JSON.stringify(profile));
 const o={kind:'CST_B00106_ARCHIVAL_OBSERVER_CANDIDATE_V3',environment:'CST-DEV',...binding,
 issuedAtMs:now-2000,expiresAtMs:now+88000,observerId:profile.observerId,observedAtMs:now-3000,
 eventCount:2,status:'RUNNING',archiveFiles:8,readOnly:true,tlsVerified:true,rlsVerified:true,databaseFenceVerified:true,...no,profileSha256};
 const e={kind:'CST_B00106_ARCHIVAL_EXAMINER_CANDIDATE_V3',environment:'CST-DEV',...binding,
 issuedAtMs:now-1000,expiresAtMs:now+87000,profileSha256,examinerId,
 examinerImplementationSha256:profile.examinerImplementationSha256,runId:randomUUID(),observerEnvelopeSha256:'',decision:'ACCEPT_ARCHIVAL_DISPOSITION_ONLY',...no};
 const expected={...binding,profileSha256,observerId:profile.observerId,examinerId,runId:e.runId};
 change(o,e,profile,expected);
 const observerEnvelope=sign(o,observerKey);
 e.observerEnvelopeSha256=hash(bytes(o)+'\0'+observerEnvelope.mac);
 return {observerEnvelope,examinerEnvelope:sign(e,examinerKey),expected,profile,observerKey,examinerKey,now};
}
for(const id of ['cst-dev-deterministic-fixture','cst-dev-alternative-fixture'])test('distinct eligible synthetic profile '+id,()=>{
 const r=inspect(fixture(id));assert.equal(r.examinerId,id);assert.equal(r.candidateSignaturesVerified,true);
 assert.equal(r.decision,'HOLD');
 for(const k of ['liveTrustEnrolled','nonceConsumed','independentExaminationProven','ownerDecisionAuthorized','liveApplyAuthorized',...Object.keys(no)])assert.equal(r[k],false);
});
const changes={
 disabled:(_o,_e,p)=>p.enabled=false,
 wrongProfile:(_o,_e,p)=>p.examinerId='cst-dev-other',
 wrongImplementation:(_o,e)=>e.examinerImplementationSha256=h(),
 wrongExaminer:(_o,e)=>e.examinerId='cst-dev-other',
 wrongObserver:o=>o.observerId='cst-dev-other',
 staleObserver:o=>o.observedAtMs=now-100000,
 expired:(_o,e)=>e.expiresAtMs=now-1,
 wrongScope:(_o,e)=>e.scopeSha256=h(),
 wrongLedger:o=>o.jobSha256=h(),
 wrongNonce:(_o,e)=>e.nonceSha256=h(),
 invalidTLS:o=>o.tlsVerified=false,
 invalidRLS:o=>o.rlsVerified=false,
 invalidFence:o=>o.databaseFenceVerified=false,
 unauthorizedResult:(_o,e)=>e.grantsResult=true,
 unauthorizedAck:(_o,e)=>e.grantsAck=true,
 nativeClaim:(_o,e)=>e.nativeOriginAuthenticated=true,
 wrongEnvironment:(_o,e)=>e.environment='PROD',
 wrongProfileDigest:(_o,e)=>e.profileSha256=h(),
 v2Observer:o=>o.kind='CST_B00106_ARCHIVAL_OBSERVER_CANDIDATE_V2',
 v2Review:(_o,e)=>e.kind='CST_B00106_ARCHIVAL_OPENCLAW_REVIEW_CANDIDATE_V2',
 wrongPurpose:(_o,e)=>e.decision='PASS',
 invalidRun:(_o,e)=>e.runId=randomUUID(),
 samePrincipal:(_o,_e,p)=>p.examinerId=p.observerId,
 alteredPin:(_o,_e,_p,x)=>x.profileSha256=h(),
 wrongKeyPin:(_o,_e,p)=>p.examinerKeySha256=h()
};
for(const [name,change] of Object.entries(changes))test('reject '+name,()=>assert.throws(()=>inspect(fixture(undefined,change)),/B00106_ARCHIVAL_OC_CANDIDATE_/));
test('reject unregistered key',()=>assert.throws(()=>inspect({...fixture(),examinerKey:randomBytes(32)}),/V3_PINNED_PROFILE_REQUIRED/));
test('reject reused key',()=>assert.throws(()=>inspect({...fixture(),examinerKey:observerKey}),/V3_PINNED_PROFILE_REQUIRED/));
test('reject bad examiner MAC',()=>{const x=fixture();x.examinerEnvelope.mac='0'.repeat(64);assert.throws(()=>inspect(x),/MAC/)});
test('reject missing pinned profile',()=>{const x=fixture();delete x.profile;assert.throws(()=>inspect(x),/V3_PINNED_PROFILE_REQUIRED/)});
test('reject examiner envelope bound to another observer even with valid MAC',()=>{const x=fixture();x.examinerEnvelope=sign({...x.examinerEnvelope.claims,observerEnvelopeSha256:h()},examinerKey);assert.throws(()=>inspect(x),/V3_EXAMINER_BINDING_REQUIRED/)});

// Keep automated DEV checks in the existing required V3 CI step.
import "./b00106-automated-review.test.mjs";

// The plan is intentionally separate from runtime consent. Isolate the
// frontend transport tests so their mock browser cannot affect V3 checks.
import {execFileSync as runNode} from 'node:child_process';
test('Owner plan UI, readback and default-off API contracts',()=>{
  const {NODE_TEST_CONTEXT: unused, ...env}=process.env;
  runNode(process.execPath,['--test','scripts/dev/b00106-recovery-plan.test.mjs',
    'scripts/dev/b00106-plan-service.test.mjs',
    'artifacts/ai-task-center/src/lib/b00106-recovery-plan.test.mjs'],
    {cwd:new URL('../../',import.meta.url),env,timeout:30000,stdio:'inherit'});
});
