import test from 'node:test';
import assert from 'node:assert/strict';
import {
 bindB00106FreshGoogleMemory,clearB00106OwnerOtpMemory,getB00106OwnerOtpMemoryState,
 getB00106RecoveryOtpStatus,issueB00106RecoveryOtpFromFreshGoogle,confirmB00106RecoveryOtpFromFreshGoogle,
 confirmB00106OwnerOtpFromFreshGoogle,confirmB00106IdentityOnlyOtpFromFreshGoogle,
} from './b00106-owner-otp-client.ts';
const action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1';
const jwt='fixture-app-token-'.repeat(5),google='fixture-google-token-'.repeat(3);
const csrf='A'.repeat(43),ticket='b00106-recovery-v1.'+'B'.repeat(87)+'.'+'C'.repeat(43);
const flags={sourceOnly:false,grantsClaim:false,grantsWorker:false,grantsAck:false,
 releaseDecision:'NO_GO_RECOVERY_EXECUTION_SEPARATELY_AUTHORIZED'};
const status=(extra={})=>({...flags,kind:'B00106_RECOVERY_OTP_STATUS',action,configured:true,
 csrf,ownerApprovalRecorded:false,...extra});
const issued=()=>({...flags,kind:'B00106_RECOVERY_OWNER_OTP_ISSUED_SOURCE_ONLY',action,
 ticket,expiresAt:new Date(Date.now()+60000).toISOString(),ownerApprovalRecorded:false});
const confirmed=(extra={})=>({...flags,kind:'B00106_RECOVERY_OWNER_OTP_CONFIRMED_SOURCE_ONLY',
 ownerOtpCodeMatched:true,ownerApprovalRecorded:true,successfulConsentPersisted:true,
 ledgerIndependentlyVerified:true,consentSha256:'a'.repeat(64),issueNonceSha256:'b'.repeat(64),...extra});
function setup(t,responses){
 clearB00106OwnerOtpMemory();
 t.after(clearB00106OwnerOtpMemory);
 assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,
 ownerEmail:'owner@example.invalid',ownerRole:'super_admin'}),true);
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const phase=url.split('/').at(-1);calls.push(phase);
  assert.equal(url,'/api/auth/gpt02/b00106-recovery-otp/'+phase);
  assert.equal(opts.cache,'no-store');assert.equal(opts.credentials,'same-origin');
  assert.equal(opts.headers.Authorization,'Bearer '+jwt);
  assert.ok(opts.signal);
  if(phase==='status'){assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);}
  else{
   assert.equal(opts.method,'POST');assert.equal(opts.headers['x-b00106-recovery-csrf'],csrf);
   assert.deepEqual(JSON.parse(opts.body),{csrf,googleAccessToken:google,explicitAction:action,
    ...(phase==='confirm'?{ticket,otp:'12345678'}:{})});
  }
  assert.ok(responses.length,'unexpected extra request');
  const next=responses.shift();
  if(next instanceof Error)throw next;
  return next instanceof Response?next:Response.json(next);
 });
 return calls;
}
test('recovery issue and confirmation use only the recovery route and consume memory once',async t=>{
 const calls=setup(t,[status(),issued(),confirmed()]);
 await issueB00106RecoveryOtpFromFreshGoogle(jwt);
 assert.equal(getB00106OwnerOtpMemoryState().phase,'issued');
 await confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678');
 assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
 await assert.rejects(confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678'));
 assert.deepEqual(calls,['status','issue','confirm']);
});
test('recovery ticket cannot be submitted to legacy consent or identity confirmation',async t=>{
 const calls=setup(t,[status(),issued(),confirmed()]);
 await issueB00106RecoveryOtpFromFreshGoogle(jwt);
 let legacyCalls=0;
 const transport=new Proxy({}, {get:()=>async()=>{legacyCalls++;throw Error('unexpected legacy call')}});
 await assert.rejects(confirmB00106OwnerOtpFromFreshGoogle({appToken:jwt,otp:'12345678',transport}));
 await assert.rejects(confirmB00106IdentityOnlyOtpFromFreshGoogle({appToken:jwt,otp:'12345678',transport}));
 assert.equal(legacyCalls,0);
 assert.equal(getB00106OwnerOtpMemoryState().phase,'issued');
 await confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678');
 assert.deepEqual(calls,['status','issue','confirm']);
});
test('already reserved recovery issue is never submitted again',async t=>{
 const calls=setup(t,[status({issueAlreadyReserved:true})]);
 await assert.rejects(issueB00106RecoveryOtpFromFreshGoogle(jwt));
 assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
 assert.deepEqual(calls,['status']);
});
test('contradictory, source-only or malformed readiness cannot issue an OTP',async t=>{
 for(const bad of [status({confirmationRecorded:true}),status({attemptConsumed:true}),
  status({issueAlreadyReserved:'false'}),status({sourceOnly:true}),status({grantsWorker:true})]){
  const calls=setup(t,[bad]);
  await assert.rejects(getB00106RecoveryOtpStatus(jwt));
  assert.deepEqual(calls,['status']);
  t.mock.restoreAll();
 }
});
test('completed server ledger is read-only and cannot start a new issue',async t=>{
 const calls=setup(t,[status({configured:false,csrf:undefined,confirmationRecorded:true,attemptConsumed:true})]);
 await assert.rejects(issueB00106RecoveryOtpFromFreshGoogle(jwt));
 assert.deepEqual(calls,['status']);
});
test('confirmation with no independent readback or malformed digest is not success',async t=>{
 for(const bad of [confirmed({ledgerIndependentlyVerified:false}),confirmed({consentSha256:'bad'}),
  confirmed({issueNonceSha256:undefined}),confirmed({grantsAck:true})]){
  const calls=setup(t,[status(),issued(),bad]);
  await issueB00106RecoveryOtpFromFreshGoogle(jwt);
  await assert.rejects(confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678'));
  assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
  await assert.rejects(confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678'));
  assert.deepEqual(calls,['status','issue','confirm']);
  t.mock.restoreAll();
 }
});
test('uncertain confirmation clears memory and suppresses raw transport error',async t=>{
 const secret='SYNTHETIC_SECRET_NEVER_SHOW';
 const calls=setup(t,[status(),issued(),new Error(secret)]);
 await issueB00106RecoveryOtpFromFreshGoogle(jwt);
 await assert.rejects(confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678'),e=>!e.message.includes(secret));
 assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
 await assert.rejects(confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678'));
 assert.deepEqual(calls,['status','issue','confirm']);
});
test('malformed server body does not expose raw text in the UI',async t=>{
 const calls=setup(t,[new Response('SYNTHETIC_SECRET_NEVER_SHOW')]);
 await assert.rejects(getB00106RecoveryOtpStatus(jwt),e=>!e.message.includes('SYNTHETIC_SECRET'));
 assert.deepEqual(calls,['status']);
});

// Distinct action, CSRF and ticket memory for the successor. Synthetic HTTP only.
test('successor OTP cannot be consumed by the recovery action',async t=>{
 const {issueB00106SuccessorOtpFromFreshGoogle,confirmB00106SuccessorOtpFromFreshGoogle}=await import('./b00106-owner-otp-client.ts');
 clearB00106OwnerOtpMemory();t.after(clearB00106OwnerOtpMemory);
 assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,ownerEmail:'owner@example.invalid',ownerRole:'super_admin'}),true);
 const successorAction='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
 const successorTicket=ticket.replace('b00106-recovery-v1','b00106-successor-v4');
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const phase=url.split('/').at(-1);calls.push(phase);
  assert.equal(url,'/api/auth/gpt02/b00106-successor-otp/'+phase);
  if(phase==='status')return Response.json({...status(),kind:'B00106_SUCCESSOR_OTP_STATUS',action:successorAction});
  assert.equal(opts.headers['x-b00106-successor-csrf'],csrf);
  assert.equal(opts.headers['x-b00106-recovery-csrf'],undefined);
  const body=JSON.parse(opts.body);assert.equal(body.explicitAction,successorAction);
  if(phase==='issue')return Response.json({...issued(),kind:'B00106_SUCCESSOR_OWNER_OTP_ISSUED_SOURCE_ONLY',action:successorAction,ticket:successorTicket});
  assert.equal(body.ticket,successorTicket);
  return Response.json({...confirmed(),kind:'B00106_SUCCESSOR_OWNER_OTP_CONFIRMED_SOURCE_ONLY',action:successorAction,successorReserved:true,reservationPending:false});
 });
 await issueB00106SuccessorOtpFromFreshGoogle(jwt);
 await assert.rejects(confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678'));
 assert.equal(getB00106OwnerOtpMemoryState().phase,'issued');
 await confirmB00106SuccessorOtpFromFreshGoogle(jwt,'12345678');
 assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
 assert.deepEqual(calls,['status','issue','confirm']);
});

test('successor reissue requires server-confirmed expiry and fresh Google; active and confirmed generations never send another request',async t=>{
 const {getB00106SuccessorOtpStatus,issueB00106SuccessorOtpFromFreshGoogle}=await import('./b00106-owner-otp-client.ts');
 const a='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
 const tk=ticket.replace('b00106-recovery-v1','b00106-successor-v4');
 const genStatus=extra=>({...status(),kind:'B00106_SUCCESSOR_OTP_STATUS',action:a,...extra});
 const calls=[];let current=genStatus({issueAlreadyReserved:true,retryAfterExpiry:true,activeExpiresAt:new Date(Date.now()+60000).toISOString(),previousGenerations:2});
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const phase=url.split('/').at(-1);calls.push(phase);
  if(phase==='status')return Response.json(current);
  assert.equal(phase,'issue');assert.equal(JSON.parse(opts.body).explicitAction,a);
  return Response.json({...issued(),kind:'B00106_SUCCESSOR_OWNER_OTP_ISSUED_SOURCE_ONLY',action:a,ticket:tk});
 });
 function fresh(){clearB00106OwnerOtpMemory();assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,ownerEmail:'owner@example.invalid',ownerRole:'super_admin'}),true)}
 t.after(clearB00106OwnerOtpMemory);
 fresh();assert.equal((await getB00106SuccessorOtpStatus(jwt)).retryAfterExpiry,true);
 await assert.rejects(issueB00106SuccessorOtpFromFreshGoogle(jwt));
 assert.equal(calls.filter(x=>x==='issue').length,0);
 current=genStatus({issueAlreadyReserved:false,retryAfterExpiry:false,activeExpiresAt:null,previousGenerations:3});
 await assert.rejects(issueB00106SuccessorOtpFromFreshGoogle(jwt)); // previous Google proof was discarded
 fresh();await issueB00106SuccessorOtpFromFreshGoogle(jwt);
 assert.equal(calls.filter(x=>x==='issue').length,1);
 current=genStatus({configured:false,csrf:undefined,confirmationRecorded:true,attemptConsumed:true,successorReserved:true,reservationPending:false});
 fresh();await assert.rejects(issueB00106SuccessorOtpFromFreshGoogle(jwt));
 assert.equal(calls.filter(x=>x==='issue').length,1);
});

test('successor mutation deadline is aligned with the proposed DEV proxy; gateway timeout never retries',async t=>{
 const {issueB00106SuccessorOtpFromFreshGoogle,confirmB00106SuccessorOtpFromFreshGoogle}=await import('./b00106-owner-otp-client.ts');
 clearB00106OwnerOtpMemory();t.after(clearB00106OwnerOtpMemory);
 assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,ownerEmail:'owner@example.invalid',ownerRole:'super_admin'}),true);
 const a='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 const tk=ticket.replace('b00106-recovery-v1','b00106-replacement-v1');
 const timeouts=[],calls=[];
 const original=AbortSignal.timeout.bind(AbortSignal);
 t.mock.method(AbortSignal,'timeout',ms=>{timeouts.push(ms);return original(ms)});
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const phase=url.split('/').at(-1);calls.push(phase);
  assert.equal(url,'/api/auth/gpt02/b00106-successor-otp/'+phase);
  assert.ok(opts.signal);
  if(phase==='status')return Response.json({...status(),kind:'B00106_REPLACEMENT_OTP_STATUS',action:a});
  if(phase==='issue')return Response.json({...issued(),kind:'B00106_REPLACEMENT_OWNER_OTP_ISSUED_SOURCE_ONLY',action:a,ticket:tk});
  assert.equal(phase,'confirm');
  return new Response('SYNTHETIC_PRIVATE_GATEWAY_DATA',{status:504});
 });
 await issueB00106SuccessorOtpFromFreshGoogle(jwt);
 assert.equal(getB00106OwnerOtpMemoryState().phase,'issued');
 await assert.rejects(confirmB00106SuccessorOtpFromFreshGoogle(jwt,'12345678'),
  e=>/hasil tindakan belum diketahui/i.test(e.message)&&!e.message.includes('SYNTHETIC_PRIVATE'));
 assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
 await assert.rejects(confirmB00106SuccessorOtpFromFreshGoogle(jwt,'12345678'));
 assert.deepEqual(calls,['status','issue','confirm']);
 assert.deepEqual(timeouts,[45000,120000,120000]);
});

test('legacy recovery keeps its existing 45 second deadline',async t=>{
 const timeouts=[],original=AbortSignal.timeout.bind(AbortSignal);
 t.mock.method(AbortSignal,'timeout',ms=>{timeouts.push(ms);return original(ms)});
 const calls=setup(t,[status(),issued(),confirmed()]);
 await issueB00106RecoveryOtpFromFreshGoogle(jwt);
 await confirmB00106RecoveryOtpFromFreshGoogle(jwt,'12345678');
 assert.deepEqual(calls,['status','issue','confirm']);
 assert.deepEqual(timeouts,[45000,45000,45000]);
});

test('proposed successor proxy uses only three exact DEV routes, no retry and a shorter deadline than browser',async()=>{
 const {readFile}=await import('node:fs/promises');
 const proxy=await readFile(new URL('../../../../deploy/hostinger/nginx.development-b00106-successor-otp.PROPOSED.conf',import.meta.url),'utf8');
 const locations=[...proxy.matchAll(/location = (\/api\/auth\/gpt02\/b00106-successor-otp\/(status|issue|confirm)) \{/g)];
 assert.deepEqual(locations.map(x=>x[2]),['status','issue','confirm']);
 assert.equal((proxy.match(/proxy_next_upstream off;/g)??[]).length,3);
 assert.deepEqual([...proxy.matchAll(/proxy_read_timeout (\d+)s;/g)].map(x=>Number(x[1])),[40,100,100]);
 assert.equal((proxy.match(/proxy_pass http:\/\/127\.0\.0\.1:18181;/g)??[]).length,3);
 assert.doesNotMatch(proxy,/proxy_set_header\s+(?:Authorization|Cookie)\s+""/);
});

test('successor issue with 504 is uncertain, clears transient proof, and cannot replay the POST',async t=>{
 const {issueB00106SuccessorOtpFromFreshGoogle}=await import('./b00106-owner-otp-client.ts');
 clearB00106OwnerOtpMemory();t.after(clearB00106OwnerOtpMemory);
 assert.equal(bindB00106FreshGoogleMemory({providerToken:google,signedAppToken:jwt,ownerEmail:'owner@example.invalid',ownerRole:'super_admin'}),true);
 const calls=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const phase=url.split('/').at(-1);calls.push(phase);
  assert.equal(url,'/api/auth/gpt02/b00106-successor-otp/'+phase);
  if(phase==='status')return Response.json({...status(),kind:'B00106_REPLACEMENT_OTP_STATUS',action:'APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1'});
  assert.equal(phase,'issue');assert.equal(opts.method,'POST');
  return new Response('SYNTHETIC_PRIVATE_GATEWAY_DATA',{status:504});
 });
 await assert.rejects(issueB00106SuccessorOtpFromFreshGoogle(jwt),e=>/hasil tindakan belum diketahui/i.test(e.message)&&!e.message.includes('SYNTHETIC_PRIVATE'));
 assert.equal(getB00106OwnerOtpMemoryState().phase,'idle');
 await assert.rejects(issueB00106SuccessorOtpFromFreshGoogle(jwt));
 assert.deepEqual(calls,['status','issue']);
});

test('successor readonly status distinguishes cooldown and transient reader busy',async t=>{
 const {getB00106SuccessorOtpStatus}=await import('./b00106-owner-otp-client.ts');
 const replacement='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
 const body={...flags,kind:'B00106_REPLACEMENT_OTP_STATUS',action:replacement,configured:false,issueAlreadyReserved:true,ownerApprovalRecorded:false,cooldownActive:true,confirmationRecorded:false,attemptConsumed:false};
 const replies=[Response.json(body),Response.json({...flags,error:'B00106_OTP_READER_BUSY'},{status:503}),Response.json({...body,configured:true,csrf})];
 let calls=0;t.mock.method(globalThis,'fetch',async(_url,opts)=>{assert.equal(opts.method,'GET');calls++;return replies.shift()});
 assert.equal((await getB00106SuccessorOtpStatus(jwt)).cooldownActive,true);
 await assert.rejects(getB00106SuccessorOtpStatus(jwt),/Reader OTP sedang digunakan/);
 await assert.rejects(getB00106SuccessorOtpStatus(jwt),/Status pemulihan DEV tidak valid/);
 assert.equal(calls,3);
});
