import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE,B006_RECLAIM_CALLBACK,B006_RECLAIM_INSTRUCTION_SHA} from './b00106-noeffect-reclaim.mjs';
import {readFileSync} from 'node:fs';
import {POSTNATIVE_CUSTODIAN,POSTNATIVE_OWNER,POSTNATIVE_REFRESH_CUSTODIAN,POSTNATIVE_REFRESH_OWNER,POSTNATIVE_RUN,POSTNATIVE_SOURCE,POSTNATIVE_IMMUTABLE} from './b00106-postnative-recovery.mjs';
import {V2_CUSTODIAN_KIND,V2_CUSTODIAN_EVENT_ID,V2_SCOPE} from './b00106-postnative-v2-contract.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
import {inspectB00106SignedCustodianEvent13Admission as inspect} from './b00106-v2-event13-signed-admission.mjs';
process.env.NODE_ENV='test';process.env.APP_ENV='development';
const sha=s=>createHash('sha256').update(s).digest('hex'),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),stamp=x=>new Date(x).toISOString();
const at=Date.parse('2026-12-03T16:50:00Z'),nowMs=at+620000;
const orig='abcdefab-1234-4000-8000-abcdefabcdef',second=id(102),third=id(103),sender='cst-dev-independent-source-verifier';
function legacy(){
 const row={batch_id:B006_RECLAIM_BATCH,job_key:'B001-06',id:B006_RECLAIM_BRIDGE,source:'OPENCLAW',external_id:'batch:'+B006_RECLAIM_BATCH+':job:B001-06',expected_callback_id:B006_RECLAIM_CALLBACK,batch_status:'PENDING',bridge_status:'RUNNING',owner:'gpt02-dev',callback_id:null,callback_received_at:null,result_verified_at:null,evidence:[],lease_token:third,lease_until:stamp(at-1800000)};
 const ev=[
  {id:id(1),kind:'JOB_CREATED',sender:'OPENCLAW',event_id:'created:'+B006_RECLAIM_BRIDGE,payload:{}},
  {id:id(2),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+orig,payload:{}},
  {id:id(3),kind:'B00106_NO_EFFECT_VERIFIED',sender,event_id:'verify-original',payload:{originalClaimReceiptId:id(2),originalFenceSha256:sha(orig),instructionSha256:B006_RECLAIM_INSTRUCTION_SHA,evidenceSha256:'a'.repeat(64)}},
  {id:id(4),kind:'B00106_NO_EFFECT_OWNER_APPROVED',sender:'OWNER',event_id:'owner-original',payload:{originalClaimReceiptId:id(2),custodianReceiptId:id(3),evidenceSha256:'a'.repeat(64)}},
  {id:id(5),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+second,payload:{b006NoEffectReclaim:true,originalClaimReceiptId:id(2),custodianReceiptId:id(3),ownerReceiptId:id(4),evidenceSha256:'a'.repeat(64)}},
  {id:id(6),kind:'B00106_NO_EFFECT_RETRY1_VERIFIED',sender,event_id:'verify-retry1',payload:{originalClaimReceiptId:id(2),currentClaimReceiptId:id(5),currentFenceSha256:sha(second),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256,evidenceSha256:'b'.repeat(64)}},
  {id:id(7),kind:'B00106_NO_EFFECT_RETRY1_OWNER_APPROVED',sender:'OWNER',event_id:'owner-retry1',payload:{currentClaimReceiptId:id(5),custodianReceiptId:id(6),evidenceSha256:'b'.repeat(64)}},
  {id:id(8),kind:'JOB_CLAIMED',sender:'gpt02-dev',event_id:'claimed:'+third,payload:{b006NoEffectRetry1:true,currentClaimReceiptId:id(5),custodianReceiptId:id(6),ownerReceiptId:id(7),evidenceSha256:'b'.repeat(64),successorJournalSha256:POSTNATIVE_IMMUTABLE.retry1JournalSha256}}
 ];
 const body={thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,...POSTNATIVE_IMMUTABLE,evidenceSha256:'c'.repeat(64),deviceObservedAt:stamp(at-30000)};
 ev.push({id:id(9),kind:POSTNATIVE_CUSTODIAN,sender,event_id:'b00106-postnative-verified:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-25000),payload:body});
 ev.push({id:id(10),kind:POSTNATIVE_OWNER,sender:'OWNER',event_id:'b00106-postnative-owner-approved:'+B006_RECLAIM_BRIDGE,received_at:stamp(at-10000),payload:{thirdClaimReceiptId:id(8),custodianReceiptId:id(9),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-old-owner'}});
 ev.push({id:id(11),kind:POSTNATIVE_REFRESH_CUSTODIAN,sender,event_id:'refreshed-custodian-once',received_at:stamp(at+285000),payload:{...POSTNATIVE_IMMUTABLE,previousCustodianReceiptId:id(9),previousOwnerReceiptId:id(10),thirdClaimReceiptId:id(8),thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,evidenceSha256:body.evidenceSha256,deviceObservedAt:stamp(at+280000)}});
 ev.push({id:id(12),kind:POSTNATIVE_REFRESH_OWNER,sender:'OWNER',event_id:'refreshed-owner-once',received_at:stamp(at+300000),payload:{thirdClaimReceiptId:id(8),previousOwnerReceiptId:id(10),custodianReceiptId:id(11),evidenceSha256:body.evidenceSha256,ownerId:'synthetic-renewed-owner'}});
 return {row,events:ev};
}
function fixture(){
 const {row,events}=legacy(),dir=mkdtempSync(join(tmpdir(),'b00106-event13-signed-preflight-'));
 const kp=generateKeyPairSync('ed25519'),owner=generateKeyPairSync('ed25519'),pins={};
 for(const [name,pair] of [['custodian',kp],['ownerIssuer',owner]]){
  writeFileSync(join(dir,name==='custodian'?'custodian-public.pem':'owner-issuer-public.pem'),pair.publicKey.export({format:'pem',type:'spki'}),{mode:0o600});
  pins[name]=sha(pair.publicKey.export({format:'der',type:'spki'}));
 }
 writeFileSync(join(dir,'manifest.json'),JSON.stringify({kind:'B00106_V2_CONSENT_TRUST_MANIFEST',version:1,environment:'CST-DEV',bridgeJobId:B006_RECLAIM_BRIDGE,sourceCommit:POSTNATIVE_SOURCE,spkiSha256:pins}),{mode:0o600});
 const event={
  event_id:V2_CUSTODIAN_EVENT_ID,kind:V2_CUSTODIAN_KIND,sender,
  payload:{...POSTNATIVE_IMMUTABLE,scope:V2_SCOPE,
   previousCustodianReceiptId:events[10].id,previousOwnerReceiptId:events[11].id,
   thirdClaimReceiptId:events[7].id,thirdFenceSha256:sha(third),nativeRunId:POSTNATIVE_RUN,
   evidenceSha256:events[10].payload.evidenceSha256,deviceObservedAt:stamp(nowMs-35000),
   authProof:{version:1,nonce:randomBytes(32).toString('base64url'),issuedAt:stamp(nowMs-36000),
    expiresAt:stamp(nowMs+50000),signature:''}}
 };
 const resign=()=>{event.payload.authProof.signature=sign(null,b00106V2ConsentSigningBytes('custodian',event),kp.privateKey).toString('base64url');};
 resign();
 return {row,events,event,dir,resign,
  args:()=>({row,previousEvents:events,signedEvent:event,nowMs,trustRoot:dir,trustOwnerUid:process.getuid?.()??0}),
  cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
function withFixture(fn){const f=fixture();try{return fn(f)}finally{f.cleanup()}}
import {prepareB00106V2Event13InsertPlan as prepare,
 inspectB00106V2Event13PostCommitCandidate as verifyRow,
 B00106_V2_EVENT13_ONESHOT_INSERT_SQL as SQL}
 from './b00106-v2-event13-insert-plan.mjs';

test('a real synthetic signed event produces only a five-column SQL candidate',()=>withFixture(f=>{
 const p=prepare(f.args());
 assert.equal(p.kind,'B00106_V2_EVENT13_SIGNED_INSERT_PLAN_NO_AUTHORITY');
 assert.equal(p.sql,SQL);
 assert.deepEqual(p.values.slice(0,4),[
  B006_RECLAIM_BRIDGE,V2_CUSTODIAN_EVENT_ID,V2_CUSTODIAN_KIND,sender]);
 assert.deepEqual(JSON.parse(p.values[4]),f.event.payload);
 assert.equal(p.signatureCheckedAgainstPinnedPublicKey,true);
 assert.equal(p.historicalTwelveChecked,true);
 assert.equal(p.actualEvent13Recorded,false);
 assert.equal(p.writesPerformed,0);
 for(const prop of ['signerOsPrincipalAuthenticated',
  'directTlsWriterAuthenticated','independentDbReadbackAuthenticated',
  'ownerApprovalRecorded','grantsClaim','grantsLease','grantsWorker',
  'grantsResult','grantsAck'])assert.equal(p[prop],false,prop);
 assert.match(p.releaseDecision,/^NO_GO_/);
}));
test('post-commit row must exactly match the signed candidate; still grants nothing',()=>withFixture(f=>{
 const p=prepare(f.args());
 const row={id:id(13),job_id:B006_RECLAIM_BRIDGE,
  event_id:V2_CUSTODIAN_EVENT_ID,kind:V2_CUSTODIAN_KIND,
  sender,payload:JSON.parse(p.values[4]),received_at:stamp(nowMs-500)};
 const check=verifyRow({plan:p,observedRow:row,insertedCount:1,nowMs});
 assert.equal(check.sourceOnlyRowMatches,true);
 assert.equal(check.authenticatedIndependentReader,false);
 assert.equal(check.osSignerAuthenticated,false);
 assert.equal(check.grantsClaim,false);
 assert.equal(check.grantsAck,false);
 assert.match(check.releaseDecision,/^NO_GO_/);
 for(const bad of [
  {...row,job_id:id(77)},{...row,id:'not-a-uuid'},
  {...row,event_id:'forged'}, {...row,kind:'JOB_CLAIMED'},
  {...row,sender:'OWNER'},
  {...row,payload:{...row.payload,scope:'PROD'}},
  {...row,received_at:stamp(nowMs-31000)},
  {...row,received_at:stamp(nowMs+6000)}
 ])assert.throws(()=>verifyRow({plan:p,observedRow:bad,insertedCount:1,nowMs}));
 for(const insertedCount of [0,2,true,'1',undefined])
  assert.throws(()=>verifyRow({plan:p,observedRow:row,insertedCount,nowMs}));
}));
test('falsified signatures, extra read records and stale historical evidence never create a plan',()=>withFixture(f=>{
 const good=f.event.payload.authProof.signature;
 f.event.payload.authProof.signature='A'.repeat(86);
 assert.throws(()=>prepare(f.args()),/SIGNATURE_INVALID/);
 f.event.payload.authProof.signature=good;
 assert.throws(()=>prepare({...f.args(),previousEvents:f.events.slice(1)}),
  /EXACT_TWELVE_HISTORICAL_EVENTS_REQUIRED/);
 assert.throws(()=>prepare({...f.args(),nowMs:nowMs+300000}),
  /FRESH_SIGNING_WINDOW_REQUIRED|EXPIRED/);
 assert.throws(()=>prepare({...f.args(),signedEvent:{...f.event,id:id(13)}}),
  /EXACT_EVENT13_SCOPE_REQUIRED/);
}));
test('SQL never requires SELECT, changes lease, or returns a receipt to the writer',()=>{
 assert.match(SQL,/^INSERT INTO ai_task_bridge\.job_events /);
 assert.match(SQL,/\(job_id,event_id,kind,sender,payload\)/);
 assert.match(SQL,/VALUES \(\$1::uuid,\$2::text,\$3::text,\$4::text,\$5::jsonb\)$/);
 assert.doesNotMatch(SQL,/ON CONFLICT|RETURNING/i);
 for(const word of [/RETURNING/i,/\bUPDATE\b/i,/\bDELETE\b/i,/\bSET ROLE\b/i,
  /\bSELECT\b/i,/\bGRANT\b/i,/\bSECURITY DEFINER\b/i])
  assert.doesNotMatch(SQL,word);
 const code=readFileSync(new URL('./b00106-v2-event13-insert-plan.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(code,/from ['"]pg['"]|fetch\(|execFile\(|process\.exit\(/);
});
import {inspectB00106V2LinuxEvent13SourceComposition as linuxCompose}
 from './b00106-v2-linux-event13-source-compose.mjs';
import {loadB00106V2ConsentTrust} from './b00106-postnative-v2-signed-consent.mjs';
import {canonicalJson} from './b00106-openai-solution.mjs';

const LINUX_DOMAIN='CST_DEV_B00106_LINUX_INDEPENDENT_OS_ATTESTATION_V1\n';
function linuxFixture(f){
 const verified=prepare(f.args());
 const trust=loadB00106V2ConsentTrust({root:f.dir,ownerUid:process.getuid?.()??0});
 const verifier=generateKeyPairSync('ed25519');
 const observedAt=stamp(nowMs-1000);
 const attestation={
  version:1,environment:'CST-DEV',platform:'linux',
  principal:'cst-b00106-custodian',uid:1406,
  jobId:B006_RECLAIM_BRIDGE,eventId:'B00106_V2_CUSTODIAN_EVENT13',
  purpose:'CST_DEV_B00106_EVENT13_LINUX_CUSTODY_ONLY_V1',
  sourceSha256:sha(trust.sourceCommit),
  payloadSha256:verified.signedPayloadSha256,
  custodianKeySha256:sha(trust.publicKeys.custodian.export({format:'der',type:'spki'})),
  nonce:randomBytes(32).toString('base64url'),
  observedAt,expiresAt:stamp(nowMs+45000)
 };
 const resign=()=>sign(null,Buffer.from(LINUX_DOMAIN+canonicalJson(attestation)+'\n'),verifier.privateKey)
    .toString('base64url');
 return {attestation,resign,verifier,
  args:()=>({...f.args(),attestation,signature:resign(),
   verifierPublicPem:verifier.publicKey.export({format:'pem',type:'spki'}),
   expectedVerifierKeySha256:sha(verifier.publicKey.export({format:'der',type:'spki'})),
   expectedPrincipal:'cst-b00106-custodian',expectedUid:1406})};
}
test('Linux verifier binds exact signed event13 and already pinned source without Windows, still NO_GO',()=>withFixture(f=>{
 const witness=linuxFixture(f),proof=linuxCompose(witness.args());
 assert.equal(proof.kind,'B00106_LINUX_EVENT13_DUAL_SOURCE_PRECHECK_ONLY');
 assert.equal(proof.separateEd25519ProofsChecked,true);
 assert.equal(proof.bridgeJobId,B006_RECLAIM_BRIDGE);
 assert.equal(proof.sourceCommitSha256,sha(POSTNATIVE_SOURCE));
 assert.equal(proof.event13SignedPayloadSha256,prepare(f.args()).signedPayloadSha256);
 for(const key of ['hostIdentityIndependentlyAuthenticated',
  'pinnedLinuxVerifierEnrollmentAuthenticated','noncePersisted',
  'custodianPrivateKeyPossessionAuthenticatedByOs',
  'independentTlsDbWriterAuthenticated',
  'independentPostCommitReaderAuthenticated','actualEvent13Recorded',
  'ownerApprovalRecorded','grantsClaim','grantsWorker','grantsAck'])
  assert.equal(proof[key],false,key);
 assert.equal(proof.writesPerformed,0);
 assert.match(proof.releaseDecision,/^NO_GO_/);
}));
test('Linux-event13 composition rejects wrong principal, wrong source hash, wrong payload and replay domain',()=>withFixture(f=>{
 const witness=linuxFixture(f),args=witness.args();
 assert.throws(()=>linuxCompose({...args,expectedUid:1407}),/PRINCIPAL/);
 witness.attestation.sourceSha256='c'.repeat(64);
 assert.throws(()=>linuxCompose(witness.args()),/HASH_BINDING/);
 witness.attestation.sourceSha256=sha(POSTNATIVE_SOURCE);
 witness.attestation.payloadSha256='f'.repeat(64);
 assert.throws(()=>linuxCompose(witness.args()),/HASH_BINDING/);
 witness.attestation.payloadSha256=prepare(f.args()).signedPayloadSha256;
 witness.attestation.nonce=f.event.payload.authProof.nonce;
 assert.throws(()=>linuxCompose(witness.args()),/INDEPENDENT_NONCE_DOMAIN_REQUIRED/);
}));
test('Linux-event13 composition rejects forged independent key and stale attestation',()=>withFixture(f=>{
 const witness=linuxFixture(f);
 const wrong=generateKeyPairSync('ed25519').publicKey;
 assert.throws(()=>linuxCompose({...witness.args(),
  verifierPublicPem:wrong.export({format:'pem',type:'spki'})}),/INDEPENDENT_KEY_PIN/);
 witness.attestation.observedAt=stamp(nowMs-120000);
 assert.throws(()=>linuxCompose(witness.args()),/FRESHNESS/);
 witness.attestation.observedAt=stamp(nowMs-1000);
 witness.attestation.platform='windows';
 assert.throws(()=>linuxCompose(witness.args()),/SCOPE/);
}));
