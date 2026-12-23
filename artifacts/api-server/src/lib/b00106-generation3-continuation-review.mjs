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
export function inspectGeneration3ContinuationReview({settings,pr,files,ownerReview,review,correctedReview,now=Date.now()}={}){
 if(settings?.prNumber!==G3_CONTINUATION_PR||!sha(settings.candidateSha)||!sha(settings.expectedMergeSha)||
 settings.candidateSha===settings.expectedMergeSha||pr?.number!==G3_CONTINUATION_PR||pr.draft!==false||pr.merged!==true||
 pr.head?.sha!==settings.candidateSha||pr.merge_commit_sha!==settings.expectedMergeSha||pr.base?.ref!=='develop'||pr.base.sha!==forward.merge||
 pr.head.repo?.full_name!=='Travelintrips/AI-Task-Hub'||pr.base.repo?.full_name!=='Travelintrips/AI-Task-Hub'||
 review?.headSha!==settings.candidateSha||review.ciHeadSha!==settings.candidateSha||review.ciConclusion!=='success'||review.state!=='APPROVED'||
 review.reviewer?.toLowerCase()!=='bizportal'||correctedReview?.headSha!==forward.head||correctedReview.ciConclusion!=='success'||
 correctedReview.reviewer?.toLowerCase()!=='bizportal'||ownerReview?.user?.id!==343134351||ownerReview.user.login?.toLowerCase()!=='bizportal'||
 ownerReview.user.type!=='User'||String(ownerReview.id)!==review.reviewId||ownerReview.state!=='APPROVED'||ownerReview.commit_id!==settings.candidateSha||
 !['OWNER','MEMBER','COLLABORATOR'].includes(ownerReview.author_association)||
 !Number.isFinite(now)||now>=Date.parse(G3_REPAIR.deadline)||!Number.isFinite(Date.parse(ownerReview.submitted_at))||
 Date.parse(ownerReview.submitted_at)>now||new Date(ownerReview.submitted_at).toISOString()!==review.reviewedAt)deny('EXACT_REVIEW');
 if(!Array.isArray(files)||files.length!==pr.changed_files||files.length>100)deny('COMPLETE_FILES');
 const matches=files.filter(f=>f.filename===G3_CONTINUATION_SCOPE_FILE),f=matches[0];
 const line=continuationScopeBytes().slice(0,-1),patch='@@ -0,0 +1 @@\n+'+line;
 if(matches.length!==1||f.status!=='added'||f.sha!==blob()||f.additions!==1||f.deletions!==0||f.changes!==1||
 (f.patch!==patch&&f.patch!==patch+'\n'))deny('EXACT_SCOPE_FILE');
 return Object.freeze({kind:'B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY',scopeSha256:evidenceHash(continuationScopeBytes()),
 candidateSha:settings.candidateSha,mergeSha:settings.expectedMergeSha,reviewId:review.reviewId,deadline:G3_REPAIR.deadline,
 reviewEvidenceSha256:evidenceHash(review),githubReadAuthenticated:false,...grants});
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
 const token=await readB00106GithubAppReviewToken();if(!token)deny('AUTHENTICATED_READ_REQUIRED');
 const [review,correctedReview]=await Promise.all([readIndependentDevHoldReview(settings),readIndependentDevHoldReview({prNumber:forward.pr,candidateSha:forward.head,expectedMergeSha:forward.merge})]);
 const [pr,files,ownerReview]=await Promise.all([read('/pulls/'+G3_CONTINUATION_PR,token),read('/pulls/'+G3_CONTINUATION_PR+'/files?per_page=100',token),read('/pulls/'+G3_CONTINUATION_PR+'/reviews/'+review.reviewId,token)]);
 const p=inspectGeneration3ContinuationReview({settings,pr,files,ownerReview,review,correctedReview});
 // Recheck exact merged review after fetching scope and owner identity.
 const latest=await readIndependentDevHoldReview(settings);
 if(evidenceHash(latest)!==p.reviewEvidenceSha256)deny('REVIEW_CHANGED');
 return Object.freeze({...p,githubReadAuthenticated:true});
}
