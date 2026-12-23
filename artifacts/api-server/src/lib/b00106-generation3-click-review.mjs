import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {readIndependentDevHoldReview} from './b00106-recovery-github-review.mjs';
// Draft G3 consent reader: separate domain and WeakSet, no route or live authority.
import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {isGeneration3RuntimeEnabled,generation3RuntimeSettings} from './b00106-generation3-runtime-gate.mjs';
import {replacementRefreshScope} from './b00106-replacement-refresh-review.mjs';
const REPO='Travelintrips/AI-Task-Hub';
const OWNER_ID=343134351,OWNER_LOGIN='bizportal';
export const CLICK_KIND='CST_DEV_B00106_GENERATION3_AUTHORIZATION_REFRESH_V3';
export const CLICK_FILE='docs/ops/b00106-generation3-click-consent-v3.json';
export const CLICK_TITLE='CONSENT ONLY: approve exact CST-DEV B001-06 generation 3 recovery once';
export const CLICK_BODY='Owner: inspect the sole JSON file, then approve this exact HEAD for one generation 3 B001-06 recovery in CST-DEV. Do not merge. This review grants no broader authority.';
const V1='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1';
export const FOUR_HOURS_MS=4*60*60*1000;
const need=(ok,code)=>{if(!ok)throw Error('B00106_GENERATION3_CLICK_'+code)};
const sha=(v,n=40)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const id=v=>Number.isSafeInteger(v)&&v>0;
const iso=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(v)&&Number.isFinite(Date.parse(v));
const owner=u=>u?.id===OWNER_ID&&u?.login?.toLowerCase()===OWNER_LOGIN&&u?.type==='User';
const digest=s=>createHash('sha256').update(s).digest('hex');
const R11='6e65c1b6-1881-4d1d-9804-ad9a188bfe0a';
const G3='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
const HISTORY='279452c5-0ba9-4ddc-8666-b4bd6aa58819';
const R11_PROOF='19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a';
const R11_RECEIPT='7699bebd-b27e-4a11-96bd-37bc9094021f';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
export function clickConsentStatement(input,now=Date.now()){
 need(input?.kind===CLICK_KIND,'DOMAIN');
 const {generation,priorReplacementJobId,priorReservationReceiptId,priorRefreshProofSha256,priorDispositionEventId,priorDispositionSha256,priorR11LedgerSha256,...old}=input;
 need(generation===3&&priorReplacementJobId===R11&&priorReservationReceiptId===R11_RECEIPT&&
 priorRefreshProofSha256===R11_PROOF&&uuid(priorDispositionEventId)&&priorDispositionEventId!==R11_RECEIPT&&
 sha(priorDispositionSha256,64)&&sha(priorR11LedgerSha256,64)&&old.replacementJobId===G3&&old.archivedJobId===R11,'GENERATION_HISTORY');
 // Reuse the strict legacy structural scope ONLY after replacing the two
 // generation fields with their old values. Its old output is never authority.
 const scoped=replacementRefreshScope({...old,kind:V1,archivedJobId:HISTORY,replacementJobId:R11});
 const statement=Object.freeze({...scoped,kind:CLICK_KIND,archivedJobId:R11,replacementJobId:G3,
 generation,priorReplacementJobId,priorReservationReceiptId,priorRefreshProofSha256,priorDispositionEventId,priorDispositionSha256,priorR11LedgerSha256});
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
 need(id(prNumber)&&prNumber!==549&&sha(approvalHead)&&approvalHead!==statement.candidateSha&&approvalHead!==statement.mergeSha&&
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
  requiresAtomicOneShotConsumption:true,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}
async function get(path,token){
 const r=await fetch('https://api.github.com/repos/'+REPO+path,{method:'GET',redirect:'error',cache:'no-store',
  signal:AbortSignal.timeout(8000),headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',Authorization:'Bearer '+token}});
 need(r.ok&&!r.headers.get('link')?.includes('rel="next"'),'READ_INCOMPLETE');
 const raw=await r.text();need(raw.length<=2000000,'RESPONSE_SIZE');return JSON.parse(raw);
}
// Dedicated runtime gate, no caller-selected approval or credentials.
const authenticatedClickReviews=new WeakSet();
export async function readClickConsent({expected,prNumber,approvalHead}={}){
 need(isGeneration3RuntimeEnabled(),'DISABLED');
 const cfg=generation3RuntimeSettings();
 clickConsentStatement(expected);
 need(prNumber===cfg.consent.prNumber&&approvalHead===cfg.consent.approvalHead&&
  expected.candidateSha===cfg.review.candidateSha&&expected.mergeSha===cfg.review.expectedMergeSha&&
  expected.deployedSha===cfg.consent.deployedSha&&expected.consentBaseSha===cfg.consent.consentBaseSha&&
  expected.deadline===cfg.consent.deadline,'INPUT');
 const proof=await fetchCurrentClickProof({expected,prNumber,approvalHead});
 const result=Object.freeze({...proof,githubReadAuthenticated:true});
 authenticatedClickReviews.add(result);return result;
}

// Pre-deployment planner can inspect the same authenticated review without
// admitting it to the runtime WeakSet or requiring the not-yet-built image.
export async function readGeneration3PlannerConsent({expected,prNumber,approvalHead,consumedRepair=null}={}){
 need(process.platform==='linux'&&process.geteuid?.()===0&&process.env.NODE_ENV==='development'&&process.env.APP_ENV==='development'&&process.env.B00106_GITHUB_APP_REVIEW_AUTH_ENABLED==='true'&&!process.env.NODE_TEST_CONTEXT,'PLANNER_ROOT_REQUIRED');
 clickConsentStatement(expected);
 let forwardMerge=null;
 if(consumedRepair!==null){
  need(consumedRepair.prNumber===G3_REPAIR.repairPr&&prNumber===G3_REPAIR.consentPr&&approvalHead===G3_REPAIR.consentHead&&expected.candidateSha===G3_REPAIR.priorHead&&expected.mergeSha===G3_REPAIR.priorMerge&&expected.consentBaseSha===G3_REPAIR.priorMerge&&expected.deployedSha===G3_REPAIR.priorDeployed&&expected.manifestSha256===G3_REPAIR.manifestSha256&&expected.deadline===G3_REPAIR.deadline,'REPAIR_SCOPE');
  const prior=await readIndependentDevHoldReview({prNumber:G3_REPAIR.initialRepairPr,candidateSha:G3_REPAIR.initialRepairHead,expectedMergeSha:G3_REPAIR.initialRepairMerge});need(prior.reviewer?.toLowerCase()==='bizportal','REPAIR_REVIEW');
  const review=await readIndependentDevHoldReview(consumedRepair);need(review.reviewer?.toLowerCase()==='bizportal','REPAIR_REVIEW');
  forwardMerge=consumedRepair.expectedMergeSha;
 }
 const proof=await fetchCurrentClickProof({expected,prNumber,approvalHead,forwardMerge});
 return Object.freeze({...proof,githubReadAuthenticated:true,plannerReadOnly:true});
}
// Pure binding check only; the caller must independently authenticate the reviewed
// repair and current branch. GitHub's open PR base is a snapshot, not the branch tip.
export function inspectConsentBaseSnapshot(historical,forwardMerge,branchTip,observedBase,recheckedBase=observedBase,intermediate=null){
 need(sha(historical)&&sha(observedBase)&&observedBase===recheckedBase,'PR_CHANGED');
 if(forwardMerge===null){need(observedBase===historical,'PR_CHANGED');return observedBase}
 need(sha(forwardMerge)&&forwardMerge!==historical&&branchTip===forwardMerge,'REPAIR_BRANCH_CHANGED');
 need(intermediate===null||(sha(intermediate)&&intermediate!==historical&&intermediate!==forwardMerge),'REPAIR_BRANCH_CHANGED');
 need(observedBase===historical||observedBase===forwardMerge||observedBase===intermediate,'PR_CHANGED');
 return observedBase;
}
async function fetchCurrentClickProof({expected,prNumber,approvalHead,forwardMerge=null}){
 const {readB00106GithubAppReviewToken}=await import('./b00106-github-app-review-auth.mjs');
 const token=await readB00106GithubAppReviewToken();need(typeof token==='string'&&token.length>=20,'AUTHENTICATED_READ_REQUIRED');
 const pr=await get('/pulls/'+prNumber,token);
 const branchTip=forwardMerge===null?null:(await get('/branches/develop',token))?.commit?.sha;
 const intermediate=forwardMerge===null?null:G3_REPAIR.initialRepairMerge;
 const snapshot=inspectConsentBaseSnapshot(expected.consentBaseSha,forwardMerge,branchTip,pr.base?.sha,pr.base?.sha,intermediate);
 need(pr.head?.sha===approvalHead&&pr.state==='open','PR_CHANGED');
 const [reviews,ancestry,files]=await Promise.all([
  get('/pulls/'+prNumber+'/reviews?per_page=100',token),
  get('/compare/'+expected.deployedSha+'...'+expected.consentBaseSha,token),
  get('/pulls/'+prNumber+'/files?per_page=100',token)]);
 // The consumed repair has already authenticated the exact forward merge.
 // Validate the immutable historical consent against its original base only.
 const proof=inspectClickConsent({expected,prNumber,approvalHead,pr:{...pr,base:{...pr.base,sha:expected.consentBaseSha}},reviews,ancestry,files});
 // Recheck PR after parallel reads to reject any observed head/base/status race.
 const current=await get('/pulls/'+prNumber,token);
 const recheckedTip=forwardMerge===null?null:(await get('/branches/develop',token))?.commit?.sha;
 inspectConsentBaseSnapshot(expected.consentBaseSha,forwardMerge,recheckedTip,snapshot,current.base?.sha,intermediate);
 need(current.head?.sha===approvalHead&&current.state==='open'&&
  current.number===prNumber&&current.base?.repo?.full_name===REPO&&current.base.ref==='develop'&&current.head?.repo?.full_name===REPO&&current.user?.id===pr.user?.id&&current.merged===false&&current.draft===false&&current.title===CLICK_TITLE&&current.body===CLICK_BODY&&current.changed_files===1,'PR_CHANGED');
 return proof;
}

// Runtime consumers must use this guard, never the public boolean or a
// deserialized/caller-constructed proof. Re-reading GitHub remains necessary
// immediately before any future single-use consumption.
export function requireAuthenticatedClickConsent(proof){
 need(isGeneration3RuntimeEnabled()&&authenticatedClickReviews.has(proof),'AUTHENTICATED_REVIEW_REQUIRED');
 const cfg=generation3RuntimeSettings();
 need(proof.prNumber===cfg.consent.prNumber&&proof.approvalHead===cfg.consent.approvalHead&&
  proof.statement.candidateSha===cfg.review.candidateSha&&proof.statement.mergeSha===cfg.review.expectedMergeSha&&
  proof.statement.deployedSha===cfg.consent.deployedSha&&proof.statement.consentBaseSha===cfg.consent.consentBaseSha&&
  proof.statement.deadline===cfg.consent.deadline,'AUTHENTICATED_REVIEW_REQUIRED');
 const now=Date.now(),reviewed=Date.parse(proof.reviewedAt);
 clickConsentStatement(proof.statement,now);
 need(Number.isFinite(reviewed)&&reviewed<=now&&now-reviewed<=FOUR_HOURS_MS&&
  Date.parse(proof.statement.deadline)<=reviewed+FOUR_HOURS_MS,'STALE_OWNER_APPROVAL');
 return proof;
}
