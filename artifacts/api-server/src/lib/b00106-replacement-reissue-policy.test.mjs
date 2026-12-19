import test from 'node:test';
import assert from 'node:assert/strict';
import {replacementOtpPolicy as p} from './b00106-replacement-reissue-policy.mjs';
const state=(total,issues=0,used=0,attempts=0,confirmations=0)=>({total_issues:total,issues,total_attempts:used,attempts,confirmations});
test('replacement permits initial issue and exactly one expired unattempted reissue',()=>{
 for(const total of [0,1])assert.equal(p(state(total)).mayIssue,true);
 assert.equal(p(state(2)).mayIssue,false);
 for(const total of [1,2]){
  assert.equal(p(state(total,1)).mayIssue,false);
  assert.equal(p(state(total,1)).mayConfirm,true);
 }
 assert.equal(p(state(1,1)).retryAfterExpiry,true);
 assert.equal(p(state(2,1)).retryAfterExpiry,false);
});
test('any recorded attempt, even expired, or confirmation blocks all new actions',()=>{
 for(const total of [1,2])for(const active of [0,1])for(const confirmed of [0,1]){
  const q=p(state(total,active,1,active,confirmed));
  assert.equal(q.mayIssue,false);assert.equal(q.mayConfirm,false);assert.equal(q.terminal,true);
 }
});
test('missing or contradictory history fails closed',()=>{
 for(const bad of [{},state(3),state(0,1),state(1,0,0,0,1),state(1,1,0,1),state(1,0,1,1)])
  assert.throws(()=>p(bad),/STATE_INVALID/);
});

test('rolling cooldown recovers two expired unused issues without erasing history',()=>{
 const old={...state(2),recent_issues:0};
 assert.equal(p(old).mayIssue,true);assert.equal(p(old).issueAlreadyReserved,false);
 assert.equal(p({...old,recent_issues:2}).mayIssue,false);
 assert.equal(p({...state(3,1),recent_issues:1}).mayConfirm,true);
 assert.equal(p({...state(3,0,1),recent_issues:0}).mayIssue,false);
 assert.throws(()=>p({...old,recent_issues:3}),/STATE_INVALID/);
});
