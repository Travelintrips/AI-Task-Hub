// Exact source separation for the consumed G3 reservation. No execution,
// claim, publication, or custody authority is created by this module.
import {canonicalJson,evidenceHash,scopeFor,B006_SOURCE,B006_EVIDENCE,B006_WORKER}
 from './b00106-openai-solution.mjs';
import {generation3Identity} from './b00106-generation3-identity.mjs';
import {G3_REPAIR} from './b00106-generation3-repair.mjs';
import {win32} from 'node:path';
const deny=x=>{throw Error('B00106_G3_FORWARD_SOURCE_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&same(Object.keys(x).sort(),[...k].sort());
const worker='scripts/dev/b00106-openai-solution-worker.mjs';
export const G3_REVIEWED_FORWARD_SOURCE=Object.freeze({
 pr:573,head:'2b2c2b550d80d20f6d18772b61bc28c04f7d18ee',merge:'3837a3a5eacbbc3c6eccfe18bbb1dc65ceb2a9f2',
 historicalHead:G3_REPAIR.priorHead,
 reservedHashes:Object.freeze({
  'artifacts/api-server/src/lib/b00106-openai-solution.mjs':'86cff0cec44a411d9d3f328f9e0b9ae4167647c6fdbc565ae0f78d0e857bfcb8',
  'scripts/dev/b00106-qa-operation.mjs':'5a54fbe9cdbda970ea26ead3bf43f9bcffeb735be5c30fb242c2c54c4257509a',
  [worker]:'e0c8110f84918b93dadaeb941d7f4300c34e203d254316b0b62bcdcd9d0599f4'
 }),
 correctedWrapperSha256:'3464af822f0d96b77933235e64fd5bd6a25b16251cfcc08e687987883a3abb1d',
 dependencyHashes:Object.freeze({
  'artifacts/api-server/src/lib/b00106-postnative-recovery.mjs':'1a4b0373014a94e1eff0fa8793e5341a5253815d90d2dae63ff8228b6060a6be',
  'artifacts/api-server/src/lib/b00106-postnative-failure-adapter.mjs':'3f821ef07500a8c8f0e25c86b5c9cd33dff89e4c83eece2c7d0a85feea6c8b8d',
  'artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs':'7f99c95be119bd3f11a23baf6e25458081614bf4acc434d412b5c0948b68787d'
 })
});
const p=G3_REVIEWED_FORWARD_SOURCE;
export const G3_FORWARD_NO_GRANTS=Object.freeze({grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsAck:false});
// Structural binding of exact reviewed source digests. The corrected wrapper
// is a reference, not an executable release. A later continuation-aware
// wrapper must itself be reviewed and independently read back.
export function inspectGeneration3ForwardSource({reservationSha256,receiptId,manifest,manifestSha256,originalFiles,correctedFiles}={}){
 const want={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,
  files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const original={...p.reservedHashes,...p.dependencyHashes},corrected={...original,[worker]:p.correctedWrapperSha256};
 if(reservationSha256!==G3_REPAIR.reservationSha256||receiptId!==G3_REPAIR.receiptId||
  !same(manifest,want)||manifestSha256!==evidenceHash(canonicalJson(want)+'\n')||
  !exact(originalFiles,Object.keys(original))||!same(originalFiles,original)||
  !exact(correctedFiles,Object.keys(corrected))||!same(correctedFiles,corrected))deny('EXACT_SOURCE_PAIR');
 return Object.freeze({kind:'B00106_G3_FORWARD_SOURCE_BINDING_ONLY',successorId:G3_REPAIR.successorId,reservationSha256,receiptId,
  sourceCommit:p.historicalHead,manifestSha256,correctedReviewPr:p.pr,correctedHead:p.head,correctedMerge:p.merge,
  originalRoot:B006_SOURCE+p.historicalHead,correctedReferenceRoot:B006_SOURCE+p.head,
  sourcePairSha256:evidenceHash({original,corrected}),structuralOnly:true,independentOriginAuthenticated:false,...G3_FORWARD_NO_GRANTS});
}
// Fixed names for the continuation. The previous initial files and old native
// session must never be opened for writing by a future continuation wrapper.
// This derives identifiers only; it grants no invocation and accepts no paths.
export function generation3ContinuationNamespace({reservationSha256,receiptId,oldClaimReceiptId,newClaimReceiptId,oldLeaseFenceHash,newLeaseFenceHash,noEffectReceiptSha256}={}){
 const i=generation3Identity(),uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
 if(reservationSha256!==G3_REPAIR.reservationSha256||receiptId!==G3_REPAIR.receiptId||
 !uuid(oldClaimReceiptId)||!uuid(newClaimReceiptId)||new Set([receiptId,oldClaimReceiptId,newClaimReceiptId]).size!==3||
 !hex(oldLeaseFenceHash)||!hex(newLeaseFenceHash)||oldLeaseFenceHash===newLeaseFenceHash||!hex(noEffectReceiptSha256))deny('EXACT_CONTINUATION_IDENTITY');
 const bindingSha256=evidenceHash({reservationSha256,receiptId,oldClaimReceiptId,newClaimReceiptId,oldLeaseFenceHash,newLeaseFenceHash,noEffectReceiptSha256});
 const scope=scopeFor(i.bridgeJobId),base='batch-'+scope.batchId+'-'+scope.jobKey+'-initial-successor-'+scope.operationId;
 const prefix='initial-continuation',dir=win32.join(B006_EVIDENCE,i.bridgeJobId);
 return Object.freeze({kind:'B00106_G3_CONTINUATION_NAMESPACE_ONLY',successorId:i.bridgeJobId,bindingSha256,
  agent:B006_WORKER,sessionKey:base+'-continuation-'+bindingSha256.slice(0,24),oldSessionKey:base,
  filePaths:Object.freeze(Object.fromEntries(['instruction.json','native-intent.json','native.stdout.json','native.capture.json','native.receipt.json'].map(n=>[n,win32.join(dir,prefix+'-'+n)]))),
  structuralOnly:true,...G3_FORWARD_NO_GRANTS});
}
