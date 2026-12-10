// CST-DEV B001-06: one narrowly scoped event13 INSERT *candidate*.
// A real caller MUST separately authenticate an independent signer OS principal
// (Linux is permitted; Windows is not mandatory), an expiring direct-TLS LOGIN
// writer, and a distinct read-only post-COMMIT reader.
// This module does no IO, accepts no browser data and never issues a claim,
// owner consent, worker, result, ACK, or PROD release.
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {inspectB00106SignedCustodianEvent13Admission}
 from './b00106-v2-event13-signed-admission.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {V2_CUSTODIAN_EVENT_ID,V2_CUSTODIAN_KIND}
 from './b00106-postnative-v2-contract.mjs';

const deny=code=>{throw Error('B00106_V2_EVENT13_INSERT_PLAN_'+code)};
const uuid=v=>typeof v==='string'&&
 /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const digest=v=>createHash('sha256').update(v).digest('hex');

// Deliberately no RETURNING (the column-only writer may NOT SELECT), no
// UPDATE and no privileged function. The unique event_id is the replay fence.
// An INSERT-only role must NOT use ON CONFLICT: PostgreSQL requires extra
// arbiter SELECT privileges in this setup. A duplicate instead raises 23505.
// An authenticated independent reader MUST verify the actual row after commit.
export const B00106_V2_EVENT13_ONESHOT_INSERT_SQL=
 'INSERT INTO ai_task_bridge.job_events '+
 '(job_id,event_id,kind,sender,payload) '+
 'VALUES ($1::uuid,$2::text,$3::text,$4::text,$5::jsonb)';

export function prepareB00106V2Event13InsertPlan({
 row,previousEvents,signedEvent,nowMs,trustRoot,trustOwnerUid
}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)
  deny('TRUSTED_DB_CLOCK_REQUIRED');
 const verified=inspectB00106SignedCustodianEvent13Admission({
  row,previousEvents,signedEvent,nowMs,
  ...(trustRoot===undefined?{}:{trustRoot}),
  ...(trustOwnerUid===undefined?{}:{trustOwnerUid})
 });
 if(verified.kind!=='B00106_SIGNED_CUSTODIAN_EVENT13_SOURCE_PRECHECK_ONLY'||
    verified.custodianEd25519SignatureVerified!==true||
    verified.rootPinnedIndependentPublicKeysVerified!==true||
    verified.historicalLineageChecked!==true||
    verified.actualEvent13Recorded!==false||
    verified.grantsClaim!==false)
  deny('SOURCE_AND_SIGNATURE_NOT_VERIFIED');
 if(signedEvent?.event_id!==V2_CUSTODIAN_EVENT_ID||
    signedEvent?.kind!==V2_CUSTODIAN_KIND||
    signedEvent?.sender!=='cst-dev-independent-source-verifier'||
    signedEvent?.payload?.authProof?.signature===undefined)
  deny('EXACT_EVENT13_REQUIRED');
 const payloadJson=canonicalJson(signedEvent.payload);
 // Only the five columns granted to the dormant event13 writer. No
 // arbitrary table, role, lease ID, event kind or SQL is caller-provided.
 const values=Object.freeze([
  B006_RECLAIM_BRIDGE,signedEvent.event_id,signedEvent.kind,
  signedEvent.sender,payloadJson
 ]);
 return Object.freeze({
  kind:'B00106_V2_EVENT13_SIGNED_INSERT_PLAN_NO_AUTHORITY',
  sql:B00106_V2_EVENT13_ONESHOT_INSERT_SQL,values,
  bridgeJobId:B006_RECLAIM_BRIDGE,
  eventId:V2_CUSTODIAN_EVENT_ID,
  signedPayloadSha256:verified.custodianSigningPayloadSha256,
  trustManifestSha256:verified.trustManifestSha256,
  pinnedCustodianKeySha256:verified.pinnedCustodianKeySha256,
  canonicalPayloadSha256:digest(payloadJson),
  signatureCheckedAgainstPinnedPublicKey:true,
  historicalTwelveChecked:true,
  signerOsPrincipalAuthenticated:false,
  directTlsWriterAuthenticated:false,
  independentDbReadbackAuthenticated:false,
  actualEvent13Recorded:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsLease:false,
  grantsWorker:false,grantsResult:false,grantsAck:false,
  writesPerformed:0,releaseDecision:'NO_GO_OS_WRITER_AND_POSTCOMMIT_READER_REQUIRED'
 });
}

// A response from PostgreSQL must be checked after COMMIT by a different
// least-privilege reader. This pure comparison does NOT authenticate the
// supplied row or its reader, and cannot convert a failed INSERT into PASS.
export function inspectB00106V2Event13PostCommitCandidate({
 plan,observedRow,insertedCount,nowMs
}={}){
 if(plan?.kind!=='B00106_V2_EVENT13_SIGNED_INSERT_PLAN_NO_AUTHORITY'||
    plan.sql!==B00106_V2_EVENT13_ONESHOT_INSERT_SQL||
    !Array.isArray(plan.values)||plan.values.length!==5||
    plan.values[0]!==B006_RECLAIM_BRIDGE||
    plan.values[1]!==V2_CUSTODIAN_EVENT_ID||
    plan.values[2]!==V2_CUSTODIAN_KIND||
    insertedCount!==1||!Number.isSafeInteger(nowMs)||nowMs<=0)
  deny('UNVERIFIED_INSERT_COUNT_OR_PLAN');
 if(!observedRow||!uuid(observedRow.id)||
    observedRow.job_id!==plan.values[0]||
    observedRow.event_id!==plan.values[1]||
    observedRow.kind!==plan.values[2]||
    observedRow.sender!==plan.values[3]||
    canonicalJson(observedRow.payload)!==plan.values[4])
  deny('INDEPENDENT_ROW_CONTENT_MISMATCH');
 const received=Date.parse(observedRow.received_at);
 if(!Number.isFinite(received)||received>nowMs+5000||
    nowMs-received>30000)
  deny('ROW_TIMESTAMP_STALE_OR_FUTURE');
 return Object.freeze({
  kind:'B00106_V2_EVENT13_POSTCOMMIT_SHAPE_CHECK_ONLY',
  eventId:V2_CUSTODIAN_EVENT_ID,
  eventReceiptId:observedRow.id,
  signedPayloadSha256:plan.signedPayloadSha256,
  sourceOnlyRowMatches:true,
  authenticatedIndependentReader:false,
  osSignerAuthenticated:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsLease:false,
  grantsWorker:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO_INDEPENDENT_READER_AND_OS_CUSTODY_REQUIRED'
 });
}
