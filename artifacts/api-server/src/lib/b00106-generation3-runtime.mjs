// Fixed G3 lifecycle HTTP handlers. Producer and ACK authentication are
// mounted separately in job-bridge.ts; no legacy or generic fallback.
import {reserveGeneration3Once} from './b00106-generation3-reservation-writer.mjs';
import {generation3RepairSettings,readGeneration3RepairReview,requireGeneration3RepairReservation} from './b00106-generation3-repair.mjs';
import {generation3ContinuationReviewSettings,generation3ContinuationRenewalSettings,readGeneration3ContinuationReview} from './b00106-generation3-continuation-review.mjs';
import {isGeneration3RuntimeEnabled} from './b00106-generation3-runtime-gate.mjs';
import {connectGeneration3RuntimeWriter} from './b00106-generation3-runtime-db.mjs';
import {createGeneration3LifecycleRuntime} from './b00106-successor-lifecycle.mjs';
import {readB00106Generation3OperationalCheckpoint,readAdmittedGeneration3Renewal,readB00106Generation3ReceiverProof,readB00106Generation3ContinuationPair} from './b00106-successor-checkpoint-client.mjs';
import {validateSuccessorRuntimeInput} from './b00106-successor-runtime.mjs';
const data=Object.freeze({failure:'recordFailure',plan:'recordSolution',result:'recordResult'});
const empty=Object.freeze({preflight:'preflight','claim-initial':'claimInitial','claim-remedial':'claimRemedial'});
const deny=x=>{throw Error('B00106_G3_RUNTIME_'+x)};
const continuation='continue-native-noeffect',continuationReadback='continuation-readback';
const supported=x=>x===continuation||x===continuationReadback||x==='reserve'||x==='complete'||x==='final-readback'||Object.hasOwn(data,x)||Object.hasOwn(empty,x);
// No caller-selected evidence, receipt, job or lease is accepted for continuation.
export function validateGeneration3RuntimeInput(action,input){
 return validateSuccessorRuntimeInput([continuation,continuationReadback].includes(action)?'claim-initial':action,input);
}
// Explicit renewed path only. Generic reserve and original initial claim are
// never eligible; every renewed request reauthenticates the exact scope.
export function generation3RenewalActionAllowed(action){
 return ['preflight','continue-native-noeffect','continuation-readback','failure','plan','claim-remedial','result','complete','final-readback'].includes(action);
}
async function execute(action,input){
 const renewal=generation3ContinuationRenewalSettings(process.env);
 if(renewal===false)deny('RENEWAL_DEFAULT_OFF');
 if(renewal){
  if(!generation3RenewalActionAllowed(action))deny('RENEWAL_ACTION_DENIED');
  const proof=await readGeneration3ContinuationReview();
  if(proof.githubReadAuthenticated!==true||proof.renewal?.githubReadAuthenticated!==true)deny('RENEWAL_AUTHENTICATED_REQUIRED');
 }
 const repair=generation3RepairSettings(process.env);if(repair){await readGeneration3RepairReview();if(action==='reserve')deny('REPAIR_RESERVE_DENIED')}
 if([continuation,continuationReadback].includes(action)&&(!repair||!generation3ContinuationReviewSettings(process.env)))deny('CONTINUATION_DEFAULT_OFF');
 if(action==='reserve')return reserveGeneration3Once();
 if(action==='final-readback')return readB00106Generation3ReceiverProof(true);
 if(action===continuationReadback){
  const a=await readB00106Generation3OperationalCheckpoint();requireGeneration3RepairReservation(a.reservation);
  const s=a.state,physical=s.physicalEventCount??s.eventCount;
  const binding=readAdmittedGeneration3Renewal(a);
  if(Boolean(binding)!==Boolean(renewal))deny('RENEWAL_READBACK_CHANGED');
  if(s.status!=='RUNNING'||s.eventCount!==2||![2,4].includes(physical))deny('CONTINUATION_PHASE');
  return {fixtureOnly:false,independentDbAuthenticated:s.independentDbAuthenticated,rootCustodyVerified:a.custody.rootCustodyVerified,
   status:s.status,physicalEventCount:physical,reservationSha256:s.reservationSha256,receiptId:s.receiptId,
   ...(binding?{renewalBinding:binding}:{}),
   ...(physical===4?{continuationContext:s.continuationContext,continuationBindingSha256:s.continuationBindingSha256,leaseExpiresAt:s.continuationLeaseExpiresAt}:{}),
   grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
 }
 let writer;
 try{
  writer=await connectGeneration3RuntimeWriter();
  const receipt=action==='complete'?await readB00106Generation3ReceiverProof():null;
  const pair=action===continuation?await readB00106Generation3ContinuationPair():null;
  const a=pair?pair.checkpoint:await readB00106Generation3OperationalCheckpoint();
  requireGeneration3RepairReservation(a.reservation);
  const runtime=createGeneration3LifecycleRuntime({client:writer,authority:a});
  if(action===continuation){
   if(a.state.status!=='RUNNING'||a.state.eventCount!==2||a.state.physicalEventCount!==undefined)deny('CONTINUATION_PHASE');
   return await runtime.continueInitialNoEffectLive(pair.admission);
  }
  if(action==='complete')return await runtime.complete(receipt);
  if(Object.hasOwn(data,action))return await runtime[data[action]](input);
  return await runtime[empty[action]]();
 }finally{if(writer)await writer.end().catch(()=>{})}
}
export function createGeneration3BridgeHandler(action){
 if(!supported(action))deny('OPERATION_NOT_MOUNTED');
 return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isGeneration3RuntimeEnabled(action==='final-readback')||([continuation,continuationReadback].includes(action)&&!generation3ContinuationReviewSettings(process.env)))return res.status(404).json({error:'B00106_G3_RUNTIME_DEFAULT_OFF'});
  try{
   const isGet=['preflight','final-readback',continuationReadback].includes(action);
   if(req.method!==(isGet?'GET':'POST')||Object.keys(req.query??{}).length||
   (isGet&&(req.headers['content-length']||req.headers['transfer-encoding'])))deny('EXACT_REQUEST_REQUIRED');
   const input=validateGeneration3RuntimeInput(action,req.body);
   return res.status(200).json(await execute(action,input));
  }catch(e){
   const known=typeof e?.message==='string'&&/^B00106_[A-Z0-9_]+$/.test(e.message);
   return res.status(known?409:503).json({error:known?e.message:'B00106_G3_RUNTIME_UNAVAILABLE'});
  }
 };
}
