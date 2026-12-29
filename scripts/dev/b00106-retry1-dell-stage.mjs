// DELL-only entrypoint for B001-06 retry1: new staging directory, original
// instruction unchanged until a fresh root release and lease pass the validator.
import {join,win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stageReclaimedInstruction} from './b00106-dell-reclaim-stage.mjs';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
export const RETRY1_DELL_HANDOFF=win32.join('C:\\Users\\user\\AppData\\Local\\AI-Core\\b00106-retry1-handoff',BRIDGE);
const fail=c=>{throw Error('B00106_RETRY1_DELL_'+c)};
export async function stageRetry1Dell({handoffDir=RETRY1_DELL_HANDOFF}={}) {
  return stageReclaimedInstruction({handoffDir});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try{
    if(process.platform!=='win32'||process.argv.length!==3||
      process.argv[2]!=='stage-approved-once'||
      process.env.AI_TASK_DEV_B00106_RETRY1_DELL_STAGE_EXECUTE!=='true')
      fail('EXECUTION_DISABLED');
    console.log(JSON.stringify(await stageRetry1Dell()));
  }catch(e){
    console.error(JSON.stringify({status:'B00106_RETRY1_DELL_BLOCKED',
      error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_RETRY1_DELL_RECONCILIATION_REQUIRED'}));
    process.exitCode=2;
  }
}
