import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalJson,evidenceHash,scopeFor} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {G3_REPAIR} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';
import {G3_REVIEWED_FORWARD_SOURCE as p,generation3ContinuationNamespace} from '../../artifacts/api-server/src/lib/b00106-generation3-forward-source.mjs';
import {generation3Identity} from '../../artifacts/api-server/src/lib/b00106-generation3-identity.mjs';
import {workerInstruction} from './b00106-openai-solution-orchestration.mjs';
import {CONFIG,fixtureTask} from './b00106-evidence-fixture.mjs';
import {openPrivateStore} from './b00105-initial-cli.mjs';
import {continueGeneration3FixtureLocked} from './b00106-generation3-continuation-coordinator.mjs';
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'g3-sidecar-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const store=await openPrivateStore(root,{owner:{uid:process.getuid(),gid:process.getgid()}});
 const scope=scopeFor(generation3Identity().bridgeJobId),config={...CONFIG,sourceCommit:G3_REPAIR.priorHead},now=Date.now();
 const task=fixtureTask(scope),old={...task,lease_token:randomUUID(),lease_until:new Date(now-1000).toISOString()};
 const reservation={parentBridgeId:generation3Identity().parentBridgeId,successorId:scope.operationId,reservationSha256:G3_REPAIR.reservationSha256};
 const manifest={kind:'B00106_SOURCE_MANIFEST',sourceCommit:p.historicalHead,files:Object.entries(p.reservedHashes).map(([path,sha256])=>({path,sha256}))};
 const buildBase=task=>workerInstruction({config,manifest,scope,phase:'initial',task,successorReservation:reservation,now});
 const oldInstruction={historical:true},originalJournal={steps:{reserve:{result:{...reservation,receiptId:G3_REPAIR.receiptId}},
  'claim-initial':{result:{task:old}},'handoff-initial':{instruction:oldInstruction,result:{instructionSha256:evidenceHash(canonicalJson(oldInstruction)+'\n')}}}};
 await store.writeState(originalJournal);
 const receipt={kind:'B00106_G3_NOEFFECT_SYNTHETIC_RECEIPT',fixtureOnly:true,independentOriginAuthenticated:false,successorId:scope.operationId,
  reservationSha256:reservation.reservationSha256,reservationReceiptId:G3_REPAIR.receiptId,oldClaimReceiptId:randomUUID(),oldLeaseFenceHash:evidenceHash(old.lease_token),oldLeaseExpiresAt:old.lease_until,
  commandExecuted:false,qaArtifactAbsent:true,sourceCommit:config.sourceCommit,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const claim={accepted:true,fixtureOnly:true,reservationSha256:reservation.reservationSha256,claimReceiptId:randomUUID(),task};
 const context={reservationSha256:receipt.reservationSha256,receiptId:receipt.reservationReceiptId,oldClaimReceiptId:receipt.oldClaimReceiptId,
  newClaimReceiptId:claim.claimReceiptId,oldLeaseFenceHash:receipt.oldLeaseFenceHash,newLeaseFenceHash:evidenceHash(task.lease_token),noEffectReceiptSha256:evidenceHash(receipt)};
 const observed={fixtureOnly:true,independentOriginAuthenticated:false,physicalEventCount:4,status:'RUNNING',continuationContext:context,
  continuationBindingSha256:generation3ContinuationNamespace(context).bindingSha256,leaseExpiresAt:task.lease_until};
 let posts=0,reads=0,handoffs=0;
 const opts={store,originalJournal,receipt,now:()=>now,buildBase,postOnce:async()=>{posts++;return claim},readCommitted:async()=>{reads++;return observed},
  writeHandoff:async(n,ins)=>{handoffs++;assert.equal(ins.openClaw.sessionKey,n.sessionKey);return {instructionSha256:evidenceHash(canonicalJson(ins)+'\n')}}};
 return {opts,store,originalJournal,counts:()=>[posts,reads,handoffs],observed,run:(patch={})=>store.withLock(()=>continueGeneration3FixtureLocked({...opts,...patch}))};
}
test('durable intent precedes single claim; cached handoff is not reissued and original journal is unchanged',async t=>{
 const v=await fixture(t),a=await v.run(),b=await v.run();
 assert.equal(a.pending,true);assert.deepEqual(a,b);assert.deepEqual(v.counts(),[1,2,1]);assert.deepEqual(await v.store.readState(),v.originalJournal);
 assert.equal(a.grantsExecution,false);assert.equal(JSON.stringify(a).includes('lease_token'),false);
});
test('lost POST response may be observed but token absence prevents handoff or another POST',async t=>{
 const v=await fixture(t);let calls=0;const postOnce=async()=>{calls++;throw Error('lost response')};
 assert.match((await v.run({postOnce})).reason,/UNCERTAIN/);
 assert.match((await v.run({postOnce})).reason,/TOKEN_UNAVAILABLE/);
 assert.equal(calls,1);assert.deepEqual(v.counts(),[0,1,0]);assert.deepEqual(await v.store.readState(),v.originalJournal);
});
test('wrong readback stops handoff; valid readback resumes without claim replay; changed receipt denied',async t=>{
 const v=await fixture(t);
 await assert.rejects(v.run({readCommitted:async()=>({...v.observed,physicalEventCount:2})}),/INDEPENDENT_READBACK/);
 assert.equal((await v.run()).pending,true);
 await assert.rejects(v.run({receipt:{...v.opts.receipt,oldClaimReceiptId:randomUUID()}}),/JOURNAL_CHANGED/);
 assert.deepEqual(v.counts(),[1,1,1]);
});
