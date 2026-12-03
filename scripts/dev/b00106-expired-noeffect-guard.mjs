// Pure source-only evidence gate; must never issue a lease or worker call.
const fail=s=>{throw Error('B00106_NO_EFFECT_'+s)};
const validTime=t=>typeof t==='string'&&Number.isFinite(Date.parse(t));
// PostgreSQL persists microsecond precision while the canonical producer receipt
// records ISO milliseconds. This observation-only gate compares the recorded
// instant at the receipts' shared millisecond precision. Reclaim still requires
// the server's separate exact original fence and atomic compare-and-swap.
export const sameLeaseMillisecond=(left,right)=>validTime(left)&&validTime(right)&&Date.parse(left)===Date.parse(right);
export function verifyNoEffect({db,dell,journal},now=Date.now()){
 if(!validTime(db?.observedAt)||now-Date.parse(db.observedAt)>120000||Date.parse(db.observedAt)>now+5000)fail('STALE_DB');
 if(!validTime(dell?.observedAt)||now-Date.parse(dell.observedAt)>120000||Date.parse(dell.observedAt)>now+5000)fail('STALE_DELL');
 const id='978fd789-c82f-487a-8a6c-ba5039f0bf5c',batch='cca69bba-0582-474b-aec8-1c478afbf09e';
 if(db.batch?.jobKey!=='B001-06'||db.batch.batchId!==batch||db.batch.status!=='PENDING'||db.batch.evidenceCount!==0||db.batch.bridgeJobId!==id)fail('BATCH');
 if(db.bridge?.id!==id||db.bridge.source!=='OPENCLAW'||db.bridge.status!=='RUNNING'||db.bridge.owner!=='gpt02-dev'||!validTime(db.bridge.leaseUntil)||Date.parse(db.bridge.leaseUntil)>=now||db.bridge.callbackId!==null||db.bridge.callbackReceivedAt!==null||db.bridge.resultVerifiedAt!==null)fail('BRIDGE');
 if(db.outbox?.status!=='DELIVERED'||db.outbox.triggerJobKey!=='B001-05')fail('OUTBOX');
 if(!Array.isArray(db.events)||db.events.length!==2||db.events[0]?.kind!=='JOB_CREATED'||db.events[0].sender!=='OPENCLAW'||db.events[1]?.kind!=='JOB_CLAIMED'||db.events[1].sender!=='gpt02-dev')fail('HISTORY');
 const steps=journal?.steps,initial=steps?.['initial-claim'],native=steps?.['native-initial'];
 if(!steps||Object.keys(steps).sort().join('|')!=='dispatch-claim|dispatch-confirm|initial-claim|native-initial|register'||
    steps.register?.result?.task?.id!==id||steps['dispatch-confirm']?.result?.confirmed!==true||
    initial?.intent!==true||initial.result?.accepted!==true||
    initial.result.task?.id!==id||initial.result.task?.owner!=='gpt02-dev'||
    initial.result.task?.status!=='RUNNING'||!sameLeaseMillisecond(initial.result.task?.lease_until,db.bridge.leaseUntil)||
    native?.intent!==true||native.completed===true||Object.hasOwn(native,'result')||
    native.handoff?.pending!==true||native.handoff.phase!=='initial'||
    native.handoff.stage!=='DELL_HANDOFF_READY'||
    native.handoff.instructionHash!==dell.files?.[0]?.sha256||
    steps.failure||steps.result)fail('JOURNAL');
 const absent=['initial-native-intent.json','initial-native.stdout.json','initial-native.capture.json','initial-native.receipt.json','attempt1.json','attempt2.json','original.json','solution.json'];
 if(dell.bridgeJobId!==id||dell.nativeProcessCount!==0||!Array.isArray(dell.files)||dell.files.length!==1||dell.files[0].name!=='initial-instruction.json'||!/^[0-9a-f]{64}$/.test(dell.files[0].sha256)||dell.files[0].sha256!==dell.vpsInstructionSha256||!Array.isArray(dell.verifiedAbsent)||dell.verifiedAbsent.length!==absent.length||new Set(dell.verifiedAbsent).size!==absent.length||dell.verifiedAbsent.some(f=>!absent.includes(f)))fail('DELL');
 return {kind:'B00106_NO_EFFECT_OBSERVATION_ONLY',priorClaimEventId:db.events[1].id,disposition:'NO_EFFECT_OBSERVED_NO_RECLAIM_AUTHORIZATION',grantsClaim:false,grantsExecution:false,grantsAck:false};
}
