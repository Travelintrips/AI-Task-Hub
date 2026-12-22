// Exact reviewed CST-DEV image gate. No activation by import, fixture,
// GitHub review alone, or a single environment flag. The root checkpoint
// independently requires the actual protected archive and retirement receipt.
import {lstatSync,readFileSync} from 'node:fs';
const BUILD='/app/artifacts/api-server/dist/build-sha';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const token=x=>typeof x==='string'&&x.length>=32&&x.length<=4096;
export const successorReleaseRequested=(env=process.env)=>env.NODE_ENV==='development'&&env.APP_ENV==='development'&&
 env.B00106_SUCCESSOR_RELEASE_ENABLED==='true';
export function successorReleaseConfigured(env){
 // V3 must never fall through into the V1/V2 live runtime. Until the
 // dedicated reviewed lifecycle is mounted, explicit V3 selection fails closed.
 return [undefined,'false'].includes(env.B00106_GENERATION3_RUNTIME_ENABLED)&&successorReleaseRequested(env)&&env.PUBLIC_APP_BASE_URL==='https://dev-ai-task.cstlogistic.co.id'&&
  env.B00106_SUCCESSOR_RUNTIME_ENABLED==='true'&&
  (env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true'
   ? env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true'&&env.B00106_SUCCESSOR_OTP_HTTP_ENABLED==='false'
   : env.B00106_SUCCESSOR_OTP_HTTP_ENABLED==='true')&&
  env.B00106_SUCCESSOR_LIFECYCLE_ENABLED==='true'&&env.AI_TASK_DEV_B00106_ENABLED==='true'&&
  token(env.AI_TASK_BRIDGE_TOKEN)&&token(env.AI_TASK_BRIDGE_ACK_TOKEN)&&env.AI_TASK_BRIDGE_TOKEN!==env.AI_TASK_BRIDGE_ACK_TOKEN&&
  ['B00106_RECOVERY_OTP_HTTP_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED',
   'AI_TASK_DEV_B00106_POSTNATIVE_ENABLED','AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED',
   'AI_TASK_DEV_B00106_RETRY1_ENABLED','B00106_OWNER_IDENTITY_OTP_ENABLED','B00106_REVIEW_RENEWAL_ENABLED',
   'AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED'].every(k=>env[k]==='false')&&
  /^[1-9][0-9]{0,8}$/.test(env.B00106_SUCCESSOR_REVIEW_PR??'')&&
  sha(env.B00106_SUCCESSOR_REVIEW_HEAD)&&sha(env.B00106_SUCCESSOR_REVIEW_MERGE);
}
function exactImageBuild(merge){
 try{const s=lstatSync(BUILD);return s.isFile()&&!s.isSymbolicLink()&&s.uid===0&&
  (s.mode&0o222)===0&&s.size===41&&readFileSync(BUILD,'utf8')===merge+'\n'}
 catch{return false}
}
export function isB00106SuccessorLiveEnabled(env=process.env){
 const buildSha=env.B00106_SUCCESSOR_SOURCE_MERGE??env.B00106_SUCCESSOR_REVIEW_MERGE;
 return env===process.env&&env.NODE_TEST_CONTEXT===undefined&&successorReleaseConfigured(env)&&
  sha(buildSha)&&exactImageBuild(buildSha);
}
export const isB00106SuccessorLifecycleEnabled=()=>isB00106SuccessorLiveEnabled();
// Owner OTP authorizes a BLOCKED reservation only. Execution is a separate
// deliberate server-side gate; OTP readiness never activates the worker.
export const isB00106SuccessorExecutionEnabled=()=>isB00106SuccessorLifecycleEnabled()&&process.env.AI_TASK_DEV_B00106_EXECUTE==='true';
export function successorReviewSettings(){
 if(!isB00106SuccessorLiveEnabled())throw Error('B00106_SUCCESSOR_DEFAULT_OFF');
 return Object.freeze({prNumber:Number(process.env.B00106_SUCCESSOR_REVIEW_PR),
  candidateSha:process.env.B00106_SUCCESSOR_REVIEW_HEAD,expectedMergeSha:process.env.B00106_SUCCESSOR_REVIEW_MERGE});
}


// Replacement admission is deliberately distinct from V4. The existing
// reviewed-image gate and fixed TLS roles remain mandatory. This source
// candidate does NOT enable execution or a receipt writer.
export function isB00106ReplacementLiveEnabled(env=process.env){
 return isB00106SuccessorLiveEnabled(env)&&env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true'&&
  env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true';
}
export function isB00106ReplacementOtpLiveEnabled(env=process.env){
 return isB00106ReplacementLiveEnabled(env)&&env.B00106_SUCCESSOR_OTP_HTTP_ENABLED==='true'&&
  env.AI_TASK_DEV_B00106_EXECUTE==='false'&&env.B00106_SUCCESSOR_RECEIVER_EXECUTE==='false';
}
// The refresh lane uses its own authenticated Owner decision and atomic
// reservation. It must not require or enable the legacy OTP HTTP gate.
export function replacementRefreshConfigured(env){
 return [undefined,'false','true'].includes(env.B00106_REPLACEMENT_CLICK_REVIEW_ENABLED)&&successorReleaseConfigured(env)&&env.B00106_REPLACEMENT_RUNTIME_ENABLED==='true'&&
  env.B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED==='true'&&env.B00106_SUCCESSOR_OTP_HTTP_ENABLED==='false'&&
  env.AI_TASK_DEV_B00106_EXECUTE==='true'&&env.B00106_SUCCESSOR_RECEIVER_EXECUTE==='true'&&
  env.AI_TASK_DEV_B00106_WORKER_EXECUTE==='false'&&
  ['AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED'].every(k=>env[k]==='false');
}
export function isB00106ReplacementRefreshLiveEnabled(env=process.env){
 return isB00106SuccessorLiveEnabled(env)&&replacementRefreshConfigured(env);
}
