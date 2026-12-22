import test from 'node:test';
import assert from 'node:assert/strict';
import {bindV2InitialPlan,v2InitialTransport,RESERVATION_WAIT_MS} from './b00106-v2-producer-initial-cli.mjs';
const now=Date.parse('2026-12-21T10:00:00Z');
const expected={deployedSha:'d'.repeat(40),consentBaseSha:'e'.repeat(40),kind:'CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2',purpose:'master483-job05-b00106',intent:'AUTHORIZE_ONE_BLOCKED_REPLACEMENT_AND_ONE_RECOVERY_TO_FINAL_ACK',authorizationScope:'ONE_RESERVATION_ONE_INITIAL_CLAIM_ONE_FAILURE_ONE_RECOVERY_CLAIM_ONE_SOLUTION_ONE_RESULT_ONE_FINAL_ACK_ONE_ACCEPTANCE',maxReservations:1,maxInitialClaims:1,maxFailures:1,maxRecoveryClaims:1,maxSolutions:1,maxResults:1,maxFinalAcks:1,maxAcceptances:1,globalWorkers:false,productionChanges:false,environment:'CST-DEV',projectRef:'xssrfshdrtdfupgqwfdw',batchId:'cca69bba-0582-474b-aec8-1c478afbf09e',jobKey:'B001-06',parentJobId:'978fd789-c82f-487a-8a6c-ba5039f0bf5c',archivedJobId:'279452c5-0ba9-4ddc-8666-b4bd6aa58819',replacementJobId:'6e65c1b6-1881-4d1d-9804-ad9a188bfe0a',priorCandidateSha:'52390b9007385ae152372f51cb05b5a50bec763b',priorManifestSha256:'1a2ce3e57ab958b44a783f04508bb06d6be7e4daafbd3818c6c014eb1659c30a',priorConfirmationRecordSha256:'ad102d86005f14ce28e681caa903d4bfd4d7160cbd0912afa1f69272c84028db',priorHistoricalReceiptSha256:'d041e5e8f76ee5388f544eca96919de46fe329103eb377d094a2a596584fcbcb',candidateSha:'b'.repeat(40),mergeSha:'c'.repeat(40),manifestSha256:'1'.repeat(64),exclusionSha256:'2'.repeat(64),reviewEvidenceSha256:'3'.repeat(64),parentHistorySha256:'4'.repeat(64),archiveHistorySha256:'5'.repeat(64),predecessorAcceptanceSha256:'6'.repeat(64),deadline:'2026-12-21T13:59:00Z'};
const fixture=()=>{
 const s={...expected},activeSha=s.consentBaseSha,plan={successorId:s.replacementJobId,candidateSha:s.candidateSha,mergeSha:s.mergeSha,configSha256:'8'.repeat(64)};
 const checkpoint={...plan,manifestSha256:s.manifestSha256,manifest:{exclusionSha256:s.exclusionSha256,reviewEvidenceSha256:s.reviewEvidenceSha256,parentHistorySha256:s.parentHistorySha256,archivedHistorySha256:s.archiveHistorySha256,predecessorAcceptanceSha256:s.predecessorAcceptanceSha256},replacementAbsenceVerified:true,independentDbAuthenticated:true,rootCustodyVerified:true,historicalExclusionVerified:true,reviewVerified:true,scopePolicyVerified:true,databaseFenceVerified:true,grantsClaim:false,grantsExecution:false,grantsAck:false};
 const release={kind:'CST_DEV_INDEPENDENT_HOLD_RELEASE',environment:'CST-DEV',mergeSha:activeSha,priorMergeSha:s.deployedSha,grantsClaim:false,grantsExecution:false,grantsAck:false,b00106RefreshActivation:{statement:s,consentPrNumber:900,approvalHead:'a'.repeat(40)}};
 return {activeSha,plan,checkpoint,release,now};
};
test('forward initial binds exact V2 statement, reviewed release, root scope and absence',()=>{const x=fixture();assert.equal(bindV2InitialPlan(x),x.plan)});
test('initial adapter denies old/changed release, expired consent, reservation or unverified checkpoint',()=>{
 for(const mutate of [x=>x.activeSha='0'.repeat(40),x=>x.release.grantsClaim=true,x=>x.checkpoint.replacementAbsenceVerified=false,x=>x.checkpoint.reservation={},x=>x.checkpoint.independentDbAuthenticated=false,x=>x.checkpoint.databaseFenceVerified=false,x=>x.checkpoint.manifest.archivedHistorySha256='0'.repeat(64),x=>x.release.b00106RefreshActivation.statement.deadline=new Date(now+150000).toISOString(),x=>x.release.b00106RefreshActivation.statement.environment='PROD']){const x=fixture();mutate(x);assert.throws(()=>bindV2InitialPlan(x))}
});
test('exact reserve only gets bounded 120-second wait; claim/preflight retain legacy transport',async()=>{
 const calls=[],timers=[];const reservedSignal=new AbortController().signal;
 const request=v2InitialTransport({token:'fixture-token-'.repeat(4),signalFactory:ms=>{timers.push(ms);return reservedSignal},fetchImpl:async(url,opts)=>{calls.push({url,method:opts.method,signal:opts.signal});return new Response('{}')}});
 await request('reserve',{});await request('preflight');await request('claim-initial',{});
 assert.deepEqual(timers,[RESERVATION_WAIT_MS]);assert.equal(RESERVATION_WAIT_MS,120000);assert.equal(calls.length,3);assert.equal(calls[0].signal,reservedSignal);assert.notEqual(calls[1].signal,reservedSignal);assert.notEqual(calls[2].signal,reservedSignal);assert.equal(calls[1].method,'GET');assert.throws(()=>request('complete',{}),/INITIAL_ACTION_ONLY/);
});
test('transport uncertainty is not retried and no other endpoint is dispatched',async()=>{
 let n=0;const request=v2InitialTransport({token:'fixture-token-'.repeat(4),fetchImpl:async()=>{n++;throw Error('synthetic timeout')}});
 await assert.rejects(request('reserve',{}),/TRANSPORT_UNCERTAIN_RECONCILE/);assert.equal(n,1);
});

test('reserve conflict retains only static safe diagnostic and never retries',async()=>{
 for(const [body,expected] of [
  [{error:'B00106_RECOVERY_GITHUB_AUTHENTICATED_CURRENT_REVIEW_REQUIRED'},'HTTP_409_REVIEW_FRESHNESS'],
  [{error:'B00106_REFRESH_CONSUMPTION_IMMUTABLE_OTP_HISTORY_CHANGED'},'HTTP_409_HISTORY_CHANGED'],
  [{error:'secret-not-a-known-code'},'HTTP_409'],
  [{error:'B00106_RECOVERY_GITHUB_AUTHENTICATED_CURRENT_REVIEW_REQUIRED',extra:'private'},'HTTP_409']]){
  let calls=0;const raw=JSON.stringify(body);const transport=v2InitialTransport({token:'fixture-token-'.repeat(4),fetchImpl:async()=>{calls++;return new Response(raw,{status:409,headers:{'content-length':String(Buffer.byteLength(raw))}})}});
  await assert.rejects(transport('reserve',{}),{message:'B00106_SUCCESSOR_COORDINATOR_'+expected});assert.equal(calls,1);
 }
});
