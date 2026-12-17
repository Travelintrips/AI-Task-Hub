// Root-only second recovery coordinator. Never claims, registers, dispatches,
// runs a worker or issues ACK. Only inspects or stages a fresh initial handoff.
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openPrivateStore,readProtectedFile} from './b00105-initial-cli.mjs';
import {createRecoveredCoordinator} from './b00106-reclaimed-coordinator.mjs';
import {verifyFrozenSource} from './b00106-root-reclaim-custody.mjs';
import {sourcePlan} from './b00106-openai-solution-orchestration.mjs';
import {RETRY1_PREVIOUS_DIR,RETRY1_SUCCESSOR_DIR} from './b00106-retry1-root-custody.mjs';
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const fail=c=>{throw Error('B00106_RETRY1_COORD_'+c)};
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function runRetry1Coordinator(stage,{now=Date.now()}={}) {
  if(!['inspect','initial'].includes(stage))fail('STAGE_DENIED');
  const store=await openPrivateStore(RETRY1_SUCCESSOR_DIR);
  const plan=await store.read('plan.json');
  const {config,manifest}=plan??{};
  sourcePlan(config,manifest);
  await verifyFrozenSource(plan);
  const original=await readProtectedFile(join(RETRY1_PREVIOUS_DIR,'state.json'),1048576);
  const originalSha=sha(original);
  const rootReleaseMetadata=await store.read('root-release-metadata.json');
  const state=await store.read('state.json');
  const readback=await store.read('reclaim-server-readback.json');
  const task=state?.steps?.['initial-claim']?.result?.task;
  if(state?.steps?.register?.result?.task?.id!==BRIDGE||
     rootReleaseMetadata?.originalJournalSha256!==originalSha||
     sha(task?.lease_token??'')!==rootReleaseMetadata?.newLeaseFenceSha256||
     readback?.leaseFenceSha256!==rootReleaseMetadata.newLeaseFenceSha256||
     readback?.claimEventId!=='claimed:'+task.lease_token)
    fail('LINEAGE_MISMATCH');
  if(stage==='initial'&&(
     Date.parse(task.lease_until)-now<360000||
     Date.parse(rootReleaseMetadata.expiresAt)<=now))
    fail('LEASE_OR_RELEASE_EXPIRED');
  const coord=await createRecoveredCoordinator({store,config,manifest,originalSha,
    rootReleaseMetadata,now:()=>Date.now(),
    request:async()=>fail('NO_PRODUCER_CALL_ALLOWED')});
  return coord.run(stage);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try{
    if(process.platform!=='linux'||process.getuid?.()!==0||
      process.argv.length!==3||!['inspect','initial'].includes(process.argv[2])||
      process.env.AI_TASK_DEV_B00106_RETRY1_COORD_EXECUTE!=='true')
      fail('EXECUTION_DISABLED');
    console.log(JSON.stringify(await runRetry1Coordinator(process.argv[2])));
  }catch(e){
    console.error(JSON.stringify({status:'B00106_RETRY1_COORD_BLOCKED',
      error:/^B00106_[A-Z0-9_]+$/.test(e?.message??'')?e.message:'B00106_RETRY1_RECONCILIATION_REQUIRED'}));
    process.exitCode=2;
  }
}
