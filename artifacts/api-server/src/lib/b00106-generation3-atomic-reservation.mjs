// V3 fixed SQL and structural parameters. Deliberately not a live executor:
// authenticated root custody/locked checkpoint and reviewed writer admission
// must be integrated before any caller may consume a consent.
import {V2_ATOMIC_RESERVATION_SQL} from './b00106-refresh-consumption.mjs';
import {CLICK_KIND,clickConsentStatement} from './b00106-generation3-click-review.mjs';
import {inspectGeneration3DispositionBinding} from './b00106-generation3-disposition-binding.mjs';
import {evidenceHash} from './b00106-openai-solution.mjs';
import {generation3Identity} from './b00106-generation3-identity.mjs';
export {generation3Identity} from './b00106-generation3-identity.mjs';
const R11='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',G3='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
const deny=()=>{throw Error('B00106_GENERATION3_ATOMIC_PAIR_BINDING')};
const sha=(v,n=64)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const key='b00106-successor-replacement-v2:'+R11;
const v2=V2_ATOMIC_RESERVATION_SQL;
const oldColumns='max_final_acks,max_acceptances,global_workers,production_changes)';
const oldValues='$25,$26,$27 FROM receipt';
if(v2.split(oldColumns).length!==2||v2.split(oldValues).length!==2)deny();
// Explicit extra disposition foreign key + digest. Separate domain only.
export const V3_ATOMIC_RESERVATION_SQL=v2.replace(oldColumns,oldColumns.slice(0,-1)+',prior_disposition_event_id,prior_disposition_sha256)')
 .replace(oldValues,'$25,$26,$27,$29::uuid,$30 FROM receipt')
 .replace("VALUES($1::uuid,'OPENCLAW',$2,$3,'B001-06 distinct successor (reserved)','BLOCKED')",
 `SELECT $1::uuid,'OPENCLAW',$2,$3,'B001-06 generation 3 successor (reserved)','BLOCKED'
 WHERE $1::uuid='${G3}'::uuid AND $2='${key}:${G3}' AND $3='${key}' AND $4='b00106-successor-replacement-reserved-v2:${R11}'
 AND $28='${CLICK_KIND}' AND $12::bigint<>549
 AND EXISTS(SELECT 1 FROM ai_task_bridge.jobs j JOIN ai_task_bridge.job_events d ON d.job_id=j.id
 JOIN ai_task_bridge.b00106_replacement_refresh_consumption l ON l.replacement_id=j.id
 WHERE j.id='${R11}'::uuid AND j.status='FAILED' AND j.lease_until<clock_timestamp()
 AND j.callback_id IS NULL AND j.callback_received_at IS NULL AND j.result_verified_at IS NULL
 AND l.approval_pr=549 AND l.approval_head<>$11 AND d.id=$29::uuid
 AND l.receipt_id::text=$5::jsonb->>'priorReservationReceiptId'
 AND l.proof_sha256=$5::jsonb->>'priorRefreshProofSha256'
 AND encode(sha256(convert_to((to_jsonb(l)-'prior_disposition_event_id'-'prior_disposition_sha256')::text,'UTF8')),'hex')=$5::jsonb->>'priorR11LedgerSha256'
 AND (SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id=j.id)=3
 AND d.kind='B00106_R11_ADMIN_NO_EFFECT_DISPOSITION' AND d.sender='cst-dev-successor-reconciler'
 AND encode(sha256(convert_to(d.payload::text,'UTF8')),'hex')=$30)
 AND NOT EXISTS(SELECT 1 FROM ai_task_bridge.sessions WHERE job_id IN ('${R11}'::uuid,'${G3}'::uuid))`);
export function buildGeneration3AtomicParameters({statement,proof,checkpoint,manifest,now=Date.now()}={}){
 const s=clickConsentStatement(statement,now),i=generation3Identity(),binding=inspectGeneration3DispositionBinding(s,checkpoint,now);
 if(!proof||proof.kind!==CLICK_KIND||!sha(proof.proofSha256)||!sha(proof.approvalHead,40)||
 !Number.isSafeInteger(proof.prNumber)||proof.prNumber<1||proof.prNumber===549||proof.ownerId!==343134351||
 !/^\d+$/.test(String(proof.reviewId))||!Number.isFinite(Date.parse(proof.reviewedAt))||
 Date.parse(proof.reviewedAt)>now||Date.parse(s.deadline)>Date.parse(proof.reviewedAt)+14400000||
 !manifest||manifest.kind!=='B00106_GENERATION3_AUTHORIZATION_MANIFEST_V3'||evidenceHash(manifest)!==s.manifestSha256||
 !Object.entries(i).every(([k,v])=>manifest[k]===v)||manifest.candidateSha!==s.candidateSha||manifest.exclusionSha256!==s.exclusionSha256||
 manifest.parentHistorySha256!==s.parentHistorySha256||manifest.archivedHistorySha256!==s.archiveHistorySha256||
 manifest.predecessorAcceptanceSha256!==s.predecessorAcceptanceSha256||manifest.reviewEvidenceSha256!==s.reviewEvidenceSha256||
 manifest.priorDispositionEventId!==binding.priorDispositionEventId||manifest.priorDispositionSha256!==binding.priorDispositionSha256||
 manifest.priorR11LedgerSha256!==binding.priorR11LedgerSha256||manifest.mergeSha!==s.mergeSha||
 !sha(manifest.archivedJobSha256)||manifest.archivedJobSha256!==checkpoint.archivedJobSha256||
 !sha(manifest.configSha256)||manifest.configSha256!==checkpoint.configSha256||
 manifest.parentRowSha256!==checkpoint.parentRowSha256||manifest.parentFenceSha256!==checkpoint.parentFenceSha256)deny();
 const p=Object.freeze({...manifest,...i,kind:'B00106_SUCCESSOR_RESERVED',version:3,scope:'CST-DEV-B00106-GENERATION3-REFRESH',
 refreshProofDomain:s.kind,refreshProofSha256:proof.proofSha256,refreshReviewedAt:proof.reviewedAt,refreshDeadline:s.deadline,
 refreshDeployedSha:s.deployedSha,refreshConsentBaseSha:s.consentBaseSha,refreshApprovalHead:proof.approvalHead,refreshApprovalPr:proof.prNumber,
 refreshReviewId:proof.reviewId,refreshOwnerId:proof.ownerId,mergeSha:s.mergeSha,authorizationManifestSha256:s.manifestSha256,
 priorConfirmationRecordSha256:s.priorConfirmationRecordSha256,priorReservationReceiptId:s.priorReservationReceiptId,priorRefreshProofSha256:s.priorRefreshProofSha256,authorizationScope:s.authorizationScope,
 maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,
 globalWorkers:false,productionChanges:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
 parentRowSha256:manifest.parentRowSha256,historySha256:s.parentHistorySha256,oldFenceSha256:manifest.parentFenceSha256});
 if(!sha(p.parentRowSha256)||!sha(p.oldFenceSha256))deny();
 return Object.freeze({identity:i,payload:p,reservationSha256:evidenceHash(p),parameters:Object.freeze([i.bridgeJobId,i.externalId,i.idempotencyKey,i.reservationEventId,JSON.stringify(p),
 proof.proofSha256,s.manifestSha256,s.priorConfirmationRecordSha256,s.candidateSha,s.mergeSha,proof.approvalHead,proof.prNumber,proof.reviewId,proof.ownerId,proof.reviewedAt,s.deadline,
 s.authorizationScope,1,1,1,1,1,1,1,1,false,false,s.kind,s.priorDispositionEventId,s.priorDispositionSha256]),
 structuralOnly:true,liveApplyAllowed:false,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}
