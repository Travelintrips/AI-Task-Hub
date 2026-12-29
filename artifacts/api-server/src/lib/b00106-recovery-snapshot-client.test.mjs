import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectB00106RecoverySnapshot,requireB00106RecoveryHostCheckpoint,readB00106RecoveryHostCheckpoint} from './b00106-recovery-snapshot-client.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
const now=Date.parse('2026-12-13T10:30:00Z');
const fixture=()=>({kind:'B00106_EXPIRED_V2_RECOVERY_CHECKPOINT_SOURCE_ONLY',bridgeJobId:B006_RECLAIM_BRIDGE,
 sourceCommit:POSTNATIVE_SOURCE,snapshotSha256:'a'.repeat(64),historicalCustodianReceiptSha256:'b'.repeat(64),
 trustManifestSha256:'c'.repeat(64),dbObservedAt:new Date(now).toISOString(),eventCount:13,historicalClaimCount:3,
 historicalSignatureVerifiedAtReceipt:true,readerPrincipalAndDatabaseTlsChecked:true,oldReceiptReusableForOtp:false,
 oldReceiptReusableForExecution:false,requiresNewReviewedGeneration:true,requiresFreshOwnerConsent:true,
 generationReserved:false,ownerApprovalRecorded:false,ownerOtpIssued:false,writesPerformed:0,
 grantsClaim:false,grantsLease:false,grantsWorker:false,grantsAck:false,
 releaseDecision:'NO_GO_NEW_GENERATION_AND_FRESH_CONSENT_REQUIRED'});
test('checkpoint narrows output to immutable hashes and clock, not raw historical data',()=>{
 const checked=inspectB00106RecoverySnapshot({...fixture(),lease_token:'fixture-only'},now);
 assert.deepEqual(Object.keys(checked).sort(),['dbObservedAt','historicalCustodianReceiptSha256','snapshotSha256','sourceCommit'].sort());
 assert.equal(checked.snapshotSha256,'a'.repeat(64));
 assert.throws(()=>requireB00106RecoveryHostCheckpoint(checked,now),/AUTHENTICATED_FRESH_CHECKPOINT_REQUIRED/);
});
for(const [name,value] of [
 ['stale clock',{dbObservedAt:new Date(now-5001).toISOString()}],
 ['wrong bridge',{bridgeJobId:'different'}],['wrong source',{sourceCommit:'d'.repeat(40)}],
 ['new event',{eventCount:14}],['new claim',{historicalClaimCount:4}],
 ['bad signature',{historicalSignatureVerifiedAtReceipt:false}],
 ['missing principal',{readerPrincipalAndDatabaseTlsChecked:false}],
 ['old authority',{oldReceiptReusableForExecution:true}],
 ['claim grant',{grantsClaim:true}],['ack grant',{grantsAck:true}],
 ['invalid digest',{snapshotSha256:'invalid'}],['writes',{writesPerformed:1}],
]){
 test('rejects '+name,()=>assert.throws(()=>inspectB00106RecoverySnapshot({...fixture(),...value},now),/CHECKPOINT_DENIED/));
}
test('live host reader refuses nondevelopment execution',async()=>{
 const prev=process.env.NODE_ENV;process.env.NODE_ENV='production';
 try{await assert.rejects(readB00106RecoveryHostCheckpoint(),/DEV_ONLY/)}
 finally{if(prev===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=prev;}
});
