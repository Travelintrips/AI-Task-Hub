import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {checkpointBodyLimit,readCheckpointBody} from '../../artifacts/api-server/src/lib/b00106-successor-checkpoint-client.mjs';
import {canonicalJson} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {reconcileR11Journal} from './b00106-r11-reconcile-consumed.mjs';
const path='/v1/replacement-blocked-reservation';
async function read(bytes,route=path,complete=true){
 const r=new PassThrough();r.complete=complete;
 const result=readCheckpointBody(r,route);
 r.write(bytes.subarray(0,4096));r.end(bytes.subarray(4096));return result;
}
test('actual-size V2 socket proof has a bounded successful parse; original limit retained',async()=>{
 const obj={value:'x'.repeat(8377)};const b=Buffer.from(JSON.stringify(obj));assert.equal(b.length,8389);
 assert.deepEqual(await read(b),obj);
 assert.deepEqual(await read(b,'/v1/replacement-state-checkpoint'),obj);
 assert.equal(checkpointBodyLimit('/v1/replacement-otp-checkpoint'),8192);
 await assert.rejects(read(b,'/v1/replacement-otp-checkpoint'),/TOO_LARGE/);
});
test('oversize, incomplete and malformed reply fail with static denial, no partial JSON',async()=>{
 await assert.rejects(read(Buffer.alloc(16385,90)),/TOO_LARGE/);
 await assert.rejects(read(Buffer.from('{"a":1}'),path,false),/INCOMPLETE/);
 await assert.rejects(read(Buffer.from('{broken')),/INVALID_JSON/);
});
const original={version:1,planHash:'2f9fdfb1d43dcbf4cb5b2d22b730f98a65e0d66eb914cd5f6accc375922bd7b2',steps:{reserve:{
 intent:true,inputHash:'1500faa0f944668062ad7e5f082dc162650f2d1468d1a11c637486c449f434c7',requestedAt:'2026-12-22T10:58:23.266Z',
 error:'B00106_SUCCESSOR_COORDINATOR_HTTP_503'}}};
const raw=Buffer.from(canonicalJson(original)+'\n');
const receipt={kind:'B00106_REPLACEMENT_RESERVED',successorId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',receiptId:'7699bebd-b27e-4a11-96bd-37bc9094021f',
 reservationSha256:'7d27a10a8f363f9adb4bc50d86ac46d31dce94434fcd310001b8044067626a63',refreshProofSha256:'19b84ed8b4fd6c743e6afeb8260ac0c73aa87f1df03224e1142786864ad2570a',
 independentReservationVerified:true,independentRefreshLedgerVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false,fixtureOnly:false};
test('only exact original 503 intent and authentic-result shape reconcile; no second intent',()=>{
 const out=reconcileR11Journal(raw,receipt);assert.deepEqual(Object.keys(out.steps),['reserve']);
 assert.deepEqual(out.steps.reserve.result,receipt);assert.equal(out.steps.reserve.error,undefined);
 assert.equal(out.steps.reserve.inputHash,original.steps.reserve.inputHash);
 for(const bad of [{...receipt,grantsClaim:true},{...receipt,independentRefreshLedgerVerified:false},{...receipt,receiptId:'other'}])
  assert.throws(()=>reconcileR11Journal(raw,bad),/EXACT_CONSUMED_RECEIPT_REQUIRED/);
 assert.throws(()=>reconcileR11Journal(Buffer.from(canonicalJson(out)+'\n'),receipt),/EXACT_CONSUMED_RECEIPT_REQUIRED/);
});
