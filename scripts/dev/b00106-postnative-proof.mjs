// B001-06 post-native NO_GO preflight. This is NOT a lease recovery,
// custodian receipt, Owner approval, result, worker invocation or ACK.
import {createHash} from 'node:crypto';
const fail=c=>{throw Error('B00106_POSTNATIVE_'+c)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const isHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const nativeNames=new Set([
 'initial-instruction.json','initial-native-intent.json',
 'initial-native.stdout.json','initial-native.capture.json',
 'initial-native.receipt.json','original.json','attempt1.json'
]);
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const BATCH='cca69bba-0582-474b-aec8-1c478afbf09e';
const SOURCE='3f4fd7d8bdfd9254e987b462eb93dc56da718299';
const kinds=[
 'JOB_CREATED','JOB_CLAIMED','B00106_NO_EFFECT_VERIFIED',
 'B00106_NO_EFFECT_OWNER_APPROVED','JOB_CLAIMED',
 'B00106_NO_EFFECT_RETRY1_VERIFIED','B00106_NO_EFFECT_RETRY1_OWNER_APPROVED','JOB_CLAIMED'
];
export function inspectPostNativeRecovery({batch,bridge,events,readback,device,now=Date.now()}) {
 if(!Number.isFinite(now)||!batch||!bridge||!Array.isArray(events)||!readback||!device)
   fail('INCOMPLETE_READBACK');
 if(batch.jobKey!=='B001-06'||batch.batchId!==BATCH||batch.status!=='PENDING'||
    batch.evidenceCount!==0||bridge.id!==BRIDGE||bridge.source!=='OPENCLAW'||
    bridge.owner!=='gpt02-dev'||bridge.status!=='RUNNING'||
    bridge.callbackId!==null||bridge.callbackReceivedAt!==null||
    bridge.resultVerifiedAt!==null||!Number.isFinite(Date.parse(bridge.leaseUntil))||
    Date.parse(bridge.leaseUntil)>=now)
   fail('LIVE_STATE_CHANGED');
 if(events.length!==kinds.length||events.some((e,i)=>e.kind!==kinds[i]||typeof e.id!=='string'))
   fail('EVENT_HISTORY_CHANGED');
 if(!events.every((e,i)=>
   i===0?e.sender==='OPENCLAW':
   [2,5].includes(i)?e.sender==='cst-dev-independent-source-verifier':
   [3,6].includes(i)?e.sender==='OWNER':e.sender==='gpt02-dev'))
   fail('INDEPENDENT_PRINCIPALS_CHANGED');
 if(events[2].payload?.originalClaimReceiptId!==events[1].id||
    events[3].payload?.custodianReceiptId!==events[2].id||
    events[4].payload?.originalClaimReceiptId!==events[1].id||
    events[4].payload?.ownerReceiptId!==events[3].id||
    events[5].payload?.currentClaimReceiptId!==events[4].id||
    events[6].payload?.custodianReceiptId!==events[5].id||
    events[7].payload?.currentClaimReceiptId!==events[4].id||
    events[7].payload?.ownerReceiptId!==events[6].id||
    events[7].payload?.b006NoEffectRetry1!==true)
   fail('APPROVAL_LINEAGE_CHANGED');
 if(readback.kind!=='B00106_NATIVE_INITIAL_BLOCKED_READBACK'||
    readback.stage!=='DIAGNOSTIC_READBACK_ONLY'||
    readback.scope!=='CST-DEV-B001-06'||readback.bridgeId!==BRIDGE||
    readback.sourceCommit!==SOURCE||readback.releaseDecision!=='NO_GO'||
    readback.grantsClaim!==false||readback.grantsExecution!==false||
    readback.grantsAck!==false||readback.workerResultVerified!==false||
    readback.modelOutcome!=='BLOCKED'||
    readback.modelFailureCode!=='EXIT_CODE_OBSERVATION_MISMATCH'||
    readback.modelReportedExitCode!==0||readback.qaArtifactExitCode!==65||
    readback.qaArtifactFailureCode!=='JSON_PARSE_ERROR'||
    readback.directQaCachedExitCode!==65||
    readback.directQaReadOnlyVerified!==true||
    readback.repairedAbsent!==true||readback.attempt2Absent!==true||
    readback.solutionAbsent!==true)
   fail('NATIVE_EVIDENCE_CONFLICT');
 if(readback.nativeRunId!==device.nativeRunId||
    readback.nativeProcesses!==0||device.activeNativeProcesses!==0||
    device.sourceCommit!==SOURCE||device.operationId!==BRIDGE||
    !Array.isArray(readback.files)||readback.files.length!==nativeNames.size||
    !Array.isArray(device.files)||device.files.length!==nativeNames.size)
   fail('INDEPENDENT_DEVICE_MISMATCH');
 const saved=new Map(readback.files.map(f=>[f.name,f]));
 const current=new Map(device.files.map(f=>[f.name,f]));
 if(saved.size!==nativeNames.size||current.size!==nativeNames.size||
    [...nativeNames].some(n=>!saved.has(n)||!current.has(n)||
     !isHash(saved.get(n)?.sha256)||saved.get(n)?.sha256!==current.get(n)?.sha256||
     !Number.isInteger(saved.get(n)?.bytes)||saved.get(n).bytes!==current.get(n)?.bytes))
   fail('NATIVE_CAPTURE_BYTES_CHANGED');
 if(device.unexpectedOutputPresent!==false||device.originalInstructionArchived!==true||
    device.newInstructionMatchesReadback!==true)
   fail('NATIVE_OPERATION_CHANGED');
 const evidenceHash=sha(JSON.stringify({bridge:bridge.id,events:events.map(e=>e.id),
  nativeRunId:readback.nativeRunId,files:readback.files}));
 return Object.freeze({stage:'B00106_POST_NATIVE_RECONCILIATION_REQUIRED',
   verification:'BLOCKED_NATIVE_CAPTURE_PRESERVED',
   evidenceHash,
   sourceCommit:SOURCE,bridgeId:BRIDGE,originalNativeRunId:readback.nativeRunId,
   historyEvents:8,priorClaims:3,
   requiresNewCustodian:true,requiresNewOwner:true,requiresFreshGeneration:true,
   decision:'NO_GO',grantsClaim:false,grantsWorkerExecution:false,
   grantsResult:false,grantsAck:false,grantsOwnerAcceptance:false});
}
