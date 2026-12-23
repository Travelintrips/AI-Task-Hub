// Successor readback: collect and verify fixed native/QA bytes without
// invoking OpenClaw, executing QA, writing evidence, or renewing a lease.
import {lstat,realpath,open,readdir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {B006_EVIDENCE,B006_WORKER,B006_INPUT,B006_JSON,canonicalJson,evidenceHash,
 scopeFor,validateRelease,b006Command,projectB006Native,parseInitialFailure,parseSolver,parseExecution}
 from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {REPLACEMENT_ID,replacementIdentity} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {successorIdentity} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {sourcePlan} from './b00106-openai-solution-orchestration.mjs';
import {NOEFFECT_NAMES} from './b00106-generation3-noeffect.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {inspectGeneration3ContinuationInstruction,continuationNativeIntent,G3_OLD_NATIVE_RUN,G3_OLD_NATIVE_SESSION} from './b00106-generation3-continuation-worker.mjs';
import {pinnedWorkerSessionKey} from './b00106-openai-solution-worker.mjs';
const deny=x=>{throw Error('B00106_SUCCESSOR_NATIVE_READBACK_'+x)};
const exact=(o,ks)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===ks.slice().sort().join('|');
const same=(a,b)=>canonicalJson(a)===canonicalJson(b);
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const at=x=>{const n=Date.parse(x);if(!Number.isFinite(n))deny('CLOCK_INVALID');return n};
const phases=['initial','solve','execute'];
const names=phase=>[...['instruction.json','native-intent.json','native.stdout.json','native.capture.json','native.receipt.json'].map(n=>phase+'-'+n),
 ...(phase==='initial'?['original.json','attempt1.json','initial-intent.json']:phase==='execute'?['original.json','attempt2.json','solution.json','repaired.json','repair-intent.json']:[])];
const absentInitial=['repaired.json','solution.json','attempt2.json','repair-intent.json'];
const max=1048576;
function decode(b){try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))}catch{deny('JSON_REQUIRED')}}
function canonical(b){const v=decode(b);if(!b.equals(Buffer.from(canonicalJson(v)+'\n')))deny('CANONICAL_BYTES_REQUIRED');return v}
function bytesMap(bundle,phase){
 if(!exact(bundle.files,names(phase)))deny('EXACT_FILES_REQUIRED');
 return Object.fromEntries(names(phase).map(n=>{
  const x=bundle.files[n];
  if(typeof x!=='string'||x.length>Math.ceil(max/3)*4)deny('BOUNDED_FILE_REQUIRED');
  const b=Buffer.from(x,'base64');if(!b.length||b.length>max||b.toString('base64')!==x)deny('EXACT_FILE_BYTES_REQUIRED');
  return [n,b];
 }));
}
export function inspectSuccessorNativePhase({bundle,phase,config,reservation,failure,solution,continuationContext}={}){
 if(!phases.includes(phase)||!exact(reservation,['parentBridgeId','successorId','reservationSha256'])||!hex(reservation.reservationSha256))deny('RESERVATION_REQUIRED');
 const ident=(reservation.successorId===REPLACEMENT_ID?replacementIdentity():successorIdentity(reservation.successorId)),scope=scopeFor(ident.bridgeJobId);
 if(ident.parentBridgeId!==reservation.parentBridgeId||
  !exact(bundle,['kind','version','phase','successorId','sourceCommit','reservationSha256','capturedAt','initialOutputAbsent','files','filesSha256'])||
  bundle.kind!=='B00106_SUCCESSOR_PHASE_BYTES_V1'||bundle.version!==1||bundle.phase!==phase||
  bundle.successorId!==scope.operationId||bundle.sourceCommit!==config?.sourceCommit||bundle.reservationSha256!==reservation.reservationSha256||
  bundle.initialOutputAbsent!==(phase==='initial'))deny('EXACT_PHASE_REQUIRED');
 const bytes=bytesMap(bundle,phase);
 const hashes=Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,evidenceHash(b)]));
 if(!same(hashes,bundle.filesSha256))deny('FILE_HASH_CHANGED');
 const ins=canonical(bytes[phase+'-instruction.json']),intent=canonical(bytes[phase+'-native-intent.json']),
  cap=canonical(bytes[phase+'-native.capture.json']),raw=bytes[phase+'-native.stdout.json'];
 let continuationNamespace;
 if(continuationContext!==undefined){
  if(phase!=='initial'||reservation.successorId!==generation3Identity().bridgeJobId)deny('CONTINUATION_SCOPE');
  // Historical release may have expired by independent readback. Validate its
  // original issuance budget, not a new execution authority.
  continuationNamespace=inspectGeneration3ContinuationInstruction(ins,continuationContext,at(ins.release?.issuedAt));
 }else if(ins.continuation!==undefined)deny('CONTINUATION_CONTEXT_REQUIRED');
 if(ins.kind!=='B00106_WORKER_INSTRUCTION'||ins.version!==1||ins.phase!==phase||
  Object.entries(scope).some(([k,v])=>ins[k]!==v)||!same(ins.config,config)||!same(ins.successorReservation,reservation)||
  ins.openClaw?.agent!==B006_WORKER||ins.openClaw.sessionKey!==(continuationNamespace?.sessionKey??pinnedWorkerSessionKey(ins,{phase,operationId:scope.operationId,sourceCommit:config.sourceCommit}))||
  ins.openClaw.timeoutSeconds!==(phase==='solve'?240:300)||!same(sourcePlan(config,ins.sourcePlan?.manifest),ins.sourcePlan)||
  !same(ins.command,phase==='solve'?null:b006Command({scope,sourceCommit:config.sourceCommit,node:config.node,phase}))||
  (phase==='initial'?(ins.failureProof!==undefined||ins.solutionProof!==undefined):
    !same(ins.failureProof,failure)|| (phase==='solve'?ins.solutionProof!==undefined:!same(ins.solutionProof,solution))))
  deny('PINNED_INSTRUCTION_CHANGED');
 validateRelease(ins.release,scope,phase,config);
 const expected=continuationNamespace?continuationNativeIntent(ins,continuationContext,at(ins.release.issuedAt)):
  {kind:'B00106_NATIVE_ONCE_INTENT',phase,operationId:scope.operationId,sourceCommit:config.sourceCommit,
  instructionHash:hashes[phase+'-instruction.json'],releaseHash:ins.release.releaseHash};
 if(!same(intent,expected)||!same(cap,{...expected,kind:'B00106_NATIVE_CAPTURE',exitCode:0,uncertain:false,stdoutSha256:evidenceHash(raw)}))
  deny('NATIVE_CAPTURE_CHANGED');
 const native=projectB006Native(decode(raw),phase,config);
 if(continuationNamespace&&(native.runId===G3_OLD_NATIVE_RUN||native.result.meta.agentMeta.terminalReceipt.sessionId===G3_OLD_NATIVE_SESSION))deny('OLD_NATIVE_REPLAY');
 if(!same(native,canonical(bytes[phase+'-native.receipt.json'])))deny('RAW_NATIVE_RECEIPT_CHANGED');
 const report=JSON.parse(native.result.payloads[0].text);
 if(report.release?.releaseHash!==ins.release.releaseHash||at(bundle.capturedAt)<at(ins.release.issuedAt))deny('RELEASE_MISMATCH');
 let parsed,observed;
 if(phase==='initial'){
  const first=canonical(bytes['initial-intent.json']);
  if(!same(first,{kind:'B00106_INITIAL_INTENT',operationId:scope.operationId,sourceCommit:config.sourceCommit,inputSha256:evidenceHash(B006_INPUT)}))
   deny('INITIAL_QA_INTENT_CHANGED');
  observed={workerRun:native,observation:{exitCode:65,artifactBytes:bytes['attempt1.json'].toString('utf8'),originalSha256:hashes['original.json'],outputAbsent:true}};
  parsed=parseInitialFailure(observed,scope,config);
  if(at(bundle.capturedAt)<at(parsed.artifact.recordedAt))deny('OBSERVATION_PRECEDES_QA');
 }else if(phase==='solve'){
  observed={workerRun:native,observation:{solutionBytes:canonicalJson(report.solution)+'\n'}};
  parsed=parseSolver(observed,scope,config,failure);
 }else{
  if(!same(canonical(bytes['repair-intent.json']),{kind:'B00106_REPAIR_INTENT',operationId:scope.operationId,sourceCommit:config.sourceCommit,solutionHash:solution.solutionHash,action:solution.solution.action,inputSha256:evidenceHash(B006_INPUT)}))
   deny('REPAIR_INTENT_CHANGED');
  observed={workerRun:native,observation:{exitCode:0,artifactBytes:bytes['attempt2.json'].toString('utf8'),
   originalSha256:hashes['original.json'],outputSha256:hashes['repaired.json'],solutionBytes:bytes['solution.json'].toString('utf8')}};
  parsed=parseExecution(observed,scope,config,failure,solution);
  if(at(bundle.capturedAt)<at(parsed.artifact.recordedAt))deny('OBSERVATION_PRECEDES_QA');
 }
 return Object.freeze({observed,parsed,phase,filesSha256:Object.freeze(hashes),bundleSha256:evidenceHash(bundle),
  capturedAt:bundle.capturedAt,...(continuationNamespace?{continuationBindingSha256:continuationNamespace.bindingSha256}:{}),independentOriginAuthenticated:false});
}
async function bounded(path){
 const valid=s=>s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n&&s.size>0n&&s.size<=BigInt(max);
 const st=await lstat(path,{bigint:true});if(!valid(st)||await realpath(path)!==path)deny('UNSAFE_FILE');
 const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 const equal=(a,b)=>['dev','ino','size','mtimeNs','ctimeNs'].every(k=>a[k]===b[k]);
 try{const before=await fd.stat({bigint:true});if(!valid(before)||!equal(st,before))deny('FILE_CHANGED');
  const b=await fd.readFile(),after=await fd.stat({bigint:true});
  if(!valid(after)||!equal(before,after)||!equal(after,await lstat(path,{bigint:true}))||BigInt(b.length)!==st.size)deny('FILE_CHANGED');
  return b;
 }finally{await fd.close()}
}
export async function readSuccessorDellPhase({phase,successorId,root=B006_EVIDENCE}={}){
 const continuation=phase==='initial-continuation';
 if(continuation){if(successorId!==generation3Identity().bridgeJobId)deny('CONTINUATION_SCOPE');phase='initial'}
 if(!phases.includes(phase))deny('PHASE_REQUIRED');
 const identity=(successorId===REPLACEMENT_ID?replacementIdentity():successorIdentity(successorId));
 if(process.platform!=='win32'&&process.env.NODE_ENV!=='test')deny('DELL_ONLY');
 if(root!==B006_EVIDENCE&&!(process.env.NODE_ENV==='test'&&process.env.NODE_TEST_CONTEXT==='child-v8'))deny('FIXED_ROOT_REQUIRED');
 const dir=resolve(root,identity.operationId),st=await lstat(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||await realpath(dir)!==dir)deny('UNSAFE_DIRECTORY');
 const before=await readdir(dir);
 if(phase==='initial'&&absentInitial.some(n=>before.includes(n)))deny('INITIAL_ALREADY_ADVANCED');
 // Wire-format names remain unchanged; the five native files are read only
 // from the distinct continuation namespace. QA files retain the original
 // operation namespace. Never fall back to historical initial native bytes.
 const nativeNames=new Set(['instruction.json','native-intent.json','native.stdout.json','native.capture.json','native.receipt.json'].map(n=>'initial-'+n));
 const diskName=n=>continuation&&nativeNames.has(n)?'initial-continuation-'+n.slice('initial-'.length):n;
 const bytes=Object.fromEntries(await Promise.all(names(phase).map(async n=>[n,await bounded(join(dir,diskName(n)))])));
 const ins=canonical(bytes[phase+'-instruction.json']),reservation=ins.successorReservation;
 if(reservation?.successorId!==successorId)deny('RESERVATION_REQUIRED');
 const bundle={kind:'B00106_SUCCESSOR_PHASE_BYTES_V1',version:1,phase,successorId,sourceCommit:ins.config.sourceCommit,
  reservationSha256:reservation.reservationSha256,capturedAt:new Date().toISOString(),initialOutputAbsent:phase==='initial',
  files:Object.fromEntries(Object.entries(bytes).map(([n,b])=>[n,b.toString('base64')])),
  filesSha256:Object.fromEntries(Object.entries(bytes).map(([n,b])=>[n,evidenceHash(b)]))};
 // Verify all files again and verify initial absence again. This is evidence
 // from this read, not an authenticated independent OS identity.
 for(const [n,b] of Object.entries(bytes))if(!(await bounded(join(dir,diskName(n)))).equals(b))deny('FILE_CHANGED');
 const after=await readdir(dir);
 if(phase==='initial'&&absentInitial.some(n=>after.includes(n)))deny('INITIAL_ALREADY_ADVANCED');
 if(continuation&&!ins.continuation)deny('CONTINUATION_CONTEXT_REQUIRED');
 inspectSuccessorNativePhase({bundle,phase,config:ins.config,reservation,failure:ins.failureProof,solution:ins.solutionProof,
  ...(continuation?{continuationContext:ins.continuation}:{})});
 return bundle;
}

// No-command directory collection is read-only and cannot create or replace a
// native receipt. Existing exact directory and double byte read are required.
export async function readGeneration3NoEffectDell({successorId,root=B006_EVIDENCE}={}){
 if(process.platform!=='win32'||root!==B006_EVIDENCE||successorId!==generation3Identity().bridgeJobId)deny('G3_NOEFFECT_SCOPE');
 const dir=resolve(root,successorId),st=await lstat(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||await realpath(dir)!==dir)deny('UNSAFE_DIRECTORY');
 const check=async()=>{const entries=(await readdir(dir)).sort();if(!same(entries,[...NOEFFECT_NAMES].sort()))deny('G3_NOEFFECT_EXACT_DIRECTORY');return entries};
 const directoryEntries=await check(),files={};
 for(const n of NOEFFECT_NAMES)files[n]=(await bounded(join(dir,n))).toString('base64');
 for(const n of NOEFFECT_NAMES)if((await bounded(join(dir,n))).toString('base64')!==files[n])deny('FILE_CHANGED');
 await check();
 return {kind:'B00106_G3_NATIVE_NOEFFECT_BYTES_V1',directoryEntries,files};
}

// Explicit independent DELL collector. No OpenClaw invocation and no writes.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.platform!=='win32'||process.env.B00106_SUCCESSOR_DELL_READBACK_ENABLED!=='true'||process.argv.length!==4)deny('DELL_READBACK_DEFAULT_OFF');
  const bundle=process.argv[2]==='native-noeffect'?await readGeneration3NoEffectDell({successorId:process.argv[3]}):await readSuccessorDellPhase({phase:process.argv[2],successorId:process.argv[3]});
  process.stdout.write(canonicalJson(bundle)+'\n');
 }catch(e){console.error(JSON.stringify({error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_SUCCESSOR_READBACK_UNCERTAIN'}));process.exitCode=2}
}
