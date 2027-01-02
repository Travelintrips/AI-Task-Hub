/**
 * Source-only, read-only preparation admission candidate for Sport Center Task 201.
 * This does NOT create a decision, sign, reserve, issue, lease, prepare or dispatch.
 * Trusted facts/ledger and pins still require their independently authenticated ports.
 */
import {createPrepareOnlyEvidenceProjector,createPrepareOnlyVerifier} from '../contract.mjs';

export const TASK201_SCOPE=Object.freeze({
 environment:'DEV', companyId:'default', taskId:201,
 jobReference:'SC-X904-956-COM-EVIDENCE', repository:'Travelintrips/Sport-Center-Admin',
 purpose:'prepare-only',
});
const scopeKeys=Object.keys(TASK201_SCOPE);
function scopeMatches(target,envelope,facts){
 return target!==null&&typeof target==='object'&&!Array.isArray(target)&&
  Object.keys(target).length===scopeKeys.length&&
  scopeKeys.every(k=>Object.hasOwn(target,k)&&target[k]===TASK201_SCOPE[k])&&
  envelope?.claims?.taskId===TASK201_SCOPE.taskId&&facts?.taskId===TASK201_SCOPE.taskId;
}
function readOnly(result){
 return Object.freeze({...result,issued:false,leaseGranted:false,prepared:false,
  dispatchPermitted:false,operatorApprovalGranted:false,finalAckVerified:false,
  runtimeAuthorityVerified:false,targetBindingVerified:false,readOnly:true});
}
const deny=reason=>readOnly({matched:false,reason});

// target is a review-scope assertion, not an authorization or signed job
// binding. An eventual reviewed runtime must derive the target, facts and
// ledger from trusted server-side state, never from HTTP input.
// The existing verifier owns signature, expiry, PIC, instruction digest,
// ledger/relock and replay-snapshot checks. No persistence is introduced.
export function createTask201PrepareOnlyCandidate(config){
 const project=createPrepareOnlyEvidenceProjector(config);
 const verify=createPrepareOnlyVerifier(config);
 function gate(target,envelope,facts,fn){
  try{
   if(!scopeMatches(target,envelope,facts))return deny('TASK201_SCOPE_DENIED');
   return readOnly(fn());
  }catch{return deny('TASK201_INVALID_EVIDENCE');}
 }
 return Object.freeze({
  project:(target,envelope,facts,now)=>gate(target,envelope,facts,()=>project(envelope,facts,now)),
  inspect:(target,envelope,facts,ledger,now)=>gate(target,envelope,facts,()=>verify(envelope,facts,ledger,now)),
 });
}
