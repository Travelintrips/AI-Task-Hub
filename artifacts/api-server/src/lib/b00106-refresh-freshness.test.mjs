import test from 'node:test';
import assert from 'node:assert/strict';
import {requireSameAbsentRefreshCheckpoint,refreshAbsentBlockedReservationAuthorization,requireCurrentBlockedReservationAuthorization} from './b00106-successor-checkpoint-client.mjs';
const old={replacementAbsenceVerified:true,dbObservedAt:'2026-12-22T07:00:00.000Z',manifestSha256:'a'.repeat(64),configSha256:'b'.repeat(64),candidateSha:'c'.repeat(40),mergeSha:'d'.repeat(40),manifest:{parentHistorySha256:'e'.repeat(64)},grantsClaim:false,grantsExecution:false,grantsAck:false};
const fresh={...old,dbObservedAt:'2026-12-22T07:00:07.027Z'};
test('new root observation may refresh elapsed time but cannot change any pin',()=>{
 assert.doesNotThrow(()=>requireSameAbsentRefreshCheckpoint(old,fresh));
 for(const [key,value] of Object.entries({manifestSha256:'f'.repeat(64),configSha256:'f'.repeat(64),candidateSha:'f'.repeat(40),mergeSha:'f'.repeat(40),manifest:{parentHistorySha256:'f'.repeat(64)},grantsClaim:true,grantsExecution:true,grantsAck:true,dbObservedAt:'2026-12-22T06:59:59.000Z'}))
  assert.throws(()=>requireSameAbsentRefreshCheckpoint(old,{...fresh,[key]:value}),/REFRESH_CHECKPOINT_CHANGED/);
});
test('present or uncertain reservation never refreshes absence',()=>{
 for(const patch of [{replacementAbsenceVerified:false},{replacementAbsenceVerified:undefined},{reservation:{receiptId:'present'}}])
  assert.throws(()=>requireSameAbsentRefreshCheckpoint(old,{...fresh,...patch}),/REFRESH_ABSENCE_CHANGED/);
});
test('comparison alone confers no runtime authority and cannot admit fabricated input',async()=>{
 await assert.rejects(refreshAbsentBlockedReservationAuthorization({checkpoint:old}),/AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED/);
 assert.throws(()=>requireCurrentBlockedReservationAuthorization({checkpoint:fresh}),/AUTHENTICATED_BLOCKED_RESERVATION_REQUIRED/);
});
