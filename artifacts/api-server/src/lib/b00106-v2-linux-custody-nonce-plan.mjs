// B001-06 Linux migration: PURE nonce/transaction proposal, no persistence.
// This is not signer enrollment, OS authentication, or a live writer grant.
// The separate executable adapter is limited to disposable PostgreSQL tests.
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {b00106V2ConsentSigningBytes} from './b00106-postnative-v2-signed-consent.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {V2_CUSTODIAN_EVENT_ID,V2_CUSTODIAN_KIND} from './b00106-postnative-v2-contract.mjs';
import {B00106_V2_EVENT13_ONESHOT_INSERT_SQL} from './b00106-v2-event13-insert-plan.mjs';
import {
 B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN,
 B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE
} from './b00106-v2-linux-custody-attestation.mjs';
import {
 inspectB00106V2LinuxEnrollmentSchema,b00106V2LinuxEnrollmentSha256
} from './b00106-v2-linux-enrollment.mjs';

const fail=x=>{throw Error('B00106_LINUX_CUSTODY_NONCE_PLAN_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const exact=(x,fields)=>x&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).sort().join('|')===fields.slice().sort().join('|');
const ATTESTATION_FIELDS=Object.freeze([
 'version','environment','platform','principal','uid','jobId','eventId','purpose',
 'sourceSha256','payloadSha256','custodianKeySha256','nonce','observedAt','expiresAt',
 'hostIdentitySha256','enrollmentSha256'
]);
const candidates=new WeakMap();
export const B00106_LINUX_CUSTODY_NONCE_PROPOSED_TABLE=
 'ai_task_bridge.b00106_linux_custody_nonce_consumptions';
export const B00106_LINUX_CUSTODY_NONCE_FIELDS=Object.freeze([
 'jobId','eventId','purpose','nonceSha256','attestationSha256','payloadSha256',
 'eventPayloadSha256','sourceSha256','custodianKeySha256','verifierKeySha256',
 'hostIdentitySha256','enrollmentSha256','principal','uid','observedAt','expiresAt',
 'attestationJson','attestationSignature','enrollmentJson'
]);
export const B00106_LINUX_CUSTODY_NONCE_COLUMNS=Object.freeze([
 'job_id','event_id','purpose','nonce_sha256','attestation_sha256','payload_sha256',
 'event_payload_sha256','source_sha256','custodian_key_sha256','verifier_key_sha256',
 'host_identity_sha256','enrollment_sha256','principal','uid','observed_at','expires_at',
 'attestation_json','attestation_signature','enrollment_json'
]);
export const B00106_LINUX_CUSTODY_NONCE_INSERT_SQL=
 'INSERT INTO '+B00106_LINUX_CUSTODY_NONCE_PROPOSED_TABLE+' ('+
 B00106_LINUX_CUSTODY_NONCE_COLUMNS.join(',')+') VALUES ('+
 B00106_LINUX_CUSTODY_NONCE_FIELDS.map((field,i)=>'$'+(i+1)+
  (field==='jobId'?'::uuid':field==='uid'?'::bigint':
   ['observedAt','expiresAt'].includes(field)?'::timestamptz':'::text')).join(',')+')';

function checkedEvent(plan){
 // Neither a kind tag nor boolean fields authenticate arbitrary SQL/data.
 if(!plan||plan.sql!==B00106_V2_EVENT13_ONESHOT_INSERT_SQL||
    !Array.isArray(plan.values)||plan.values.length!==5||
    plan.values[0]!==B006_RECLAIM_BRIDGE||plan.values[1]!==V2_CUSTODIAN_EVENT_ID||
    plan.values[2]!==V2_CUSTODIAN_KIND||
    plan.values[3]!=='cst-dev-independent-source-verifier'||
    typeof plan.values[4]!=='string')fail('EXACT_EVENT_INSERT_REQUIRED');
 let payload;
 try{payload=JSON.parse(plan.values[4])}catch{fail('CANONICAL_EVENT_PAYLOAD_REQUIRED')}
 if(!payload||typeof payload!=='object'||Array.isArray(payload)||
    canonicalJson(payload)!==plan.values[4]||
    payload.scope!=='CST-DEV-B00106-POSTNATIVE-V2')
  fail('CANONICAL_EVENT_PAYLOAD_REQUIRED');
 const proof=payload.authProof;
 if(typeof proof?.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(proof.signature)||
    Buffer.from(proof.signature,'base64url').length!==64||
    Buffer.from(proof.signature,'base64url').toString('base64url')!==proof.signature)
  fail('CANONICAL_EVENT_SIGNATURE_REQUIRED');
 const event={event_id:plan.values[1],kind:plan.values[2],sender:plan.values[3],payload};
 const signedPayloadSha256=sha(b00106V2ConsentSigningBytes('custodian',event));
 const eventPayloadSha256=sha(plan.values[4]);
 if(plan.signedPayloadSha256!==signedPayloadSha256||
    plan.canonicalPayloadSha256!==eventPayloadSha256)
  fail('EVENT_DIGEST_MISMATCH');
 return {event,values:Object.freeze(plan.values.slice()),signedPayloadSha256,eventPayloadSha256};
}

/**
 * Source-only binding of a V2 Linux statement to exact event13 signing bytes
 * and independently loaded enrollment configuration. This function does NOT
 * verify either signature, observe a host, read a database, or grant anything.
 * The root caller must first use the existing signature/lineage verifiers.
 * Nonce hash is SHA256 of the DECODED 32 bytes, not its base64url text.
 */
export function prepareB00106V2LinuxCustodyNonceRecord({
 plan,attestation,signature,enrollment,enrollmentSha256
}={}){
 const configuration=inspectB00106V2LinuxEnrollmentSchema(enrollment);
 const configHash=b00106V2LinuxEnrollmentSha256(configuration);
 if(!hex(enrollmentSha256)||enrollmentSha256!==configHash)
  fail('ENROLLMENT_DIGEST_MISMATCH');
 const checked=checkedEvent(plan);
 if(typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature)||
    Buffer.from(signature,'base64url').length!==64||
    Buffer.from(signature,'base64url').toString('base64url')!==signature)
  fail('CANONICAL_ATTESTATION_SIGNATURE_REQUIRED');
 if(!exact(attestation,ATTESTATION_FIELDS)||attestation.version!==2||
    attestation.environment!=='CST-DEV'||attestation.platform!=='linux'||
    attestation.jobId!==B006_RECLAIM_BRIDGE||
    attestation.eventId!=='B00106_V2_CUSTODIAN_EVENT13'||
    attestation.purpose!==B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE)
  fail('EXACT_ENROLLED_ATTESTATION_V2_REQUIRED');
 if(attestation.sourceSha256!==sha(POSTNATIVE_SOURCE)||
    attestation.payloadSha256!==checked.signedPayloadSha256||
    attestation.custodianKeySha256!==configuration.custodianKeySha256||
    attestation.hostIdentitySha256!==configuration.hostIdentitySha256||
    attestation.enrollmentSha256!==configHash||
    attestation.principal!==configuration.principal||attestation.uid!==configuration.uid)
  fail('SIGNED_ATTESTATION_BINDING_MISMATCH');
 const nonce=attestation.nonce;
 if(typeof nonce!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(nonce)||
    Buffer.from(nonce,'base64url').length!==32||
    Buffer.from(nonce,'base64url').toString('base64url')!==nonce||
    nonce===checked.event.payload.authProof.nonce)
  fail('DISTINCT_CANONICAL_CUSTODY_NONCE_REQUIRED');
 if(!iso(attestation.observedAt)||!iso(attestation.expiresAt)||
    Date.parse(attestation.expiresAt)<=Date.parse(attestation.observedAt)||
    Date.parse(attestation.expiresAt)-Date.parse(attestation.observedAt)>90000)
  fail('BOUNDED_POSITIVE_ATTESTATION_WINDOW_REQUIRED');
 const record=Object.freeze({
  jobId:B006_RECLAIM_BRIDGE,eventId:V2_CUSTODIAN_EVENT_ID,
  purpose:B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE,
  nonceSha256:sha(Buffer.from(nonce,'base64url')),
  attestationSha256:sha(Buffer.from(B00106_LINUX_ENROLLED_ATTESTATION_DOMAIN+
   canonicalJson(attestation)+'\n','utf8')),
  payloadSha256:checked.signedPayloadSha256,
  eventPayloadSha256:checked.eventPayloadSha256,sourceSha256:sha(POSTNATIVE_SOURCE),
  custodianKeySha256:configuration.custodianKeySha256,
  verifierKeySha256:configuration.verifierKeySha256,
  hostIdentitySha256:configuration.hostIdentitySha256,enrollmentSha256:configHash,
  principal:configuration.principal,uid:configuration.uid,
  observedAt:attestation.observedAt,expiresAt:attestation.expiresAt,
  attestationJson:canonicalJson(attestation),attestationSignature:signature,
  enrollmentJson:canonicalJson(configuration)
 });
 const candidate=Object.freeze({
  kind:'B00106_LINUX_CUSTODY_NONCE_TRANSACTION_PROPOSAL_ONLY',
  record,eventSql:B00106_V2_EVENT13_ONESHOT_INSERT_SQL,eventValues:checked.values,
  nonceSql:B00106_LINUX_CUSTODY_NONCE_INSERT_SQL,
  nonceValues:Object.freeze(B00106_LINUX_CUSTODY_NONCE_FIELDS.map(k=>record[k])),
  sourceBindingsChecked:true,signaturesAuthenticatedHere:false,
  hostIdentityAuthenticated:false,privateKeyCustodyAuthenticated:false,
  databaseAuthenticated:false,noncePersisted:false,event13Written:false,
  liveLedgerScopeApproved:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_LIVE_NONCE_SCHEMA_AUTHORITY_AND_HOST_CUSTODY_REQUIRED'
 });
 candidates.set(candidate,Object.freeze({record,eventValues:checked.values,
  nonceValues:candidate.nonceValues}));
 return candidate;
}

// An ordinary JSON object with copied kind/boolean fields is not a candidate
// produced in this process. Even a real candidate has NO live authority.
export function requireB00106V2LinuxCustodyNonceCandidate(candidate){
 const bound=candidates.get(candidate);
 if(!bound||candidate.record!==bound.record||candidate.eventValues!==bound.eventValues||
    candidate.nonceValues!==bound.nonceValues||
    candidate.eventSql!==B00106_V2_EVENT13_ONESHOT_INSERT_SQL||
    candidate.nonceSql!==B00106_LINUX_CUSTODY_NONCE_INSERT_SQL)
  fail('LOCAL_SOURCE_CANDIDATE_REQUIRED');
 // The retained flat records/arrays and payload string are immutable.
 return bound;
}


/** Pure dual-row reconciliation. A caller must independently authenticate its
 * reader and DB clock. FK existence alone does not bind a fabricated payload.
 * An expired but matching durable row is historical evidence, never admission.
 */
export function inspectB00106V2LinuxCustodyNoncePostCommit({
 candidate,observedNonceRow,observedEventRow,nowMs
}={}){
 const bound=requireB00106V2LinuxCustodyNonceCandidate(candidate),r=bound.record;
 if(!Number.isSafeInteger(nowMs)||nowMs<=0||
    !exact(observedNonceRow,[...B00106_LINUX_CUSTODY_NONCE_COLUMNS,'consumed_at']))
  fail('EXACT_NONCE_READBACK_AND_CLOCK_REQUIRED');
 for(let i=0;i<B00106_LINUX_CUSTODY_NONCE_FIELDS.length;i++){
  const field=B00106_LINUX_CUSTODY_NONCE_FIELDS[i],expected=r[field];
  let actual=observedNonceRow[B00106_LINUX_CUSTODY_NONCE_COLUMNS[i]];
  // pg returns int8 as text; JSONB readers may return the same bounded UID as number.
  if(field==='uid'&&typeof actual==='string'&&/^[1-9][0-9]*$/.test(actual))actual=Number(actual);
  if(['observedAt','expiresAt'].includes(field)?(typeof actual!=='string'||Date.parse(actual)!==Date.parse(expected)):actual!==expected)
   fail('NONCE_ROW_BINDING_MISMATCH');
 }
 const event=observedEventRow;
 if(!event||typeof event.id!=='string'||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(event.id)||
    event.job_id!==bound.eventValues[0]||event.event_id!==bound.eventValues[1]||
    event.kind!==bound.eventValues[2]||event.sender!==bound.eventValues[3]||
    canonicalJson(event.payload)!==bound.eventValues[4])
  fail('EVENT_ROW_BINDING_MISMATCH');
 const consumed=Date.parse(observedNonceRow.consumed_at),received=Date.parse(event.received_at);
 const observed=Date.parse(r.observedAt),expires=Date.parse(r.expiresAt);
 if(!Number.isFinite(consumed)||!Number.isFinite(received)||
    consumed<observed-5000||consumed>=expires||
    consumed>nowMs+5000||received>nowMs+5000)
  fail('RECORDED_DATABASE_TIME_INVALID');
 const proof=JSON.parse(bound.eventValues[4]).authProof;
 const freshAtReadback=expires>nowMs&&Date.parse(proof.expiresAt)>nowMs&&
  nowMs-received<=30000&&nowMs-consumed<=90000;
 return Object.freeze({
  kind:'B00106_LINUX_CUSTODY_DUAL_ROW_SOURCE_COMPARISON_ONLY',
  rowContentsMatch:true,freshAtReadback,
  status:freshAtReadback?'FRESH_MATCH_SOURCE_ONLY':'EXPIRED_POSTCOMMIT_NO_GO',
  databaseReaderAuthenticated:false,hostIdentityAuthenticated:false,
  privateKeyCustodyAuthenticated:false,liveLedgerScopeApproved:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_AUTHENTICATED_READER_AND_LIVE_AUTHORITY_REQUIRED'
 });
}
