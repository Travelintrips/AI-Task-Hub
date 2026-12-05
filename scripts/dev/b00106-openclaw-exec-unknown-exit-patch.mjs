// CST-DEV B001-06: prepare a fail-closed patch for a pinned, local OpenClaw
// 2026.11.13 exec-output module. This tool is CHECK-ONLY by default.
// Never run --apply without a separate maintenance/change review.
import {readFileSync,statSync,lstatSync,writeFileSync,renameSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
const fail=x=>{throw Error('B00106_OC_EXIT_PATCH_'+x)};
export const BASELINE_SHA256='0eb3c2a5fb2dcb191111faa43f735cb20607d0f7438975caea84ea7824909f43';
export const ANCHOR='const t=e.exit.exitCode??0;const n=e.exit.reason===`exit`;';
export const REPLACEMENT='const t=e.exit.exitCode;if(t==null)return{status:`failed`,exitCode:null,exitSignal:e.exit.exitSignal,exitReason:e.exit.reason,durationMs:e.durationMs,aggregated:e.aggregated,timedOut:false,noOutputTimedOut:e.exit.noOutputTimedOut,failureKind:`exit-unknown`,message:`OS child exit code unavailable`,reason:`OS child exit code unavailable`};const n=e.exit.reason===`exit`;';
const sha=v=>createHash('sha256').update(v).digest('hex');
export function prepareExitUnknownPatch(original,{requirePinnedHash=true}={}){
 if(typeof original!=='string'||original.length<500)fail('INVALID_SOURCE');
 if(requirePinnedHash&&sha(original)!==BASELINE_SHA256)fail('BASELINE_CHANGED');
 if(original.split(ANCHOR).length!==2)fail('ANCHOR_NOT_UNIQUE');
 return {patched:original.replace(ANCHOR,REPLACEMENT),sourceSha256:sha(original),
   patchedSha256:sha(original.replace(ANCHOR,REPLACEMENT))};
}
export function describePatch(input,{requirePinnedHash=true}={}){
 const v=prepareExitUnknownPatch(input,{requirePinnedHash});
 return Object.freeze({kind:'B00106_OC_EXIT_UNKNOWN_PATCH_CANDIDATE',
  baselineSha256:v.sourceSha256,patchedSha256:v.patchedSha256,
  unknownExitFailsClosed:true,changesCredentials:false,changesWorker:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'});
}
function targetPath(){
 if(process.platform!=='win32'||!process.env.APPDATA)fail('WINDOWS_DEV_REQUIRED');
 return join(process.env.APPDATA,'npm','node_modules','openclaw','dist',
  'bash-tools.exec-output-Ci2XRgYO.mjs');
}
function run(){
 const arg=process.argv[2]??'--check';
 if(!['--check','--apply-dev-only'].includes(arg)||process.argv.length>3)fail('MODE_DENIED');
 const target=targetPath(),st=lstatSync(target);
 if(!st.isFile()||st.isSymbolicLink())fail('TARGET_NOT_REGULAR');
 const packagePath=join(dirname(dirname(target)),'package.json');
 const pkg=JSON.parse(readFileSync(packagePath,'utf8'));
 if(pkg.name!=='openclaw'||pkg.version!=='2026.11.13')fail('VERSION_CHANGED');
 const original=readFileSync(target,'utf8');
 const result=prepareExitUnknownPatch(original);
 if(arg==='--check'){
  process.stdout.write(JSON.stringify({...describePatch(original),mode:'CHECK_ONLY',changed:false})+'\n');
  return;
 }
 // Separate approval is needed to run --apply; no restart, claim, receipt, key
 // provisioning, or worker execution is performed by this patch tool.
 const backup=target+'.b00106-before-failclosed.bak';
 const tmp=target+'.b00106-patch.tmp';
 for(const file of [backup,tmp]){
  try{statSync(file);fail('EXISTING_PATCH_ARTIFACT')}catch(e){
   if(e?.message?.startsWith('B00106_OC_EXIT_PATCH_'))throw e;
   if(e?.code!=='ENOENT')throw e;
  }
 }
 const backupFd=openSync(backup,'wx',0o600);
 try{writeFileSync(backupFd,original,{encoding:'utf8'});}
 finally{closeSync(backupFd);}
 try{
  const tempFd=openSync(tmp,'wx',0o600);
  try{writeFileSync(tempFd,result.patched,{encoding:'utf8'});}
  finally{closeSync(tempFd);}
  if(sha(readFileSync(tmp))!==result.patchedSha256)fail('STAGED_PATCH_HASH_MISMATCH');
  renameSync(tmp,target);
  if(sha(readFileSync(target))!==result.patchedSha256)fail('APPLIED_PATCH_HASH_MISMATCH');
 }catch(e){try{unlinkSync(tmp);}catch{}throw e;}
 process.stdout.write(JSON.stringify({kind:'B00106_OC_EXIT_UNKNOWN_PATCH_APPLIED',
  backupSha256:result.sourceSha256,patchedSha256:result.patchedSha256,
  openClawRestarted:false,openClawRuntimeFixedVerified:false,
  grantsClaim:false,grantsAck:false,releaseDecision:'NO_GO'})+'\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{run()}catch(e){process.stderr.write(JSON.stringify({
  kind:'B00106_OC_EXIT_UNKNOWN_PATCH_BLOCKED',reason:e?.message??'UNEXPECTED',
  releaseDecision:'NO_GO'})+'\n');process.exitCode=2;}
}
