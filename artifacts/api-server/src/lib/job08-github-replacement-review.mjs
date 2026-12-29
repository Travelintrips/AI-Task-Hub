// Read-only, purpose-bound Owner consent evidence. NOT a registration,
// login session, DB grant, worker or replacement for Core Owner admission.
import {createHash} from 'node:crypto';
const REPO='Travelintrips/AI-Task-Hub';
const API='https://api.github.com/repos/'+REPO;
const OWNER_ID=343134351;
const OWNER_LOGIN='bizportal';
const KIND='CST_DEV_JOB08_GITHUB_REPLACEMENT_CONSENT_V1';
const PURPOSE='master483-job08-v1';
const INTENT='REPLACE_EXPIRED_JOB08_DEV_196_NO_MODEL';
const KEYS=['kind','purpose','intent','jobId','coreReleaseSha','hubReleaseSha','deadline','priorJobId','priorHubTaskId','priorProofSha256'];
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/.test(x);
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const fail=code=>{throw Error('JOB08_GITHUB_'+code)};
const need=(ok,code)=>{if(!ok)fail(code)};
const safeId=x=>Number.isSafeInteger(x)&&x>0;
const iso=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(x)&&Number.isFinite(Date.parse(x));
function statement(x,now){
 need(exact(x,KEYS)&&x.kind===KIND&&x.purpose===PURPOSE&&x.intent===INTENT&&uuid(x.jobId)&&x.jobId==='433b9984-04c3-4adc-8f0f-80c058b11153'&&x.priorJobId==='a8faaa0d-a9ec-4425-b9eb-b222f2984061'&&x.priorHubTaskId===196&&x.priorProofSha256==='699da4674c07d8bbe26f76f293f70a7f45cb2c0523a2bc5cbb2146c0e0cc18e9'&&sha(x.coreReleaseSha)&&sha(x.hubReleaseSha)&&iso(x.deadline),'STATEMENT');
 const end=Date.parse(x.deadline);
 need(end>now+120_000&&end<=now+30*60_000,'WINDOW');
 return Object.fromEntries(KEYS.map(k=>[k,x[k]]));
}
const owner=u=>u?.id===OWNER_ID&&u?.login?.toLowerCase()===OWNER_LOGIN&&u?.type==='User';
function sameConsent(body,want){
 try{
  if(typeof body!=='string'||body.length>2048)return false;
  const x=JSON.parse(body);
  return exact(x,KEYS)&&KEYS.every(k=>x[k]===want[k]);
 }catch{return false;}
}
export function inspectJob08GithubReplacementReview({expected,prNumber,approvalHead,pr,reviews,now=Date.now()}={}){
 const want=statement(expected,now);
 need(safeId(prNumber)&&sha(approvalHead)&&pr?.number===prNumber&&pr?.state==='open'&&pr?.draft===false&&pr?.merged===false&&
  pr?.base?.repo?.full_name===REPO&&pr?.base?.ref==='develop'&&pr?.head?.repo?.full_name===REPO&&pr?.head?.sha===approvalHead&&
  safeId(pr?.user?.id)&&pr.user.id!==OWNER_ID&&pr.user.login?.toLowerCase()!==OWNER_LOGIN,'PR_BINDING');
 need(Array.isArray(reviews)&&reviews.length>0&&reviews.length<=100,'REVIEWS');
 const latest=new Map();
 for(const r of reviews){
  need(safeId(r?.id)&&safeId(r?.user?.id)&&['APPROVED','CHANGES_REQUESTED','DISMISSED','COMMENTED','PENDING'].includes(r.state),'REVIEW_SHAPE');
  if(['COMMENTED','PENDING'].includes(r.state))continue;
  const t=Date.parse(r.submitted_at);
  need(Number.isFinite(t)&&t<=now+5000,'REVIEW_TIME');
  const prev=latest.get(r.user.id);
  if(!prev||t>prev.t||(t===prev.t&&r.id>prev.r.id))latest.set(r.user.id,{r,t});
 }
 need(![...latest.values()].some(({r})=>r.state==='CHANGES_REQUESTED'),'OBJECTION');
 const found=latest.get(OWNER_ID);
 need(found&&found.r.state==='APPROVED'&&owner(found.r.user)&&found.r.commit_id===approvalHead&&
  ['OWNER','MEMBER','COLLABORATOR'].includes(found.r.author_association)&&sameConsent(found.r.body,want),'EXPLICIT_OWNER_APPROVAL_REQUIRED');
 need(now-found.t<=10*60_000&&found.t<=now&&found.t<Date.parse(want.deadline),'STALE_OWNER_APPROVAL');
 const evidence={kind:KIND,repository:REPO,prNumber,approvalHead,ownerId:OWNER_ID,ownerLogin:OWNER_LOGIN,
  reviewId:String(found.r.id),reviewedAt:new Date(found.t).toISOString(),statement:want};
 return Object.freeze({...evidence,proofSha256:createHash('sha256').update(JSON.stringify(evidence)).digest('hex'),
  hubRegistrationPermitted:false,coreAdmissionRequired:true,genericDispatchPermitted:false,modelRequestsPermitted:false});
}
async function get(path,token){
 const response=await fetch(API+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),
  headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',Authorization:'Bearer '+token}});
 need(response.ok&&!response.headers.get('link')?.includes('rel="next"'),'READ_INCOMPLETE');
 const raw=await response.text();need(raw.length<=2_000_000,'RESPONSE_SIZE');return JSON.parse(raw);
}
export async function readJob08GithubReplacementReview({expected,prNumber,approvalHead}={}){
 statement(expected,Date.now());need(safeId(prNumber)&&sha(approvalHead),'INPUT');
 // Existing narrow read-only GitHub installation credential. No public
 // unauthenticated fallback, PAT, permission expansion, or B001-06 authority.
 const {readB00106GithubAppReviewToken}=await import('./b00106-github-app-review-auth.mjs');
 const token=await readB00106GithubAppReviewToken();
 need(typeof token==='string'&&token.length>=20,'AUTHENTICATED_READ_REQUIRED');
 const [pr,reviews]=await Promise.all([get('/pulls/'+prNumber,token),get('/pulls/'+prNumber+'/reviews?per_page=100',token)]);
 return inspectJob08GithubReplacementReview({expected,prNumber,approvalHead,pr,reviews});
}
