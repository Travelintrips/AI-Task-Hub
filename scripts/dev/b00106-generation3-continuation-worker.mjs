import {rejectSpentContinuation} from '../../artifacts/api-server/src/lib/b00106-generation3-spent-recovery.mjs';
// Continuation-aware capture: importing this module never grants a claim or
// starts a worker. The explicit live wrapper requires separate DELL approval.
import {lstat,realpath,readFile,open,readdir} from 'node:fs/promises';
import {join,basename,win32,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {canonicalJson,evidenceHash,projectB006Native,B006_WORKER,B006_SOURCE,B006_EVIDENCE} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {generation3ContinuationRenewalSettings} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs';
import {continuationRenewalBinding} from '../../artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs';
import {generation3ContinuationNamespace,G3_REVIEWED_FORWARD_SOURCE} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {G3_NATIVE_NOEFFECT_FILE_HASHES} from './b00106-generation3-noeffect.mjs';
import {validateWorkerInstruction,captureNativeOnce,verifyNativeByteEvidence,verifyG3GatewayConfig,nativeRunner,nativeLaunchArgs,assertNativeArgumentBudget,matchesExistingOpenAIModel,G3_NATIVE_PROFILE} from './b00106-openai-solution-worker.mjs';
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
 return captureContinuation({instruction,context,invoke,now,paths,fixtureOnly:true});
}
async function captureContinuation({instruction,context,invoke,now,paths,fixtureOnly}){
 const n=inspectGeneration3ContinuationInstruction(instruction,context,now);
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
 return Object.freeze({fixtureOnly,cached:c.cached,runId:native.runId,sessionId:native.result.meta.agentMeta.terminalReceipt.sessionId,paths,grantsExecution:false,grantsAck:false});
}

// Non-secret, exact handoff produced on VPS after authenticated review and
// independent continuation readback. DELL must separately pin its digest
// from the administrator's verified VPS readback; this is not a credential.
export function buildGeneration3RenewalHandoff(instruction,review,now=Date.now()){
 const binding=continuationRenewalBinding(review,now);
 const n=inspectGeneration3ContinuationInstruction(instruction,instruction?.continuation,now);
 if(!binding||review.kind!=='B00106_G3_CONTINUATION_REVIEW_BINDING_ONLY'||
 review.githubReadAuthenticated!==true||Date.parse(instruction.release.leaseExpiresAt)>Date.parse(binding.renewalDeadline))deny('RENEWAL_HANDOFF_SCOPE');
 return Object.freeze({kind:'B00106_G3_RENEWAL_HANDOFF_BINDING_ONLY',environment:'CST-DEV',successorId:G3_REPAIR.successorId,
 reservationSha256:G3_REPAIR.reservationSha256,receiptId:G3_REPAIR.receiptId,review,
 continuationBindingSha256:n.bindingSha256,instructionSha256:evidenceHash(canonicalJson(instruction)+'\n'),
 leaseExpiresAt:instruction.release.leaseExpiresAt,grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}
export function inspectGeneration3RenewalHandoff({handoff,instruction,settings,expectedSha256,now=Date.now()}={}){
 if(!settings||!handoff||! /^[a-f0-9]{64}$/.test(expectedSha256??'')||
 evidenceHash(canonicalJson(handoff)+'\n')!==expectedSha256)deny('RENEWAL_HANDOFF_DIGEST');
 const want=buildGeneration3RenewalHandoff(instruction,handoff.review,now),r=handoff.review.renewal;
 if(!same(want,handoff)||r.prNumber!==settings.prNumber||r.approvalHead!==settings.approvalHead||
 r.statement.deadline!==settings.deadline||r.statement.reviewedReleasePr!==settings.release.prNumber||
 r.statement.reviewedReleaseHead!==settings.release.candidateSha||r.statement.reviewedReleaseMerge!==settings.release.mergeSha)
 deny('RENEWAL_HANDOFF_CHANGED');
 return want;
}

// Fixed DELL launch only. The historical QA source and original native files
// remain unchanged; the reviewed corrected wrapper supplies byteEvidence.
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
export function generation3ContinuationWorkerConfigured(env,platform,now=Date.now()){
 const p=G3_REVIEWED_FORWARD_SOURCE,renewal=generation3ContinuationRenewalSettings(env);
 if(renewal===false)return false;
 const pin=env.B00106_GENERATION3_CONTINUATION_RENEWAL_HANDOFF_SHA256;
 const window=renewal?Number.isFinite(now)&&now>=Date.parse(G3_REPAIR.deadline)&&now<Date.parse(renewal.deadline)&&
  /^[a-f0-9]{64}$/.test(pin??''):pin===undefined&&Number.isFinite(now)&&now<Date.parse(G3_REPAIR.deadline);
 return platform==='win32'&&env.NODE_TEST_CONTEXT===undefined&&env.NODE_ENV==='development'&&
 env.AI_TASK_DEV_B00106_WORKER_EXECUTE==='true'&&env.B00106_GENERATION3_CONTINUATION_WORKER_ENABLED==='true'&&
 env.B00106_GENERATION3_CONTINUATION_REVIEW_PR==='574'&&sha(env.B00106_GENERATION3_CONTINUATION_REVIEW_HEAD)&&
 sha(env.B00106_GENERATION3_CONTINUATION_REVIEW_MERGE)&&
 env.B00106_GENERATION3_CONTINUATION_REVIEW_HEAD!==env.B00106_GENERATION3_CONTINUATION_REVIEW_MERGE&&
 ![p.head,p.merge,p.historicalHead].includes(env.B00106_GENERATION3_CONTINUATION_REVIEW_HEAD)&&
 env.B00106_GENERATION3_CONSENT_DEADLINE===G3_REPAIR.deadline&&window;
}
async function exactFile(path,max=1048576){
 const st=await lstat(path);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size<1||st.size>max||
  (await realpath(path)).toLowerCase()!==path.toLowerCase())deny('LIVE_FILE');
 const fd=await open(path,'r');try{
  const before=await fd.stat();if(before.dev!==st.dev||before.ino!==st.ino||before.size!==st.size||before.mtimeMs!==st.mtimeMs)deny('LIVE_FILE');
  const b=await fd.readFile(),after=await fd.stat();
  if(after.size!==before.size||after.mtimeMs!==before.mtimeMs)deny('LIVE_FILE_CHANGED');return b;
 }finally{await fd.close()}
}
async function verifyLiveCheckout(env){
 const root=fileURLToPath(new URL('../../',import.meta.url)).replace(/[\\/]$/,'');
 const renewal=generation3ContinuationRenewalSettings(env);
 if(renewal===false)deny('LIVE_RENEWAL_CONFIG');
 const head=renewal?.release.candidateSha??env.B00106_GENERATION3_CONTINUATION_REVIEW_HEAD,
 merge=renewal?.release.mergeSha??env.B00106_GENERATION3_CONTINUATION_REVIEW_MERGE;
 if(root.toLowerCase()!==(B006_SOURCE+head).toLowerCase()||(await realpath(root)).toLowerCase()!==root.toLowerCase())deny('LIVE_SOURCE_ROOT');
 const git=args=>execFileSync('git',args,{cwd:root,timeout:10000,maxBuffer:1048576,stdio:['ignore','pipe','ignore']});
 if(git(['rev-parse','HEAD']).toString().trim()!==head||git(['status','--porcelain=v1','--untracked-files=no']).toString().trim())deny('LIVE_CHECKOUT');
 const p=G3_REVIEWED_FORWARD_SOURCE,worker='scripts/dev/b00106-openai-solution-worker.mjs';
 const pinned={...p.reservedHashes,...p.dependencyHashes,[worker]:p.correctedWrapperSha256};
 const paths=[...Object.keys(pinned),'scripts/dev/b00106-generation3-continuation-worker.mjs','scripts/dev/b00106-generation3-noeffect.mjs',
 'artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs','artifacts/api-server/src/lib/b00106-generation3-repair.mjs',
 'artifacts/api-server/src/lib/b00106-generation3-identity.mjs',
 'artifacts/api-server/src/lib/b00106-generation3-spent-recovery.mjs',
 ...(renewal?['artifacts/api-server/src/lib/b00106-generation3-continuation-review.mjs',
 'artifacts/api-server/src/lib/b00106-generation3-continuation-admission.mjs',
 'artifacts/api-server/src/lib/b00106-recovery-github-review.mjs',
 'artifacts/api-server/src/lib/b00106-github-app-review-auth.mjs']:[])];
 for(const path of paths){
  const live=await exactFile(win32.join(root,path)),a=git(['show',head+':'+path]),b=git(['show',merge+':'+path]);
  if(!live.equals(a)||!a.equals(b)||pinned[path]&&evidenceHash(a)!==pinned[path])deny('LIVE_SOURCE_BYTES');
 }
}
async function verifyOriginalNative(dir){
 for(const [name,digest] of Object.entries(G3_NATIVE_NOEFFECT_FILE_HASHES)){
  if(evidenceHash(await exactFile(win32.join(dir,name)))!==digest)deny('LIVE_HISTORICAL_NATIVE_CHANGED');
 }
}
export async function runGeneration3ContinuationWorker(){
 const env=process.env;
 if(arguments.length!==0||!generation3ContinuationWorkerConfigured(env,process.platform))deny('LIVE_DEFAULT_OFF');
 await verifyLiveCheckout(env);
 const dir=win32.join(B006_EVIDENCE,G3_REPAIR.successorId),st=await lstat(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(await realpath(dir)).toLowerCase()!==dir.toLowerCase())deny('LIVE_DIRECTORY');
 const bytes=await exactFile(win32.join(dir,'initial-continuation-instruction.json')),instruction=JSON.parse(bytes.toString('utf8'));
 if(bytes.toString('utf8')!==canonicalJson(instruction)+'\n')deny('LIVE_INSTRUCTION');
 const context=instruction.continuation,n=inspectGeneration3ContinuationInstruction(instruction,context);
 // A previously queued handoff must not start native capture after retirement.
 rejectSpentContinuation({identity:{bridgeJobId:instruction.operationId},receiptId:context.receiptId,
  reservationSha256:context.reservationSha256});
 const renewal=generation3ContinuationRenewalSettings(env),pin=env.B00106_GENERATION3_CONTINUATION_RENEWAL_HANDOFF_SHA256;
 const handoffPath=win32.join(dir,'initial-continuation-renewal-handoff.json');
 const checkRenewal=async()=>{
  if(renewal===false||!same(renewal,generation3ContinuationRenewalSettings(env))||pin!==env.B00106_GENERATION3_CONTINUATION_RENEWAL_HANDOFF_SHA256)deny('LIVE_RENEWAL_CHANGED');
  if(renewal){
   const raw=await exactFile(handoffPath),handoff=JSON.parse(raw.toString('utf8'));
   if(raw.toString('utf8')!==canonicalJson(handoff)+'\n')deny('LIVE_RENEWAL_HANDOFF_BYTES');
   inspectGeneration3RenewalHandoff({handoff,instruction,settings:renewal,expectedSha256:pin});
  }
  if(stampDeadline(instruction.release.leaseExpiresAt)>Date.parse(renewal?.deadline??G3_REPAIR.deadline))deny('LIVE_CONSENT_DEADLINE');
 };
 await checkRenewal();
 await verifyOriginalNative(dir);
 const profile=win32.join(String.raw`C:\Users\user`,'.openclaw-'+G3_NATIVE_PROFILE),profileStat=await lstat(profile);
 if(!profileStat.isDirectory()||profileStat.isSymbolicLink()||(await realpath(profile)).toLowerCase()!==profile.toLowerCase())deny('LIVE_PROFILE');
 verifyG3GatewayConfig(JSON.parse((await exactFile(win32.join(profile,'openclaw.json'),32768)).toString('utf8')));
 const runner=nativeRunner({node:instruction.config.node,cli:env.OPENCLAW_CLI_PATH,env,operationId:G3_REPAIR.successorId});
 const byteEvidence=await verifyNativeByteEvidence(instruction,{read:exactFile});
 const nativeArgs=['agent','--agent',B006_WORKER,'--session-key',n.sessionKey,'--message',JSON.stringify({...instruction,byteEvidence}),'--timeout','300','--json'];
 assertNativeArgumentBudget(instruction.config.node,nativeLaunchArgs(env.OPENCLAW_CLI_PATH,nativeArgs,G3_REPAIR.successorId));
 const capture=await captureContinuation({instruction,context,now:Date.now(),paths:n.filePaths,fixtureOnly:false,invoke:async()=>{
  const listed=await runner(['agents','list','--json']);
  if(listed.exitCode!==0||listed.uncertain||!JSON.parse(listed.stdout.toString('utf8')).some(a=>a.id===B006_WORKER&&matchesExistingOpenAIModel(a.model,instruction.config.model)))deny('LIVE_AGENT_MODEL');
  await verifyOriginalNative(dir);
  const names=await readdir(dir);
  if(['original.json','attempt1.json','initial-intent.json','repaired.json','solution.json','attempt2.json','repair-intent.json','initial-native.receipt.json'].some(x=>names.includes(x)))deny('LIVE_QA_ALREADY_EFFECTED');
  if(!generation3ContinuationWorkerConfigured(env,process.platform)||!(await exactFile(n.filePaths['instruction.json'])).equals(bytes))deny('LIVE_AUTHORITY_CHANGED');
  inspectGeneration3ContinuationInstruction(instruction,context);
  await checkRenewal();
  if(!same(await verifyNativeByteEvidence(instruction,{read:exactFile}),byteEvidence))deny('LIVE_SOURCE_CHANGED');
  return runner(nativeArgs);
 }});
 await verifyOriginalNative(dir);
 return capture;
}
const stampDeadline=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('LIVE_CONSENT_DEADLINE');return n};
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{if(process.argv.length!==2)deny('LIVE_ARGUMENTS');console.log(JSON.stringify(await runGeneration3ContinuationWorker()))}
 catch(e){console.error(JSON.stringify({error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_G3_CONTINUATION_WORKER_UNCERTAIN'}));process.exitCode=2}
}
