#!/usr/bin/env node
// Explicit root-only follow-up coordinator for an independently approved B001-06 reclaim.
// Does not renew, reset, register or dispatch jobs and never sends an ACK.
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readProtectedFile,openPrivateStore} from './b00105-initial-cli.mjs';
import {selectEnvironment,preserve} from './b00106-openai-solution-cli.mjs';
import {ORIGINAL_DIR,RECOVERED_DIR,verifyFrozenSource} from './b00106-root-reclaim-custody.mjs';
import {b006Admission,canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {createB006Coordinator,producerClient,sourcePlan,receiverAck} from './b00106-openai-solution-orchestration.mjs';
const fail=code=>{throw Error('B00106_RECOVERED_COORD_'+code);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const BRIDGE='978fd789-c82f-487a-8a6c-ba5039f0bf5c';
const STAGES=new Set(['inspect','initial','observe-initial','solve','observe-solve','execute','observe-execute','receiver-verify']);
const redacted=value=>value?.pending?{pending:true,phase:value.handoff?.phase,handoffSha256:value.handoff?.instructionHash}:
 value?.waiting?{waiting:true,reason:value.reason,leaseExpiresAt:value.leaseExpiresAt}:
 {recorded:value?.recorded??value?.observed??value?.accepted??false,
  ...(value?.proof?.proofHash?{proofSha256:value.proof.proofHash}:{}),
  ...(value?.phase?{phase:value.phase}:{}),...(value?.runId?{runId:value.runId}:{})};

export async function createRecoveredCoordinator({store,config,manifest,request,rootReleaseMetadata,originalSha,
   now=Date.now,redactedStage=true}) {
 if(!store?.read||!store?.readEntry||!store?.write||!store?.writeState||!store?.withLock||typeof request!=='function')fail('STORE_UNAVAILABLE');
 const clock=typeof now==='function'?now:()=>now;
 if(!Number.isFinite(clock()))fail('CLOCK_UNAVAILABLE');
 sourcePlan(config,manifest);
 const lineage=await store.read('reclaim-lineage.json');
 const state=await store.read('state.json');
 if(lineage?.kind!=='B00106_RECLAIM_OVERLAY_LINEAGE'||lineage.bridgeId!==BRIDGE||
    lineage.sourceCommit!==config.sourceCommit||lineage.originalJournalSha256!==originalSha||
    rootReleaseMetadata?.originalJournalSha256!==originalSha||
    rootReleaseMetadata.newLeaseFenceSha256!==lineage.newFenceSha256||
    sha(state?.steps?.['initial-claim']?.result?.task?.lease_token??'')!==lineage.newFenceSha256)fail('ORIGINAL_LINEAGE_CHANGED');
 const invokeWorker=async instruction=>{
   if(instruction?.phase==='initial'&&clock()>Date.parse(rootReleaseMetadata.expiresAt))fail('ROOT_RELEASE_EXPIRED');
   const name='handoff-'+instruction.phase+'.json';
   await preserve(store,name,instruction);
   return {pending:true,phase:instruction.phase,stage:'DELL_HANDOFF_READY',instructionHash:evidenceHash(canonicalJson(instruction)+'\n')};
 };
 const coord=createB006Coordinator({config,manifest,store,request,invokeWorker,
   observeWorker:()=>fail('INDEPENDENT_OBSERVATION_REQUIRED'),
   now:clock,
   stageSolutionFile:async value=>{
     await preserve(store,'solution-handoff.json',value);
     const read=await store.readEntry('solution-file-readback.json');if(!read.found)fail('SOLUTION_FILE_READBACK_REQUIRED');return read.value;
   },
   readSolutionFile:async()=>{const read=await store.readEntry('solution-file-readback.json');return read.found?read.value:null;}
 });
 return {
  async run(stage) {
   if(!STAGES.has(stage))fail('STAGE_DENIED');
   if(stage==='inspect')return {stage:'RECOVERED_STATE_INSPECTION',...await coord.inspect()};
   if(stage==='receiver-verify')return store.withLock(async()=>{
     const ack=receiverAck({preflight:await store.read('receiver-preflight.json'),
       observed:await store.read('receiver-observed.json'),receiver:(await store.read('receiver-identity.json'))?.receiver});
     await preserve(store,'receiver-ack-input.json',ack);
     return {stage:'RECEIVER_ACK_INPUT_PREPARED',eventId:ack.eventId,receiver:ack.receiver};
   });
   if(stage.startsWith('observe-')){
     const phase=stage.slice('observe-'.length);
     const r=await store.readEntry('observed-'+phase+'.json');if(!r.found)fail('OBSERVATION_MISSING');
     const outcome=await coord.observe(phase,r.value);return {stage,...redacted(outcome)};
   }
   const outcome=await coord[stage]();return {stage,...redacted(outcome)};
  }
 };
}
export async function runRecoveredCoordinator(args,launch=process.env){
 if(process.platform!=='linux'||process.getuid?.()!==0||
   launch.AI_TASK_DEV_B00106_RECOVERED_COORD_EXECUTE!=='true')fail('EXECUTION_DISABLED');
 if(args.length!==1||!STAGES.has(args[0]))fail('STAGE_DENIED');
 const stage=args[0],store=await openPrivateStore(RECOVERED_DIR);
 const {config,manifest}=await store.read('plan.json')??{};
 sourcePlan(config,manifest);await verifyFrozenSource({config,manifest});
 const originalBytes=await readProtectedFile(join(ORIGINAL_DIR,'state.json'),1048576);
 const originalSha=sha(originalBytes);
 const rootReleaseMetadata=await store.read('root-release-metadata.json');
 const current=await store.read('state.json');
 if(current?.steps?.register?.result?.task?.id!==BRIDGE)fail('RECOVERED_BRIDGE_MISSING');
 let env;
 if(stage!=='inspect'&&stage!=='receiver-verify'){
   env=selectEnvironment(await readProtectedFile('/etc/ai-task/development.env'),{AI_TASK_DEV_B00106_EXECUTE:'true'});
   if(canonicalJson(b006Admission(env))!==canonicalJson(config))fail('ENV_CHANGED');
 }
 const request=(stage==='inspect'||stage==='receiver-verify')?()=>fail('READ_ONLY_STAGE'):
   producerClient(env,{getBridgeId:async()=>BRIDGE});
 const controller=await createRecoveredCoordinator({store,config,manifest,request,rootReleaseMetadata,originalSha});
 return controller.run(stage);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const out=await runRecoveredCoordinator(process.argv.slice(2));console.log(JSON.stringify(out));}
 catch(error){console.error(JSON.stringify({status:'B00106_RECOVERED_COORD_BLOCKED',
   error:/^B00106_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'B00106_RECOVERED_COORD_RECONCILE'}));process.exitCode=2;}
}
