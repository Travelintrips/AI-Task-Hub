// Dedicated generation-3 consumed-ledger readback. No V1/V2 alias, write,
// credential grant or runtime activation. Caller owns authenticated observer.
import {generation3Identity} from './b00106-generation3-atomic-reservation.mjs';
import {CLICK_KIND} from './b00106-generation3-click-review.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {requireGeneration3ObserverScope} from './b00106-successor-observer-scope.mjs';
const i=generation3Identity(),deny=x=>{throw Error('B00106_G3_LEDGER_'+x)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const at=x=>new Date(x).getTime();
const grant={grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const kmap={proofSha256:'refreshProofSha256',manifestSha256:'authorizationManifestSha256',priorConfirmationRecordSha256:'priorConfirmationRecordSha256',
 candidateSha:'candidateSha',mergeSha:'mergeSha',approvalHead:'refreshApprovalHead',approvalPr:'refreshApprovalPr',reviewId:'refreshReviewId',ownerId:'refreshOwnerId',
 priorDispositionEventId:'priorDispositionEventId',priorDispositionSha256:'priorDispositionSha256',authorizationScope:'authorizationScope',
 maxReservations:'maxReservations',maxInitialClaims:'maxInitialClaims',maxFailures:'maxFailures',maxRecoveryClaims:'maxRecoveryClaims',maxSolutions:'maxSolutions',
 maxResults:'maxResults',maxFinalAcks:'maxFinalAcks',maxAcceptances:'maxAcceptances',globalWorkers:'globalWorkers',productionChanges:'productionChanges'};
export const G3_CONSUMED_LEDGER_SQL=`
SELECT l.replacement_id::text AS "replacementId",l.receipt_id::text AS "receiptId",l.proof_domain AS "proofDomain",l.proof_sha256 AS "proofSha256",
 l.manifest_sha256 AS "manifestSha256",l.prior_confirmation_sha256 AS "priorConfirmationRecordSha256",l.candidate_sha AS "candidateSha",l.merge_sha AS "mergeSha",
 l.approval_head AS "approvalHead",l.approval_pr AS "approvalPr",l.review_id AS "reviewId",l.owner_id AS "ownerId",l.reviewed_at AS "reviewedAt",l.deadline,l.consumed_at AS "consumedAt",
 l.authorization_scope AS "authorizationScope",l.max_reservations AS "maxReservations",l.max_initial_claims AS "maxInitialClaims",l.max_failures AS "maxFailures",
 l.max_recovery_claims AS "maxRecoveryClaims",l.max_solutions AS "maxSolutions",l.max_results AS "maxResults",l.max_final_acks AS "maxFinalAcks",l.max_acceptances AS "maxAcceptances",
 l.global_workers AS "globalWorkers",l.production_changes AS "productionChanges",l.prior_disposition_event_id::text AS "priorDispositionEventId",l.prior_disposition_sha256 AS "priorDispositionSha256",
 d.job_id::text AS "dispositionJobId",d.kind AS "dispositionKind",d.sender AS "dispositionSender",d.payload AS "dispositionPayload",
 encode(sha256(convert_to(d.payload::text,'UTF8')),'hex') AS "actualDispositionSha256",
 old.receipt_id::text AS "priorReceiptId",old.proof_sha256 AS "priorProofSha256",old.approval_pr AS "priorApprovalPr",old.approval_head AS "priorApprovalHead",
 encode(sha256(convert_to((to_jsonb(old)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex') AS "priorLedgerSha256",
 jsonb_build_object('id',e.id::text,'eventId',e.event_id,'kind',e.kind,'sender',e.sender,'receivedAt',e.received_at,'payload',e.payload) AS reservation
 FROM ai_task_bridge.b00106_replacement_refresh_consumption l
 JOIN ai_task_bridge.job_events e ON e.id=l.receipt_id AND e.job_id=l.replacement_id
 JOIN ai_task_bridge.job_events d ON d.id=l.prior_disposition_event_id
 JOIN ai_task_bridge.b00106_replacement_refresh_consumption old ON old.replacement_id='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a'
 WHERE l.replacement_id='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92'`;
function inspectConsumed(row,expectedReservationSha256,fixtureOnly){
 const e=row?.reservation,p=e?.payload,d=row?.dispositionPayload;
 if(!row||!p||!d||!sha(expectedReservationSha256)||evidenceHash(p)!==expectedReservationSha256||
 row.replacementId!==i.bridgeJobId||row.receiptId!==e.id||row.proofDomain!==CLICK_KIND||p.refreshProofDomain!==CLICK_KIND||
 p.generation!==3||p.version!==3||p.scope!=='CST-DEV-B00106-GENERATION3-REFRESH'||
 p.bridgeJobId!==i.bridgeJobId||p.parentBridgeId!==i.parentBridgeId||p.archivedSuccessorId!==i.archivedSuccessorId||
 p.idempotencyKey!==i.idempotencyKey||p.externalId!==i.externalId||e.eventId!==i.reservationEventId||e.kind!=='B00106_SUCCESSOR_RESERVED'||e.sender!=='cst-dev-successor-producer'||
 row.dispositionJobId!==i.archivedSuccessorId||row.dispositionKind!=='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION'||row.dispositionSender!=='cst-dev-successor-reconciler'||
 d.kind!=='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION_V1'||d.r11Id!==i.archivedSuccessorId||d.nextId!==i.bridgeJobId||d.administrativeOnly!==true||d.commandExecuted!==false||d.fixtureOnly!==fixtureOnly||
 row.actualDispositionSha256!==row.priorDispositionSha256||row.priorReceiptId!==p.priorReservationReceiptId||
 row.priorProofSha256!==p.priorRefreshProofSha256||row.priorLedgerSha256!==p.priorR11LedgerSha256||Number(row.priorApprovalPr)!==549||
 Number(row.approvalPr)===549||row.approvalHead===row.priorApprovalHead||Number(row.ownerId)!==343134351)deny('EXACT_PAIR');
 for(const [k,v] of Object.entries(kmap)){
  const a=['approvalPr','reviewId','ownerId'].includes(k)?String(row[k]):row[k],b=['approvalPr','reviewId','ownerId'].includes(k)?String(p[v]):p[v];
  if(a!==b)deny('PAYLOAD_DRIFT');
 }
 if(Object.keys(grant).some(k=>p[k]!==false||d[k]!==false)||row.globalWorkers!==false||row.productionChanges!==false||
 Object.keys(kmap).filter(k=>k.startsWith('max')).some(k=>row[k]!==1)||
 ![at(row.reviewedAt),at(row.deadline),at(row.consumedAt),at(e.receivedAt)].every(Number.isFinite)||
 at(row.reviewedAt)!==at(p.refreshReviewedAt)||at(row.deadline)!==at(p.refreshDeadline)||
 at(row.deadline)>at(row.reviewedAt)+14400000||at(row.consumedAt)<at(row.reviewedAt)||at(row.consumedAt)>=at(row.deadline)||
 Math.abs(at(e.receivedAt)-at(row.consumedAt))>5000)deny('WINDOW_OR_SCOPE');
 const result=Object.fromEntries(['replacementId','receiptId','proofDomain',...Object.keys(kmap)].map(k=>[k,row[k]]));
 return Object.freeze({...result,approvalPr:Number(row.approvalPr),ownerId:Number(row.ownerId),reviewId:String(row.reviewId),
 reviewedAt:new Date(row.reviewedAt).toISOString(),deadline:new Date(row.deadline).toISOString(),consumedAt:new Date(row.consumedAt).toISOString(),
 reservationSha256:expectedReservationSha256,structuralOnly:true,independentDbAuthenticated:false,...grant});
}
export function inspectGeneration3ConsumedLedger(row,expectedReservationSha256){return inspectConsumed(row,expectedReservationSha256,false)}
// The separate fixture path can never accept a production-shaped disposition.
export function inspectGeneration3FixtureConsumption(row,expectedReservationSha256){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.APP_ENV!=='development'||process.env.B00106_GENERATION3_LIFECYCLE_FIXTURE!=='true'||process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true')deny('DISPOSABLE_ONLY');
 return inspectConsumed(row,expectedReservationSha256,true);
}
export async function readGeneration3ConsumptionInTransaction(client,expectedReservationSha256){
 await requireGeneration3ObserverScope(client);
 const q=await client.query("SELECT c.relrowsecurity AND c.relforcerowsecurity AS rls,has_table_privilege(current_user,c.oid,'SELECT') AS sel,has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER,MAINTAIN') AS extra FROM pg_class c WHERE c.oid='ai_task_bridge.b00106_replacement_refresh_consumption'::regclass");
 if(q.rowCount!==1||q.rows[0]?.rls!==true||q.rows[0]?.sel!==true||q.rows[0]?.extra!==false)deny('LEDGER_READ_ONLY');
 const r=await client.query(G3_CONSUMED_LEDGER_SQL);
 if(r.rowCount!==1||r.rows?.length!==1)deny('EXACT_CONSUMPTION');
 return Object.freeze({...inspectGeneration3ConsumedLedger(r.rows[0],expectedReservationSha256),scopePolicyVerified:true,ledgerRlsVerified:true});
}
