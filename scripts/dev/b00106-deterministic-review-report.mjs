// Read-only comparison report. This is not a review signature, authority,
// runtime admission, or proof of independent human identity.
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {ACTUAL_SCOPE_SHA,verifyExpiredInitialEvidenceBinding} from './b00106-expired-initial-admin-authority.mjs';
const deny=x=>{throw Error('B00106_DETERMINISTIC_REVIEW_'+x)};
const off=['AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_EXECUTE','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','B00106_SUCCESSOR_COORDINATOR_ENABLED','B00106_SUCCESSOR_RECEIVER_EXECUTE','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'];
const admin=['B00106_EXPIRED_INITIAL_ADMIN_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED','B00106_ARCHIVAL_ADMIN_ENABLED','B00106_ARCHIVAL_ADMIN_APPLY_ENABLED'];
const fixtures=['NODE_TEST_CONTEXT','B00106_INITIAL_RECONCILE_FIXTURE','B00106_SUCCESSOR_DISPOSABLE_REGISTRY','B00106_ARCHIVAL_DISPOSITION_FIXTURE','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'];
export function requireDeterministicReviewGates(env){
 if(env?.NODE_ENV!=='development'||env.APP_ENV!=='development'||
 env.B00106_DETERMINISTIC_REVIEW_ENABLED!=='true'||env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED!=='true'||
 env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true'||off.some(k=>env[k]!=='false')||
 admin.some(k=>![undefined,'false'].includes(env[k]))||fixtures.some(k=>env[k]!==undefined))
  deny('EXPLICIT_READ_ONLY_DEV_GATES_REQUIRED');
}
export function buildDeterministicComparisonReport({scope,snapshot,assessment,sourceCommit,planFileSha256,journalFileSha256,archiveFileSha256,now=Date.now()}={}){
 verifyExpiredInitialEvidenceBinding({scope,scopeSha256:ACTUAL_SCOPE_SHA,snapshot,assessment});
 if(typeof sourceCommit!=='string'||!/^[a-f0-9]{40}$/.test(sourceCommit)||
 planFileSha256!==scope.protectedPlanFileSha256||journalFileSha256!==scope.coordinatorJournalFileSha256||
 archiveFileSha256!==scope.initialArchiveFileSha256)deny('SOURCE_OR_ARCHIVE_BINDING');
 const observed=Date.parse(assessment.observedAt);
 if(!Number.isSafeInteger(now)||!Number.isFinite(observed)||new Date(observed).toISOString()!==assessment.observedAt||
 snapshot.observedAt!==assessment.observedAt||now<observed||now-observed>10000)
  deny('STALE_OBSERVATION');
 return comparisonDigest(scope,sourceCommit,assessment.observedAt);
}

// Reconstruct the pinned comparison from the verified incident scope.
export function comparisonDigest(scope,sourceCommit,observedAt){
 if(evidenceHash(scope)!==ACTUAL_SCOPE_SHA)deny('SCOPE_CHANGED');
 const report=Object.freeze({kind:'CST_B00106_DETERMINISTIC_COMPARISON_REPORT_V1',environment:'CST-DEV',
 sourceCommit,scopeSha256:ACTUAL_SCOPE_SHA,successorId:scope.successorId,
 planFileSha256:scope.protectedPlanFileSha256,journalFileSha256:scope.coordinatorJournalFileSha256,
 archiveFileSha256:scope.initialArchiveFileSha256,archiveFileCount:8,
 jobSha256:scope.expectedJobSha256,eventsSha256:scope.expectedEventsSha256,
 confirmationRecordSha256:scope.originalConfirmationRecordSha256,observedAt,
 registryStatus:'RUNNING',originalEventCount:2,originalArtifactExit:65,
 evidenceMatches:true,independentExaminerAuthenticated:false,nativeOriginAuthenticated:false,
 ownerDecisionAuthorized:false,liveApplyAuthorized:false,grantsClaim:false,grantsExecution:false,
 grantsResult:false,grantsAck:false,decision:'HOLD'});
 return Object.freeze({report,reportSha256:evidenceHash(report)});
}
