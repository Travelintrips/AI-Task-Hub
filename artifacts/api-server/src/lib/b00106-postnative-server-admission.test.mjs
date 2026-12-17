import test from 'node:test';
import assert from 'node:assert/strict';
import {make} from '../../../../scripts/dev/b00106-postnative-signed-fixture.mjs';
import {inspectB00106PostnativeServerEvidence as inspect} from
 './b00106-postnative-server-admission.mjs';

process.env.NODE_ENV='test';
process.env.APP_ENV='development';

async function good(){
 const {args}=await make();
 const {currentDbReadback,...evidence}=args.bundle;
 const calls=[],client={
  async query(sql){
   calls.push(sql);
   if(['BEGIN READ ONLY','ROLLBACK'].includes(sql))return {rows:[]};
   throw Error('UNEXPECTED_SQL');
  }
 };
 const trust=()=>({
  environment:'CST-DEV',source:'root-owned-fixed-manifest',
  trustedPins:args.trustedPins,releaseDecision:'NO_GO'
 });
 const reader=async()=>({...currentDbReadback,
  observedAt:new Date(Date.parse(currentDbReadback.observedAt)+1000).toISOString()});
 const request={
  client,evidence,nativeAttestation:args.nativeAttestation,
  custodianAttestation:args.custodianAttestation,
  now:args.now+1000,
  syntheticTrustLoader:trust,syntheticReadFacts:reader
 };
 return {request,calls,currentDbReadback,args};
}
test('server strictly performs only a read-only snapshot and validates two signatures',async()=>{
 const {request,calls}=await good();
 const review=await inspect(request);
 assert.equal(review.kind,'B00106_POSTNATIVE_SERVER_READONLY_REVIEW');
 assert.equal(review.nativeObserverSignatureVerified,true);
 assert.equal(review.independentCustodianSignatureVerified,true);
 assert.equal(review.rootOwnedPublicTrustLoaded,true);
 assert.equal(review.dedicatedReaderEvidenceChecked,false);
 assert.equal(review.testOnlyFixtureUsed,true);
 assert.equal(review.stableClaimFactsBound,true);
 assert.equal(review.dbMutationCount,0);
 assert.equal(review.grantWorkerFailure,false);
 assert.equal(review.receiverAckVerified,false);
 assert.equal(review.releaseDecision,'NO_GO');
 for(const k of ['grantsClaim','grantsExecution','grantsResult','grantsAck'])
  assert.equal(review[k],false);
 assert.deepEqual(calls,['BEGIN READ ONLY','ROLLBACK']);
 assert.equal(review.claimReceiptId,undefined);
 assert.equal(review.leaseToken,undefined);
});
test('readback supplied by HTTP/worker is never trusted',async()=>{
 const {request,calls,currentDbReadback}=await good();
 request.evidence.currentDbReadback=currentDbReadback;
 await assert.rejects(()=>inspect(request),/CALLER_INPUT_NOT_SCOPED/);
 assert.deepEqual(calls,[]);
});
test('live PostgreSQL reader denies an impersonated service role and rolls back',async()=>{
 const {request,calls}=await good();
 delete request.syntheticReadFacts;
 request.client.query=async sql=>{
  calls.push(sql);
  if(sql==='BEGIN READ ONLY'||sql==='ROLLBACK')return {rows:[]};
  if(sql==='SHOW transaction_read_only')return {rows:[{transaction_read_only:'on'}]};
  if(sql.startsWith('SELECT current_user AS current_role'))
    return {rowCount:1,rows:[{current_role:'postgres',login_role:'postgres'}]};
  throw Error('unexpected SQL');
 };
 await assert.rejects(()=>inspect(request),
  /B00106_POSTNATIVE_READER_PRINCIPAL_DEDICATED_LOGIN_REQUIRED/);
 assert.deepEqual(calls.slice(0,2),['BEGIN READ ONLY','SHOW transaction_read_only']);
 assert.equal(calls.at(-1),'ROLLBACK');
});
test('real dedicated readback with 10 historic events is refused, never invented',async()=>{
 const {request,calls}=await good();
 delete request.syntheticReadFacts;
 request.client.query=async sql=>{
  calls.push(sql);
  if(sql==='BEGIN READ ONLY'||sql==='ROLLBACK')return {};
  if(sql==='SHOW transaction_read_only')return {rows:[{transaction_read_only:'on'}]};
  if(sql.startsWith('SELECT current_user AS current_role'))
   return {rowCount:1,rows:[{current_role:'postgres',login_role:'postgres'}]};
  return {};
 };
 await assert.rejects(()=>inspect(request));
 assert.equal(calls.at(-1),'ROLLBACK');
});
const cases=[
 ['wrong trust environment',r=>r.syntheticTrustLoader=()=>({environment:'PROD',source:'root-owned-fixed-manifest',trustedPins:{},releaseDecision:'NO_GO'})],
 ['forged native signature',r=>r.nativeAttestation={...r.nativeAttestation,signature:'A'.repeat(86)}],
 ['custodian is missing',r=>r.custodianAttestation=null],
 ['stale database observation', (r,c)=>r.syntheticReadFacts=async()=>({
     ...c,observedAt:new Date(r.now-31000).toISOString()
   })],
 ['changed claim receipt', (r,c)=>r.syntheticReadFacts=async()=>({
     ...c,claimReceiptId:'00000000-0000-4000-8000-000000000777',
     observedAt:new Date(r.now-1000).toISOString()
   })],
 ['changed lease fence', (r,c)=>r.syntheticReadFacts=async()=>({
     ...c,leaseFenceSha256:'f'.repeat(64),
     observedAt:new Date(r.now-1000).toISOString()
   })],
 ['unexpected live result', (r,c)=>r.syntheticReadFacts=async()=>({
     ...c,resultRecorded:true,
     observedAt:new Date(r.now-1000).toISOString()
   })],
 ['unexpected live ACK', (r,c)=>r.syntheticReadFacts=async()=>({
     ...c,ackRecorded:true,
     observedAt:new Date(r.now-1000).toISOString()
   })],
 ['wrong native run',r=>r.evidence.observation={...r.evidence.observation,
     newNativeRunId:'00000000-0000-4000-8000-000000000999'}],
 ['query itself fails',r=>r.syntheticReadFacts=async()=>{throw Error('TEST_DB_UNAVAILABLE')}]
];
for(const [name,change] of cases)test('no-result fail closed: '+name,async()=>{
 const {request,calls,currentDbReadback}=await good();
 change(request,currentDbReadback);
 await assert.rejects(()=>inspect(request));
 if(calls.length)assert.equal(calls.at(-1),'ROLLBACK');
 assert.ok(!calls.includes('COMMIT'));
});
test('test-only trusted key and reader overrides are denied in non-test mode',async()=>{
 const {request,calls}=await good();
 const env=process.env.NODE_ENV,app=process.env.APP_ENV;
 try{
  process.env.NODE_ENV='production';process.env.APP_ENV='production';
  await assert.rejects(()=>inspect(request),/SYNTHETIC_OVERRIDE_FORBIDDEN/);
  assert.deepEqual(calls,[]);
 }finally{process.env.NODE_ENV=env;process.env.APP_ENV=app}
});
test('untrusted evidence cannot supply a signing key or raw current DB readback',async()=>{
 const {request,calls}=await good();
 request.evidence.trustedPins=request.syntheticTrustLoader().trustedPins;
 await assert.rejects(()=>inspect(request),/CALLER_INPUT_NOT_SCOPED/);
 assert.deepEqual(calls,[]);
});
