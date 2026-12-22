// Fixed G3 observer port (source only until reviewed deployment).
// No caller-selected identity, write, consent grant, raw lease, or credential.
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {generation3ObserverConfigured,generation3ObserverReviewSettings} from '../../artifacts/api-server/src/lib/b00106-successor-runtime-gate.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {r11CandidateScope,R11_SCOPE_SHA} from './b00106-r11-generation3-candidate.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {requireGeneration3ObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {readRefreshConsumptionInTransaction,refreshConsumptionExpectedFromReservation} from '../../artifacts/api-server/src/lib/b00106-refresh-consumption.mjs';
import {B00106_PREDECESSOR_SQL,B00106_PREDECESSOR_BRIDGE,inspectB00106SuccessorPredecessor} from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {ARCHIVED_JOB_SQL,ARCHIVED_EVENTS_SQL} from './b00106-replacement-archive-reader.mjs';
const s=r11CandidateScope(),batch='cca69bba-0582-474b-aec8-1c478afbf09e';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const deny=x=>{throw Error('B00106_GENERATION3_DB_READ_'+x)};
const one=q=>{if(q.rowCount!==1||q.rows?.length!==1)deny('ONE_ROW');return q.rows[0]};
const at=x=>new Date(x).getTime();
const grants=Object.freeze({grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
export const DISPOSITION_STATE_SQL=`
SELECT j.id::text AS id,j.status,j.owner,j.lease_until,
 j.callback_id IS NULL AND j.callback_received_at IS NULL AS "callbackAbsent",
 j.result_verified_at IS NULL AS "resultVerifiedAbsent",j.result_summary AS "summary",
 encode(sha256(convert_to(j.lease_token::text,'UTF8')),'hex') AS "leaseFenceSha256",
 encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') AS "rowSha256",
 (SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=j.id) AS "eventCount",
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id::text,'kind',e.kind,'eventId',e.event_id,'sender',e.sender,'payload',e.payload,'receivedAt',e.received_at) ORDER BY e.received_at,e.id),'[]'::jsonb)
  FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=j.id ORDER BY received_at,id LIMIT 4)e) AS events,
 (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex')
  FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=j.id ORDER BY received_at,id LIMIT 2)e) AS "firstTwoSha256",
 (SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(e) ORDER BY received_at,id)::text,'[]'),'UTF8')),'hex')
  FROM (SELECT * FROM ai_task_bridge.job_events WHERE job_id=j.id ORDER BY received_at,id LIMIT 4)e) AS "archiveHistorySha256",
 (SELECT encode(sha256(convert_to(e.payload::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e
  WHERE e.job_id=j.id AND e.kind='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION' ORDER BY received_at,id LIMIT 1) AS "dispositionSha256",
 (SELECT count(job_id)::int FROM ai_task_bridge.sessions WHERE job_id=j.id) AS "priorSessionCount",
 clock_timestamp() AS "observedAt"
FROM ai_task_bridge.jobs j WHERE j.id=$1::uuid AND j.source='OPENCLAW' AND j.idempotency_key=$2 AND j.external_id=$3`;
export const DISPOSITION_LEDGER_SQL=`
SELECT encode(sha256(convert_to((to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex') AS "legacyLedgerSha256",
 (SELECT count(*)::int FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id=$1::uuid) AS "priorConsumptionCount",
 (SELECT count(*)::int FROM ai_task_bridge.b00106_replacement_refresh_consumption WHERE replacement_id=$2::uuid) AS "nextLedgerRowCount"
FROM ai_task_bridge.b00106_replacement_refresh_consumption l WHERE l.replacement_id=$1::uuid
 AND l.prior_disposition_event_id IS NULL AND l.prior_disposition_sha256 IS NULL`;
export const G3_VISIBILITY_SQL=`
SELECT (SELECT count(*)::int FROM ai_task_bridge.jobs WHERE id=$1::uuid OR (source='OPENCLAW' AND idempotency_key=$2) OR external_id=$3) AS "nextCollisionCount",
 (SELECT count(*)::int FROM ai_task_bridge.job_events WHERE event_id=$4) AS "nextReservationEventCount",
 (SELECT count(job_id)::int FROM ai_task_bridge.sessions WHERE job_id=$1::uuid) AS "nextSessionCount",
 (SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$5::uuid AND job_key='B001-06') AS "batchB006",
 (SELECT status FROM public.autonomous_batch_jobs WHERE batch_id=$5::uuid AND job_key='B001-07') AS "batchB007"`;
// The eventual reviewed administrative writer must emit this exact incident
// envelope. A SQL hash-shaped object alone is never an authenticated receipt.
export function inspectCommittedR11Disposition(row,ledger,visibility,parent,predecessor,history){
 if(!row||row.id!==s.r11Id||row.status!=='FAILED'||row.owner!=='gpt02-dev'||at(row.lease_until)!==at(s.leaseExpiresAt)||
 row.callbackAbsent!==true||row.resultVerifiedAbsent!==true||row.priorSessionCount!==0||
 row.eventCount!==3||row.events?.length!==3||![row.rowSha256,row.leaseFenceSha256,row.firstTwoSha256,row.archiveHistorySha256,row.dispositionSha256].every(sha))deny('PRIOR_STATE');
 const [r,c,d]=row.events,p=d?.payload;
 if(r.id!==s.reservationReceiptId||r.kind!=='B00106_SUCCESSOR_RESERVED'||r.sender!=='cst-dev-successor-producer'||
 evidenceHash(r.payload)!==s.reservationSha256||r.payload.refreshProofSha256!==s.refreshProofSha256||r.payload.refreshApprovalPr!==s.consentPr||
 c.kind!=='JOB_CLAIMED'||c.sender!=='gpt02-dev'||!uuid(c.id)||c.payload.initial!==true||
 c.payload.reservationReceiptId!==r.id||c.payload.reservationSha256!==s.reservationSha256||c.payload.leaseFenceHash!==row.leaseFenceSha256||
 !uuid(d.id)||new Set([r.id,c.id,d.id]).size!==3||d.kind!=='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION'||d.sender!=='cst-dev-successor-reconciler'||
 d.eventId!=='b00106-r11-admin-no-effect:'+c.id||
 p?.kind!=='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION_V1'||p.scopeSha256!==R11_SCOPE_SHA||p.r11Id!==s.r11Id||p.nextId!==s.nextId||
 p.priorReservationReceiptId!==r.id||p.claimReceiptId!==c.id||p.priorEventHistorySha256!==row.firstTwoSha256||
 p.legacyLedgerSha256!==ledger?.legacyLedgerSha256||p.administrativeOnly!==true||p.commandExecuted!==false||
 p.fixtureOnly!==false||!sha(p.independentCustodySha256)||!sha(p.ownerReviewSha256)||
 Object.keys(grants).some(k=>p[k]!==false)||
 ![at(r.receivedAt),at(c.receivedAt),at(d.receivedAt),at(row.observedAt)].every(Number.isFinite)||
 at(c.receivedAt)<at(r.receivedAt)||at(c.receivedAt)>=at(s.leaseExpiresAt)||at(d.receivedAt)<=at(s.leaseExpiresAt)||at(row.observedAt)<at(d.receivedAt)||
 row.summary!==JSON.stringify({kind:p.kind,receiptId:d.id,scopeSha256:R11_SCOPE_SHA}))deny('DISPOSITION_BINDING');
 if(!ledger||!sha(ledger.legacyLedgerSha256)||ledger.priorConsumptionCount!==1||ledger.nextLedgerRowCount!==0||
 !visibility||['nextCollisionCount','nextReservationEventCount','nextSessionCount'].some(k=>visibility[k]!==0)||
 visibility.batchB006!=='PENDING'||visibility.batchB007!=='PENDING')deny('COLLISION_OR_LEDGER');
 if(!parent||parent.id!==s.parentId||parent.bridgeStatus!=='BLOCKED'||parent.batchStatus!=='PENDING'||parent.hasCallback!==false||parent.hasResult!==false||
 parent.historySha256!==r.payload.historySha256||parent.parentRowSha256!==r.payload.parentRowSha256||
 predecessor?.originalPredecessorProofMatched!==true||predecessor.acceptanceSha256!==r.payload.predecessorAcceptanceSha256||
 history?.status!=='FAILED'||history.id!==s.historicalArchivedId||history.job_digest!==r.payload.archivedJobSha256||
 history.history_digest!==r.payload.archivedHistorySha256)deny('PARENT_OR_PREDECESSOR');
 return Object.freeze({kind:'B00106_GENERATION3_DISPOSITION_DB_PROJECTION_V1',environment:s.environment,projectRef:s.projectRef,generation:3,
 parentId:s.parentId,priorId:s.r11Id,nextId:s.nextId,priorStatus:row.status,priorEventCount:row.eventCount,priorSessionCount:row.priorSessionCount,
 priorReservationReceiptId:r.id,priorRefreshProofSha256:s.refreshProofSha256,priorApprovalPr:s.consentPr,
 dispositionEventId:d.id,dispositionSha256:row.dispositionSha256,legacyLedgerSha256:ledger.legacyLedgerSha256,priorConsumptionCount:ledger.priorConsumptionCount,
 nextLedgerRowCount:ledger.nextLedgerRowCount,nextCollisionCount:visibility.nextCollisionCount,nextReservationEventCount:visibility.nextReservationEventCount,nextSessionCount:visibility.nextSessionCount,
 callbackAbsent:row.callbackAbsent,resultVerifiedAbsent:row.resultVerifiedAbsent,parentStatus:parent.bridgeStatus,batchB006:visibility.batchB006,batchB007:visibility.batchB007,
 parentHistorySha256:parent.historySha256,archiveHistorySha256:row.archiveHistorySha256,archivedJobSha256:row.rowSha256,
 predecessorAcceptanceSha256:predecessor.acceptanceSha256,leaseExpiresAt:new Date(row.lease_until).toISOString(),
 observedAt:new Date(row.observedAt).toISOString(),scopePolicyVerified:false,independentDbAuthenticated:false,grantsReservation:false,...grants});
}
export async function readGeneration3DispositionInTransaction(client){
 await requireGeneration3ObserverScope(client);
 await requireParentDatabaseFence(client);
 const key='b00106-successor-replacement-v1:'+s.historicalArchivedId,next='b00106-successor-replacement-v2:'+s.r11Id;
 const row=one(await client.query(DISPOSITION_STATE_SQL,[s.r11Id,key,key+':'+s.r11Id]));
 if(row.events?.length!==3)deny('DISPOSITION_REQUIRED');
 const binding=refreshConsumptionExpectedFromReservation(row.events[0]);
 const proof=await readRefreshConsumptionInTransaction({client,expected:binding});
 if(proof.independentReadback!==true||proof.approvalPr!==s.consentPr||proof.receiptId!==s.reservationReceiptId||proof.proofSha256!==s.refreshProofSha256)deny('PRIOR_CONSUMPTION');
 const ledger=one(await client.query(DISPOSITION_LEDGER_SQL,[s.r11Id,s.nextId]));
 const visibility=one(await client.query(G3_VISIBILITY_SQL,[s.nextId,next,next+':'+s.nextId,'b00106-successor-replacement-reserved-v2:'+s.r11Id,batch]));
 const parent=one(await client.query(SUCCESSOR_PARENT_FACTS_SQL,[batch,'B001-06',s.parentId])).facts;
 const predecessor=inspectB00106SuccessorPredecessor(one(await client.query(B00106_PREDECESSOR_SQL,[batch,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot);
 const history=one(await client.query(ARCHIVED_JOB_SQL,[s.historicalArchivedId,'b00106-successor:'+s.parentId]));
 const events=one(await client.query(ARCHIVED_EVENTS_SQL,[s.historicalArchivedId]));
 if(events.events?.length!==3)deny('ORIGINAL_ARCHIVE');
 return Object.freeze({...inspectCommittedR11Disposition(row,ledger,visibility,parent,predecessor,{...history,history_digest:events.history_digest}),scopePolicyVerified:true});
}
// No caller-selected client or query; separate root port with default-OFF.
// This establishes database evidence only, not UAC/root custody or authority.
export async function readAuthenticatedGeneration3Disposition(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3ObserverConfigured(process.env)||process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true'||
 process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')deny('ROOT_PORT_DEFAULT_OFF');
 const options=generation3ObserverReviewSettings();
 const review=await readIndependentDevHoldReview(options);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('OWNER_REVIEW');
 const {connectAuthenticatedB00106ObserverClient}=await import('./b00106-postnative-direct-reader.mjs');
 const client=await connectAuthenticatedB00106ObserverClient();let begun=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL TIME ZONE 'UTC'");
  const p=await readGeneration3DispositionInTransaction(client);
  await client.query('ROLLBACK');begun=false;
  if(!generation3ObserverConfigured(process.env)||Date.now()-Date.parse(p.observedAt)>5000||Date.parse(p.observedAt)>Date.now())deny('ROOT_PORT_DEFAULT_OFF_OR_STALE');
  return Object.freeze({...p,independentDbAuthenticated:true,databaseFenceVerified:true,
   candidateSha:options.candidateSha,mergeSha:options.expectedMergeSha,reviewEvidenceSha256:evidenceHash(review),reviewVerified:true});
 }finally{if(begun)await client.query('ROLLBACK').catch(()=>{});await client.end()}
}
