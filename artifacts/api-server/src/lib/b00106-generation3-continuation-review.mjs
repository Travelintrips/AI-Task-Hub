// Exact incident scope submitted with the existing repair PR, not a separate
// consent PR. The prior reservation, consent and deadline are not rewritten.
import {canonicalJson,evidenceHash} from './b00106-openai-solution.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as forward} from './b00106-generation3-forward-source.mjs';
import {readIndependentDevHoldReview} from './b00106-recovery-github-review.mjs';
import {readB00106GithubAppReviewToken} from './b00106-github-app-review-auth.mjs';
import {createHash} from 'node:crypto';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_REVIEW_'+x)};
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const root='https://api.github.com/repos/Travelintrips/AI-Task-Hub';
export const G3_CONTINUATION_PR=574;
export const G3_CONTINUATION_SCOPE_FILE='docs/ops/b00106-generation3-noeffect-continuation-scope.json';
export const G3_CONTINUATION_SCOPE=Object.freeze({
 kind:'CST_DEV_B00106_G3_EXACT_NO_EFFECT_CONTINUATION_V1',environment:'CST-DEV',successorId:G3_REPAIR.successorId,
 reservationReceiptId:G3_REPAIR.receiptId,reservationSha256:G3_REPAIR.reservationSha256,historicalCandidate:G3_REPAIR.priorHead,
 originalConsentPr:G3_REPAIR.consentPr,originalConsentHead:G3_REPAIR.consentHead,deadline:G3_REPAIR.deadline,
 reviewedCorrectedPr:forward.pr,reviewedCorrectedHead:forward.head,reviewedCorrectedMerge:forward.merge,
 nativeBundleSha256:'20212f1d0bdf920cbe23e103aa44fb2cbef921d8e9e9188685e37a306db2aa90',
 nativeCaptureSha256:'ef18fe66d3638e7d6dbab4e54e60c2d4fe91bf9baa34208b06dfc4f8bf5d7397',
 sourcePairSha256:'21e0d2219eee4984b545246a51f4c0a4d1566796a14cf7c8bc70047ae22081bd',
 requiresExpiredOriginalClaim:true,requiresIndependentNativeNoEffectReadback:true,requiresCurrentExistingCustody:true,
 maxAdditionalReservations:0,maxNoEffectContinuations:1,originalMaxInitialClaims:1,globalWorkers:false,productionChanges:false
});
export const continuationScopeBytes=()=>canonicalJson(G3_CONTINUATION_SCOPE)+'\n';
const blob=()=>{const b=Buffer.from(continuationScopeBytes());return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex')};
const grants={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
export function generation3ContinuationReviewSettings(e){
 const keys=['B00106_GENERATION3_CONTINUATION_REVIEW_PR','B00106_GENERATION3_CONTINUATION_REVIEW_HEAD','B00106_GENERATION3_CONTINUATION_REVIEW_MERGE'];
 if(keys.every(k=>e?.[k]===undefined))return null;
 const [pr,candidateSha,expectedMergeSha]=keys.map(k=>e?.[k]);
 if(pr!==String(G3_CONTINUATION_PR)||!sha(candidateSha)||!sha(expectedMergeSha)||candidateSha===expectedMergeSha||
 [forward.head,forward.merge,G3_REPAIR.priorHead,G3_REPAIR.priorMerge].some(x=>x===candidateSha||x===expectedMergeSha)||
 e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD!==G3_REPAIR.priorHead||e.B00106_GENERATION3_CONSENT_HEAD!==G3_REPAIR.consentHead||
 e.B00106_GENERATION3_CONSENT_DEADLINE!==G3_REPAIR.deadline||e.B00106_GENERATION3_REPAIR_REVIEW_PR!==String(G3_REPAIR.repairPr))return false;
 return Object.freeze({prNumber:G3_CONTINUATION_PR,candidateSha,expectedMergeSha});
}
// Public structural entrypoint always enforces original consent expiry.
// Only authenticated renewal can select the historical review after expiry.
export function inspectGeneration3ContinuationReview(input){
 return inspectContinuationReview(input,null);
}
function inspectContinuationReview({settings,pr,files,ownerReview,review,correctedReview,now=Date.now()}={},renewal){
 const renewed=renewal!==null&&authenticatedRenewalReviews.has(renewal)&&
 settings?.candidateSha==='9d2e56791cd4286fe483b491f9ebae2f3ad3e084'&&settings.expectedMergeSha===renewalBase&&
 Number.isFinite(now)&&now>=Date.parse(G3_REPAIR.deadline)&&now<Date.parse(renewal.statement.deadline);
 if(renewal!==null&&!renewed)deny('RENEWAL_AUTHENTICATED_REQUIRED');
 if(settings?.prNumber!==G3_CONTINUATION_PR||!sha(settings.candidateSha)||!sha(settings.expectedMergeSha)||
 settings.candidateSha===settings.expectedMergeSha||pr?.number!==G3_CONTINUATION_PR||pr.draft!==false||pr.merged!==true||
 pr.head?.sha!==settings.candidateSha||pr.merge_commit_sha!==settings.expectedMergeSha||pr.base?.ref!=='develop'||pr.base.sha!==forward.merge||
 pr.head.repo?.full_name!=='Travelintrips/AI-Task-Hub'||pr.base.repo?.full_name!=='Travelintrips/AI-Task-Hub'||
 review?.headSha!==settings.candidateSha||review.ciHeadSha!==settings.candidateSha||review.ciConclusion!=='success'||review.state!=='APPROVED'||
 review.reviewer?.toLowerCase()!=='bizportal'||correctedReview?.headSha!==forward.head||correctedReview.ciConclusion!=='success'||
 correctedReview.reviewer?.toLowerCase()!=='bizportal'||ownerReview?.user?.id!==343134351||ownerReview.user.login?.toLowerCase()!=='bizportal'||
 ownerReview.user.type!=='User'||String(ownerReview.id)!==review.reviewId||ownerReview.state!=='APPROVED'||ownerReview.commit_id!==settings.candidateSha||
 !['OWNER','MEMBER','COLLABORATOR'].includes(ownerReview.author_association)||
 !Number.isFinite(now)||(!renewed&&now>=Date.parse(G3_REPAIR.deadline))||!Number.isFinite(Date.parse(ownerReview.submitted_at))||
 Date.parse(ownerReview.submitted_at)>now||new Date(ownerReview.submitted_at).toISOString()!==review.reviewedAt)deny('EXACT_REVIEW');
 if(!Array.isArray(files)||files.length!==pr.changed_files||files.length>100)deny('COMPLETE_FILES');
 const matches=files.filter(f=>f.filename===G3_CONTINUATION_SCOPE_FILE),f=matches[0];
 const line=continuationScopeBytes().slice(0,-1),patch='@@ -0,0 +1 @@\n+'+line;
 if(matches.length!==1||f.status!=='added'||f.sha!==blob()||f.additions!==1||f.deletions!==0||f.changes!==1||
 (f.patch!==patch&&f.patch!==patch+'\n'))deny('EXACT_SCOPE_FILE');
 return Object.freeze({kind:'B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY',scopeSha256:evidenceHash(continuationScopeBytes()),
 candidateSha:settings.candidateSha,mergeSha:settings.expectedMergeSha,reviewId:review.reviewId,deadline:G3_REPAIR.deadline,
 reviewEvidenceSha256:evidenceHash(review),githubReadAuthenticated:false,...(renewed?{renewal}:{}),...grants});
}
async function read(path,token){
 const r=await fetch(root+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
 headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}});
 if(!r.ok||r.headers.get('link')?.includes('rel="next"'))deny('READ_INCOMPLETE');
 const raw=await r.text();if(raw.length>2000000)deny('READ_INCOMPLETE');return JSON.parse(raw);
}
// Exact source review plus both required candidate/merge checks. The reading
// function cannot enable the runtime and the scope alone cannot grant a claim.
export async function readGeneration3ContinuationReview(){
 if(arguments.length!==0||process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||process.env.NODE_TEST_CONTEXT!==undefined)deny('DEFAULT_OFF');
 const settings=generation3ContinuationReviewSettings(process.env);if(!settings)deny('DEFAULT_OFF');
 const renewalSettings=generation3ContinuationRenewalSettings(process.env);
 if(renewalSettings===false)deny('RENEWAL_CONFIG');
 const renewal=renewalSettings?await readGeneration3ContinuationRenewalReview():null;
 const token=await readB00106GithubAppReviewToken();if(!token)deny('AUTHENTICATED_READ_REQUIRED');
 const [review,correctedReview]=await Promise.all([readIndependentDevHoldReview(settings),readIndependentDevHoldReview({prNumber:forward.pr,candidateSha:forward.head,expectedMergeSha:forward.merge})]);
 const [pr,files,ownerReview]=await Promise.all([read('/pulls/'+G3_CONTINUATION_PR,token),read('/pulls/'+G3_CONTINUATION_PR+'/files?per_page=100',token),read('/pulls/'+G3_CONTINUATION_PR+'/reviews/'+review.reviewId,token)]);
 const p=inspectContinuationReview({settings,pr,files,ownerReview,review,correctedReview},renewal);
 // Recheck exact merged review after fetching scope and owner identity.
 const latest=await readIndependentDevHoldReview(settings);
 if(evidenceHash(latest)!==p.reviewEvidenceSha256||renewal&&(Date.now()>=Date.parse(renewal.statement.deadline)||evidenceHash(renewalSettings)!==evidenceHash(generation3ContinuationRenewalSettings(process.env))))deny('REVIEW_CHANGED');
 return Object.freeze({...p,githubReadAuthenticated:true});
}

// Separate renewal of the single reviewed continuation, NEVER of the historical
// reservation consent. Structural only until the authenticated reader and all
// admission/lease consumers are wired together in the reviewed release.
export const G3_CONTINUATION_RENEWAL_FILE='docs/ops/b00106-generation3-continuation-renewal.json';
export const G3_CONTINUATION_RENEWAL_TITLE='CONSENT ONLY: CST-DEV B001-06 G3 existing-reservation continuation';
export const G3_CONTINUATION_RENEWAL_BODY='Approve one no-effect continuation of the existing reservation only. Do not merge. No new reservation, global workers or production authority.';
const renewalBase='9816e9d72b9813dc452719fbd2d628a772f7415e';
// Exact incident lineage after the original renewal. The existing consent
// cannot authorize a new source revision or an additional transport attempt.
export const G3_TRANSPORT_RECOVERY_BASE='42016902a78890542b6cbac279989a5fc04acc22';
export const G3_TRANSPORT_RECOVERY_SCOPE=Object.freeze({
 kind:'CST_DEV_B00106_G3_TRANSPORT_RECOVERY_V1',priorReleasePr:575,priorConsentPr:576,
 priorReleaseMerge:G3_TRANSPORT_RECOVERY_BASE,
 originalCoordinatorJournalFileSha256:'f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836',
 originalTransportIntentFileSha256:'7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17',
 maxRecoveryTransportAttempts:1,requiresIndependentUncommittedReadback:true,
 preserveOriginalJournal:true,grantsExecution:false
});

const renewalHours=4*60*60*1000;
const forwardBase='f52de22839e7a400b0083b05486c42f342602746';
export const renewalForwardBase=pr=>pr===582?forwardBase:pr===584?'a4f69db528305b4c148f9e6c184a1195c7db4d2b':pr===586?'cb64cb053b516cc3a4b0065386e264f07401a77b':undefined;
const forwardExcluded=[forwardBase,renewalForwardBase(584),renewalForwardBase(586),'c86a0357232b487ed631e83342477529e2918d1a','32afd023535bb71991b5092319d83318f1a2015f','ceb20a109cc97f9ab5f9ea391e536e584f6363a3','10c667ccfb52746e11258b7de6f9bc5bd71f1f1e','885bc464e850de11280624c7b61c61d205c0b1fb','48dd6cda66bf7ec93abf1fe5a256eddd3d11647f','c0832ebe828ff3f6e574a74db25f2e28376613de'];
const authenticatedRenewalReviews=new WeakSet();
const exactTime=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
export function generation3ContinuationRenewalStatement({release,deadline}={}){
 const forward=renewalForwardBase(release?.prNumber);
 const recovery=Boolean(forward)||release?.baseSha===G3_TRANSPORT_RECOVERY_BASE;
 if(!Number.isSafeInteger(release?.prNumber)||release.prNumber<=G3_CONTINUATION_PR||
 (recovery?release.prNumber<=576:release.prNumber!==575)||
 !sha(release.candidateSha)||!sha(release.mergeSha)||release.candidateSha===release.mergeSha||
 (forward?release.baseSha!==forward||forwardExcluded.some(x=>x===release.candidateSha||x===release.mergeSha):
 ![renewalBase,G3_TRANSPORT_RECOVERY_BASE].includes(release.baseSha))||
 [renewalBase,G3_TRANSPORT_RECOVERY_BASE,G3_REPAIR.priorHead,G3_REPAIR.priorMerge].some(x=>x===release.candidateSha||x===release.mergeSha)||
 !exactTime(deadline)||Date.parse(deadline)<=Date.parse(G3_REPAIR.deadline))deny('RENEWAL_STATEMENT');
 return Object.freeze({kind:'CST_DEV_B00106_G3_CONTINUATION_RENEWAL_V1',environment:'CST-DEV',
 successorId:G3_REPAIR.successorId,reservationReceiptId:G3_REPAIR.receiptId,reservationSha256:G3_REPAIR.reservationSha256,
 originalConsentPr:G3_REPAIR.consentPr,originalConsentHead:G3_REPAIR.consentHead,originalDeadline:G3_REPAIR.deadline,
 originalContinuationPr:G3_CONTINUATION_PR,originalContinuationMerge:renewalBase,
 originalContinuationScopeSha256:evidenceHash(continuationScopeBytes()),
 reviewedReleasePr:release.prNumber,reviewedReleaseHead:release.candidateSha,reviewedReleaseMerge:release.mergeSha,
 deadline,maxAdditionalReservations:0,maxNoEffectContinuations:1,globalWorkers:false,productionChanges:false,
 ...(recovery?{transportRecovery:G3_TRANSPORT_RECOVERY_SCOPE}:{})});
}
export function inspectGeneration3ContinuationRenewal({release,deadline,prNumber,approvalHead,pr,files,reviews,now=Date.now()}={}){
 const statement=generation3ContinuationRenewalStatement({release,deadline}),until=Date.parse(deadline);
 if(!Number.isFinite(now)||now<Date.parse(G3_REPAIR.deadline)||until<=now||until>now+renewalHours||
 !Number.isSafeInteger(prNumber)||prNumber<=release.prNumber||!sha(approvalHead)||
 (renewalForwardBase(release.prNumber)&&forwardExcluded.includes(approvalHead))||
 [release.candidateSha,release.mergeSha,renewalBase,G3_REPAIR.consentHead].includes(approvalHead)||
 pr?.number!==prNumber||pr.state!=='open'||pr.draft!==false||pr.merged!==false||
 pr.title!==G3_CONTINUATION_RENEWAL_TITLE||pr.body!==G3_CONTINUATION_RENEWAL_BODY||pr.changed_files!==1||
 pr.base?.ref!=='develop'||pr.base.sha!==release.mergeSha||pr.base.repo?.full_name!=='Travelintrips/AI-Task-Hub'||
 pr.head?.sha!==approvalHead||pr.head.repo?.full_name!=='Travelintrips/AI-Task-Hub'||
 !Number.isSafeInteger(pr.user?.id)||pr.user.id<=0||pr.user.id===343134351||typeof pr.user.login!=='string'||pr.user.login.toLowerCase()==='bizportal')deny('RENEWAL_PR');
 const bytes=canonicalJson(statement)+'\n',body=Buffer.from(bytes),blobSha=createHash('sha1').update('blob '+body.length+'\0').update(body).digest('hex');
 const patch='@@ -0,0 +1 @@\n+'+bytes.slice(0,-1),f=files?.[0];
 if(!Array.isArray(files)||files.length!==1||f?.filename!==G3_CONTINUATION_RENEWAL_FILE||
 f.status!=='added'||f.sha!==blobSha||f.previous_filename!==undefined||f.additions!==1||f.deletions!==0||f.changes!==1||
 (f.patch!==patch&&f.patch!==patch+'\n'))deny('RENEWAL_ARTIFACT');
 if(!Array.isArray(reviews)||reviews.length===0||reviews.length>100)deny('RENEWAL_REVIEWS');
 const latest=new Map();
 for(const r of reviews){
  if(!Number.isSafeInteger(r?.id)||r.id<=0||!Number.isSafeInteger(r.user?.id)||r.user.id<=0||
   !['APPROVED','CHANGES_REQUESTED','DISMISSED','COMMENTED','PENDING'].includes(r.state))deny('RENEWAL_REVIEWS');
  if(['COMMENTED','PENDING'].includes(r.state))continue;
  const at=Date.parse(r.submitted_at),prev=latest.get(r.user.id);
  if(!Number.isFinite(at)||at>now)deny('RENEWAL_REVIEW_TIME');
  if(!prev||at>prev.at||at===prev.at&&r.id>prev.r.id)latest.set(r.user.id,{r,at});
 }
 const owner=latest.get(343134351);
 if([...latest.values()].some(({r})=>r.state==='CHANGES_REQUESTED')||
 !owner||owner.r.state!=='APPROVED'||owner.r.user.login?.toLowerCase()!=='bizportal'||owner.r.user.type!=='User'||
 owner.r.commit_id!==approvalHead||!['OWNER','MEMBER','COLLABORATOR'].includes(owner.r.author_association)||
 owner.at<Date.parse(G3_REPAIR.deadline)||owner.at>=until||now-owner.at>renewalHours||until>owner.at+renewalHours)deny('RENEWAL_OWNER_APPROVAL');
 const proof={kind:'B00106_G3_CONTINUATION_RENEWAL_REVIEW_BINDING_ONLY',statement,prNumber,approvalHead,
 reviewId:String(owner.r.id),reviewedAt:new Date(owner.at).toISOString(),artifactSha256:evidenceHash(bytes)};
 return Object.freeze({...proof,proofSha256:evidenceHash(proof),githubReadAuthenticated:false,...grants});
}

// No caller-selected proof, PR or token. Configuration is inert unless all
// exact fields are present; even an authenticated proof grants no execution.
const renewalKeys=['B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_PR','B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_HEAD',
 'B00106_GENERATION3_CONTINUATION_RENEWAL_RELEASE_MERGE','B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_PR',
 'B00106_GENERATION3_CONTINUATION_RENEWAL_CONSENT_HEAD','B00106_GENERATION3_CONTINUATION_RENEWAL_DEADLINE'];
const prId=x=>typeof x==='string'&&/^[1-9][0-9]{0,8}$/.test(x);
export function generation3ContinuationRenewalSettings(e){
 if(renewalKeys.every(k=>e?.[k]===undefined))return null;
 const [releasePr,candidateSha,mergeSha,consentPr,approvalHead,deadline]=renewalKeys.map(k=>e?.[k]);
 if(!prId(releasePr)||!prId(consentPr)||Number(consentPr)<=Number(releasePr)||!sha(approvalHead)||
 [candidateSha,mergeSha,renewalBase,G3_REPAIR.consentHead].includes(approvalHead)||
 generation3ContinuationReviewSettings(e)?.prNumber!==G3_CONTINUATION_PR||
 e.B00106_GENERATION3_CONTINUATION_REVIEW_HEAD!=='9d2e56791cd4286fe483b491f9ebae2f3ad3e084'||e.B00106_GENERATION3_CONTINUATION_REVIEW_MERGE!==renewalBase)return false;
 const release={prNumber:Number(releasePr),candidateSha,mergeSha,baseSha:renewalForwardBase(Number(releasePr))??(Number(releasePr)>576?G3_TRANSPORT_RECOVERY_BASE:renewalBase)};
 try{generation3ContinuationRenewalStatement({release,deadline});}catch{return false;}
 return Object.freeze({release:Object.freeze(release),prNumber:Number(consentPr),approvalHead,deadline});
}
export async function readGeneration3ContinuationRenewalReview(){
 if(arguments.length!==0||process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development'||process.env.NODE_TEST_CONTEXT!==undefined)deny('RENEWAL_DEFAULT_OFF');
 const settings=generation3ContinuationRenewalSettings(process.env);
 if(!settings)deny('RENEWAL_DEFAULT_OFF');
 const {release,prNumber,approvalHead,deadline}=settings;
 const token=await readB00106GithubAppReviewToken();
 if(!token)deny('RENEWAL_AUTHENTICATED_READ_REQUIRED');
 const reviewed=await readIndependentDevHoldReview({prNumber:release.prNumber,candidateSha:release.candidateSha,expectedMergeSha:release.mergeSha});
 if(reviewed.reviewer?.toLowerCase()!=='bizportal')deny('RENEWAL_RELEASE_REVIEW');
 const [source,branch,pr,files,reviews]=await Promise.all([
  read('/pulls/'+release.prNumber,token),read('/branches/develop',token),read('/pulls/'+prNumber,token),
  read('/pulls/'+prNumber+'/files?per_page=100',token),read('/pulls/'+prNumber+'/reviews?per_page=100',token)]);
 if(source.number!==release.prNumber||source.merged!==true||source.draft!==false||source.merge_commit_sha!==release.mergeSha||
 source.head?.sha!==release.candidateSha||source.head.repo?.full_name!=='Travelintrips/AI-Task-Hub'||source.base?.sha!==release.baseSha||
 source.base.ref!=='develop'||source.base.repo?.full_name!=='Travelintrips/AI-Task-Hub'||branch.commit?.sha!==release.mergeSha)deny('RENEWAL_RELEASE_BINDING');
 const proof=inspectGeneration3ContinuationRenewal({release,deadline,prNumber,approvalHead,pr,files,reviews});
 const [freshReview,freshBranch,freshPr,freshReviews]=await Promise.all([
  readIndependentDevHoldReview({prNumber:release.prNumber,candidateSha:release.candidateSha,expectedMergeSha:release.mergeSha}),
  read('/branches/develop',token),read('/pulls/'+prNumber,token),read('/pulls/'+prNumber+'/reviews?per_page=100',token)]);
 const fresh=inspectGeneration3ContinuationRenewal({release,deadline,prNumber,approvalHead,pr:freshPr,files,reviews:freshReviews});
 if(evidenceHash(reviewed)!==evidenceHash(freshReview)||freshBranch.commit?.sha!==release.mergeSha||
 proof.proofSha256!==fresh.proofSha256||evidenceHash(settings)!==evidenceHash(generation3ContinuationRenewalSettings(process.env)))deny('RENEWAL_CHANGED');
 const authenticated=Object.freeze({...fresh,githubReadAuthenticated:true});
 authenticatedRenewalReviews.add(authenticated);return authenticated;
}

// Identity check: only the authenticated GitHub reader can register renewal
// evidence. Structural inputs, even with matching fields, cannot enable recovery.
export function requireAuthenticatedGeneration3TransportRecovery(review,now=Date.now()){
 const r=review?.renewal;
 if(!r||!authenticatedRenewalReviews.has(r)||review.githubReadAuthenticated!==true||
 !r.statement?.transportRecovery||canonicalJson(r.statement.transportRecovery)!==canonicalJson(G3_TRANSPORT_RECOVERY_SCOPE)||
 !Number.isFinite(now)||now<Date.parse(r.reviewedAt)||now>=Date.parse(r.statement.deadline))deny('TRANSPORT_RECOVERY_AUTHENTICATED_REQUIRED');
 return r;
}
