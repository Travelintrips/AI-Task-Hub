// Exact reviewed CST-DEV image gate. Separate successor and historical action.
// Nothing is enabled by import or by a local fixture.
import {lstatSync,readFileSync} from 'node:fs';
const BUILD='/app/artifacts/api-server/dist/build-sha';
// RELEASE HOLD: keep even OTP issuance closed until the actual administrative
// exclusion/receiver readiness, full verification and final review are complete.
const completeLiveChain=()=>false;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
function exactImageBuild(merge){
 try{const s=lstatSync(BUILD);return s.isFile()&&!s.isSymbolicLink()&&s.uid===0&&
  (s.mode&0o222)===0&&s.size===41&&readFileSync(BUILD,'utf8')===merge+'\n'}
 catch{return false}
}
export function isB00106SuccessorLiveEnabled(env=process.env){
 return completeLiveChain()&&env===process.env&&env.NODE_ENV==='development'&&env.APP_ENV==='development'&&
  env.NODE_TEST_CONTEXT===undefined&&env.PUBLIC_APP_BASE_URL==='https://dev-ai-task.cstlogistic.co.id'&&
  env.B00106_SUCCESSOR_RUNTIME_ENABLED==='true'&&env.B00106_SUCCESSOR_OTP_HTTP_ENABLED==='true'&&
  env.B00106_RECOVERY_OTP_HTTP_ENABLED!=='true'&&env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false'&&
  env.AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED!=='true'&&env.AI_TASK_DEV_B00106_RETRY1_ENABLED!=='true'&&
  env.AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED!=='true'&&
  /^[1-9][0-9]{0,8}$/.test(env.B00106_SUCCESSOR_REVIEW_PR??'')&&
  sha(env.B00106_SUCCESSOR_REVIEW_HEAD)&&sha(env.B00106_SUCCESSOR_REVIEW_MERGE)&&
  exactImageBuild(env.B00106_SUCCESSOR_REVIEW_MERGE);
}
export const isB00106SuccessorLifecycleEnabled=()=>isB00106SuccessorLiveEnabled()&&
 process.env.B00106_SUCCESSOR_LIFECYCLE_ENABLED==='true';
export function successorReviewSettings(){
 if(!isB00106SuccessorLiveEnabled())throw Error('B00106_SUCCESSOR_DEFAULT_OFF');
 return Object.freeze({prNumber:Number(process.env.B00106_SUCCESSOR_REVIEW_PR),
  candidateSha:process.env.B00106_SUCCESSOR_REVIEW_HEAD,expectedMergeSha:process.env.B00106_SUCCESSOR_REVIEW_MERGE});
}
