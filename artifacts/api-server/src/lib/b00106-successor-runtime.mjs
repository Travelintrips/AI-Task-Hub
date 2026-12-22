// Fixed successor service entrypoints. No caller-selected job, project,
// consent, configuration or checkpoint. Existing service auth is mounted by
// job-bridge.ts. Completion reads the separate root receiver, never the request.
import {isB00106SuccessorLifecycleEnabled,isB00106SuccessorExecutionEnabled} from './b00106-successor-runtime-gate.mjs';
import {b006Admission} from './b00106-openai-solution.mjs';
import {connectSuccessorRuntimeWriter} from './b00106-successor-db-client.mjs';
import {deriveSuccessorManifest,requireCurrentSuccessorAuthorization,readB00106SuccessorReceiverProof,readB00106ReplacementReceiverProof,readB00106ReplacementStateHostCheckpoint,requireCurrentReplacementStateAuthorization} from './b00106-successor-checkpoint-client.mjs';
import {readB00106AuthenticatedSuccessorConsent,readB00106AuthenticatedReplacementRefreshConsent} from './b00106-recovery-consent-readback.mjs';
import {createSuccessorLifecycleRuntime,createReplacementLifecycleRuntime} from './b00106-successor-lifecycle.mjs';

const dataOperations=Object.freeze({failure:'recordFailure',plan:'recordSolution',result:'recordResult'});
const noInputOperations=Object.freeze({'claim-initial':'claimInitial','claim-remedial':'claimRemedial',preflight:'preflight'});
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).sort().join('|')===keys.slice().sort().join('|');
const deny=x=>{throw Error('B00106_SUCCESSOR_RUNTIME_'+x)};
export function validateSuccessorRuntimeInput(action,input){
 if(Object.hasOwn(dataOperations,action)){
  if(!exact(input,['workerRun','observation','leaseToken'])||
    typeof input.leaseToken!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(input.leaseToken)||
    !input.workerRun||typeof input.workerRun!=='object'||Array.isArray(input.workerRun)||
    !input.observation||typeof input.observation!=='object'||Array.isArray(input.observation))deny('NATIVE_EVIDENCE_REQUIRED');
  if(Buffer.byteLength(JSON.stringify(input),'utf8')>262144)deny('BODY_TOO_LARGE');
  return input;
 }
 if(action==='reserve'||action==='complete'||action==='final-readback'||Object.hasOwn(noInputOperations,action)){
  if(input!==undefined&&!exact(input,[]))deny('CALLER_AUTHORITY_FORBIDDEN');
  return undefined;
 }
 deny('OPERATION_NOT_MOUNTED');
}

async function execute(action,input){
 const {createB00106SuccessorRuntimePorts}=await import('./b00106-recovery-runtime-ports.mjs');
 const p=createB00106SuccessorRuntimePorts();
 const replacement=process.env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true';
 if(!p.readCurrentReview||!p.readCurrentSnapshot||!p.withReader)deny('PORTS_NOT_READY');
 if(action==='final-readback')return (replacement?readB00106ReplacementReceiverProof:readB00106SuccessorReceiverProof)({terminal:true});
 if(action==='reserve'){
  if(replacement&&process.env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED==='true'&&
   process.env.B00106_SUCCESSOR_SOURCE_MERGE!==process.env.B00106_REPLACEMENT_REFRESH_CONSENT_BASE_SHA)
   deny('CONSUMED_CONTINUATION_RESERVE_FORBIDDEN');
  return p.reserveConfirmedSuccessor();
 }
 const config=b006Admission(process.env);
 if(!config||config.sourceCommit!==p.candidateSha)deny('CONFIGURATION_CHANGED');
 // Establish connections first; obtain the short-lived independent snapshot
 // after GitHub review and connection setup, never from request data.
 let writer,reader;
 try{
  writer=await connectSuccessorRuntimeWriter();
  if(action==='claim-initial'||replacement)reader=await p.withReader();
  const reviewEvidence=await p.readCurrentReview();
  const receiverProof=action==='complete'?await (replacement?readB00106ReplacementReceiverProof:readB00106SuccessorReceiverProof)():null;
  const checkpoint=await (replacement?readB00106ReplacementStateHostCheckpoint():p.readCurrentSnapshot());
  const authorizationManifest=replacement?checkpoint.manifest:deriveSuccessorManifest(checkpoint,reviewEvidence);
  const authority={checkpoint,reviewEvidence,authorizationManifest};
  if(replacement)requireCurrentReplacementStateAuthorization(authority);else requireCurrentSuccessorAuthorization(authority);
  let consentReadback,refreshConsentReadback;
  if(reader&&!replacement)consentReadback=await readB00106AuthenticatedSuccessorConsent({client:reader,...authority});
  if(replacement?!checkpoint.reservation:!checkpoint.successor)deny('RESERVATION_REQUIRED');
  // The initial checkpoint pins the immutable reservation. The DB lock/load
  // can consume its five-second window, so reacquire from the independent
  // root socket AFTER lock/load, then authenticate the same ledger via the
  // separate read-only connection. No extension of the five-second threshold.
  const refreshAuthority=replacement?async()=>{
   const fresh=await readB00106ReplacementStateHostCheckpoint();
   const next={checkpoint:fresh,reviewEvidence,authorizationManifest:fresh.manifest};
   requireCurrentReplacementStateAuthorization(next);
   const proof=await readB00106AuthenticatedReplacementRefreshConsent({client:reader,checkpoint:fresh,reviewEvidence});
   return {authority:next,refreshConsentReadback:proof};
  }:undefined;
  const runtime=(replacement?createReplacementLifecycleRuntime:createSuccessorLifecycleRuntime)({client:writer,config,consentReadback,refreshConsentReadback,authority,refreshAuthority});
  if(action==='complete')return await runtime.complete(receiverProof);
  if(Object.hasOwn(dataOperations,action))return await runtime[dataOperations[action]](input);
  return await runtime[noInputOperations[action]]();
 }finally{
  await Promise.allSettled([reader,writer].filter(Boolean).map(c=>c.end()));
 }
}
export function createB00106SuccessorBridgeHandler(action){
 if(!['reserve','complete','final-readback'].includes(action)&&!Object.hasOwn(dataOperations,action)&&!Object.hasOwn(noInputOperations,action))
  deny('OPERATION_NOT_MOUNTED');
 return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isB00106SuccessorLifecycleEnabled())return res.status(404).json({error:'B00106_SUCCESSOR_RUNTIME_DEFAULT_OFF'});
  if(!['reserve','preflight','final-readback'].includes(action)&&!isB00106SuccessorExecutionEnabled())
   return res.status(404).json({error:'B00106_SUCCESSOR_EXECUTION_DEFAULT_OFF'});
  if(action==='complete'&&process.env.B00106_SUCCESSOR_RECEIVER_EXECUTE!=='true')
   return res.status(404).json({error:'B00106_SUCCESSOR_RECEIVER_DEFAULT_OFF'});
  try{
   if(req.method!==(['preflight','final-readback'].includes(action)?'GET':'POST')||Object.keys(req.query??{}).length)
    deny('EXACT_REQUEST_REQUIRED');
   const input=validateSuccessorRuntimeInput(action,req.body);
   const result=await execute(action,input);
   return res.status(action==='reserve'?201:200).json(result);
  }catch(e){
   const known=typeof e?.message==='string'&&/^B00106_[A-Z0-9_]+$/.test(e.message);
   return res.status(known?409:503).json({error:known?e.message:'B00106_SUCCESSOR_RUNTIME_UNAVAILABLE'});
  }
 };
}
