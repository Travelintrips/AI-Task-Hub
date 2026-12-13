import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {B005_BATCH,B005_JOB,B005_NORMAL,B005_RECOVERY,b005FailureReason,
 readB005Proof,parseB005Recovered,buildB005Summary} from './b00105-failed-recovery.mjs';
import {failedFixture,proofFixture,recoveredFixture,nativeFileFixture}
 from '../../../../scripts/dev/b00105-evidence-fixture.mjs';
import {B00106_PREDECESSOR_BRIDGE as bridge,B00106_PREDECESSOR_ADMISSION as admission,
 B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor as inspect,
 readB00106SuccessorPredecessor as read} from './b00106-successor-predecessor.mjs';
import {makeB005Proof} from './b00105-failed-recovery.mjs';
const stamp=n=>new Date(Date.UTC(2026,11,1,1,n)).toISOString();
function fixture(){
 const scope={batchId:B005_BATCH,jobKey:B005_JOB,bridgeJobId:bridge,callbackId:'fixture-b005-callback'};
 const initial=failedFixture(scope),base=proofFixture(initial);
 const proof=makeB005Proof({...base,scope,admissionId:admission});
 const evidence=[JSON.stringify(proof)],checked=readB005Proof(evidence,scope,admission);
 const native=recoveredFixture(checked),parsed=parseB005Recovered(native,scope,checked);
 const summary=buildB005Summary({...parsed,proof:checked,nativeReceiptFile:nativeFileFixture(native)});
 const result=JSON.parse(summary),id=randomUUID(),ackId=randomUUID();
 const acc={kind:'B00105_FUNCTIONAL_ACCEPTANCE',admissionId:admission,failureProofHash:proof.failureProofHash,
 failureRunId:proof.workerRun.runId,recoveryRunId:result.runId,resultReceiptId:id,ackReceiptId:ackId,
 receiver:'cst-dev-independent-source-verifier',checks:result.checks,evidenceFile:result.evidenceFile,nativeReceiptFile:result.nativeReceiptFile};
 evidence.push(JSON.stringify(acc));
 const e=(kind,sender,receivedAt,extra={})=>({id:randomUUID(),kind,sender,receivedAt,eventId:'fixture:'+randomUUID(),payload:{},...extra});
 const binding={failedRecovery:true,admissionId:admission,failureProofHash:proof.failureProofHash};
 const events=[e('JOB_CREATED','OPENCLAW',stamp(0)),
 e('JOB_CLAIMED',B005_NORMAL,proof.normalClaim.receivedAt,{id:proof.normalClaim.id,eventId:null,normalClaimIdShape:true}),
 e('WORKER_FAILED',B005_NORMAL,proof.failureReceipt.receivedAt,{id:proof.failureReceipt.id,eventId:proof.failureReceipt.eventId,payload:{reason:b005FailureReason(proof.workerRun,scope)}}),
 e('JOB_CLAIMED',B005_RECOVERY,stamp(3),{eventId:null}),
 e('JOB_CLAIMED',B005_RECOVERY,stamp(4),{eventId:null,currentRecoveryFence:true,payload:{...binding,batchId:B005_BATCH,jobKey:B005_JOB}}),
 e('RESULT_RECORDED',B005_RECOVERY,stamp(5),{id,eventId:'b00105-recovery-result:'+result.runId,resultHashMatches:true,payload:{...binding,callbackId:scope.callbackId,resultHash:'d'.repeat(64)}}),
 e('CALLBACK_ACK',acc.receiver,stamp(6),{id:ackId,payload:{callbackId:scope.callbackId}})];
 return {batchId:B005_BATCH,jobKey:B005_JOB,companyId:'default',bridgeId:bridge,source:'OPENCLAW',
 externalId:'batch:'+B005_BATCH+':job:'+B005_JOB,batchStatus:'PASS',bridgeStatus:'COMPLETED',owner:B005_RECOVERY,
 checkpoint:'FUNCTIONAL_COMPLETE_B00105 '+result.runId+'; fixture',evidence,
 expectedCallbackId:scope.callbackId,callbackId:scope.callbackId,resultSummary:summary,
 resultVerifiedAt:stamp(6),callbackReceivedAt:stamp(6),outboxStatus:'DELIVERED',events,dbObservedAt:stamp(7)};
}
test('original predecessor matches existing native failure, recovery and receiver chain; grants no authority',()=>{
 const r=inspect(fixture());assert.equal(r.originalPredecessorProofMatched,true);
 assert.equal(r.predecessorBridgeId,bridge);assert.equal(r.independentDbAuthenticated,false);
 for(const key of ['grantsClaim','grantsExecution','grantsAck'])assert.equal(r[key],false);
 assert.equal(Object.hasOwn(r,'leaseToken'),false);
});
for(const [label,change] of [
 ['wrong predecessor',s=>s.bridgeId=randomUUID()],
 ['unverified status',s=>s.batchStatus='PENDING'],
 ['wrong source',s=>s.source='WORKER'],
 ['wrong tenant',s=>s.companyId='other'],
 ['missing delivered outbox',s=>s.outboxStatus='PENDING'],
 ['wrong callback',s=>s.callbackId='different'],
 ['copied narrative PASS',s=>s.evidence=['PASS']],
 ['missing acceptance',s=>s.evidence.pop()],
 ['duplicate acceptance',s=>s.evidence.push(s.evidence.at(-1))],
 ['missing native failure',s=>s.evidence.shift()],
 ['changed recovery fence',s=>s.events[4].currentRecoveryFence=false],
 ['two recovery fences',s=>s.events[3].currentRecoveryFence=true],
 ['changed result hash',s=>s.events[5].resultHashMatches=false],
 ['wrong result receipt',s=>s.events[5].id=randomUUID()],
 ['wrong ACK receipt',s=>s.events[6].id=randomUUID()],
 ['worker self ACK',s=>s.events[6].sender=B005_RECOVERY],
 ['wrong ACK callback',s=>s.events[6].payload.callbackId='other'],
 ['missing ACK',s=>s.events.pop()],
 ['surplus events',s=>s.events.push({...s.events[6],id:randomUUID()})],
 ['changed failure proof',s=>{const p=JSON.parse(s.evidence[0]);p.failureProofHash='f'.repeat(64);s.evidence[0]=JSON.stringify(p)}],
 ['changed acceptance binding',s=>{const a=JSON.parse(s.evidence[1]);a.recoveryRunId=randomUUID();s.evidence[1]=JSON.stringify(a)}],
 ['future ACK',s=>s.events[6].receivedAt=stamp(8)],
 ['missing verified timestamp',s=>s.resultVerifiedAt=null]
])test('reject '+label,()=>{const s=fixture();change(s);assert.throws(()=>inspect(s),/B00106_SUCCESSOR_PREDECESSOR_/);});
function mock({empty=false,wrongMode=false}={}){
 const s=fixture(),queries=[];
 return {queries,async query(sql,params){queries.push(sql);
 if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rowCount:0,rows:[]};
 if(sql.includes("current_setting('transaction_read_only')"))return {rowCount:1,rows:[{ro:wrongMode?'off':'on',isolation:'repeatable read'}]};
 assert.equal(sql,B00106_PREDECESSOR_SQL);assert.deepEqual(params,[B005_BATCH,B005_JOB,bridge]);
 return empty?{rowCount:0,rows:[]}:{rowCount:1,rows:[{snapshot:s}]};}};
}
test('reader uses fixed exact scope and one read-only transaction',async()=>{
 const client=mock();const r=await read({client});assert.equal(r.originalPredecessorProofMatched,true);
 assert.equal(client.queries[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(client.queries.at(-1),'ROLLBACK');
 assert.ok(client.queries.every(x=>/^(SELECT|BEGIN|ROLLBACK)/.test(x.trim())));
});
for(const opts of [{empty:true},{wrongMode:true}])test('reader refuses '+Object.keys(opts)[0]+' and rolls back',async()=>{
 const client=mock(opts);await assert.rejects(read({client}),/B00106_SUCCESSOR_PREDECESSOR_/);
 assert.equal(client.queries.at(-1),'ROLLBACK');
});
