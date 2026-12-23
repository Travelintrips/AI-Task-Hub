// A distinct generation-three runtime gate. It does not itself confer
// reservation, lease or receipt authority; exact live ports must recheck
// the reviewed root/custody checkpoint and authenticated consent ledger.
import {lstatSync,readFileSync} from 'node:fs';
import {G3_OBSERVER_REQUIRED_OFF} from './b00106-successor-runtime-gate.mjs';
import {generation3RepairSettings} from './b00106-generation3-repair.mjs';
import {generation3ContinuationReviewSettings,generation3ContinuationRenewalSettings} from './b00106-generation3-continuation-review.mjs';
const BUILD='/app/artifacts/api-server/dist/build-sha';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const pr=x=>typeof x==='string'&&/^[1-9][0-9]{0,8}$/.test(x);
const token=x=>typeof x==='string'&&x.length>=32&&x.length<=4096;
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export const G3_RUNTIME_LEGACY_OFF=Object.freeze(G3_OBSERVER_REQUIRED_OFF.filter(k=>k!=='B00106_GENERATION3_RUNTIME_ENABLED'));
// New-generation pins do not edit the historical V1/V2 config.
export function generation3NativeConfig(e){
 const releaseId=e?.B00106_GENERATION3_RELEASE_ID,sourceCommit=e?.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,
  model=e?.B00106_GENERATION3_OPENAI_MODEL,node=e?.B00106_GENERATION3_NODE_BIN;
 if(!/^[a-z0-9._:-]{1,120}$/i.test(releaseId??'')||!sha(sourceCommit)||
  !/^[a-z0-9._:-]{1,100}$/i.test(model??'')||/codex/i.test(model)||typeof node!=='string'||node.length>260||
  !/^[a-z]:\\[^\r\n"'<>|]*\\node\.exe$/i.test(node))return null;
 return Object.freeze({releaseId,sourceCommit,provider:'openai',model,node});
}
// The native source remains the original reservation commit; the deployed
// application must be the exact separately reviewed continuation merge.
// This selector provides no authority and cannot extend the consent deadline.
export function generation3ReviewedBuild(e){
 const repair=generation3RepairSettings(e),continuation=generation3ContinuationReviewSettings(e),renewal=generation3ContinuationRenewalSettings(e);
 if(repair===false||continuation===false||renewal===false||renewal&&(!repair||!continuation)||continuation&&(!repair||
  [repair.candidateSha,repair.expectedMergeSha].some(x=>x===continuation.candidateSha||x===continuation.expectedMergeSha)))return null;
 const build=renewal?.release.mergeSha??continuation?.expectedMergeSha??repair?.expectedMergeSha??e?.B00106_GENERATION3_RUNTIME_REVIEW_MERGE;
 return sha(build)?build:null;
}
function generation3ScopeConfigured(e,now,terminal){
 const renewal=generation3ContinuationRenewalSettings(e);if(renewal===false)return false;
 if(!e||e.NODE_ENV!=='development'||e.APP_ENV!=='development'||e.NODE_TEST_CONTEXT!==undefined||
 e.PUBLIC_APP_BASE_URL!=='https://dev-ai-task.cstlogistic.co.id'||e.AI_TASK_DEV_B00106_ADMIN_HOLD!=='true'||
 e.B00106_GENERATION3_RUNTIME_ENABLED!=='true'||e.B00106_GENERATION3_OBSERVER_ENABLED!=='false'||
 e.B00106_GENERATION3_RESERVATION_ENABLED!==(renewal?'false':'true')||e.B00106_GENERATION3_EXECUTION_ENABLED!=='true'||
 e.B00106_GENERATION3_RECEIVER_ENABLED!=='true'||e.B00106_GITHUB_APP_REVIEW_AUTH_ENABLED!=='true'||
 !G3_RUNTIME_LEGACY_OFF.every(k=>e[k]==='false')||
 ['B00106_SUCCESSOR_DISPOSABLE_REGISTRY','B00106_GENERATION3_LIFECYCLE_FIXTURE','B00106_LINUX_FIXED_DB_FIXTURE_ENABLED','B00106_LINUX_OS_FIXTURE_ENABLED'].some(k=>e[k]!==undefined)||
 !pr(e.B00106_GENERATION3_RUNTIME_REVIEW_PR)||Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR)<=555||
 !sha(e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD)||!sha(e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE)||
 e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD===e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE||!generation3NativeConfig(e)||
 !pr(e.B00106_GENERATION3_CONSENT_PR)||Number(e.B00106_GENERATION3_CONSENT_PR)<=555||e.B00106_GENERATION3_CONSENT_PR===e.B00106_GENERATION3_RUNTIME_REVIEW_PR||
 !sha(e.B00106_GENERATION3_CONSENT_HEAD)||!sha(e.B00106_GENERATION3_CONSENT_BASE_SHA)||!sha(e.B00106_GENERATION3_CONSENT_DEPLOYED_SHA)||
 e.B00106_GENERATION3_CONSENT_DEPLOYED_SHA===e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD||
 [e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE,e.B00106_GENERATION3_CONSENT_BASE_SHA].includes(e.B00106_GENERATION3_CONSENT_HEAD)||
 !iso(e.B00106_GENERATION3_CONSENT_DEADLINE)||!Number.isFinite(now)||!generation3ReviewedBuild(e))return false;
 const deadline=Date.parse(e.B00106_GENERATION3_CONSENT_DEADLINE);
 if(renewal){
  const active=Date.parse(renewal.deadline);
  // Renewal never enables a new reservation or substitutes original consent.
  // Configuration is readiness only; authenticated review and IPC still required.
  return now>=deadline&&active>now&&active<=now+14400000;
 }
 return deadline<=now+14400000&&(terminal===true||deadline>now);
}
// App and explicit local coordinator keep distinct existing authenticated
// producer/receiver tokens. Root independent observer never receives them.
export function generation3RuntimeConfigured(e,now=Date.now(),terminal=false){
 return generation3ScopeConfigured(e,now,terminal)&&token(e.AI_TASK_BRIDGE_TOKEN)&&token(e.AI_TASK_BRIDGE_ACK_TOKEN)&&e.AI_TASK_BRIDGE_TOKEN!==e.AI_TASK_BRIDGE_ACK_TOKEN;
}
export function generation3RootObserverConfigured(e,now=Date.now(),terminal=false){
 return generation3ScopeConfigured(e,now,terminal)&&e.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED==='true'&&
 e.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED==='true'&&
 ['AI_TASK_BRIDGE_TOKEN','AI_TASK_BRIDGE_ACK_TOKEN','SUPABASE_DATABASE_URL','SUPABASE_DATABASE_URL_DEV','DATABASE_URL','DATABASE_URL_DEV'].every(k=>e[k]===undefined);
}
function exactBuild(merge){
 try{const s=lstatSync(BUILD);return s.isFile()&&!s.isSymbolicLink()&&s.uid===0&&(s.mode&0o222)===0&&s.size===41&&readFileSync(BUILD,'utf8')===merge+'\n'}catch{return false}
}
export function isGeneration3RuntimeEnabled(terminal=false){
 return generation3RuntimeConfigured(process.env,Date.now(),terminal)&&exactBuild(generation3ReviewedBuild(process.env));
}
export function generation3RuntimeSettings(terminal=false){
 if(!isGeneration3RuntimeEnabled(terminal))throw Error('B00106_GENERATION3_RUNTIME_DEFAULT_OFF');
 const e=process.env,renewal=generation3ContinuationRenewalSettings(e);
 return Object.freeze({...(renewal?{renewal}:{}),review:Object.freeze({prNumber:Number(e.B00106_GENERATION3_RUNTIME_REVIEW_PR),candidateSha:e.B00106_GENERATION3_RUNTIME_REVIEW_HEAD,expectedMergeSha:e.B00106_GENERATION3_RUNTIME_REVIEW_MERGE}),
 consent:Object.freeze({prNumber:Number(e.B00106_GENERATION3_CONSENT_PR),approvalHead:e.B00106_GENERATION3_CONSENT_HEAD,consentBaseSha:e.B00106_GENERATION3_CONSENT_BASE_SHA,deployedSha:e.B00106_GENERATION3_CONSENT_DEPLOYED_SHA,deadline:e.B00106_GENERATION3_CONSENT_DEADLINE})});
}
