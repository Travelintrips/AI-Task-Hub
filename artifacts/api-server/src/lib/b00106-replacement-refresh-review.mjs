// Source-only new Owner decision. Historical OTP is immutable, not renewed.
// No import from a route or reservation/lifecycle writer; no authority minted.
import {createHash} from 'node:crypto';
const REPO='Travelintrips/AI-Task-Hub';
const API='https://api.github.com/repos/'+REPO;
const OWNER_ID=343134351, OWNER_LOGIN='bizportal';
const fixed=Object.freeze({
 kind:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1',
 purpose:'master483-job05-b00106',
 intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',
 authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',
 maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,
 globalWorkers:false,productionChanges:false,
 environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',
 batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',
 parentJobId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',
 archivedJobId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819',
 replacementJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',
 priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',
 priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',
 priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',
 priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb'
});
const dynamic=['deployedSha','consentBaseSha','candidateSha','mergeSha','manifestSha256','exclusionSha256','reviewEvidenceSha256',
 'parentHistorySha256','archiveHistorySha256','predecessorAcceptanceSha256','deadline'];
const KEYS=[...Object.keys(fixed),...dynamic];
const sha=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const id=x=>Number.isSafeInteger(x)&&x>0;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const need=(ok,code)=>{if(!ok)throw Error('B00106_REPLACEMENT_REFRESH_'+code)};
const iso=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
export function replacementRefreshScope(input){
 need(exact(input,KEYS)&&Object.entries(fixed).every(([k,v])=>input[k]===v),'FIXED_SCOPE');
 need(sha(input.deployedSha,40)&&sha(input.consentBaseSha,40)&&sha(input.candidateSha,40)&&sha(input.mergeSha,40)&&
  input.candidateSha!==fixed.priorCandidateSha&&input.candidateSha!==input.mergeSha,'RELEASE_BINDING');
 need(dynamic.filter(k=>k.endsWith('Sha256')).every(k=>sha(input[k],64))&&input.manifestSha256!==fixed.priorManifestSha256,'FRESH_MANIFEST');
 return Object.freeze(Object.fromEntries(KEYS.map(k=>[k,input[k]])));
}
export function replacementRefreshStatement(input,now=Date.now()){
 const result=replacementRefreshScope(input);
 need(iso(result.deadline)&&Date.parse(result.deadline)>now+120000&&Date.parse(result.deadline)<=now+30*60000,'WINDOW');
 return result;
}
const owner=u=>u?.id===OWNER_ID&&u?.login?.toLowerCase()===OWNER_LOGIN&&u?.type==='User';
const sameBody=(body,want)=>{
 try{if(typeof body!=='string'||body.length>4096)return false;const pairs=body.match(/"(?:[^"\\]|\\.)*"\s*:/g)??[];if(pairs.length!==KEYS.length)return false;const x=JSON.parse(body);return exact(x,KEYS)&&KEYS.every(k=>x[k]===want[k]);}catch{return false;}
};
// Pure structural review. Caller-supplied PR/reviews are not authenticated.
export function inspectB00106ReplacementRefreshReview({expected,prNumber,approvalHead,pr,reviews,ancestry,now=Date.now()}={}){
 const want=replacementRefreshStatement(expected,now);
 need(id(prNumber)&&sha(approvalHead,40)&&approvalHead!==want.candidateSha&&approvalHead!==want.mergeSha&&
 pr?.number===prNumber&&pr.state==='open'&&pr.draft===false&&pr.merged===false&&
 pr.base?.repo?.full_name===REPO&&pr.base.ref==='develop'&&pr.base.sha===want.consentBaseSha&&
 pr.head?.repo?.full_name===REPO&&pr.head.sha===approvalHead&&id(pr.user?.id)&&
 pr.user.id!==OWNER_ID&&pr.user.login?.toLowerCase()!==OWNER_LOGIN,'CONSENT_PR_BINDING');
 need(ancestry&&['ahead','identical'].includes(ancestry.status)&&
  ancestry.base_commit?.sha===want.deployedSha&&ancestry.merge_base_commit?.sha===want.deployedSha&&
  ancestry.behind_by===0&&Array.isArray(ancestry.commits)&&
  ancestry.commits.length===ancestry.total_commits&&
  (ancestry.status==='ahead'
   ? ancestry.ahead_by===ancestry.total_commits&&ancestry.total_commits>0&&ancestry.commits.at(-1)?.sha===want.consentBaseSha
   : want.deployedSha===want.consentBaseSha&&ancestry.total_commits===0&&ancestry.ahead_by===0),
  'PREDECESSOR_ANCESTRY');
 need(Array.isArray(reviews)&&reviews.length>0&&reviews.length<=100,'REVIEW_LIST');
 const latest=new Map();
 for(const r of reviews){
  need(id(r?.id)&&id(r?.user?.id)&&['APPROVED','CHANGES_REQUESTED','DISMISSED','COMMENTED','PENDING'].includes(r.state),'REVIEW_SHAPE');
  if(['COMMENTED','PENDING'].includes(r.state))continue;
  const t=Date.parse(r.submitted_at);
  need(Number.isFinite(t)&&t<=now,'REVIEW_TIME');
  const prev=latest.get(r.user.id);
  if(!prev||t>prev.t||(t===prev.t&&r.id>prev.r.id))latest.set(r.user.id,{r,t});
 }
 need(![...latest.values()].some(({r})=>r.state==='CHANGES_REQUESTED'),'OBJECTION');
 const found=latest.get(OWNER_ID);
 need(found&&found.r.state==='APPROVED'&&owner(found.r.user)&&found.r.commit_id===approvalHead&&
 ['OWNER','MEMBER','COLLABORATOR'].includes(found.r.author_association)&&sameBody(found.r.body,want),'EXPLICIT_OWNER_APPROVAL_REQUIRED');
 need(now-found.t<=10*60000&&found.t<Date.parse(want.deadline),'STALE_OWNER_APPROVAL');
 const e=Object.freeze({kind:fixed.kind,repository:REPO,prNumber,approvalHead,ownerId:OWNER_ID,ownerLogin:OWNER_LOGIN,
 reviewId:String(found.r.id),reviewedAt:new Date(found.t).toISOString(),statement:want});
 return Object.freeze({...e,proofSha256:createHash('sha256').update(JSON.stringify(e)).digest('hex'),
 githubReadAuthenticated:false,sourceOnly:true,historicalOtpRenewed:false,requiresCurrentCustody:true,
 requiresIndependentLedgerReadback:true,requiresAtomicOneShotConsumption:true,
 grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
async function get(path,token){
 const response=await fetch(API+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
 headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',Authorization:'Bearer '+token}});
 need(response.ok&&!response.headers.get('link')?.includes('rel="next"'),'READ_INCOMPLETE');
 const raw=await response.text();need(raw.length<=2000000,'RESPONSE_SIZE');return JSON.parse(raw);
}
// Existing read-only installation credential only. Never a PAT, fallback, OTP
// send, database mutation or replacement of the existing proof WeakMap.
const authenticatedRefreshReviews=new WeakSet();
export async function readB00106ReplacementRefreshReview({expected,prNumber,approvalHead}={}){
 need(process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development'&&
 process.env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true','DISABLED');
 replacementRefreshStatement(expected);need(id(prNumber)&&sha(approvalHead,40),'INPUT');
 const {readB00106GithubAppReviewToken}=await import('./b00106-github-app-review-auth.mjs');
 const token=await readB00106GithubAppReviewToken();need(typeof token==='string'&&token.length>=20,'AUTHENTICATED_READ_REQUIRED');
 const [pr,reviews,ancestry]=await Promise.all([
  get('/pulls/'+prNumber,token),get('/pulls/'+prNumber+'/reviews?per_page=100',token),
  get('/compare/'+expected.deployedSha+'...'+expected.consentBaseSha,token)]);
 const proof=inspectB00106ReplacementRefreshReview({expected,prNumber,approvalHead,pr,reviews,ancestry});
 const result=Object.freeze({...proof,githubReadAuthenticated:true});
 authenticatedRefreshReviews.add(result);return result;
}

export function requireAuthenticatedReplacementRefreshReview(proof){
 need(process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development'&&process.env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true'&&authenticatedRefreshReviews.has(proof),'AUTHENTICATED_REVIEW_REQUIRED');
 replacementRefreshStatement(proof.statement);need(Date.now()-Date.parse(proof.reviewedAt)<=600000,'STALE_OWNER_APPROVAL');return proof;
}
