// Source-only prototype. No grants or production runtime imports.
// The V1 inspector is unchanged in semantics. This V2 lane cannot be used
// by the existing planner, reservation writer, or database ledger.
import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {replacementRefreshScope} from './b00106-replacement-refresh-review.mjs';
const REPO='Travelintrips/AI-Task-Hub';
const OWNER_ID=343134351,OWNER_LOGIN='bizportal';
export const CLICK_KIND='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2';
export const CLICK_FILE='docs/ops/b00106-replacement-click-consent-v2.json';
export const CLICK_TITLE='CONSENT ONLY: approve exact CST-DEV B001-06 recovery once';
export const CLICK_BODY='Owner: inspect the sole JSON file, then approve this exact HEAD for one B001-06 recovery in CST-DEV. Do not merge. This review grants no broader authority.';
const V1='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1';
export const FOUR_HOURS_MS=4*60*60*1000;
const need=(ok,code)=>{if(!ok)throw Error('B00106_CLICK_'+code)};
const sha=(v,n=40)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const iso=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
const owner=u=>u?.id===OWNER_ID&&u?.login?.toLowerCase()===OWNER_LOGIN&&u?.type==='User';
const digest=s=>createHash('sha256').update(s).digest('hex');
export function clickConsentStatement(input,now=Date.now()){
 need(input?.kind===CLICK_KIND,'DOMAIN');
 const scoped=replacementRefreshScope({...input,kind:V1});
 const statement=Object.freeze({...scoped,kind:CLICK_KIND});
 need(iso(statement.deadline)&&Date.parse(statement.deadline)>now+120000&&
  Date.parse(statement.deadline)<=now+FOUR_HOURS_MS,'WINDOW');
 return statement;
}
export function canonicalClickBytes(statement){return JSON.stringify(statement,null,2)+'\n'}
export function clickConsentGitBlobSha(bytes){
 const b=Buffer.from(bytes,'utf8');
 return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
}
// Pure structural inspection. Never treat caller inputs as authenticated.
export function inspectClickConsent({expected,prNumber,approvalHead,pr,reviews,ancestry,files,now=Date.now()}={}){
 const statement=clickConsentStatement(expected,now);
 need(id(prNumber)&&sha(approvalHead)&&approvalHead!==statement.candidateSha&&approvalHead!==statement.mergeSha&&
  pr?.number===prNumber&&pr.state==='open'&&pr.draft===false&&pr.merged===false&&
  pr.title===CLICK_TITLE&&pr.body===CLICK_BODY&&pr.changed_files===1&&
  pr.base?.repo?.full_name===REPO&&pr.base.ref==='develop'&&pr.base.sha===statement.consentBaseSha&&
  pr.head?.repo?.full_name===REPO&&pr.head.sha===approvalHead&&id(pr.user?.id)&&
  pr.user.id!==OWNER_ID&&pr.user.login?.toLowerCase()!==OWNER_LOGIN,'PR_BINDING');
 need(ancestry&&['ahead','identical'].includes(ancestry.status)&&
  ancestry.base_commit?.sha===statement.deployedSha&&ancestry.merge_base_commit?.sha===statement.deployedSha&&
  ancestry.behind_by===0&&Array.isArray(ancestry.commits)&&ancestry.commits.length===ancestry.total_commits&&
  (ancestry.status==='ahead'?ancestry.ahead_by===ancestry.total_commits&&ancestry.total_commits>0&&
   ancestry.commits.at(-1)?.sha===statement.consentBaseSha:statement.deployedSha===statement.consentBaseSha&&
   ancestry.total_commits===0&&ancestry.ahead_by===0),'PREDECESSOR_ANCESTRY');
 const bytes=canonicalClickBytes(statement),blobSha=clickConsentGitBlobSha(bytes);
 const lines=bytes.slice(0,-1).split('\n'),n=lines.length,file=files?.[0];
 const expectedPatch='@@ -0,0 +1,'+n+' @@\n'+lines.map(line=>'+'+line).join('\n');
 // Existing App permission pull_requests:read suffices. Require full, exact added
 // diff; Git blob digest binds canonical bytes including final LF. No new contents access.
 need(Array.isArray(files)&&files.length===1&&file?.filename===CLICK_FILE&&file.status==='added'&&
  file.sha===blobSha&&file.previous_filename===undefined&&file.additions===n&&file.deletions===0&&
  file.changes===n,'SOLE_CONSENT_FILE');
 need(file.patch===expectedPatch||file.patch===expectedPatch+'\n','CANONICAL_ARTIFACT');
 need(Array.isArray(reviews)&&reviews.length>0&&reviews.length<=100,'REVIEW_LIST');
 const latest=new Map();
 for(const r of reviews){
  need(id(r?.id)&&id(r?.user?.id)&&['APPROVED','CHANGES_REQUESTED','DISMISSED','COMMENTED','PENDING'].includes(r.state),'REVIEW_SHAPE');
  if(['COMMENTED','PENDING'].includes(r.state))continue;
  const t=Date.parse(r.submitted_at);need(Number.isFinite(t)&&t<=now,'REVIEW_TIME');
  const prev=latest.get(r.user.id);
  if(!prev||t>prev.t||(t===prev.t&&r.id>prev.r.id))latest.set(r.user.id,{r,t});
 }
 need(![...latest.values()].some(({r})=>r.state==='CHANGES_REQUESTED'),'OBJECTION');
 const found=latest.get(OWNER_ID);
 need(found&&found.r.state==='APPROVED'&&owner(found.r.user)&&found.r.commit_id===approvalHead&&
  ['OWNER','MEMBER','COLLABORATOR'].includes(found.r.author_association),'EXPLICIT_OWNER_APPROVAL_REQUIRED');
 need(now-found.t<=FOUR_HOURS_MS&&found.t<Date.parse(statement.deadline)&&
  Date.parse(statement.deadline)<=found.t+FOUR_HOURS_MS,'STALE_OWNER_APPROVAL');
 const e={kind:CLICK_KIND,repository:REPO,prNumber,approvalHead,ownerId:OWNER_ID,ownerLogin:OWNER_LOGIN,
  reviewId:String(found.r.id),reviewedAt:new Date(found.t).toISOString(),statement,
  consentFile:CLICK_FILE,consentBlobSha:blobSha,consentSha256:digest(bytes)};
 return Object.freeze({...e,proofSha256:digest(JSON.stringify(e)),githubReadAuthenticated:false,sourceOnly:true,
  historicalOtpRenewed:false,requiresCurrentCustody:true,requiresIndependentLedgerReadback:true,
  requiresAtomicOneShotConsumption:true,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
async function get(path,token){
 const r=await fetch('https://api.github.com/repos/'+REPO+path,{method:'GET',redirect:'error',cache:'no-store',
  signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',Authorization:'Bearer '+token}});
 need(r.ok&&!r.headers.get('link')?.includes('rel="next"'),'READ_INCOMPLETE');
 const raw=await r.text();need(raw.length<=2000000,'RESPONSE_SIZE');return JSON.parse(raw);
}
// Separate source-only reader; no runtime consumer exists. No new credential.
const authenticatedClickReviews=new WeakSet();
export async function readClickConsent({expected,prNumber,approvalHead}={}){
 need(process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development'&&
  process.env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true'&&
  process.env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED==='true','DISABLED');
 clickConsentStatement(expected);need(id(prNumber)&&sha(approvalHead),'INPUT');
 const {readB00106GithubAppReviewToken}=await import('./b00106-github-app-review-auth.mjs');
 const token=await readB00106GithubAppReviewToken();need(typeof token==='string'&&token.length>=20,'AUTHENTICATED_READ_REQUIRED');
 const pr=await get('/pulls/'+prNumber,token);
 need(pr.head?.sha===approvalHead&&pr.base?.sha===expected.consentBaseSha&&pr.state==='open','PR_CHANGED');
 const [reviews,ancestry,files]=await Promise.all([
  get('/pulls/'+prNumber+'/reviews?per_page=100',token),
  get('/compare/'+expected.deployedSha+'...'+expected.consentBaseSha,token),
  get('/pulls/'+prNumber+'/files?per_page=100',token)]);
 const proof=inspectClickConsent({expected,prNumber,approvalHead,pr,reviews,ancestry,files});
 // Recheck PR after parallel reads to reject any observed head/base/status race.
 const current=await get('/pulls/'+prNumber,token);
 need(current.head?.sha===approvalHead&&current.base?.sha===expected.consentBaseSha&&current.state==='open'&&
  current.merged===false&&current.draft===false&&current.title===CLICK_TITLE&&current.body===CLICK_BODY&&current.changed_files===1,'PR_CHANGED');
 const result=Object.freeze({...proof,githubReadAuthenticated:true});
 authenticatedClickReviews.add(result);return result;
}

// Runtime consumers must use this guard, never the public boolean or a
// deserialized/caller-constructed proof. Re-reading GitHub remains necessary
// immediately before any future single-use consumption.
export function requireAuthenticatedClickConsent(proof){
 need(process.env.APP_ENV==='development'&&process.env.NODE_ENV==='development'&&
  process.env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true'&&
  process.env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED==='true'&&
  authenticatedClickReviews.has(proof),'AUTHENTICATED_REVIEW_REQUIRED');
 const now=Date.now(),reviewed=Date.parse(proof.reviewedAt);
 clickConsentStatement(proof.statement,now);
 need(Number.isFinite(reviewed)&&reviewed<=now&&now-reviewed<=FOUR_HOURS_MS&&
  Date.parse(proof.statement.deadline)<=reviewed+FOUR_HOURS_MS,'STALE_OWNER_APPROVAL');
 return proof;
}
