// CST-DEV B001-06: read-only Docker DEV runtime claim gate.
// Refuses a one-time producer POST unless the ACTUAL serving DEV container has
// the expected admission flags. Never mutates environment, Docker or database.
import {execFileSync} from 'node:child_process';
import {POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
const deny=x=>{throw Error('B00106_POSTNATIVE_DEV_RUNTIME_'+x)};
const required=Object.freeze({
 NODE_ENV:'development',
 APP_ENV:'development',
 AI_TASK_DEV_B00106_POSTNATIVE_ENABLED:'true',
 AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'true',
 AI_TASK_DEV_B00106_SOURCE_COMMIT:POSTNATIVE_SOURCE
});
export function verifyDevClaimRuntime({envEntries,health}={}){
 if(health!=='healthy'||!Array.isArray(envEntries))
  deny('DEV_NOT_HEALTHY');
 const result=new Map();
 for(const entry of envEntries){
  if(typeof entry!=='string')deny('ENV_UNTRUSTED');
  const pos=entry.indexOf('=');
  if(pos<1)deny('ENV_UNTRUSTED');
  const name=entry.slice(0,pos),value=entry.slice(pos+1);
  if(Object.prototype.hasOwnProperty.call(required,name)||
     name==='AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED'){
   if(result.has(name))deny('DUPLICATE_ADMISSION_KEY');
   result.set(name,value);
  }
 }
 for(const [key,value] of Object.entries(required))
  if(result.get(key)!==value)deny('LIVE_DEV_CLAIM_FLAG_NOT_READY');
 if(result.get('AI_TASK_DEV_B00106_WORKER_EXECUTE_ENABLED')==='true')
  deny('NATIVE_WORKER_PREMATURELY_ENABLED');
 return Object.freeze({
  kind:'B00106_DEV_RUNTIME_CLAIM_ENDPOINT_READY',
  environment:'CST-DEV',healthy:true,
  workerEnabled:false,grantsClaim:false,grantsExecution:false,
  grantsAck:false
 });
}
/** No CLI. Existing root caller uses this before reserving one-shot journal. */
export function verifyActualDevClaimRuntime(){
 if(process.platform!=='linux'||process.geteuid?.()!==0)
  deny('ROOT_REQUIRED');
 const run=template=>{
  try{return execFileSync('docker',['inspect','--format',template,'ai-task-development'],
    {encoding:'utf8',timeout:5000,maxBuffer:1048576,
     stdio:['ignore','pipe','ignore']}).trim()}
  catch{deny('DOCKER_INSPECTION_FAILED')}
 };
 let env;
 try{env=JSON.parse(run('{{json .Config.Env}}'))}
 catch{deny('DOCKER_ENV_MALFORMED')}
 const health=run('{{.State.Health.Status}}');
 return verifyDevClaimRuntime({envEntries:env,health});
}
