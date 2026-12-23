// Fixed G3 lifecycle HTTP handlers. Producer and ACK authentication are
// mounted separately in job-bridge.ts; no legacy or generic fallback.
import {reserveGeneration3Once} from './b00106-generation3-reservation-writer.mjs';
import {generation3RepairSettings,readGeneration3RepairReview,requireGeneration3RepairReservation} from './b00106-generation3-repair.mjs';
import {isGeneration3RuntimeEnabled} from './b00106-generation3-runtime-gate.mjs';
import {connectGeneration3RuntimeWriter} from './b00106-generation3-runtime-db.mjs';
import {createGeneration3LifecycleRuntime} from './b00106-successor-lifecycle.mjs';
import {readB00106Generation3OperationalCheckpoint,readB00106Generation3ReceiverProof} from './b00106-successor-checkpoint-client.mjs';
import {validateSuccessorRuntimeInput} from './b00106-successor-runtime.mjs';
const data=Object.freeze({failure:'recordFailure',plan:'recordSolution',result:'recordResult'});
const empty=Object.freeze({preflight:'preflight','claim-initial':'claimInitial','claim-remedial':'claimRemedial'});
const deny=x=>{throw Error('B00106_G3_RUNTIME_'+x)};
const supported=x=>x==='reserve'||x==='complete'||x==='final-readback'||Object.hasOwn(data,x)||Object.hasOwn(empty,x);
async function execute(action,input){
 const repair=generation3RepairSettings(process.env);if(repair){await readGeneration3RepairReview();if(action==='reserve')deny('REPAIR_RESERVE_DENIED')}
 if(action==='reserve')return reserveGeneration3Once();
 if(action==='final-readback')return readB00106Generation3ReceiverProof(true);
 let writer;
 try{
  writer=await connectGeneration3RuntimeWriter();
  const receipt=action==='complete'?await readB00106Generation3ReceiverProof():null;
  const a=await readB00106Generation3OperationalCheckpoint();requireGeneration3RepairReservation(a.reservation);
  const runtime=createGeneration3LifecycleRuntime({client:writer,authority:a});
  if(action==='complete')return await runtime.complete(receipt);
  if(Object.hasOwn(data,action))return await runtime[data[action]](input);
  return await runtime[empty[action]]();
 }finally{if(writer)await writer.end().catch(()=>{})}
}
export function createGeneration3BridgeHandler(action){
 if(!supported(action))deny('OPERATION_NOT_MOUNTED');
 return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isGeneration3RuntimeEnabled(action==='final-readback'))return res.status(404).json({error:'B00106_G3_RUNTIME_DEFAULT_OFF'});
  try{
   const isGet=['preflight','final-readback'].includes(action);
   if(req.method!==(isGet?'GET':'POST')||Object.keys(req.query??{}).length||
   (isGet&&(req.headers['content-length']||req.headers['transfer-encoding'])))deny('EXACT_REQUEST_REQUIRED');
   const input=validateSuccessorRuntimeInput(action,req.body);
   return res.status(200).json(await execute(action,input));
  }catch(e){
   const known=typeof e?.message==='string'&&/^B00106_[A-Z0-9_]+$/.test(e.message);
   return res.status(known?409:503).json({error:known?e.message:'B00106_G3_RUNTIME_UNAVAILABLE'});
  }
 };
}
