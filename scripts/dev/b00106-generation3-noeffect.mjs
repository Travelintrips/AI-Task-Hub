// Read-only classification of an initial native attempt that never executed QA.
// This is intentionally not B00106_FAILURE_PROOF and never grants a retry.
import {canonicalJson,evidenceHash,scopeFor,validateRelease,artifactPath,projectB006Native,B006_WORKER}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
const deny=x=>{throw Error('B00106_G3_NATIVE_NOEFFECT_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&same(Object.keys(o).sort(),[...ks].sort());
export const NOEFFECT_NAMES=Object.freeze(['initial-instruction.json','initial-native-intent.json','initial-native.capture.json','initial-native.stdout.json']);
export const G3_NATIVE_NOEFFECT_FILE_HASHES=Object.freeze({
 'initial-instruction.json':'dbe7c08b7f918e46707666a4729f46b26582da23a1a48a9e0304828225193afa',
 'initial-native-intent.json':'f9c878081bd4e52a6b60ef6a8510e280954bfd2ca196e20e157d16bfd9e29b53',
 'initial-native.capture.json':'ef18fe66d3638e7d6dbab4e54e60c2d4fe91bf9baa34208b06dfc4f8bf5d7397',
 'initial-native.stdout.json':'de3891917cb01aaffd720ece3b883a86a605a85be53f92e48eed80a2e271ad9f'
});
const json=(b,canonical=true)=>{let x;try{x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}catch{deny('JSON')};if(canonical&&!b.equals(Buffer.from(canonicalJson(x)+'\n')))deny('CANONICAL');return x};
export function inspectNativeNoEffect(input={}){
 const t=input.claimTask;
 if(typeof t?.lease_token!=='string')deny('CLAIM_STATE');
 return inspectBoundNativeNoEffect({...input,claimFence:{id:t.id,status:t.status,owner:t.owner,leaseUntil:t.lease_until,leaseFenceHash:evidenceHash(t.lease_token)}});
}
// Independent database observer may supply only a fingerprint, not a raw token.
// This remains a structural classifier; a caller cannot mint origin authority.
export function inspectNativeNoEffectFromPriorClaim({bundle,config,reservation,instruction,priorClaim,now=Date.now()}={}){
 const p=priorClaim;
 if(p?.kind!=='B00106_G3_PRIOR_CLAIM_READBACK_V1'||p.reservationSha256!==reservation?.reservationSha256||
 p.successorId!==reservation.successorId||p.eventCount!==2||!p.receiptId||!p.oldClaimReceiptId||
 !/^[a-f0-9]{64}$/.test(p.oldLeaseFenceHash??'')||Object.keys(p).some(k=>k.startsWith('grants')&&p[k]!==false)||
 p.rootCustodyVerified!==false||!Number.isFinite(Date.parse(p.observedAt))||Date.parse(p.observedAt)>now||now-Date.parse(p.observedAt)>15000)deny('PRIOR_CLAIM_BINDING');
 return inspectBoundNativeNoEffect({bundle,config,reservation,instruction,now,
  claimFence:{id:p.successorId,status:'RUNNING',owner:B006_WORKER,leaseUntil:p.oldLeaseExpiresAt,leaseFenceHash:p.oldLeaseFenceHash},
  preflight:{fixtureOnly:false,...reservation,config,bridgeStatus:'RUNNING',eventCount:2,leaseExpiresAt:p.oldLeaseExpiresAt,proofs:{}}});
}
function inspectBoundNativeNoEffect({bundle,config,reservation,instruction,claimFence,preflight,now=Date.now()}={}){

 const id=generation3Identity(),scope=scopeFor(id.bridgeJobId);
 if(reservation?.successorId!==id.bridgeJobId||reservation.parentBridgeId!==id.parentBridgeId||
  !/^[a-f0-9]{64}$/.test(reservation.reservationSha256??'')||!same(instruction?.successorReservation,reservation)||
  !same(instruction?.config,config)||instruction.phase!=='initial')deny('SCOPE');
 if(preflight?.fixtureOnly!==false||preflight.successorId!==id.bridgeJobId||preflight.parentBridgeId!==id.parentBridgeId||
  preflight.reservationSha256!==reservation.reservationSha256||!same(preflight.config,config)||
  preflight.eventCount!==2||preflight.bridgeStatus!=='RUNNING'||Date.parse(preflight.leaseExpiresAt)!==Date.parse(claimFence?.leaseUntil)||
  !exact(preflight.proofs,[])||
  claimFence?.id!==id.bridgeJobId||claimFence.status!=='RUNNING'||claimFence.owner!==B006_WORKER||!/^[a-f0-9]{64}$/.test(claimFence.leaseFenceHash??'')||!Number.isFinite(Date.parse(claimFence.leaseUntil))||
  Date.parse(claimFence.leaseUntil)>=now||Date.parse(instruction.release?.leaseExpiresAt)!==Date.parse(claimFence.leaseUntil)||
  instruction.release?.leaseFenceHash!==claimFence.leaseFenceHash)deny('CLAIM_STATE');
 validateRelease(instruction.release,scope,'initial',config);
 if(!exact(bundle,['kind','files','directoryEntries'])||bundle.kind!=='B00106_G3_NATIVE_NOEFFECT_BYTES_V1'||
  !Array.isArray(bundle.directoryEntries)||!same([...bundle.directoryEntries].sort(),[...NOEFFECT_NAMES].sort())||
  !exact(bundle.files,NOEFFECT_NAMES))deny('EXACT_FILES');
 const bytes=Object.fromEntries(NOEFFECT_NAMES.map(n=>{
  const x=bundle.files[n];if(typeof x!=='string'||!x.length||x.length>1398104)deny('BYTES');
  const b=Buffer.from(x,'base64');if(!b.length||b.length>1048576||b.toString('base64')!==x)deny('BYTES');return [n,b];
 }));
 const filesSha256=Object.fromEntries(NOEFFECT_NAMES.map(n=>[n,evidenceHash(bytes[n])]));
 if(!same(json(bytes[NOEFFECT_NAMES[0]]),instruction))deny('INSTRUCTION');
 const expected={kind:'B00106_NATIVE_ONCE_INTENT',phase:'initial',operationId:id.bridgeJobId,sourceCommit:config.sourceCommit,
  instructionHash:filesSha256[NOEFFECT_NAMES[0]],releaseHash:instruction.release.releaseHash};
 if(!same(json(bytes[NOEFFECT_NAMES[1]]),expected)||
  !same(json(bytes[NOEFFECT_NAMES[2]]),{...expected,kind:'B00106_NATIVE_CAPTURE',exitCode:0,uncertain:false,stdoutSha256:filesSha256[NOEFFECT_NAMES[3]]}))deny('CAPTURE');
 const raw=json(bytes[NOEFFECT_NAMES[3]],false);
 // Reuse the common provenance projection without its execution-tool requirement;
 // a no-effect classification MUST instead have zero successful native tools.
 const native=projectB006Native(raw,'solve',config),receipt=native.result.meta.agentMeta.terminalReceipt;
 if(receipt.successfulToolNames.length!==0)deny('NATIVE_TOOL_EFFECT');
 let report;try{report=JSON.parse(native.result.payloads[0].text)}catch{deny('REPORT')}
 if(!exact(report,['kind','batchId','bridgeJobId','callbackId','jobKey','operationId','phase','outcome','failureCode','reason','sourceCommit','commandExecuted','exitCode','artifact','inputSha256','requiredAction'])||
  Object.entries(scope).some(([k,v])=>report[k]!==v)||report.kind!=='B00106_FAILED_ATTEMPT'||report.phase!=='initial'||
  report.outcome!=='BLOCKED'||report.failureCode!=='BYTE_EVIDENCE_SOURCE_COMMIT_MISSING'||report.sourceCommit!==config.sourceCommit||
  report.commandExecuted!==false||report.exitCode!==null||report.inputSha256!==null||
  !same(report.artifact,{path:artifactPath(scope,'attempt1.json'),sha256:null}))deny('REPORT');
 return Object.freeze({kind:'B00106_G3_NATIVE_NOEFFECT_READBACK_V1',successorId:id.bridgeJobId,
  reservationSha256:reservation.reservationSha256,releaseHash:instruction.release.releaseHash,runId:native.runId,sessionId:receipt.sessionId,
  filesSha256,classification:'REPORTED_PRE_EXECUTION_BLOCKED',independentOriginAuthenticated:false,
  grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
}
export function inspectExactG3NativeNoEffect(input){
 return exactIncident(inspectNativeNoEffect(input),input.config);
}
export function inspectExactG3NativeNoEffectFromPriorClaim(input){
 if(input.priorClaim?.receiptId!==G3_REPAIR.receiptId)deny('INCIDENT_CHANGED');
 return exactIncident(inspectNativeNoEffectFromPriorClaim(input),input.config);
}
function exactIncident(out,config){
 if(config.sourceCommit!==G3_REPAIR.priorHead||out.reservationSha256!==G3_REPAIR.reservationSha256||
  !same(out.filesSha256,G3_NATIVE_NOEFFECT_FILE_HASHES)||out.runId!=='915d4d1b-6276-4bab-9030-cfee6807056c'||out.sessionId!=='055280f2-c92a-4dee-9693-493ad01486ca')deny('INCIDENT_CHANGED');
 return out;
}
