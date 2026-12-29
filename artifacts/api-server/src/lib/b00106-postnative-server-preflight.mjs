// CST-DEV B001-06: server-side read-only preflight for the post-native observer.
// This is NOT a producer verifier, result endpoint, or receiver ACK authority.
// Do not import into a live route until independent native-child and DB proofs exist.
import {createHash} from 'node:crypto';
import {B006_RECLAIM_BATCH,B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_RUN,POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';

const deny=reason=>{throw Error('B00106_POSTNATIVE_SERVER_PREFLIGHT_'+reason)};
const sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&
 Object.keys(obj).sort().join('|')===[...keys].sort().join('|');
const OBS_KEYS=['kind','version','bridgeJobId','batchId','generationId','oldNativeRunId',
 'newNativeRunId','sessionId','phase','modelOutcome','modelReportedExitCode',
 'actualIndependentQaExitCode','qaFailureCode','nativeTerminalObserved',
 'nativeToolChildExitVerified','originalNativePreserved','evidenceHashes',
 'observedAt','forensicReadbackAfterLease','provisionalFailure','grantsClaim',
 'grantsExecution','grantsResult','grantsAck','releaseDecision'];
const HASH_FIELDS=['instructionBytes','sealBytes','nativeIntentBytes','rawBytes',
 'captureBytes','nativeReceiptBytes','qaIntentBytes','originalBytes','artifactBytes'];
const DB_KEYS=['kind','bridgeId','sourceCommit','batchId','jobKey','status','owner',
 'source','leaseFenceSha256','leaseUntil','claimEventId','claimReceiptId',
 'thirdClaimReceiptId','custodianReceiptId','ownerReceiptId',
 'historicalEventCount','priorNativeRunId','callbackRecorded','resultRecorded',
 'ackRecorded','observedAt'];

/**
 * Cross-check an externally supplied observer receipt and separate DB readback.
 * These are untrusted INPUTS, not proof of database authenticity. Even matching
 * inputs cannot authenticate a native-tool OS child exit or enable a result.
 * The return value is intentionally always NO_GO.
 */
export function verifyPostnativeServerPreflight({observation,dbReadback,now=Date.now()}={}) {
 if(!Number.isFinite(now)||!exact(observation,OBS_KEYS)||
    observation.kind!=='B00106_POSTNATIVE_INITIAL_EVIDENCE_OBSERVED'||
    observation.version!==1||observation.phase!=='initial'||
    observation.batchId!==B006_RECLAIM_BATCH||
    observation.bridgeJobId!==B006_RECLAIM_BRIDGE||
    observation.oldNativeRunId!==POSTNATIVE_RUN||
    !uuid(observation.generationId)||!uuid(observation.newNativeRunId)||
    observation.newNativeRunId===POSTNATIVE_RUN||
    typeof observation.sessionId!=='string'||!observation.sessionId||
    observation.modelOutcome!=='BLOCKED'&&observation.modelOutcome!=='FAILED'||
    observation.actualIndependentQaExitCode!==65||
    observation.qaFailureCode!=='JSON_PARSE_ERROR'||
    observation.nativeTerminalObserved!==true||
    observation.nativeToolChildExitVerified!==false||
    observation.originalNativePreserved!==true||
    observation.releaseDecision!=='NO_GO'||
    ['grantsClaim','grantsExecution','grantsResult','grantsAck'].some(k=>observation[k]!==false)||
    observation.provisionalFailure!==(observation.modelOutcome==='FAILED')||
    typeof observation.forensicReadbackAfterLease!=='boolean')
   deny('UNTRUSTED_OBSERVER_RECEIPT');
 if(observation.modelOutcome==='FAILED'&&observation.modelReportedExitCode!==65||
    observation.modelOutcome==='BLOCKED'&&
      (observation.modelReportedExitCode===65||
       (observation.modelReportedExitCode!==null&&
        (!Number.isInteger(observation.modelReportedExitCode)||
         observation.modelReportedExitCode<0||observation.modelReportedExitCode>255))))
   deny('MODEL_OUTCOME_EXIT_MISMATCH');
 if(!exact(observation.evidenceHashes,HASH_FIELDS)||
    HASH_FIELDS.some(k=>!sha(observation.evidenceHashes[k])))
   deny('OBSERVER_HASH_MANIFEST_INVALID');
 const observedAt=Date.parse(observation.observedAt);
 if(!Number.isFinite(observedAt)||observedAt>now+5000)
   deny('OBSERVER_CLOCK_INVALID');
 if(!exact(dbReadback,DB_KEYS)||
    dbReadback.kind!=='B00106_POSTNATIVE_INDEPENDENT_DB_READBACK'||
    dbReadback.bridgeId!==B006_RECLAIM_BRIDGE||
    dbReadback.batchId!==B006_RECLAIM_BATCH||
    dbReadback.sourceCommit!==POSTNATIVE_SOURCE||
    dbReadback.jobKey!=='B001-06'||
    dbReadback.status!=='RUNNING'||
    dbReadback.owner!=='gpt02-dev'||dbReadback.source!=='OPENCLAW'||
    !sha(dbReadback.leaseFenceSha256)||
    !uuid(dbReadback.claimReceiptId)||
    !uuid(dbReadback.thirdClaimReceiptId)||
    !uuid(dbReadback.custodianReceiptId)||
    !uuid(dbReadback.ownerReceiptId)||
    ![11,13].includes(dbReadback.historicalEventCount)||
    dbReadback.priorNativeRunId!==POSTNATIVE_RUN||
    dbReadback.callbackRecorded!==false||
    dbReadback.resultRecorded!==false||
    dbReadback.ackRecorded!==false)
   deny('DB_READBACK_NOT_PRISTINE');
 const lease=Date.parse(dbReadback.leaseUntil),dbAt=Date.parse(dbReadback.observedAt);
 if(!Number.isFinite(lease)||!Number.isFinite(dbAt)||
    dbAt>now+5000||now-dbAt>30000||
    typeof dbReadback.claimEventId!=='string'||
    !uuid(dbReadback.claimEventId.slice(8))||
    !dbReadback.claimEventId.startsWith('claimed:')||
    createHash('sha256').update(dbReadback.claimEventId.slice(8)).digest('hex')!==dbReadback.leaseFenceSha256)
   // The independent DB event must hash to the attested fence.
   deny('DB_READBACK_FRESHNESS_OR_CLAIM_PROOF');
 return Object.freeze({
  kind:'B00106_POSTNATIVE_SERVER_PREFLIGHT',bridgeJobId:B006_RECLAIM_BRIDGE,
  generationId:observation.generationId,observationSha256Verified:false,
  dbReadbackAuthenticated:false,nativeToolChildExitVerified:false,
  workerFailureAccepted:false,grantsClaim:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,releaseDecision:'NO_GO'
 });
}
