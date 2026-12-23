// Dedicated root-only receiver for generation 3. Reads actual registry rows
// through the independent observer and fixed protected native archives;
// never accepts caller files, callback, lease or a fabricated result.
import {join} from 'node:path';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3NativeConfig,generation3RootObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {readSuccessorResultRegistry} from '../../artifacts/api-server/src/lib/b00106-successor-lifecycle.mjs';
import {inspectGeneration3ReceiverArchive,inspectGeneration3FinalAck} from './b00106-generation3-receiver-candidate.mjs';
import {readAuthenticatedGeneration3ConsumedStateAndLedger,readAuthenticatedGeneration3OperationalCheckpoint} from './b00106-generation3-consumed-state-reader.mjs';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
const deny=x=>{throw Error('B00106_G3_ROOT_RECEIVER_'+x)};
const ng={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const i=generation3Identity();
async function canonicalRead(path,max){
 const b=await readSuccessorRootProtectedFile(path,max);let v;
 try{v=JSON.parse(b.toString('utf8'))}catch{deny('EXACT_ARCHIVE_JSON')}
 if(b.toString('utf8')!==canonicalJson(v)+'\n')deny('EXACT_ARCHIVE_BYTES');
 return {bytes:b,value:v};
}
export async function readAuthenticatedGeneration3Receiver(terminal=false){
 if(arguments.length>1||typeof terminal!=='boolean'||process.platform!=='linux'||process.geteuid?.()!==0||
 !generation3RootObserverConfigured(process.env,Date.now(),terminal)||process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true'||
 process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')deny('ROOT_DEFAULT_OFF');
 const config=generation3NativeConfig(process.env);
 if(!config)deny('NATIVE_CONFIG');
 const checkpoint=terminal?await readAuthenticatedGeneration3ConsumedStateAndLedger(true):await readAuthenticatedGeneration3OperationalCheckpoint();
 const state=terminal?checkpoint:checkpoint.state,reservationPlan=checkpoint.reservation,p=reservationPlan.payload;
 if(state.status!==(terminal?'COMPLETED':'WAITING_FOR_ACK')||state.eventCount!==(terminal?8:6)||
 p.candidateSha!==checkpoint.candidateSha||p.mergeSha!==checkpoint.mergeSha||p.reviewEvidenceSha256!==checkpoint.reviewEvidenceSha256||p.configSha256!==evidenceHash(config))deny('EXACT_REGISTRY_STATE');
 const plan={successorId:i.bridgeJobId,generation:3,environment:'CST-DEV',candidateSha:p.candidateSha,mergeSha:p.mergeSha,exclusionSha256:p.exclusionSha256,config};
 const dir=join(SUCCESSOR_ACTIVATION_ROOT,'receiver',i.bridgeJobId),phases=['initial','solve','execute'];
 const continuationContext=state.continuationContext;
 const paths=phases.map(x=>join(dir,(x==='initial'&&continuationContext?'initial-continuation':x)+'.json')).concat(join(dir,'receipt.json'));
 const read=()=>Promise.all(paths.map((x,n)=>canonicalRead(x,n===3?32768:4194304)));
 const files=await read(),bundles=Object.fromEntries(phases.map((x,n)=>[x,files[n].value])),receipt=files[3].value;
 const c=await connectAuthenticatedB00106ObserverClient();
 try{
  const registry=await readSuccessorResultRegistry({client:c,config,terminal,rootGeneration3Plan:reservationPlan,rootContinuationState:continuationContext?state:null});
  const input={plan,registry,reservation:registry.generation3Reservation,consumption:registry.generation3Consumption,bundles,receipt,terminal,...(continuationContext?{continuationContext}:{})};
  const a=terminal?inspectGeneration3FinalAck(input):inspectGeneration3ReceiverArchive(input);
  if((await read()).some((x,n)=>!x.bytes.equals(files[n].bytes)))deny('ARCHIVE_CHANGED');
  if(!generation3RootObserverConfigured(process.env,Date.now(),terminal)||Date.now()-Date.parse(registry.dbObservedAt)>5000||Date.parse(registry.dbObservedAt)>Date.now())deny('STALE');
  const proof={kind:terminal?'B00106_GENERATION3_FINAL_READBACK_V3':'B00106_GENERATION3_RECEIVER_READBACK_V3',generation:3,environment:'CST-DEV',
   successorId:i.bridgeJobId,parentBridgeId:i.parentBridgeId,candidateSha:p.candidateSha,mergeSha:p.mergeSha,configSha256:evidenceHash(config),
   exclusionSha256:p.exclusionSha256,reservationSha256:a.reservationSha256,priorDispositionEventId:a.priorDispositionEventId,priorDispositionSha256:a.priorDispositionSha256,
   phaseBundleSha256:a.phaseBundleSha256,archiveManifestSha256:a.archiveManifestSha256,adminReceiptSha256:a.adminReceiptSha256,
   failureProofHash:a.failureProofHash,solutionProofHash:a.solutionProofHash,executionProofHash:a.executionProofHash,resultReceiptId:a.resultReceiptId,
   callbackId:a.callbackId,summaryHash:a.summaryHash,observedAt:registry.dbObservedAt,independentDbAuthenticated:true,rootCustodyVerified:true,
   nativeAndQaCrossMatched:true,syntheticNativeAllowed:false,...(continuationContext?{continuationContext,continuationReceipt:state.continuationReceipt,continuationBindingSha256:a.continuationBindingSha256,physicalEventCount:registry.physicalEventCount}:{}),...ng};
  if(terminal)Object.assign(proof,{ackReceiptId:a.ackReceiptId,acceptanceReceiptId:a.acceptanceReceiptId,acceptanceProofHash:a.acceptanceProofHash,
   bridgeStatus:'COMPLETED',logicalStatus:'PASS',eventCount:8});
  return Object.freeze(proof);
 }finally{await c.end()}
}
