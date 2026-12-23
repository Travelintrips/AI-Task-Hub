// Continuation-aware preparation and disposable capture integration. No live
// launch, root-gate admission or claim is granted by importing this module.
import {lstat,realpath,readFile,open} from 'node:fs/promises';
import {join,basename,win32,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {canonicalJson,evidenceHash,projectB006Native,B006_WORKER} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3ContinuationNamespace,G3_REVIEWED_FORWARD_SOURCE} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {validateWorkerInstruction,captureNativeOnce} from './b00106-openai-solution-worker.mjs';
const deny=x=>{throw Error('B00106_G3_CONTINUATION_WORKER_'+x)};
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const fields=['reservationSha256','receiptId','oldClaimReceiptId','newClaimReceiptId','oldLeaseFenceHash','newLeaseFenceHash','noEffectReceiptSha256'];
export const G3_OLD_NATIVE_RUN='915d4d1b-6276-4bab-9030-cfee6807056c';
export const G3_OLD_NATIVE_SESSION='055280f2-c92a-4dee-9693-493ad01486ca';
export function validateContinuationContext(context){
 if(!context||Object.keys(context).sort().join('|')!==fields.slice().sort().join('|'))deny('CONTEXT');
 return generation3ContinuationNamespace(context);
}
function manifestMatches(ins){
 const manifest=ins.sourcePlan?.manifest,p=G3_REVIEWED_FORWARD_SOURCE;
 return manifest?.sourceCommit===p.historicalHead&&same(manifest.files,Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256})))&&
  ins.sourcePlan.manifestSha256==='7af229d68ec0fd8a563bf88186fc84cb4609eb85b279fbbe42a0ccebafb8c65d';
}
// The coordinator produces a normal server-fenced instruction. Only the
// transport session and file namespace change; the original QA command stays.
export function prepareGeneration3ContinuationInstruction(base,context,now=Date.now()){
 const n=validateContinuationContext(context);
 if(base?.operationId!==G3_REPAIR.successorId||base.phase!=='initial'||base.config?.sourceCommit!==G3_REPAIR.priorHead||
 base.successorReservation?.reservationSha256!==G3_REPAIR.reservationSha256||base.release?.leaseFenceHash!==context.newLeaseFenceHash||
 base.openClaw?.agent!==B006_WORKER||base.openClaw.sessionKey!==n.oldSessionKey||base.continuation!==undefined||!manifestMatches(base))deny('HANDOFF');
 validateWorkerInstruction(base,{phase:'initial',operationId:G3_REPAIR.successorId,sourceCommit:G3_REPAIR.priorHead,now});
 return {...structuredClone(base),openClaw:{...base.openClaw,sessionKey:n.sessionKey},continuation:{...context}};
}
export function inspectGeneration3ContinuationInstruction(instruction,context,now=Date.now()){
 const n=validateContinuationContext(context);
 if(!same(instruction?.continuation,context)||instruction?.openClaw?.sessionKey!==n.sessionKey)deny('SESSION');
 const {continuation,...base}=instruction;
 const prepared=prepareGeneration3ContinuationInstruction({...base,openClaw:{...base.openClaw,sessionKey:n.oldSessionKey}},context,now);
 if(!same(prepared,instruction))deny('HANDOFF');
 return n;
}
export function continuationNativeIntent(instruction,context,now=Date.now()){
 const n=inspectGeneration3ContinuationInstruction(instruction,context,now);
 return {kind:'B00106_NATIVE_ONCE_INTENT',phase:'initial',operationId:instruction.operationId,sourceCommit:instruction.config.sourceCommit,
  instructionHash:evidenceHash(canonicalJson(instruction)+'\n'),releaseHash:instruction.release.releaseHash,continuationBindingSha256:n.bindingSha256};
}
// Disposable wrapper integration only. The fixed reviewed DELL path must not
// be used by this adapter; the runner is an injected synthetic native function.
export async function captureGeneration3ContinuationFixture({root,instruction,context,invoke,now=Date.now()}={}){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||typeof invoke!=='function'||typeof root!=='string')deny('FIXTURE_ONLY');
 const real=await realpath(root),temp=await realpath(tmpdir());
 if(!real.startsWith(temp+sep)||resolve(root)!==real||!(await lstat(real)).isDirectory()||(await lstat(real)).isSymbolicLink())deny('FIXTURE_ROOT');
 const n=inspectGeneration3ContinuationInstruction(instruction,context,now);
 const paths=Object.fromEntries(Object.entries(n.filePaths).map(([k,v])=>[k,join(real,win32.basename(v))]));
 const bytes=Buffer.from(canonicalJson(instruction)+'\n');
 const path=paths['instruction.json'];let fd;
 try{fd=await open(path,'wx',0o600);await fd.writeFile(bytes);await fd.sync()}catch(e){if(e.code!=='EEXIST')throw e;const st=await lstat(path);if(st.isSymbolicLink()||!st.isFile()||!(await readFile(path)).equals(bytes))deny('INSTRUCTION_CHANGED')}finally{await fd?.close()}
 const intent=continuationNativeIntent(instruction,context,now);
 const c=await captureNativeOnce({intentPath:paths['native-intent.json'],rawPath:paths['native.stdout.json'],capturePath:paths['native.capture.json'],intent,
  invoke:()=>invoke({sessionKey:n.sessionKey,instruction:structuredClone(instruction)})});
 const native=projectB006Native(JSON.parse(c.stdout.toString('utf8')),'initial',instruction.config);
 if(native.runId===G3_OLD_NATIVE_RUN||native.result.meta.agentMeta.terminalReceipt.sessionId===G3_OLD_NATIVE_SESSION)deny('OLD_NATIVE_REPLAY');
 const report=JSON.parse(native.result.payloads[0].text);
 if(report?.release?.releaseHash!==instruction.release.releaseHash||report.sourceCommit!==instruction.config.sourceCommit||report.operationId!==instruction.operationId)deny('RELEASE');
 const wanted=Buffer.from(canonicalJson(native)+'\n');let receipt;
 try{receipt=await open(paths['native.receipt.json'],'wx',0o600);await receipt.writeFile(wanted);await receipt.sync()}
 catch(e){if(e.code!=='EEXIST')throw e;const p=paths['native.receipt.json'],st=await lstat(p);if(!st.isFile()||st.isSymbolicLink()||!(await readFile(p)).equals(wanted))deny('RECEIPT_CHANGED')}
 finally{await receipt?.close()}
 return Object.freeze({fixtureOnly:true,cached:c.cached,runId:native.runId,sessionId:native.result.meta.agentMeta.terminalReceipt.sessionId,paths,grantsExecution:false,grantsAck:false});
}
