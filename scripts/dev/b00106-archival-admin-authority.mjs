// Separate archival disposition admission. This is not a DELL-origin receipt,
// native worker failure proof, or a new OTP system. No file or DB mutation here.
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {ACTUAL_SCOPE_SHA,ADMIN_MUTATION} from './b00106-expired-initial-admin-authority.mjs';
const DENY=x=>{throw Error('B00106_ARCHIVAL_ADMIN_'+x)};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const stamp=x=>{const n=Date.parse(x);if(typeof x!=='string'||!Number.isFinite(n)||new Date(n).toISOString()!==x)DENY('CLOCK');return n};
export const ARCHIVAL_POLICY_SHA='50f9fe1e1d07bd4e6cb2b600b6a9382e8d2fda8f07d71af3694f9b9a1c4d3162';
const noGrants=o=>o.grantsClaim===false&&o.grantsExecution===false&&o.grantsAck===false&&o.grantsResult===false;
const offKeys=['AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_EXECUTE','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','B00106_SUCCESSOR_COORDINATOR_ENABLED','B00106_SUCCESSOR_RECEIVER_EXECUTE','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'];
export function requireArchivalAdminGates(env,apply=false){
 if(env?.NODE_ENV!=='development'||env.APP_ENV!=='development'||env.NODE_TEST_CONTEXT!==undefined||
 env.B00106_INITIAL_RECONCILE_FIXTURE!==undefined||env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!==undefined||
 env.B00106_ARCHIVAL_DISPOSITION_FIXTURE!==undefined||env.B00106_ARCHIVAL_ADMIN_ENABLED!=='true'||
 ![undefined,'false'].includes(env.B00106_EXPIRED_INITIAL_ADMIN_ENABLED)||
 ![undefined,'false'].includes(env.B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED)||
 offKeys.some(k=>env[k]!=='false'))DENY('EXPLICIT_ARCHIVAL_DEV_OFF_GATES_REQUIRED');
 if(apply&&env.B00106_ARCHIVAL_ADMIN_APPLY_ENABLED!=='true')DENY('ARCHIVAL_APPLY_DEFAULT_OFF');
}
const fields=['kind','version','environment','policySha256','scopeSha256','decision','ownerDecisionRef',
 'issuedAt','expiresAt','reviewPr','reviewHead','reviewMerge','reviewStatementSha256','sourceManifestSha256',
 'nativeOriginAuthenticated','grantsClaim','grantsExecution','grantsAck','grantsResult'];
const automatedFields = fields.filter(k => k !== 'reviewStatementSha256').concat('reviewWindowSha256');
export function inspectArchivalAdminInputs({scope,proposal,approval,sourceManifest,rootPlan,planFileSha256,journalFileSha256,archiveFileSha256,now=Date.now()}={}){
 if(evidenceHash(scope??null)!==ACTUAL_SCOPE_SHA||evidenceHash(proposal??null)!==ARCHIVAL_POLICY_SHA||
 scope?.environment!=='CST-DEV'||scope?.projectRef!=='xssrfshdrtdfupgqwfdw'||
 proposal?.previousScopeSha256!==ACTUAL_SCOPE_SHA||proposal?.successorId!==scope.successorId||
 !same(scope.proposedMutation,ADMIN_MUTATION)||!same(proposal.mutation,ADMIN_MUTATION)||
 proposal.ownerDecisionRecorded!==false||proposal.independentPolicyReviewRecorded!==false||
 proposal.liveApplyAuthorized!==false)DENY('EXACT_POLICY_AND_SCOPE_REQUIRED');
 if(!rootPlan||rootPlan.successorId!==scope.successorId||rootPlan.candidateSha!==scope.originalCandidateSha||
 rootPlan.mergeSha!==scope.originalMergeSha||rootPlan.configSha256!==scope.originalConfigSha256||
 rootPlan.exclusionSha256!==scope.originalExclusionSha256||planFileSha256!==scope.protectedPlanFileSha256||
 journalFileSha256!==scope.coordinatorJournalFileSha256||archiveFileSha256!==scope.initialArchiveFileSha256)
  DENY('PROTECTED_ARCHIVE_OR_PLAN_CHANGED');
 const automated = approval?.version === 2;
 const validEvidence = automated
  ? exact(approval,automatedFields) && hex(approval.reviewWindowSha256)
  : approval?.version===1 && exact(approval,fields) && hex(approval.reviewStatementSha256);
 if(!validEvidence||approval.kind!=='B00106_ARCHIVAL_ADMIN_OWNER_DECISION'||
 approval.environment!=='CST-DEV'||approval.policySha256!==ARCHIVAL_POLICY_SHA||approval.scopeSha256!==ACTUAL_SCOPE_SHA||
 approval.decision!=='RECORD_ARCHIVED_INITIAL_ADMINISTRATIVE_DISPOSITION_ONLY'||
 !/^[a-z0-9_.:-]{12,180}$/i.test(approval.ownerDecisionRef??'')||
 (approval.reviewPr!==447&&!(automated&&approval.reviewPr===464))||!sha(approval.reviewHead)||!sha(approval.reviewMerge)||
 approval.reviewHead===scope.originalCandidateSha||approval.reviewMerge===scope.originalMergeSha||
 approval.sourceManifestSha256!==evidenceHash(sourceManifest??null)||
 approval.nativeOriginAuthenticated!==false||!noGrants(approval))
  DENY('SEPARATE_OWNER_DECISION_REQUIRED');
 const issued=stamp(approval.issuedAt),expires=stamp(approval.expiresAt);
 if(!Number.isFinite(now)||issued>now||now>=expires||expires<=issued||expires-issued>(automated ? 900000 : 1800000))
  DENY('FINITE_ARCHIVAL_WINDOW_REQUIRED');
 return Object.freeze({scope:structuredClone(scope),approval:structuredClone(approval),
  scopeSha256:ACTUAL_SCOPE_SHA,policySha256:ARCHIVAL_POLICY_SHA,approvalSha256:evidenceHash(approval),
  nativeOriginAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false});
}
// The reviewer attests examination of the actual protected archive/ledger,
// not just a generic policy or code approval. The author cannot mint this
// statement: it must be the exact body of the current independent GitHub review.
export function inspectArchivalReviewStatement({authority:a,review,record}={}){
 const s=a?.scope,p=a?.approval;
 if(!s||!p||review?.state!=='APPROVED'||review.headSha!==p.reviewHead||
 !/^[1-9][0-9]{0,18}$/.test(review.reviewId??'')||
 review.reviewer.toLowerCase()===review.author.toLowerCase()||
 String(record?.id)!==review.reviewId||record?.state!=='APPROVED'||record.commit_id!==p.reviewHead||
 record.user?.login!==review.reviewer||record.user?.type!=='User'||
 !['OWNER','MEMBER','COLLABORATOR'].includes(record.author_association)||
 new Date(record.submitted_at).toISOString()!==review.reviewedAt||
 typeof record.body!=='string'||record.body.length>8192)DENY('INDEPENDENT_EXACT_REVIEW_REQUIRED');
 let v;try{v=JSON.parse(record.body)}catch{DENY('ARCHIVAL_EVIDENCE_REVIEW_REQUIRED')}
 const keys=['kind','policySha256','scopeSha256','successorId','archiveFileSha256','journalFileSha256',
 'jobSha256','eventsSha256','confirmationRecordSha256','independentlyExaminedArchiveAndLedger',
 'nativeOriginAuthenticated','decision','grantsClaim','grantsExecution','grantsAck','grantsResult'];
 if(!exact(v,keys)||v.kind!=='CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1'||
 v.policySha256!==ARCHIVAL_POLICY_SHA||v.scopeSha256!==ACTUAL_SCOPE_SHA||v.successorId!==s.successorId||
 v.archiveFileSha256!==s.initialArchiveFileSha256||v.journalFileSha256!==s.coordinatorJournalFileSha256||
 v.jobSha256!==s.expectedJobSha256||v.eventsSha256!==s.expectedEventsSha256||
 v.confirmationRecordSha256!==s.originalConfirmationRecordSha256||
 v.independentlyExaminedArchiveAndLedger!==true||v.nativeOriginAuthenticated!==false||
 v.decision!=='ACCEPT_ARCHIVAL_DISPOSITION_ONLY'||!noGrants(v)||
 evidenceHash(v)!==p.reviewStatementSha256||stamp(review.reviewedAt)>stamp(p.issuedAt))
  DENY('ARCHIVAL_EVIDENCE_REVIEW_REQUIRED');
 return Object.freeze({reviewer:review.reviewer,reviewId:review.reviewId,
  statementSha256:evidenceHash(v),nativeOriginAuthenticated:false});
}
export async function readArchivalReviewStatement({authority,review}={}){
 if(!/^[1-9][0-9]{0,18}$/.test(review?.reviewId??'')||authority?.approval?.reviewPr!==447)
  DENY('INDEPENDENT_EXACT_REVIEW_REQUIRED');
 const url='https://api.github.com/repos/Travelintrips/AI-Task-Hub/pulls/447/reviews/'+review.reviewId;
 const res=await fetch(url,{method:'GET',redirect:'error',cache:'no-store',
  headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
  signal:AbortSignal.timeout(8000)});
 if(!res.ok)DENY('REVIEW_READ_UNAVAILABLE');
 const raw=await res.text();if(raw.length>65536)DENY('REVIEW_READ_UNAVAILABLE');
 return inspectArchivalReviewStatement({authority,review,record:JSON.parse(raw)});
}
