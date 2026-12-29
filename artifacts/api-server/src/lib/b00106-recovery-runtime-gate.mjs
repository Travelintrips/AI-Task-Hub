// Dedicated DEV-only flag. Legacy V2/identity OTP and PROD remain unchanged.
// The recovery runtime records consent only, never grants worker execution.
import {readFileSync,lstatSync} from 'node:fs';
const BUILD='/app/artifacts/api-server/dist/build-sha';
function exactImageBuild(merge){
 try{const st=lstatSync(BUILD);return st.isFile()&&!st.isSymbolicLink()&&st.uid===0&&
  (st.mode&0o222)===0&&st.size===41&&readFileSync(BUILD,'utf8')===merge+'\n'}
 catch{return false}
}
export function isB00106RecoveryLiveEnabled(env=process.env){
 return env?.NODE_ENV==='development'&&env?.APP_ENV==='development'&&
 env.B00106_RECOVERY_OTP_HTTP_ENABLED==='true'&&
 env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED==='false'&&
 env.PUBLIC_APP_BASE_URL==='https://dev-ai-task.cstlogistic.co.id'&&
 /^[1-9][0-9]{0,8}$/.test(env.B00106_RECOVERY_REVIEW_PR??'')&&
 /^[a-f0-9]{40}$/.test(env.B00106_RECOVERY_REVIEW_HEAD??'')&&
 /^[a-f0-9]{40}$/.test(env.B00106_RECOVERY_REVIEW_MERGE??'')&&exactImageBuild(env.B00106_RECOVERY_REVIEW_MERGE);
}
