// CST-DEV B001-06 archival automated review candidate. Verification only.
// This module is deliberately NOT an admission path. No live key, database,
// nonce writer, Owner consent, GitHub approval or worker authority is created.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
const OBS='CST_B00106_ARCHIVAL_OBSERVER_CANDIDATE_V2';
const REV='CST_B00106_ARCHIVAL_OPENCLAW_REVIEW_CANDIDATE_V2';
const names=['headSha','policySha256','scopeSha256','successorId','archiveFileSha256','journalFileSha256','jobSha256','eventsSha256','confirmationRecordSha256','nonceSha256'];
const limits=['nativeOriginAuthenticated','grantsClaim','grantsExecution','grantsAck','grantsResult'];
const common=['kind','environment',...names,'issuedAtMs','expiresAtMs'];
const observerKeys=[...common,'observerId','observedAtMs','eventCount','status','archiveFiles','readOnly','tlsVerified','rlsVerified','databaseFenceVerified',...limits];
const reviewerKeys=[...common,'reviewerAgentId','runId','observerEnvelopeSha256','decision',...limits];
const deny=x=>{throw Error('B00106_ARCHIVAL_OC_CANDIDATE_'+x)};
const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===ks.slice().sort().join('|');
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const canonical=(v,ks)=>JSON.stringify(Object.fromEntries(ks.map(k=>[k,v[k]])));
const hash=b=>createHash('sha256').update(b).digest('hex');
const bytes=(v,ks)=>v.kind+'\0'+canonical(v,ks);
function verifyEnvelope(e,ks,key){
 if(!exact(e,['claims','mac'])||!exact(e.claims,ks)||!hex(e.mac,64))deny('ENVELOPE_SHAPE');
 const mac=createHmac('sha256',key).update(bytes(e.claims,ks)).digest();
 if(!timingSafeEqual(mac,Buffer.from(e.mac,'hex')))deny('MAC');
 return e.claims;
}
function validateCommon(c,expected,now){
 if(c.environment!=='CST-DEV'||names.some(k=>c[k]!==expected[k])||
 !hex(c.headSha,40)||!uuid(c.successorId)||names.filter(k=>k.endsWith('Sha256')).some(k=>!hex(c[k],64))||
 limits.some(k=>c[k]!==false))deny('EXACT_DEV_SCOPE');
 if(!Number.isSafeInteger(now)||now<=0||!Number.isSafeInteger(c.issuedAtMs)||
 !Number.isSafeInteger(c.expiresAtMs)||c.issuedAtMs<=0||c.issuedAtMs>now||
 c.expiresAtMs<=now||c.expiresAtMs-c.issuedAtMs>90000)deny('FRESHNESS');
}
// Keys and expected bindings must come from separate, trusted server custody;
// model output/caller-created keys do not establish an independent reviewer.
export function inspectArchivalOpenClawCandidate({observerEnvelope,reviewerEnvelope,expected,observerKey,reviewerKey,now=Date.now()}={}){
 if(!exact(expected,[...names,'observerId','reviewerAgentId','runId'])||
 !Buffer.isBuffer(observerKey)||observerKey.length!==32||!Buffer.isBuffer(reviewerKey)||reviewerKey.length!==32||
 timingSafeEqual(observerKey,reviewerKey))deny('DISTINCT_PINNED_CUSTODY');
 const o=verifyEnvelope(observerEnvelope,observerKeys,observerKey);
 const r=verifyEnvelope(reviewerEnvelope,reviewerKeys,reviewerKey);
 validateCommon(o,expected,now);validateCommon(r,expected,now);
 if(o.kind!==OBS||o.observerId!==expected.observerId||typeof o.observerId!=='string'||!/^cst-dev-[a-z0-9-]{1,64}$/.test(o.observerId)||
 o.archiveFiles!==8||o.eventCount!==2||o.status!=='RUNNING'||
 ['readOnly','tlsVerified','rlsVerified','databaseFenceVerified'].some(k=>o[k]!==true)||
 !Number.isSafeInteger(o.observedAtMs)||o.observedAtMs>o.issuedAtMs||o.observedAtMs<=0||
 o.issuedAtMs-o.observedAtMs>5000||now-o.observedAtMs>90000)deny('ACTUAL_OBSERVER_REQUIRED');
 if(r.kind!==REV||r.reviewerAgentId!=='cst-engineering-reviewer'||r.reviewerAgentId!==expected.reviewerAgentId||
 !uuid(r.runId)||r.runId!==expected.runId||r.issuedAtMs<o.issuedAtMs||
 r.expiresAtMs>o.expiresAtMs||
 r.observerEnvelopeSha256!==hash(bytes(o,observerKeys)+'\0'+observerEnvelope.mac)||
 r.decision!=='ACCEPT_ARCHIVAL_DISPOSITION_ONLY')deny('EXACT_REVIEW_BINDING');
 return Object.freeze({kind:'B00106_ARCHIVAL_AUTOMATED_REVIEW_CANDIDATE',environment:'CST-DEV',
  headSha:o.headSha,scopeSha256:o.scopeSha256,policySha256:o.policySha256,
  nonceSha256:o.nonceSha256,runId:r.runId,expiresAtMs:r.expiresAtMs,
  observerEnvelopeSha256:r.observerEnvelopeSha256,reviewEnvelopeSha256:hash(bytes(r,reviewerKeys)+'\0'+reviewerEnvelope.mac),
  candidateSignaturesVerified:true,liveTrustEnrolled:false,nonceConsumed:false,independentExaminationProven:false,
  ownerDecisionAuthorized:false,liveApplyAuthorized:false,decision:'HOLD',
  nativeOriginAuthenticated:false,grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false});
}
