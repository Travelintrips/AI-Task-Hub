// Root-custodied independent receiver. No public endpoint accepts these
// files or a caller-authored ACK. Administrator must collect the phase bytes
// through the existing independently authenticated DELL readback path,
// then publish the fixed root-only archive and custody receipt. No new signer.
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {readSuccessorResultRegistry} from '../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {loadSuccessorRootPlan,readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {REPLACEMENT_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {inspectGeneration3ContinuationReceiverBinding} from './b00106-generation3-continuation-receiver.mjs';
import {inspectSuccessorNativePhase} from './b00106-successor-native-readback.mjs';
const deny=x=>{throw Error('B00106_SUCCESSOR_ROOT_RECEIVER_'+x)};
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const at=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('CLOCK_INVALID');return n};
const phases=['initial','solve','execute'];
export function inspectSuccessorReceiverArchive({plan,registry,bundles,receipt,continuationContext,now=Date.now()}={}){
 if(!plan||registry?.successorId!==plan.successorId||registry.candidateSha!==plan.candidateSha||
  registry.exclusionSha256!==plan.exclusionSha256||!hex(registry.reservationSha256)||
  !['WAITING_FOR_ACK','COMPLETED'].includes(registry.bridgeStatus)||
  !(registry.bridgeStatus==='WAITING_FOR_ACK'?registry.logicalStatus==='PENDING'&&registry.eventCount===6:
    registry.logicalStatus==='PASS'&&registry.eventCount===8)||!exact(bundles,phases))
  deny('EXACT_REGISTRY_REQUIRED');
 if(continuationContext===undefined&&(registry.continuationContext!==undefined||registry.physicalEventCount!==undefined))deny('CONTINUATION_CONTEXT_REQUIRED');
 const reservation={parentBridgeId:registry.parentBridgeId,successorId:registry.successorId,reservationSha256:registry.reservationSha256};
 const proofs=[registry.failureProof,registry.solutionProof,registry.executionProof],checks=[];
 for(const [i,phase] of phases.entries()){
  const c=inspectSuccessorNativePhase({bundle:bundles[phase],phase,config:plan.config,reservation,
    failure:phase==='initial'?undefined:proofs[0],solution:phase==='execute'?proofs[1]:undefined,
    ...(phase==='initial'&&continuationContext!==undefined?{continuationContext}:{})});
  const proof=proofs[i];
  if(!same(c.parsed.native,proof.native)||!same(c.parsed.report,proof.report)||
    (phase==='solve'?c.parsed.solutionBytes!==proof.solutionBytes:!same(c.parsed.observation,proof.observation))||
    at(c.capturedAt)>at(proof.recordedAt)+5000)deny('NATIVE_DB_CHAIN_CHANGED');
  checks.push(c);
 }
 if(new Set(proofs.map(p=>p.native.runId)).size!==3||
    new Set(proofs.map(p=>p.native.result.meta.agentMeta.terminalReceipt.sessionId)).size!==3||
    at(checks[0].capturedAt)>at(checks[1].capturedAt)||at(checks[1].capturedAt)>at(checks[2].capturedAt)||
    checks[0].filesSha256['original.json']!==checks[2].filesSha256['original.json'])
   deny('DISTINCT_PHASES_AND_IMMUTABLE_ORIGINAL_REQUIRED');
 const phaseHashes=Object.fromEntries(checks.map(x=>[x.phase,x.bundleSha256]));
 const continuation=continuationContext===undefined?null:inspectGeneration3ContinuationReceiverBinding({registry,receipt,context:continuationContext,initialReadback:checks[0]});
 if(!exact(receipt,['kind','version','environment','host','successorId','candidateSha','mergeSha','exclusionSha256',
  'reservationSha256','resultReceiptId','phaseBundleSha256','observationId','observedAt','captureMethod',
  'independentAdministratorReadback','initialAbsenceObservedBeforeRepair','nativeAndQaBytesCollected','grantsClaim','grantsExecution','grantsAck',...(continuation?['continuationBindingSha256','noEffectReceiptSha256']:[])])||
  receipt.kind!=='B00106_SUCCESSOR_ADMINISTRATIVE_RECEIVER_RECEIPT'||receipt.version!==1||receipt.environment!=='CST-DEV'||
  receipt.host!=='DELL'||receipt.successorId!==registry.successorId||receipt.candidateSha!==plan.candidateSha||
  receipt.mergeSha!==plan.mergeSha||receipt.exclusionSha256!==plan.exclusionSha256||receipt.reservationSha256!==registry.reservationSha256||
  receipt.resultReceiptId!==registry.resultReceiptId||!same(receipt.phaseBundleSha256,phaseHashes)||
  !/^[a-z0-9_.:-]{12,180}$/i.test(receipt.observationId??'')||at(receipt.observedAt)<at(checks[2].capturedAt)||
  at(receipt.observedAt)>now+5000||receipt.captureMethod!=='INDEPENDENT_ADMINISTRATIVE_DELL_READBACK_V1'||
  receipt.independentAdministratorReadback!==true||receipt.initialAbsenceObservedBeforeRepair!==true||
  receipt.nativeAndQaBytesCollected!==true||receipt.grantsClaim!==false||receipt.grantsExecution!==false||receipt.grantsAck!==false)
  deny('INDEPENDENT_ADMINISTRATIVE_CUSTODY_REQUIRED');
 return Object.freeze({kind:'B00106_SUCCESSOR_RECEIVER_ARCHIVE_VERIFIED',successorId:registry.successorId,
  reservationSha256:registry.reservationSha256,phaseBundleSha256:Object.freeze(phaseHashes),
  archiveManifestSha256:evidenceHash(phaseHashes),adminReceiptSha256:evidenceHash(canonicalJson(receipt)+'\n'),
  failureProofHash:proofs[0].proofHash,solutionProofHash:proofs[1].proofHash,executionProofHash:proofs[2].proofHash,
  resultReceiptId:registry.resultReceiptId,callbackId:registry.callbackId,summaryHash:registry.summaryHash,
  sourceConsistencyVerified:true,independentOriginAuthenticated:false,...(continuation?{continuationBindingSha256:continuation.continuationBindingSha256,physicalEventCount:continuation.physicalEventCount}:{}),grantsClaim:false,grantsExecution:false,grantsAck:false});
}
async function readCanonical(path,max){
 const b=await readSuccessorRootProtectedFile(path,max);
 let value;try{value=JSON.parse(b.toString('utf8'))}catch{deny('ARCHIVE_JSON_REQUIRED')}
 if(b.toString('utf8')!==canonicalJson(value)+'\n')deny('ARCHIVE_CANONICAL_BYTES_REQUIRED');
 return value;
}
export async function readSuccessorRootReceiver({terminal=false,replacement=false}={}){
 // loadSuccessorRootPlan enforces actual root-owned activation/exclusion,
 // reviewed configuration, immutable old archive and default-OFF env.
 let plan=await loadSuccessorRootPlan();
 let rootReplacementPlan=null;
 if((plan.successorId===REPLACEMENT_ID)!==replacement)deny('RECEIVER_GENERATION_MISMATCH');
 if(plan.successorId===REPLACEMENT_ID){
  const {readReplacementOperationalState}=await import('./b00106-replacement-archive-reader.mjs');
  const state=await readReplacementOperationalState();
  if(state.replacementStatus!==(terminal?'COMPLETED':'WAITING_FOR_ACK')||
   state.rootPlan.candidateSha!==plan.candidateSha||state.rootPlan.mergeSha!==plan.mergeSha||
   state.rootPlan.configSha256!==plan.configSha256||state.rootPlan.exclusionSha256!==plan.exclusionSha256)
   deny('REPLACEMENT_ROOT_STATE_CHANGED');
  rootReplacementPlan=state.replacementReservation;
  plan=Object.freeze({...plan,exclusionSha256:state.proposalManifest.exclusionSha256});
 }
 const dir=SUCCESSOR_ACTIVATION_ROOT+'/receiver/'+plan.successorId;
 const bundles=Object.fromEntries(await Promise.all(phases.map(async p=>[p,await readCanonical(dir+'/'+p+'.json',4194304)])));
 const receipt=await readCanonical(dir+'/receipt.json',32768);
 const client=await connectAuthenticatedB00106ObserverClient();
 try{
  const registry=await readSuccessorResultRegistry({client,config:plan.config,terminal,rootReplacementPlan});
  const a=inspectSuccessorReceiverArchive({plan,registry,bundles,receipt});
  const proof={kind:terminal?'B00106_SUCCESSOR_FINAL_READBACK_V1':'B00106_SUCCESSOR_RECEIVER_READBACK_V1',
   version:1,environment:'CST-DEV',successorId:registry.successorId,parentBridgeId:registry.parentBridgeId,
   candidateSha:plan.candidateSha,mergeSha:plan.mergeSha,configSha256:plan.configSha256,exclusionSha256:plan.exclusionSha256,
   reservationSha256:registry.reservationSha256,archiveManifestSha256:a.archiveManifestSha256,adminReceiptSha256:a.adminReceiptSha256,
   failureProofHash:a.failureProofHash,solutionProofHash:a.solutionProofHash,executionProofHash:a.executionProofHash,
   resultReceiptId:a.resultReceiptId,callbackId:a.callbackId,summaryHash:a.summaryHash,observedAt:registry.dbObservedAt,
   independentDbAuthenticated:true,rootCustodyVerified:true,nativeAndQaCrossMatched:true,syntheticNativeAllowed:false,
   grantsClaim:false,grantsExecution:false,grantsAck:false};
  if(terminal){
   const r=registry.receiverProof;
   if(r.kind!=='B00106_SUCCESSOR_RECEIVER_READBACK_V1'||r.archiveManifestSha256!==proof.archiveManifestSha256||
      r.adminReceiptSha256!==proof.adminReceiptSha256||r.rootCustodyVerified!==true||r.syntheticNativeAllowed!==false)
    deny('FINAL_RECEIVER_ORIGIN_CHANGED');
   Object.assign(proof,{ackReceiptId:registry.ackReceiptId,acceptanceReceiptId:registry.acceptanceReceiptId,
    acceptanceProofHash:registry.acceptanceProofHash,bridgeStatus:'COMPLETED',logicalStatus:'PASS',eventCount:8});
  }
  return Object.freeze(proof);
 }finally{await client.end()}
}

