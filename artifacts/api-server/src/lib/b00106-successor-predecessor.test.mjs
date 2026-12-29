import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {B005_BATCH,B005_JOB,B005_RECOVERY} from './b00105-failed-recovery.mjs';
import {B00106_PREDECESSOR_BRIDGE as bridge,B00106_PREDECESSOR_SQL,
 inspectB00106SuccessorPredecessor as inspect,readB00106SuccessorPredecessor as read}
 from './b00106-successor-predecessor.mjs';
import {predecessorFixture as fixture} from './b00106-successor-predecessor.fixture.mjs';
const stamp=n=>new Date(Date.UTC(2026,11,1,1,n)).toISOString();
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
