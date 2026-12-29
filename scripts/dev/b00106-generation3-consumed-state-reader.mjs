// Independent fixed G3 consumed-state observer. This does not authenticate
// native/DELL custody or confer mutation permission. Never exposes lease token,
// raw native events, writer credentials or caller-selected identity.
import {readGeneration3RepairReview,requireGeneration3RepairReservation} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3RootObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {G3_CONSUMED_LEDGER_SQL,readGeneration3ConsumptionInTransaction} from '../../artifacts/api-server/src/lib/b00106-generation3-consumed-ledger.mjs';
import {G3_PRIOR_CLAIM_FENCE_SQL,inspectExactGeneration3PriorClaim} from '../../artifacts/api-server/src/lib/b00106-generation3-prior-claim.mjs';
import {inspectPersistedGeneration3ContinuationReceipt,continuationRenewalBinding} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3ContinuationReviewSettings,readGeneration3ContinuationReview} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {inspectGeneration3ContinuationHistory,inspectGeneration3ContinuationLease} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-history.mjs';
import {inspectGeneration3LifecyclePlan} from '../../artifacts/api-server/src/lib/b00106-generation3-lifecycle-binding.mjs';
import {requireGeneration3ObserverScope} from '../../artifacts/api-server/src/lib/b00106-successor-observer-scope.mjs';
import {requireParentDatabaseFence} from '../../artifacts/api-server/src/lib/b00106-parent-database-fence.mjs';
import {readIndependentDevHoldReview} from '../../artifacts/api-server/src/lib/b00106-recovery-github-review.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {readGeneration3RecoveryCustody} from './b00106-generation3-recovery-custody.mjs';
import {inspectGeneration3OperationalCheckpoint,G3_OPERATIONAL_MAX_AGE_MS} from '../../artifacts/api-server/src/lib/b00106-generation3-operational-checkpoint.mjs';
const i=generation3Identity(),deny=x=>{throw Error('B00106_GENERATION3_CONSUMED_STATE_'+x)};
const noGrants={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const one=q=>{if(q.rowCount!==1||q.rows?.length!==1)deny('EXACT_ROW');return q.rows[0]};
const at=x=>new Date(x).getTime();
export const G3_STATE_SQL=`
SELECT j.id::text AS id,j.status,j.owner,j.lease_token IS NOT NULL AS "hasLease",
 j.lease_until AS "leaseUntil",j.result_summary IS NOT NULL AS "hasResult",
 j.callback_id IS NOT NULL AS "hasCallback",j.callback_received_at IS NOT NULL AS "callbackReceived",
 j.result_verified_at IS NOT NULL AS "resultVerified",
 (SELECT count(*)::int FROM ai_task_bridge.job_events WHERE job_id=j.id) AS "eventCount",
 (SELECT count(*)::int FROM ai_task_bridge.jobs WHERE id=j.id OR (source='OPENCLAW' AND idempotency_key=j.idempotency_key) OR external_id=j.external_id) AS "identityCount",
 (SELECT count(*)::int FROM ai_task_bridge.sessions WHERE job_id=j.id) AS "sessionCount",
 (SELECT status FROM public.autonomous_batch_jobs WHERE batch_id='cca69bba-0582-474b-aec8-1c478afbf09e' AND job_key='B001-06') AS "batchStatus",
 (SELECT status FROM public.autonomous_batch_jobs WHERE batch_id='cca69bba-0582-474b-aec8-1c478afbf09e' AND job_key='B001-07') AS "nextStatus",
 (SELECT status FROM ai_task_bridge.jobs WHERE id='978fd789-c82f-487a-8a6c-ba5039f0bf5c') AS "parentStatus",
 transaction_timestamp() AS "observedAt"
FROM ai_task_bridge.jobs j WHERE j.id=$1::uuid AND j.source='OPENCLAW' AND j.idempotency_key=$2 AND j.external_id=$3`;
export function inspectGeneration3ConsumedState(row,ledger,plan,options,terminal=false,now=Date.now(),continuationHistory=null){
 inspectGeneration3LifecyclePlan(plan);
 const p=plan.payload,renewal=continuationRenewalBinding(options.continuationReview,terminal?undefined:now);
 if(renewal&&(plan.identity.bridgeJobId!==G3_REPAIR.successorId||plan.reservationSha256!==G3_REPAIR.reservationSha256||
  plan.receiptId!==G3_REPAIR.receiptId||p.refreshDeadline!==G3_REPAIR.deadline||
  (!continuationHistory&&(terminal||row?.status!=='RUNNING'||row.eventCount!==2||!Number.isFinite(at(row.leaseUntil))||at(row.leaseUntil)>=now))))deny('RENEWAL_EXACT_RESERVATION');
 if(renewal&&continuationHistory){
  const expected=inspectPersistedGeneration3ContinuationReceipt(continuationHistory.continuationReceipt,options.continuationReview,p.exclusionSha256);
  if(expected.noEffectReceiptSha256!==options.continuationExpected?.noEffectReceiptSha256)deny('RENEWAL_RECEIPT');
 }
 if(!row||row.id!==i.bridgeJobId||row.identityCount!==1||row.sessionCount!==0||row.parentStatus!=='BLOCKED'||row.nextStatus!=='PENDING'||
 !ledger||ledger.scopePolicyVerified!==true||ledger.ledgerRlsVerified!==true||ledger.receiptId!==plan.receiptId||ledger.reservationSha256!==plan.reservationSha256||
 ledger.approvalPr!==options.consentPr||ledger.approvalHead!==options.consentHead||ledger.deadline!==options.deadline||
 p.mergeSha!==options.mergeSha||p.candidateSha!==options.candidateSha||
 p.priorR11LedgerSha256!=='87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe'||
 p.priorReservationReceiptId!=='7699bebd-b27e-4a11-96bd-37bc9094021f'||
 p.priorRefreshProofSha256!=='19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a'||
 !Number.isFinite(at(row.observedAt))||at(row.observedAt)>now||now-at(row.observedAt)>(terminal?5000:G3_OPERATIONAL_MAX_AGE_MS)||
 (!terminal&&at(renewal?.renewalDeadline??ledger.deadline)<=now))deny('EXACT_BINDING');
 // Logical count only after the exact physical history has been verified
 // against the selected continuation receipt. Preserve both in the output.
 if(continuationHistory){
  if(!options.continuationExpected||continuationHistory.reservationSha256!==plan.reservationSha256||
   continuationHistory.receiptId!==plan.receiptId||continuationHistory.physicalEventCount!==row.eventCount||
   continuationHistory.status!==row.status||continuationHistory.continuationContext.noEffectReceiptSha256!==options.continuationExpected.noEffectReceiptSha256)
   deny('CONTINUATION_HISTORY');
  row={...row,eventCount:continuationHistory.eventCount};
 }
 const phase={BLOCKED:[1],RUNNING:[2,4,5],FAILED:[3],WAITING_FOR_ACK:[6],COMPLETED:[8]};
 if(!phase[row.status]?.includes(row.eventCount)||row.batchStatus!==(row.status==='COMPLETED'?'PASS':'PENDING')||
 terminal!==(row.status==='COMPLETED')||
 (row.status==='BLOCKED'?(row.owner!==null||row.hasLease!==false||row.leaseUntil!==null):(row.owner!=='gpt02-dev'||row.hasLease!==true||row.leaseUntil===null||!Number.isFinite(at(row.leaseUntil))))||
 row.hasResult!==[3,4,5,6,8].includes(row.eventCount)||
 row.hasCallback!==[6,8].includes(row.eventCount)||row.callbackReceived!==(row.eventCount===8)||row.resultVerified!==(row.eventCount===8))deny('STATE_DRIFT');
 return Object.freeze({kind:'B00106_GENERATION3_CONSUMED_STATE_V1',environment:'CST-DEV',generation:3,successorId:i.bridgeJobId,
 reservationSha256:plan.reservationSha256,receiptId:plan.receiptId,priorDispositionEventId:p.priorDispositionEventId,
 priorDispositionSha256:p.priorDispositionSha256,priorR11LedgerSha256:p.priorR11LedgerSha256,approvalPr:ledger.approvalPr,
 approvalHead:ledger.approvalHead,deadline:ledger.deadline,eventCount:row.eventCount,status:row.status,batchStatus:row.batchStatus,
 ...(continuationHistory?{physicalEventCount:continuationHistory.physicalEventCount,continuationContext:continuationHistory.continuationContext,continuationBindingSha256:continuationHistory.continuationBindingSha256,...(continuationHistory.continuationReceipt?{continuationReceipt:continuationHistory.continuationReceipt}:{}),...(continuationHistory.continuationLeaseExpiresAt?{continuationLeaseExpiresAt:continuationHistory.continuationLeaseExpiresAt}:{})}:{}),
 nextStatus:row.nextStatus,observedAt:new Date(row.observedAt).toISOString(),scopePolicyVerified:true,ledgerRlsVerified:true,
 independentDbAuthenticated:false,rootCustodyVerified:false,...noGrants});
}
export async function readGeneration3ConsumedStateInTransaction(client,options,terminal=false){
 await requireGeneration3ObserverScope(client);await requireParentDatabaseFence(client);
 const r=one(await client.query(G3_CONSUMED_LEDGER_SQL)),payload=r.reservation?.payload;
 const plan=Object.freeze({identity:i,payload,reservationSha256:evidenceHash(payload),receiptId:r.receiptId});
 const ledger=await readGeneration3ConsumptionInTransaction(client,plan.reservationSha256);
 const state=one(await client.query(G3_STATE_SQL,[i.bridgeJobId,i.idempotencyKey,i.externalId]));
 let continuationHistory=null,priorClaim=null;
 if(options.priorClaimReadback===true){
  if(terminal||state.eventCount!==2)deny('PRIOR_CLAIM_PHASE');
  const events=(await client.query('SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 3',[i.bridgeJobId])).rows;
  const fence=one(await client.query(G3_PRIOR_CLAIM_FENCE_SQL,[i.bridgeJobId]));
  priorClaim=inspectExactGeneration3PriorClaim({plan,row:state,events,leaseFenceHash:fence.leaseFenceHash});
 }
 if((options.continuationReview||options.continuationExpected)&&state.eventCount>=4){
  // Read only under the SAME scoped observer transaction; no lease token,
  // new database role, write or caller-specified job identity.
  const events=(await client.query('SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events WHERE job_id=$1 ORDER BY received_at,id LIMIT 11',[i.bridgeJobId])).rows;
  if(events[2]?.kind==='B00106_G3_INITIAL_NO_EFFECT_DISPOSITION'){
   const receipt=events[2].payload?.receipt;
   const expected=options.continuationReview?inspectPersistedGeneration3ContinuationReceipt(receipt,options.continuationReview,plan.payload.exclusionSha256):options.continuationExpected;
   if(options.continuationExpected&&expected.noEffectReceiptSha256!==options.continuationExpected.noEffectReceiptSha256)deny('CONTINUATION_RECEIPT');
   options={...options,continuationExpected:expected};
   continuationHistory=inspectGeneration3ContinuationHistory({plan,events,row:state,noEffectReceiptSha256:expected.noEffectReceiptSha256});
   if(state.eventCount===4){
    const fence=one(await client.query(G3_PRIOR_CLAIM_FENCE_SQL,[i.bridgeJobId]));
    continuationHistory={...continuationHistory,continuationLeaseExpiresAt:inspectGeneration3ContinuationLease({history:continuationHistory,row:state,claim:events[3],leaseFenceHash:fence.leaseFenceHash,deadline:continuationRenewalBinding(options.continuationReview,terminal?undefined:Date.now())?.renewalDeadline??plan.payload.refreshDeadline})};
   }
   if(options.continuationReview)continuationHistory={...continuationHistory,continuationReceipt:receipt};
  }
 }
 return Object.freeze({state:inspectGeneration3ConsumedState(state,ledger,plan,options,terminal,Date.now(),continuationHistory),reservation:plan,...(priorClaim?{priorClaim}:{})});
}
// No caller can supply an identity, connection, review or clock.
export async function readAuthenticatedGeneration3ConsumedStateAndLedger(terminal=false){
 if(arguments.length>1||typeof terminal!=='boolean')deny('ROOT_DEFAULT_OFF');
 return readAuthenticatedConsumed(terminal,false);
}
// Fixed incident-only, no-input root readback. Uses the existing scoped
// observer and review, never exposes the old lease token or authorizes a claim.
export async function readAuthenticatedGeneration3PriorClaim(){
 if(arguments.length!==0)deny('ROOT_DEFAULT_OFF');
 const result=await readAuthenticatedConsumed(false,true);
 if(!result.priorClaim)deny('PRIOR_CLAIM_REQUIRED');
 return result.priorClaim;
}
// Both projections come from one scoped REPEATABLE READ transaction.
export async function readAuthenticatedGeneration3ContinuationState(){
 if(arguments.length!==0||!generation3ContinuationReviewSettings(process.env))deny('ROOT_DEFAULT_OFF');
 const result=await readAuthenticatedConsumed(false,true);
 if(!result.priorClaim)deny('PRIOR_CLAIM_REQUIRED');
 return result;
}
async function readAuthenticatedConsumed(terminal,priorClaimReadback){
 if(process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3RootObserverConfigured(process.env,Date.now(),terminal)||process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true'||
 process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')deny('ROOT_DEFAULT_OFF');
 const e=process.env,opts={prNumber:Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR),candidateSha:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,
 expectedMergeSha:e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE};
 await readGeneration3RepairReview();const review=await readIndependentDevHoldReview(opts);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('OWNER_REVIEW');
 const options={candidateSha:opts.candidateSha,mergeSha:opts.expectedMergeSha,consentPr:Number(e.B00106_GENERATION3_CONSENT_PR),consentHead:e.B00106_GENERATION3_CONSENT_HEAD,deadline:e.B00106_GENERATION3_CONSENT_DEADLINE,...(priorClaimReadback?{priorClaimReadback:true}:{})};
 const continuationSettings=generation3ContinuationReviewSettings(e);
 if(continuationSettings===false)deny('CONTINUATION_REVIEW_CONFIG');
 if(continuationSettings){options.continuationReview=await readGeneration3ContinuationReview();}
 const c=await connectAuthenticatedB00106ObserverClient();let begun=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;await c.query("SET LOCAL TIME ZONE 'UTC'");
  const {state:p,reservation,priorClaim}=await readGeneration3ConsumedStateInTransaction(c,options,terminal);requireGeneration3RepairReservation(reservation);
  await c.query('ROLLBACK');begun=false;
  if(!generation3RootObserverConfigured(process.env,Date.now(),terminal)||Date.now()-Date.parse(p.observedAt)>(terminal?5000:G3_OPERATIONAL_MAX_AGE_MS))deny('STALE');
  if(reservation.payload.reviewEvidenceSha256!==evidenceHash(review))deny('REVIEW_BINDING');
  return Object.freeze({...p,reservation,...(priorClaim?{priorClaim:Object.freeze({...priorClaim,independentDbAuthenticated:true})}:{}),independentDbAuthenticated:true,reviewEvidenceSha256:evidenceHash(review),candidateSha:options.candidateSha,mergeSha:options.mergeSha});
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}

// Separate, no-input root checkpoint for nonterminal lifecycle admission.
// The root account, authenticated observer and separate stable custody are
// required. This emits no lease token, native receipt or execution grant.
export async function readAuthenticatedGeneration3OperationalCheckpoint(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3RootObserverConfigured(process.env)||process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true'||
 process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')deny('ROOT_DEFAULT_OFF');
 const e=process.env,settings={review:{prNumber:Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR),candidateSha:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,
 expectedMergeSha:e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE},consent:{prNumber:Number(e.B00106_GENERATION3_CONSENT_PR),
 approvalHead:e.B00106_GENERATION3_CONSENT_HEAD,consentBaseSha:e.B00106_GENERATION3_CONSENT_BASE_SHA,deployedSha:e.B00106_GENERATION3_CONSENT_DEPLOYED_SHA,deadline:e.B00106_GENERATION3_CONSENT_DEADLINE}};
 await readGeneration3RepairReview();const review=await readIndependentDevHoldReview(settings.review);
 if(review.reviewer?.toLowerCase()!=='bizportal')deny('OWNER_REVIEW');
 const custody=await readGeneration3RecoveryCustody();
 const options={candidateSha:settings.review.candidateSha,mergeSha:settings.review.expectedMergeSha,consentPr:settings.consent.prNumber,consentHead:settings.consent.approvalHead,deadline:settings.consent.deadline};
 const continuationSettings=generation3ContinuationReviewSettings(e);
 if(continuationSettings===false)deny('CONTINUATION_REVIEW_CONFIG');
 if(continuationSettings){options.continuationReview=await readGeneration3ContinuationReview();}
 const c=await connectAuthenticatedB00106ObserverClient();let begun=false;
 try{
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;await c.query("SET LOCAL TIME ZONE 'UTC'");
  const {state,reservation}=await readGeneration3ConsumedStateInTransaction(c,options);requireGeneration3RepairReservation(reservation);
  await c.query('ROLLBACK');begun=false;
  if(!generation3RootObserverConfigured(process.env))deny('ROOT_DEFAULT_OFF');
  const proof={kind:'B00106_GENERATION3_OPERATIONAL_CHECKPOINT_V1',environment:'CST-DEV',generation:3,
   state:{...state,independentDbAuthenticated:true},reservation,custody,reviewEvidenceSha256:evidenceHash(review),
   candidateSha:options.candidateSha,mergeSha:options.mergeSha,...noGrants};
  return inspectGeneration3OperationalCheckpoint(proof,{...settings,...(options.continuationReview?{continuationReview:options.continuationReview}:{})},evidenceHash(review));
 }finally{if(begun)await c.query('ROLLBACK').catch(()=>{});await c.end()}
}
