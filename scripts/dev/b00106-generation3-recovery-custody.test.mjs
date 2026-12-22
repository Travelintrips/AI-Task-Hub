import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectGeneration3RecoveryCustody,readGeneration3RecoveryCustody} from './b00106-generation3-recovery-custody.mjs';
import {r11CandidateScope,R11_SCOPE_SHA} from './b00106-r11-generation3-candidate.mjs';
const s=r11CandidateScope(),now=Date.parse('2026-12-22T15:00:00.000Z');
const o={kind:'B00106_G3_RECOVERY_CUSTODY_V1',environment:'CST-DEV',scopeSha256:R11_SCOPE_SHA,generation:3,r11Id:s.r11Id,nextId:s.nextId,host:'DELL',
 observedAt:new Date(now-60000).toISOString(),captureMethod:'INDEPENDENT_ELEVATED_DELL_CUSTODY_READBACK_V1',
 protectedReceiptSha256:'929c204f55e14d16400d942301438b9bbf019ad9ef81b8b60cd588881e00279f',fileHashes:s.nativeFiles,absentQaFiles:s.absentFiles,
 processCount:0,serviceCount:0,scheduledTaskCount:0,adminSystemOnlyAcl:true,parentSafe:true,sourceUnchanged:true,nonAdminReadDenied:true,noPersistentChanges:true,
 grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
test('same protected R11 archive yields stable exclusion across renewed observations, not a new grant',()=>{
 const a=inspectGeneration3RecoveryCustody(o,now),b=inspectGeneration3RecoveryCustody({...o,observedAt:new Date(now-1000).toISOString()},now);
 assert.equal(a.exclusionSha256,b.exclusionSha256);assert.notEqual(a.currentObservationSha256,b.currentObservationSha256);
 assert.equal(a.rootCustodyVerified,false);assert.equal(a.grantsReservation,false);
});
test('reject altered archive, live old process, stale UAC, missing ACL and execution grant',()=>{
 for(const patch of [{protectedReceiptSha256:'0'.repeat(64)},{fileHashes:{}},{processCount:1},{scheduledTaskCount:1},{adminSystemOnlyAcl:false},{noPersistentChanges:false},{grantsExecution:true},{observedAt:new Date(now-900000).toISOString()},{observedAt:new Date(now+1).toISOString()}])
  assert.throws(()=>inspectGeneration3RecoveryCustody({...o,...patch},now),/CUSTODY/);
});
test('root port cannot accept caller fixture or run under test',async()=>{
 await assert.rejects(readGeneration3RecoveryCustody(),/ROOT_DEFAULT_OFF/);
 await assert.rejects(readGeneration3RecoveryCustody(o),/ROOT_DEFAULT_OFF/);
});
