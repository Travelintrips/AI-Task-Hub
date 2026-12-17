// Fixed incident and transition scope. No IO, permission grants, or authority
// creation. Root-protected administrative files are supplied only by the
// separately authorized DBA; these checks do not authenticate a human Owner.
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
const deny=x=>{throw Error('B00106_EXPIRED_INITIAL_ADMIN_'+x)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const stamp=x=>{const n=Date.parse(x);if(typeof x!=='string'||!Number.isFinite(n)||new Date(n).toISOString()!==x)deny('CLOCK');return n};
export const ACTUAL_SCOPE_SHA='0fbad5d3efe7ffdf9f7b20f193b6682271fb6a9fbae33a47ea9101c4fc501aae';
export const ADMIN_MUTATION=Object.freeze({appendEventKind:'B00106_INITIAL_FAILURE_RECONCILED',sender:'cst-dev-successor-reconciler',newStatus:'FAILED',eventCountAfter:3,changeOriginalLease:false,repeatWorker:false,createClaim:false,createOtp:false,writeAck:false,markPass:false,activateB00107:false,changeProd:false});
const noGrants=o=>o.grantsClaim===false&&o.grantsExecution===false&&o.grantsAck===false;
const scopeFields=['kind','environment','projectRef','jobKey','successorId','reservationId','originalClaimId','originalAuthorizationManifestSha256','originalConfirmationRecordSha256','originalCandidateSha','originalMergeSha','originalConfigSha256','originalExclusionSha256','originalReservationSha256','oldLeaseExpiresAt','oldLeaseFenceSha256','expectedJobSha256','expectedEventsSha256','expectedEventCount','expectedStatus','expectedNoResult','protectedPlanFileSha256','initialArchiveFileSha256','initialBundleSha256','initialFilesSha256','coordinatorJournalFileSha256','failureIntentSha256','failedRequestAt','failedRequestError','originalFailureExitCode','proposedMutation'];
const approvalFields=['kind','version','environment','scopeSha256','decision','ownerDecisionRef','issuedAt','expiresAt','reviewPr','reviewHead','reviewMerge','originReceiptSha256','sourceManifestSha256','grantsClaim','grantsExecution','grantsAck'];
const originFields=['kind','version','environment','scopeSha256','successorId','host','captureMethod','observationId','observedAt','initialArchiveFileSha256','coordinatorJournalFileSha256','initialFilesSha256','relatedProcessCount','repairArtifactCount','subdirectoryCount','grantsClaim','grantsExecution','grantsAck'];
const eight=['attempt1.json','initial-instruction.json','initial-intent.json','initial-native-intent.json','initial-native.capture.json','initial-native.receipt.json','initial-native.stdout.json','original.json'];
export function requireExpiredInitialAdminOffGates(env){
 if(env?.NODE_ENV!=='development'||env.APP_ENV!=='development'||env.NODE_TEST_CONTEXT!==undefined||
 env.B00106_INITIAL_RECONCILE_FIXTURE!==undefined||env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!==undefined||
 env.B00106_EXPIRED_INITIAL_ADMIN_ENABLED!=='true'||
 ['AI_TASK_DEV_B00106_EXECUTE','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','B00106_SUCCESSOR_COORDINATOR_ENABLED','B00106_SUCCESSOR_RECEIVER_EXECUTE','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'].some(k=>env[k]!=='false'))
 deny('EXPLICIT_DEV_ADMIN_AND_WORKERS_OFF_REQUIRED');
}
export function inspectExpiredInitialAdminAuthority({scope,approval,origin,sourceManifest,rootPlan,planFileSha256,journalFileSha256,archiveFileSha256,now=Date.now()}={}){
 if(!exact(scope,scopeFields)||scope.kind!=='B00106_EXPIRED_INITIAL_RECONCILIATION_REVIEW_SCOPE'||
 scope.environment!=='CST-DEV'||scope.projectRef!=='xssrfshdrtdfupgqwfdw'||scope.jobKey!=='B001-06'||
 evidenceHash(scope)!==ACTUAL_SCOPE_SHA||scope.expectedStatus!=='RUNNING'||scope.expectedEventCount!==2||scope.expectedNoResult!==true||
 scope.originalFailureExitCode!==65||scope.failedRequestError!=='B00106_SUCCESSOR_COORDINATOR_HTTP_409'||
 !same(scope.proposedMutation,ADMIN_MUTATION)||!exact(scope.initialFilesSha256,eight)||Object.values(scope.initialFilesSha256).some(v=>!hex(v)))
  deny('EXACT_ACTUAL_SCOPE_REQUIRED');
 if(!rootPlan||rootPlan.successorId!==scope.successorId||rootPlan.candidateSha!==scope.originalCandidateSha||
 rootPlan.mergeSha!==scope.originalMergeSha||rootPlan.configSha256!==scope.originalConfigSha256||
 rootPlan.exclusionSha256!==scope.originalExclusionSha256||planFileSha256!==scope.protectedPlanFileSha256||
 journalFileSha256!==scope.coordinatorJournalFileSha256||archiveFileSha256!==scope.initialArchiveFileSha256)
  deny('ROOT_PLAN_OR_ARCHIVE_CHANGED');
 if(!exact(origin,originFields)||origin.kind!=='B00106_EXPIRED_INITIAL_ADMIN_ORIGIN'||origin.version!==1||
 origin.environment!=='CST-DEV'||origin.scopeSha256!==ACTUAL_SCOPE_SHA||origin.successorId!==scope.successorId||
 origin.host!=='DELL'||origin.captureMethod!=='INDEPENDENT_ADMINISTRATIVE_DELL_READBACK_V1'||
 !/^[a-z0-9_.:-]{12,180}$/i.test(origin.observationId??'')||
 origin.initialArchiveFileSha256!==scope.initialArchiveFileSha256||origin.coordinatorJournalFileSha256!==scope.coordinatorJournalFileSha256||
 !same(origin.initialFilesSha256,scope.initialFilesSha256)||origin.relatedProcessCount!==0||origin.repairArtifactCount!==0||origin.subdirectoryCount!==0||!noGrants(origin))
  deny('INDEPENDENT_ADMINISTRATIVE_ORIGIN_RECEIPT_REQUIRED');
 if(!exact(approval,approvalFields)||approval.kind!=='B00106_EXPIRED_INITIAL_ADMIN_APPROVAL'||approval.version!==1||
 approval.environment!=='CST-DEV'||approval.scopeSha256!==ACTUAL_SCOPE_SHA||approval.decision!=='RECONCILE_EXPIRED_INITIAL_ONLY'||
 !/^[a-z0-9_.:-]{12,180}$/i.test(approval.ownerDecisionRef??'')||approval.reviewPr!==445||
 !sha(approval.reviewHead)||!sha(approval.reviewMerge)||approval.reviewHead===scope.originalCandidateSha||
 approval.reviewMerge===scope.originalMergeSha||approval.originReceiptSha256!==evidenceHash(origin)||
 !sourceManifest||approval.sourceManifestSha256!==evidenceHash(sourceManifest)||!noGrants(approval))
  deny('SEPARATE_ADMINISTRATIVE_OWNER_DECISION_AND_REVIEW_REQUIRED');
 const issued=stamp(approval.issuedAt),expires=stamp(approval.expiresAt),observed=stamp(origin.observedAt);
 if(!Number.isFinite(now)||issued>now||now>=expires||expires-issued>1800000||expires<=issued||
 observed>issued||issued-observed>1800000||observed<=stamp(scope.oldLeaseExpiresAt))
  deny('FINITE_ADMIN_WINDOW_REQUIRED');
 return Object.freeze({scope:structuredClone(scope),approval:structuredClone(approval),origin:structuredClone(origin),
  scopeSha256:ACTUAL_SCOPE_SHA,approvalSha256:evidenceHash(approval),originSha256:evidenceHash(origin),
  grantsClaim:false,grantsExecution:false,grantsAck:false});
}
// Compare exact factual evidence without creating or substituting Owner authority.
// Live admission still separately requires the authorized time window below.
export function verifyExpiredInitialEvidenceBinding({scope:p,scopeSha256,snapshot:s,assessment:a}={}){
 const r=s?.events?.[0],c=s?.events?.[1];
 if(!p||scopeSha256!==ACTUAL_SCOPE_SHA||evidenceHash(p)!==ACTUAL_SCOPE_SHA||
 !s||!a||s.events.length!==2||s.j.id!==p.successorId||s.j.status!==p.expectedStatus||
 s.dbJobSha256!==p.expectedJobSha256||s.dbFirstTwoEventsSha256!==p.expectedEventsSha256||
 r?.id!==p.reservationId||c?.id!==p.originalClaimId||r.payload?.authorizationManifestSha256!==p.originalAuthorizationManifestSha256||
 c.payload?.confirmationRecordSha256!==p.originalConfirmationRecordSha256||r.payload?.candidateSha!==p.originalCandidateSha||
 r.payload?.exclusionSha256!==p.originalExclusionSha256||c.payload?.reservationSha256!==p.originalReservationSha256||
 a.successorId!==p.successorId||a.claimReceiptId!==p.originalClaimId||a.reservationReceiptId!==p.reservationId||
 a.reservationSha256!==p.originalReservationSha256||a.leaseFenceHash!==p.oldLeaseFenceSha256||
 a.originalLeaseExpiresAt!==p.oldLeaseExpiresAt||a.bundleSha256!==p.initialBundleSha256||a.intentHash!==p.failureIntentSha256||
 a.failedRequestAt!==p.failedRequestAt||a.failedRequestError!==p.failedRequestError||a.observedFailureExit!==p.originalFailureExitCode)
  deny('FRESH_EXACT_SCOPE_BINDING_REQUIRED');
 return true;
}
export function verifyExpiredInitialScopeBinding({authority,snapshot,assessment}={}){
 verifyExpiredInitialEvidenceBinding({scope:authority?.scope,scopeSha256:authority?.scopeSha256,snapshot,assessment});
 if(stamp(assessment.observedAt)<stamp(authority.approval.issuedAt)||stamp(assessment.observedAt)>=stamp(authority.approval.expiresAt))
  deny('FRESH_EXACT_SCOPE_BINDING_REQUIRED');
 return true;
}
