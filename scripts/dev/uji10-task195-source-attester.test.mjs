import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyExactHistory } from './uji10-task195-source-attester.mjs';
const archived=Buffer.from('fixture-only');
const result={task:195,checkpoint:'TEST-195-BETA',digitSum:15,result:'UJI10-195-SYNTHETIC-15',finalAckVerified:false};
const trust={sessionId:'25cf327b-208e-4a0a-8f62-6d56897c749c',runId:'uji10-195-fixture-run',
 sourceLogSha256:createHash('sha256').update(archived).digest('hex'),
 resultSha256:createHash('sha256').update(JSON.stringify(result)).digest('hex')};
const history={sessionId:trust.sessionId,hasMore:false,totalMessages:2,pendingInputs:{total:0,queuedCount:0},
 sessionInfo:{sessionId:trust.sessionId,lastRunId:trust.runId,hasActiveRun:false,status:'done',activeRunIds:[]},
 messages:[{role:'user',content:'Run '+trust.runId},{role:'assistant',stopReason:'stop',content:[{type:'text',text:JSON.stringify(result)}]}]};
test('complete exact fixture accepted',()=>assert.deepEqual(verifyExactHistory(history,trust,archived),{requestCount:1,assistantResultCount:1,hasActiveRun:false}));
for(const [name,alter] of [
 ['truncated history',h=>h.hasMore=true],
 ['wrong session',h=>h.sessionId='wrong'],
 ['wrong last run',h=>h.sessionInfo.lastRunId='wrong'],
 ['active run',h=>h.sessionInfo.hasActiveRun=true],
 ['pending input',h=>h.pendingInputs.total=1],
 ['request mismatch',h=>h.messages[0].content='other'],
 ['duplicate request',h=>{h.messages.unshift(h.messages[0]);h.totalMessages++}],
 ['wrong result',h=>h.messages[1].content[0].text=JSON.stringify({...result,digitSum:16})],
 ['already ACKed narrative',h=>h.messages[1].content[0].text=JSON.stringify({...result,finalAckVerified:true})],
 ['incomplete response',h=>h.messages[1].stopReason='length']
])test('reject '+name,()=>{const h=structuredClone(history);alter(h);assert.throws(()=>verifyExactHistory(h,trust,archived),/AUTHENTICATED_HISTORY_MISMATCH/)});
test('reject mismatched original archive',()=>assert.throws(()=>verifyExactHistory(history,trust,Buffer.from('modified')),/AUTHENTICATED_HISTORY_MISMATCH/));
