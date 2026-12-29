// Read-only GitHub evidence for the exact reviewed DEV candidate.
// Public read remains the default; optional DEV GitHub App auth is scoped read-only.
// This is review evidence, NOT execution authority.
import {evidenceHash} from './b00106-openai-solution.mjs';
import {readB00106GithubAppReviewToken} from './b00106-github-app-review-auth.mjs';

// Filter only after resolving dismissals and objections across all reviewers.
// The archival adapter separately fetches and validates the selected record.
function matchesStatement(review,digest){
 if(typeof review.body!=='string'||review.body.length>8192)return false;
 try{
  const statement=JSON.parse(review.body);
  return statement?.kind==='CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1'&&evidenceHash(statement)===digest;
 }catch{return false}
}
const ROOT='https://api.github.com/repos/Travelintrips/AI-Task-Hub';
const admitted=new WeakMap();
const REQUIRED=['AI Task DEV test, typecheck, build','B00106 actual Linux OS and PostgreSQL 17 composition'];
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const login=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
const fail=x=>{throw Error('B00106_RECOVERY_GITHUB_'+x)};
const iso=x=>{const d=new Date(x);if(!Number.isFinite(d.getTime()))fail('REVIEW_TIME_INVALID');return d.toISOString()};
async function get(path,token){
 const res=await fetch(ROOT+path,{method:'GET',redirect:'error',cache:'no-store',
  headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',
   ...(token?{Authorization:'Bearer '+token}:{})},
  signal:AbortSignal.timeout(8000)});
 if(res.status===429||(res.status===403&&res.headers.get('x-ratelimit-remaining')==='0'))fail('RATE_LIMITED');
 if(!res.ok)fail('READ_UNAVAILABLE');
 if(res.headers.get('link')?.includes('rel="next"'))fail('INCOMPLETE_PAGINATION');
 const raw=await res.text();if(raw.length>2000000)fail('RESPONSE_TOO_LARGE');
 return JSON.parse(raw);
}
export function inspectB00106RecoveryGithubReview({prNumber,candidateSha,pr,reviews,checks,reviewStatementSha256,reviewWindowSha256}={}){
 if(!Number.isSafeInteger(prNumber)||prNumber<1||!sha(candidateSha)||
  pr?.number!==prNumber||pr?.head?.sha!==candidateSha||
  pr?.base?.ref!=='develop'||pr?.base?.repo?.full_name!=='Travelintrips/AI-Task-Hub'||
  pr?.head?.repo?.full_name!=='Travelintrips/AI-Task-Hub'||
  !login(pr?.user?.login)||pr.draft!==false||pr.merged!==true||!sha(pr.merge_commit_sha))
  fail('EXACT_MERGED_DEV_CANDIDATE_REQUIRED');
 if(!Array.isArray(reviews)||reviews.length>100||!Array.isArray(checks?.check_runs)||
  checks.total_count!==checks.check_runs.length||checks.total_count>100)
  fail('COMPLETE_EVIDENCE_REQUIRED');
 // Latest substantive review per account; a dismissal or change request
 // must not be silently replaced with a previous approval.
 const latest=new Map();
 for(const r of reviews){
  if(!login(r?.user?.login)||!Number.isSafeInteger(r.id)||r.id<1||
     !['APPROVED','CHANGES_REQUESTED','DISMISSED','COMMENTED','PENDING'].includes(r.state))
   fail('REVIEW_SHAPE_INVALID');
  if(['COMMENTED','PENDING'].includes(r.state))continue;
  const key=r.user.login.toLowerCase(),time=Date.parse(r.submitted_at);
  if(!Number.isFinite(time))fail('REVIEW_TIME_INVALID');
  const old=latest.get(key);
  if(!old||time>old.time||(time===old.time&&r.id>old.r.id))latest.set(key,{r,time});
 }
 if([...latest.values()].some(({r})=>r.state==='CHANGES_REQUESTED'))fail('CHANGES_REQUESTED');
 const automated = reviewWindowSha256 !== undefined;
 if(prNumber===464&&!automated)fail('ARCHIVAL_WINDOW_INVALID');
 if(automated && (![447,464].includes(prNumber) || reviewStatementSha256!==undefined ||
    typeof reviewWindowSha256!=='string' || !/^[a-f0-9]{64}$/.test(reviewWindowSha256)))
  fail('ARCHIVAL_WINDOW_INVALID');
 if(prNumber===447 && !automated && (typeof reviewStatementSha256!=='string'||!/^[a-f0-9]{64}$/.test(reviewStatementSha256)))
  fail('ARCHIVAL_DIGEST_REQUIRED');
 const approvals=[...latest.values()].map(x=>x.r).filter(r=>r.state==='APPROVED'&&
  r.commit_id===candidateSha&&r.user.login.toLowerCase()!==pr.user.login.toLowerCase()&&
  ['OWNER','MEMBER','COLLABORATOR'].includes(r.author_association)&&r.user.type==='User')
  .sort((a,b)=>a.id-b.id);
 if(!approvals.length)fail('DISTINCT_EXACT_APPROVAL_REQUIRED');
 const selected=prNumber===447 && !automated
  ? approvals.find(review=>matchesStatement(review,reviewStatementSha256))
  : approvals[0];
 if(!selected)fail('ARCHIVAL_EVIDENCE_REVIEW_REQUIRED');
 for(const name of REQUIRED){
  const matches=checks.check_runs.filter(c=>c.name===name&&c.head_sha===candidateSha&&
    c.app?.slug==='github-actions'&&typeof c.details_url==='string'&&
    /^https:\/\/github\.com\/Travelintrips\/AI-Task-Hub\/actions\/runs\/\d+\/job\/\d+$/.test(c.details_url));
  if(matches.length!==1||matches[0].status!=='completed'||matches[0].conclusion!=='success')
   fail('REQUIRED_CI_NOT_PASS');
 }
 return Object.freeze({headSha:candidateSha,ciHeadSha:candidateSha,author:pr.user.login,
  reviewer:selected.user.login,reviewId:String(selected.id),state:'APPROVED',
  ciConclusion:'success',reviewedAt:iso(selected.submitted_at)});
}
export async function readB00106RecoveryGithubReview({prNumber,candidateSha,expectedMergeSha,reviewStatementSha256,reviewWindowSha256}={}){
 if(!Number.isSafeInteger(prNumber)||prNumber<1||!sha(candidateSha))fail('CONFIG_INVALID');
 const token=await readB00106GithubAppReviewToken();
 const [pr,reviews,checks]=await Promise.all([get('/pulls/'+prNumber,token),
  get('/pulls/'+prNumber+'/reviews?per_page=100',token),get('/commits/'+candidateSha+'/check-runs?per_page=100&filter=latest',token)]);
 if(expectedMergeSha!==undefined&&(!sha(expectedMergeSha)||pr?.merge_commit_sha!==expectedMergeSha))
  fail('MERGE_BINDING_MISMATCH');
 const evidence=inspectB00106RecoveryGithubReview({prNumber,candidateSha,pr,reviews,checks,reviewStatementSha256,reviewWindowSha256});
 admitted.set(evidence,{prNumber,reviewStatementSha256,reviewWindowSha256,mergeSha:pr.merge_commit_sha,readAt:Date.now()});
 return evidence;
}

export function requireB00106RecoveryGithubReview(evidence,{prNumber,candidateSha,expectedMergeSha,reviewStatementSha256,reviewWindowSha256,now=Date.now()}={}){
 const bound=admitted.get(evidence);
 if(!bound||bound.reviewWindowSha256!==reviewWindowSha256||bound.reviewStatementSha256!==reviewStatementSha256||bound.prNumber!==prNumber||bound.mergeSha!==expectedMergeSha||
    evidence.headSha!==candidateSha||Math.abs(now-bound.readAt)>30000)
  fail('AUTHENTICATED_CURRENT_REVIEW_REQUIRED');
 return evidence;
}

// Renew only an already authenticated review anchor. An expired object is
// never accepted as current authority: the identical review must be fetched
// again, with the same exact candidate, merge, approval and CI evidence.
export async function refreshExactB00106RecoveryGithubReview(previous,settings){
 const bound=admitted.get(previous);
 if(!bound||bound.prNumber!==settings?.prNumber||bound.mergeSha!==settings.expectedMergeSha||
  bound.reviewStatementSha256!==settings.reviewStatementSha256||bound.reviewWindowSha256!==settings.reviewWindowSha256||
  previous.headSha!==settings.candidateSha)fail('AUTHENTICATED_REVIEW_ANCHOR_REQUIRED');
 const fresh=await readB00106RecoveryGithubReview(settings);
 if(evidenceHash(fresh)!==evidenceHash(previous))fail('REVIEW_CHANGED_DURING_REFRESH');
 return requireB00106RecoveryGithubReview(fresh,settings);
}

// Independent DEV HOLD release review, not B001-06 operational authority.
// Keep the existing exact candidate review and independently verify both
// required GitHub Actions checks on the exact merged SHA as well.
export function inspectIndependentDevMergeChecks(expectedMergeSha,checks){
 if(!sha(expectedMergeSha)||!Array.isArray(checks?.check_runs)||
  checks.total_count!==checks.check_runs.length||checks.total_count>100)
  fail('DEV_HOLD_MERGE_EVIDENCE_REQUIRED');
 for(const name of REQUIRED){
  const matches=checks.check_runs.filter(c=>c.name===name&&c.head_sha===expectedMergeSha&&
    c.app?.slug==='github-actions'&&typeof c.details_url==='string'&&
    /^https:\/\/github\.com\/Travelintrips\/AI-Task-Hub\/actions\/runs\/\d+\/job\/\d+$/.test(c.details_url));
  // GitHub may retain an earlier cancelled check-run when a push run is
  // superseded by workflow_dispatch on the same exact merge SHA. Select the
  // newest exact-SHA check deterministically; a newer pending/failed run must
  // still deny the release rather than falling back to an older success.
  const ordered=matches.map(c=>({c,started:Date.parse(c.started_at)}));
  if(!ordered.length||ordered.some(x=>!Number.isFinite(x.started)||!Number.isSafeInteger(x.c.id)||x.c.id<1))
   fail('DEV_HOLD_MERGE_CI_NOT_PASS');
  ordered.sort((a,b)=>b.started-a.started||b.c.id-a.c.id);
  const latest=ordered[0].c;
  if(latest.status!=='completed'||latest.conclusion!=='success')
   fail('DEV_HOLD_MERGE_CI_NOT_PASS');
 }
 return true;
}
export async function readIndependentDevHoldReview({prNumber,candidateSha,expectedMergeSha}={}){
 if(!sha(expectedMergeSha)||candidateSha===expectedMergeSha)
  fail('DEV_HOLD_MERGE_BINDING_REQUIRED');
 const reviewed=await readB00106RecoveryGithubReview({prNumber,candidateSha,expectedMergeSha});
 const token=await readB00106GithubAppReviewToken();
 const checks=await get('/commits/'+expectedMergeSha+'/check-runs?per_page=100&filter=latest',token);
 inspectIndependentDevMergeChecks(expectedMergeSha,checks);
 requireB00106RecoveryGithubReview(reviewed,{prNumber,candidateSha,expectedMergeSha});
 return reviewed;
}
