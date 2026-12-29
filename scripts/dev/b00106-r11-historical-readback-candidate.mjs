// Draft-only read projection using the existing scoped observer.
// No connection creation, routes, role changes, live apply, or raw lease exports.
import {r11CandidateScope} from './b00106-r11-generation3-candidate.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {requireReplacementAckObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {readRefreshConsumptionInTransaction,refreshConsumptionExpectedFromReservation} from '../../artifacts/api-server/src/lib/b00106-refresh-consumption.mjs';
const s=r11CandidateScope();
const fail=x=>{throw Error('B00106_R11_HISTORY_'+x)};
const one=q=>{if(q.rowCount!==1||q.rows?.length!==1)fail('ONE_ROW');return q.rows[0]};
const iso=x=>new Date(x).toISOString();
export const R11_HISTORY_SQL=`
WITH child AS MATERIALIZED (
 SELECT j.id::text AS id,j.status,j.owner,j.lease_until,
 encode(sha256(convert_to(j.lease_token::text,'UTF8')),'hex') AS "leaseFenceSha256",
 j.callback_id IS NULL AND j.callback_received_at IS NULL AS "callbackAbsent",
 j.result_summary IS NULL AND j.result_verified_at IS NULL AS "resultAbsent",
 encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS "r11RowSha256"
 FROM ai_task_bridge.jobs j WHERE j.id=$1::uuid AND j.source='OPENCLAW' AND j.idempotency_key=$2
 AND j.external_id=$3
), events AS MATERIALIZED (
 SELECT e.* FROM ai_task_bridge.job_events e WHERE e.job_id=$1::uuid
 ORDER BY e.received_at,e.id LIMIT 3
), event_summary AS (
 SELECT count(*)::int AS "eventCount",
 encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex') AS "r11EventsSha256",
 coalesce(jsonb_agg(jsonb_build_object('id',id::text,'eventId',event_id,'kind',kind,'sender',sender,'payload',payload,'receivedAt',received_at) ORDER BY received_at,id),'[]'::jsonb) AS events
 FROM events e
)
SELECT child.*,event_summary.*,
 (SELECT count(job_id)::int FROM ai_task_bridge.sessions WHERE job_id=$1::uuid) AS "activeSessions",
 clock_timestamp() AS "observedAt"
FROM child CROSS JOIN event_summary`;
export const R11_LEDGER_DIGEST_SQL=`
SELECT encode(sha256(convert_to(to_jsonb(l)::text,'UTF8')),'hex') AS "ledgerRowSha256"
FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE l.replacement_id=$1::uuid`;
export function inspectR11HistoricalRow(row){
 if(!row||row.id!==s.r11Id||row.status!=='RUNNING'||row.owner!=='gpt02-dev'||iso(row.lease_until)!==s.leaseExpiresAt||
 Date.parse(row.observedAt)<=Date.parse(s.leaseExpiresAt)||row.callbackAbsent!==true||row.resultAbsent!==true||
 row.eventCount!==2||row.activeSessions!==0||row.events?.length!==2||
 ![row.r11RowSha256,row.r11EventsSha256,row.leaseFenceSha256].every(x=>/^[a-f0-9]{64}$/.test(x??'')))fail('EXACT_EXPIRED_STATE');
 const [r,c]=row.events;
 if(r.id!==s.reservationReceiptId||r.kind!=='B00106_SUCCESSOR_RESERVED'||r.sender!=='cst-dev-successor-producer'||
 evidenceHash(r.payload)!==s.reservationSha256||r.payload.refreshProofSha256!==s.refreshProofSha256||
 r.payload.refreshApprovalPr!==s.consentPr||c.kind!=='JOB_CLAIMED'||c.sender!=='gpt02-dev'||
 c.payload.reservationReceiptId!==r.id||c.payload.reservationSha256!==s.reservationSha256||
 c.payload.initial!==true||c.payload.leaseFenceHash!==row.leaseFenceSha256||
 Date.parse(c.receivedAt)<Date.parse(r.receivedAt)||Date.parse(c.receivedAt)>=Date.parse(s.leaseExpiresAt))fail('EXACT_CLAIM_BINDING');
 return {reservation:r,claimId:c.id};
}
// Caller must already own the independently authenticated direct TLS client.
// This draft deliberately does NOT open or commit a transaction. The existing
// guard requires an active repeatable-read read-only transaction. It cannot
// prove generation-3 absence under the old RLS, so that field remains false.
export async function readR11HistoryInTransaction(client){
 await requireReplacementAckObserverScope(client);
 const key='b00106-successor-replacement-v1:'+s.historicalArchivedId;
 const row=one(await client.query(R11_HISTORY_SQL,[s.r11Id,key,key+':'+s.r11Id]));
 const {reservation,claimId}=inspectR11HistoricalRow(row);
 const expected=refreshConsumptionExpectedFromReservation(reservation);
 const ledger=await readRefreshConsumptionInTransaction({client,expected});
 if(ledger.independentReadback!==true||ledger.receiptId!==s.reservationReceiptId||ledger.proofSha256!==s.refreshProofSha256||
 ledger.approvalPr!==s.consentPr)fail('LEDGER_BINDING');
 const d=one(await client.query(R11_LEDGER_DIGEST_SQL,[s.r11Id]));
 if(!/^[a-f0-9]{64}$/.test(d.ledgerRowSha256??''))fail('LEDGER_DIGEST');
 return Object.freeze({kind:'B00106_R11_HISTORY_PARTIAL_READBACK_CANDIDATE',r11Id:s.r11Id,
 claimReceiptId:claimId,r11RowSha256:row.r11RowSha256,r11EventsSha256:row.r11EventsSha256,
 leaseFenceSha256:row.leaseFenceSha256,ledgerRowSha256:d.ledgerRowSha256,
 leaseExpiresAt:iso(row.lease_until),observedAt:iso(row.observedAt),eventCount:row.eventCount,
 callbackAbsent:row.callbackAbsent,resultAbsent:row.resultAbsent,activeSessions:row.activeSessions,
 scopePolicyVerified:true,transportAuthenticatedByThisModule:false,generation3AbsenceVerified:false,
 parentPredecessorVerifiedByThisModule:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,liveApplyAllowed:false});
}
