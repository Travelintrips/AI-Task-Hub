// Provider-neutral V3 composition QA. Synthetic data and keys only.
// No live admission, credential, approved examiner enrollment or authority.
import assert from 'node:assert/strict';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {execFile as callback} from 'node:child_process';
import {promisify} from 'node:util';
import {inspectArchivalEvidenceCandidateV3 as inspect} from './b00106-archival-openclaw-review-candidate.mjs';
const exec=promisify(callback);
const cid=process.argv[2];
if(process.argv.length!==3||!/^[a-f0-9]{64}$/.test(cid??''))throw Error('FIXTURE_CONTAINER_REQUIRED');
const meta=JSON.parse((await exec('docker',['inspect',cid])).stdout)[0];
assert.equal(meta.Config.Labels['cst.b00106.fixture'],'archival-review-nonce-composition-only');
assert.equal(meta.HostConfig.NetworkMode,'none');
assert.equal(Object.keys(meta.HostConfig.PortBindings??{}).length,0);
assert.equal((meta.Mounts??[]).filter(x=>x.Type!=='tmpfs').length,0);
const now=Date.now(),h=()=>randomBytes(32).toString('hex'),hash=b=>createHash('sha256').update(b).digest('hex');
const base={headSha:h().slice(0,40),policySha256:h(),scopeSha256:h(),successorId:randomUUID(),archiveFileSha256:h(),journalFileSha256:h(),jobSha256:h(),eventsSha256:h(),confirmationRecordSha256:h()};
const no={nativeOriginAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false};
const bytes=c=>c.kind+'\0'+JSON.stringify(c);
const sign=(claims,key)=>({claims,mac:createHmac('sha256',key).update(bytes(claims)).digest('hex')});
function fixture({examinerId='cst-dev-deterministic-fixture',nonceSha256=h(),runId=randomUUID()}={}){
 const observerKey=randomBytes(32),examinerKey=randomBytes(32),binding={...base,nonceSha256};
 const profile={kind:'CST_B00106_ARCHIVAL_EXAMINER_PROFILE_CANDIDATE_V3',environment:'CST-DEV',policySha256:binding.policySha256,observerId:'cst-dev-observer-fixture',examinerId,examinerImplementationSha256:h(),observerKeySha256:hash(observerKey),examinerKeySha256:hash(examinerKey),enabled:true};
 const profileSha256=hash(JSON.stringify(profile));
 const o={kind:'CST_B00106_ARCHIVAL_OBSERVER_CANDIDATE_V3',environment:'CST-DEV',...binding,issuedAtMs:now-2000,expiresAtMs:now+88000,observerId:profile.observerId,observedAtMs:now-3000,eventCount:2,status:'RUNNING',archiveFiles:8,readOnly:true,tlsVerified:true,rlsVerified:true,databaseFenceVerified:true,...no,profileSha256};
 const observerEnvelope=sign(o,observerKey);
 const e={kind:'CST_B00106_ARCHIVAL_EXAMINER_CANDIDATE_V3',environment:'CST-DEV',...binding,issuedAtMs:now-1000,expiresAtMs:now+87000,profileSha256,examinerId,examinerImplementationSha256:profile.examinerImplementationSha256,runId,observerEnvelopeSha256:hash(bytes(o)+'\0'+observerEnvelope.mac),decision:'ACCEPT_ARCHIVAL_DISPOSITION_ONLY',...no};
 return {observerEnvelope,examinerEnvelope:sign(e,examinerKey),expected:{...binding,profileSha256,observerId:profile.observerId,examinerId,runId},profile,observerKey,examinerKey};
}
let writes=0;
async function consumeFixtureOnly(value){
 const v=inspect(value);
 for(const k of ['liveTrustEnrolled','nonceConsumed','independentExaminationProven','ownerDecisionAuthorized','liveApplyAuthorized',...Object.keys(no)])assert.equal(v[k],false);
 assert.equal(v.decision,'HOLD');
 assert.match(v.nonceSha256,/^[a-f0-9]{64}$/);
 assert.match(v.reviewEnvelopeSha256,/^[a-f0-9]{64}$/);
 assert.match(v.runId,/^[a-f0-9-]{36}$/);
 writes++;
 const sql="INSERT INTO archival_nonce_fixture.consumptions (purpose,nonce_sha256,run_id,receipt_sha256) VALUES ('ARCHIVAL_REVIEW_FIXTURE_ONLY','"+v.nonceSha256+"','"+v.runId+"','"+v.reviewEnvelopeSha256+"') ON CONFLICT DO NOTHING";
 const result=(await exec('docker',['exec','-i',cid,'psql','-XAt','-v','ON_ERROR_STOP=1','-U','archival_nonce_fixture','-d','postgres','-c',sql])).stdout.trim();
 assert.match(result,/^INSERT 0 [01]$/);
 return result==='INSERT 0 1';
}
const count=async()=>Number((await exec('docker',['exec','-i',cid,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres','-c','SELECT count(*) FROM archival_nonce_fixture.consumptions'])).stdout.trim());
const first=fixture();
assert.equal(await count(),0);
await assert.rejects(consumeFixtureOnly({...first,expected:{...first.expected,profileSha256:h()}}),/V3_PINNED_PROFILE_REQUIRED/);
await assert.rejects(consumeFixtureOnly({...first,examinerKey:randomBytes(32)}),/V3_PINNED_PROFILE_REQUIRED/);
assert.equal(writes,0);assert.equal(await count(),0);
console.log('V3_UNTRUSTED_PROFILE_OR_KEY_NO_WRITE=PASS');
await assert.rejects(consumeFixtureOnly({...first,examinerEnvelope:sign({...first.examinerEnvelope.claims,grantsAck:true},first.examinerKey)}),/EXACT_DEV_SCOPE/);
await assert.rejects(consumeFixtureOnly({...first,now:now+90000}),/FRESHNESS/);
assert.equal(writes,0);assert.equal(await count(),0);
console.log('V3_INVALID_OR_EXPIRED_RECEIPT_NO_WRITE=PASS');
const pair=await Promise.all([consumeFixtureOnly(first),consumeFixtureOnly(first)]);
assert.equal(pair.filter(Boolean).length,1);assert.equal(await count(),1);
console.log('V3_CONCURRENT_ONE_WINNER=PASS');
assert.equal(await consumeFixtureOnly(first),false);assert.equal(await count(),1);
console.log('V3_REPLAY_DENIED=PASS');
const alternative=fixture({examinerId:'cst-dev-alternative-fixture'});
assert.equal(await consumeFixtureOnly(alternative),true);assert.equal(await count(),2);
console.log('V3_SECOND_PROFILE_ACCEPTED_IN_FIXTURE=PASS');
const repeatedNonce=fixture({examinerId:'cst-dev-alternative-fixture',nonceSha256:first.expected.nonceSha256});
assert.equal(await consumeFixtureOnly(repeatedNonce),false);assert.equal(await count(),2);
console.log('V3_CROSS_PROFILE_NONCE_REUSE_DENIED=PASS');
const repeatedRun=fixture({examinerId:'cst-dev-alternative-fixture',runId:first.expected.runId});
assert.equal(await consumeFixtureOnly(repeatedRun),false);assert.equal(await count(),2);
console.log('V3_CROSS_PROFILE_RUN_REUSE_DENIED=PASS');
console.log('V3_LIVE_AUTHORITY_NONE=PASS');
