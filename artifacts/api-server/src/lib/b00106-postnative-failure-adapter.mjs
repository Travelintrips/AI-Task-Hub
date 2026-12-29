// CST-DEV B001-06: reconcile a genuine post-native QA failure with the
// existing frozen OpenAI solver contract without inventing a legacy workerRun.
// This code does NOT verify new signatures, sign anything, create a lease,
// execute a model, record results, ACK a callback or grant Owner acceptance.
import {createHash} from 'node:crypto';
import {B006_INPUT,B006_WORKER,B006_BATCH,B006_JOB,scopeFor,
 evidenceHash,findProof} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';

const deny=why=>{throw Error('B00106_POSTNATIVE_SOLVER_BRIDGE_'+why)};
const sha=value=>createHash('sha256').update(value).digest('hex');
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const uuid=v=>typeof v==='string'&&
 /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const exact=(v,fields)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 Object.keys(v).sort().join('|')===[...fields].sort().join('|');
const ANCHOR=['kind','version','batchId','jobKey','bridgeJobId','callbackId',
 'operationId','sourceCommit','generationId','nativeRunId','originalNativeRunId',
 'claimReceiptId','custodianReceiptId','ownerReceiptId','leaseFenceSha256',
 'rootReleaseSha256','originalInputSha256','observationSha256','trajectorySha256',
 'witnessSha256','nonceSha256','nativeSignatureSha256',
 'custodianSignatureSha256'];
const PROOF=['kind','version','batchId','jobKey','bridgeJobId','callbackId',
 'operationId','releaseId','sourceCommit','provider','model','node',
 'recordedAt','generationId','originalNativeRunId','native','report',
 'claimReceiptId','nonceReceiptId','failureReceiptId','nonceSha256',
 'leaseFenceHash','rootReleaseSha256','anchor','anchorSha256','proofHash'];
const REPORT=['kind','inputSha256','exitCode','failureCode','sourceCommit','anchorSha256'];

export function enabledB00106PostnativeSolverBridge(env=process.env){
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&
   env.AI_TASK_DEV_B00106_POSTNATIVE_RECOVERY_ADAPTER_ENABLED==='true'&&
   (env===process.env||process.env.NODE_ENV==='test');
}

/**
 * Verify the real *persisted* post-native proof, not a caller-provided
 * "legacy" native payload. A reference containing only a run ID is never
 * evidence of a legacy agent run and must not be serialized as one.
 */
export function readB00106PostnativeFailureContext({
 evidence,scope=scopeFor(B006_RECLAIM_BRIDGE),config
}={}){
 if(!Array.isArray(evidence)||evidence.some(v=>typeof v!=='string')||
    !config||config.sourceCommit!==POSTNATIVE_SOURCE||
    !uuid(scope?.bridgeJobId)||scope.bridgeJobId!==B006_RECLAIM_BRIDGE)
   deny('PINNED_PROOF_AND_CONFIG_REQUIRED');
 if(evidence.some(value=>{
  try{return JSON.parse(value)?.kind==='B00106_FAILURE_PROOF'}catch{return false}
 }))deny('LEGACY_AND_POSTNATIVE_HISTORY_CANNOT_MIX');
 const p=findProof(evidence,'B00106_POSTNATIVE_FAILURE_PROOF',scope,config);
 if(!exact(p,PROOF)||p.sourceCommit!==POSTNATIVE_SOURCE||
    p.provider!=='openai'||p.originalNativeRunId!==POSTNATIVE_RUN||
    !uuid(p.generationId)||!uuid(p.claimReceiptId)||
    !uuid(p.nonceReceiptId)||!uuid(p.failureReceiptId)||
    !hash(p.nonceSha256)||!hash(p.leaseFenceHash)||
    !hash(p.rootReleaseSha256)||!hash(p.anchorSha256)||
    !exact(p.native,['kind','runId'])||
    p.native.kind!=='B00106_SIGNED_NATIVE_RUN_REFERENCE'||
    !uuid(p.native.runId)||p.native.runId===POSTNATIVE_RUN||
    !exact(p.report,REPORT)||
    p.report.kind!=='B00106_POSTNATIVE_VERIFIED_FAILURE_REPORT'||
    p.report.inputSha256!==evidenceHash(B006_INPUT)||
    p.report.exitCode!==65||p.report.failureCode!=='JSON_PARSE_ERROR'||
    p.report.sourceCommit!==POSTNATIVE_SOURCE||
    p.report.anchorSha256!==p.anchorSha256||
    !Number.isFinite(Date.parse(p.recordedAt))||
    !exact(p.anchor,ANCHOR)||
    p.anchor.kind!=='B00106_POSTNATIVE_SIGNED_FAILURE_ANCHOR'||
    p.anchor.version!==1||p.anchor.sourceCommit!==POSTNATIVE_SOURCE||
    p.anchor.batchId!==B006_BATCH||p.anchor.jobKey!==B006_JOB||
    p.anchor.bridgeJobId!==B006_RECLAIM_BRIDGE||
    p.anchor.operationId!==scope.operationId||
    p.anchor.callbackId!==scope.callbackId||
    p.anchor.generationId!==p.generationId||
    p.anchor.nativeRunId!==p.native.runId||
    p.anchor.originalNativeRunId!==POSTNATIVE_RUN||
    p.anchor.originalInputSha256!==p.report.inputSha256||
    p.anchor.claimReceiptId!==p.claimReceiptId||
    !uuid(p.anchor.custodianReceiptId)||!uuid(p.anchor.ownerReceiptId)||
    p.anchor.leaseFenceSha256!==p.leaseFenceHash||
    p.anchor.rootReleaseSha256!==p.rootReleaseSha256||
    p.anchor.nonceSha256!==p.nonceSha256||
    ['observationSha256','trajectorySha256','witnessSha256',
     'nativeSignatureSha256','custodianSignatureSha256'].some(k=>!hash(p.anchor[k]))||
    evidenceHash(p.anchor)!==p.anchorSha256)
   deny('POSTNATIVE_PROOF_OR_SIGNATURE_REFERENCE_INVALID');
 return Object.freeze({...p});
}

/**
 * Rebuild the real immutable 4th-claim -> nonce -> worker-failed chain.
 * All timestamps/IDs refer to database receipts. No raw lease token is
 * returned, and the original B00106_FAILURE_PROOF is not fabricated.
 */
export function verifyB00106PostnativeFailureHistory(rows,proof){
 if(!Array.isArray(rows)||rows.length>20||
    rows.some(e=>!uuid(e?.id)||typeof e.event_id!=='string'||
      !Number.isFinite(Date.parse(e.received_at)))||
    !proof||proof.kind!=='B00106_POSTNATIVE_FAILURE_PROOF')
   deny('EVENT_HISTORY_UNAVAILABLE');
 const claims=rows.filter(e=>e.kind==='JOB_CLAIMED');
 const claim=rows.find(e=>e.id===proof.claimReceiptId);
 const custodian=rows.find(e=>e.id===proof.anchor.custodianReceiptId);
 const owner=rows.find(e=>e.id===proof.anchor.ownerReceiptId);
 const nonces=rows.filter(e=>e.kind==='B00106_POSTNATIVE_NONCE_USED');
 const failures=rows.filter(e=>e.kind==='WORKER_FAILED');
 const nonce=nonces[0],failed=failures[0];
 if(claims.length<4||claims.length>5||!claim||
    claim.kind!=='JOB_CLAIMED'||claim.sender!==B006_WORKER||
    !claim.event_id.startsWith('claimed:')||
    !uuid(claim.event_id.slice(8))||
    sha(claim.event_id.slice(8))!==proof.leaseFenceHash||
    claim.payload?.b006PostNativeBlockedRecovery!==true||
    claim.payload?.originalNativeRunId!==POSTNATIVE_RUN||
    claim.payload?.custodianReceiptId!==proof.anchor.custodianReceiptId||
    claim.payload?.ownerReceiptId!==proof.anchor.ownerReceiptId||
    custodian?.sender!=='cst-dev-independent-source-verifier'||
    !['B00106_POSTNATIVE_BLOCKED_VERIFIED',
      'B00106_POSTNATIVE_CUSTODIAN_REFRESHED'].includes(custodian?.kind)||
    owner?.sender!=='OWNER'||
    !['B00106_POSTNATIVE_OWNER_APPROVED',
      'B00106_POSTNATIVE_OWNER_REAPPROVED'].includes(owner?.kind)||
    (custodian.kind==='B00106_POSTNATIVE_BLOCKED_VERIFIED'&&
     owner.kind!=='B00106_POSTNATIVE_OWNER_APPROVED')||
    (custodian.kind==='B00106_POSTNATIVE_CUSTODIAN_REFRESHED'&&
     owner.kind!=='B00106_POSTNATIVE_OWNER_REAPPROVED')||
    owner.payload?.custodianReceiptId!==custodian.id||
    new Date(custodian.received_at).getTime()>new Date(owner.received_at).getTime()||
    new Date(owner.received_at).getTime()>new Date(claim.received_at).getTime()||
    nonces.length!==1||failures.length!==1||!nonce||!failed||
    nonce.id!==proof.nonceReceiptId||
    nonce.event_id!=='b00106-pn-nonce:'+proof.nonceSha256||
    nonce.sender!=='cst-dev-postnative-writer'||
    failed.id!==proof.failureReceiptId||
    failed.sender!==B006_WORKER||
    failed.event_id!=='b00106-pn-failed:'+proof.native.runId||
    nonce.payload?.anchorSha256!==proof.anchorSha256||
    nonce.payload?.nonceSha256!==proof.nonceSha256||
    nonce.payload?.originalInputSha256!==proof.report.inputSha256||
    nonce.payload?.noAck!==true||
    nonce.payload?.noOwnerAcceptance!==true||
    failed.payload?.anchorSha256!==proof.anchorSha256||
    failed.payload?.nonceReceiptId!==nonce.id||
    failed.payload?.originalInputSha256!==proof.report.inputSha256||
    failed.payload?.nativeRunId!==proof.native.runId||
    failed.payload?.failureCode!=='JSON_PARSE_ERROR'||
    failed.payload?.exitCode!==65||
    new Date(claim.received_at).getTime()>new Date(nonce.received_at).getTime()||
    new Date(nonce.received_at).getTime()>new Date(failed.received_at).getTime())
   deny('FOURTH_CLAIM_NONCE_AND_FAILED_RECEIPTS_MISMATCH');
 return Object.freeze({mode:'GENUINE_POSTNATIVE_FAILURE',
  failureProofHash:proof.proofHash,originalNativeRunId:POSTNATIVE_RUN,
  nativeRunId:proof.native.runId,nonceReceiptId:nonce.id,
  failureReceiptId:failed.id,grantsClaim:false,grantsResult:false,
  grantsAck:false,releaseDecision:'NO_GO'});
}
