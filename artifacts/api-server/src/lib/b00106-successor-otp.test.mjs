import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {B006_BATCH,B006_JOB,evidenceHash} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE as parent,B006_RECLAIM_CALLBACK} from './b00106-noeffect-reclaim.mjs';
import {SUCCESSOR_ACTION,successorAuthorizationManifest} from './b00106-successor-reservation.mjs';
import {predecessorFixture} from './b00106-successor-predecessor.fixture.mjs';
import {inspectB00106SuccessorPredecessor} from './b00106-successor-predecessor.mjs';
import {issueB00106SuccessorOwnerOtpFixture as issue,confirmB00106SuccessorOwnerOtpFixtureOnce as confirm,
 issueB00106RecoveryOwnerOtp as oldIssue,confirmB00106RecoveryOwnerOtpOnce as oldConfirm,
 B00106_RECOVERY_OWNER_OTP_ACTION as OLD} from './b00106-v2-owner-command-otp.mjs';
import {reserveB00106SuccessorIssueFixture as writeIssue,consumeB00106SuccessorAttemptFixture as writeAttempt,
 recordB00106SuccessorConfirmationFixture as writeConfirm,readB00106SuccessorIssueFixture as readIssue,
 readB00106SuccessorAttemptFixture as readAttempt,readB00106SuccessorConfirmationFixture as readConfirm,
 reserveB00106RecoveryIssueOnce as oldWriteIssue,readB00106RecoveryIssue as oldReadIssue}
 from './b00106-v2-action-ledger-port.mjs';
import {inspectB00106SuccessorConsent as inspectConsent,readB00106SuccessorConsentFixture as readConsent,
 inspectB00106RecoveryConsent} from './b00106-recovery-consent-readback.mjs';
const t0=Date.UTC(2026,11,14),stamp=n=>new Date(t0+n).toISOString(),h=x=>x.repeat(64);
const fixtureEnv={NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'fixture-only-session-secret-never-hosted'};
function enabled(t){
 const prior={};for(const [k,v] of Object.entries({NODE_ENV:'test',APP_ENV:'development',B00106_SUCCESSOR_OTP_FIXTURE_ENABLED:'true'})){
  prior[k]=process.env[k];process.env[k]=v;
 }
 t.after(()=>{for(const [k,v] of Object.entries(prior)){if(v===undefined)delete process.env[k];else process.env[k]=v}});
}
function fixture(){
 const predecessorSnapshot=predecessorFixture();predecessorSnapshot.dbObservedAt=stamp(0);
 const predecessor=inspectB00106SuccessorPredecessor(predecessorSnapshot);
 const candidateSha='a'.repeat(40);
 const reviewEvidence={headSha:candidateSha,ciHeadSha:candidateSha,author:'fixture-author',reviewer:'fixture-reviewer',
  reviewId:'1234',state:'APPROVED',ciConclusion:'success',reviewedAt:stamp(-1000)};
 const authorizationManifest={successorId:randomUUID(),candidateSha,reviewEvidenceSha256:evidenceHash(reviewEvidence),
  parentRowSha256:h('b'),historySha256:h('c'),oldFenceSha256:h('d'),
  predecessorAcceptanceSha256:predecessor.acceptanceSha256,exclusionSha256:h('e'),action:SUCCESSOR_ACTION};
 const parentFacts={id:parent,batchStatus:'PENDING',bridgeStatus:'BLOCKED',source:'OPENCLAW',
 externalId:'batch:'+B006_BATCH+':job:'+B006_JOB,owner:'gpt02-dev',expectedCallbackId:B006_RECLAIM_CALLBACK,
 hasCallback:false,hasResult:false,leaseExpired:true,eventCount:13,claimCount:3,terminalCount:0,activeSessions:0,
 outboxStatus:'DELIVERED',dbObservedAt:stamp(0),parentRowSha256:authorizationManifest.parentRowSha256,
 historySha256:authorizationManifest.historySha256,oldFenceSha256:authorizationManifest.oldFenceSha256};
 const user={id:1,role:'super_admin',companyId:'default',email:'fixture-owner@example.invalid',
  authSource:'supabase_google_identity',authSupabaseId:randomUUID(),authVerifiedAt:t0-1000};
 return {authorizationManifest,parentFacts,predecessorSnapshot,reviewEvidence,historicalReceiptSha256:h('f'),
 user,sessionToken:'synthetic-session.'.repeat(6),env:fixtureEnv,secretBase64url:randomBytes(32).toString('base64url'),
 explicitAction:SUCCESSOR_ACTION,dbObservedAt:stamp(0),nowMs:t0};
}
const snake=k=>k.replace(/[A-Z]/g,c=>'_'+c.toLowerCase());
const dbRow=r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[snake(k),v]));
function ledger(){
 const rows=new Map(),trace=[];
 const names={issue:'issues',consume:'attempts',confirm:'confirmations'};
 function client(mode,kind){
  const reader=mode==='reader',role=reader?'ai_task_b00106_owner_approval_reader_dev':
   kind==='confirm'?'ai_task_b00106_consent_writer_dev':'ai_task_b00106_v2_owner_issuer_dev';
  return {async query(sql,params){
   trace.push({sql,params,role});
   if(sql.startsWith('BEGIN')||sql==='ROLLBACK'||sql==='COMMIT')return {rowCount:0,rows:[]};
   if(sql.includes('current_user::text AS current_role'))return {rowCount:1,rows:[{current_role:role,login_role:role,db:'postgres',
    isolation:reader?'repeatable read':'serializable',readonly:reader?'on':'off',tls:true,rolcanlogin:true,
    rolconnlimit:kind==='confirm'&&!reader?2:1,rolsuper:false,rolbypassrls:false,rolinherit:false}]};
   if(sql.includes('current_user AS actor'))return {rowCount:1,rows:[{actor:role,login:role,readonly:'on',tls:true,scoped:true}]};
   if(sql.startsWith('SELECT c.relrowsecurity')&&sql.includes('AS extra'))return {rowCount:3,rows:[1,2,3].map(()=>({rls:true,sel:true,extra:false}))};
   if(sql.startsWith('SELECT c.relrowsecurity'))return {rowCount:1,rows:[{rls:true,force_rls:true,can_insert:!reader,
    can_select:reader,can_update:false,can_delete:false,can_trigger:false,can_truncate:false,can_create:false}]};
   if(sql.startsWith('INSERT INTO')){
    assert.equal(reader,false);const m=sql.match(/INSERT INTO (\S+)\s*\(([^)]+)\)/),table=m[1].split('_').at(-1);
    assert.equal(table,names[kind]);assert.equal(params[1],SUCCESSOR_ACTION);
    if(rows.has(table)){const e=Error('duplicate');e.code='23505';throw e}
    const row=Object.fromEntries(m[2].split(',').map((k,i)=>[k.trim(),params[i]]));
    row[table==='issues'?'created_at':table==='attempts'?'attempted_at':'confirmed_at']=stamp(table==='issues'?0:1000);
    rows.set(table,row);return {rowCount:1,rows:[]};
   }
   if(sql.includes('FROM ai_task_bridge.b00106_recovery_otp_')){
    assert.equal(reader,true);assert.deepEqual(params.slice(0,2),[parent,SUCCESSOR_ACTION]);
    const table=sql.match(/ FROM (\S+)/)[1].split('_').at(-1),row=rows.get(table);
    const fields=sql.slice(7,sql.indexOf(' FROM ')).split(',');
    return row?{rowCount:1,rows:[Object.fromEntries(fields.map(k=>[k,row[k]]))]}:{rowCount:0,rows:[]};
   }
   if(sql.startsWith('SELECT clock_timestamp'))return {rowCount:1,rows:[{observed_at:new Date(t0+2000)}]};
   throw Error('unexpected fixture SQL');
  }};
 }
 const persist=async(record,kind)=>{
  const f={issue:writeIssue,consume:writeAttempt,confirm:writeConfirm}[kind];
  const r={issue:readIssue,consume:readAttempt,confirm:readConfirm}[kind];
  const result=await f({client:client('writer',kind),record});
  if(result.accepted){const p=await r({client:client('reader',kind),record});assert.equal(p.exactMatch,true)}
  return result;
 };
 return {rows,trace,persist,client};
}
function updated(f,delta){return {...f,nowMs:t0+delta,dbObservedAt:stamp(delta),
 parentFacts:{...f.parentFacts,dbObservedAt:stamp(delta)},predecessorSnapshot:{...f.predecessorSnapshot,dbObservedAt:stamp(delta)}}}
async function issued(f,l){
 let otp,record;const r=await issue({...f,reserveIssuePermit:async v=>{record=v;return l.persist(v,'issue')},
  deliverOtp:async msg=>{otp=msg.text.match(/\b\d{8}\b/)[0];return {ok:true}}});
 return {otp,ticket:r.ticket,record,r};
}
test('successor OTP is unmounted by default',async()=>{
 const f=fixture();let calls=0;
 await assert.rejects(issue({...f,reserveIssuePermit:async()=>{calls++},deliverOtp:async()=>{calls++}}),/SUCCESSOR_RUNTIME_UNMOUNTED/);
 assert.equal(calls,0);
});
test('actual HMAC OTP composition uses the same ledger ports with distinct action and manifest, no grants',async t=>{
 enabled(t);const f=fixture(),l=ledger(),i=await issued(f,l);
 assert.match(i.ticket,/^b00106-successor-v4\./);
 assert.equal(i.record.snapshotSha256,successorAuthorizationManifest(f.authorizationManifest).manifestSha256);
 assert.equal(i.r.grantsExecution,false);
 let attempt;
 const result=await confirm({...updated(f,1000),ticket:i.ticket,otp:i.otp,reserveAttemptOnce:async r=>{attempt=r;return l.persist(r,'consume')}});
 assert.equal(result.ownerOtpCodeMatched,true);assert.equal(result.ownerApprovalRecorded,false);
 assert.equal(attempt.action,SUCCESSOR_ACTION);assert.equal(attempt.snapshotSha256,i.record.snapshotSha256);
 await l.persist(attempt,'confirm');
 const read=await readConsent({client:l.client('reader','confirm'),authorizationManifest:f.authorizationManifest,
 historicalReceiptSha256:f.historicalReceiptSha256,reviewEvidence:f.reviewEvidence});
 assert.equal(read.intent.successorId,f.authorizationManifest.successorId);
 assert.equal(read.intent.consentSha256,result.consentSha256);assert.equal(read.grantsExecution,false);
 assert.equal(read.independentDbAuthenticated,false);
 assert.equal(read.readerPrincipalAndLedgerGrantsChecked,true);
 assert.equal(l.rows.size,3);
 assert.ok(l.trace.filter(q=>q.sql.startsWith('INSERT')).every(q=>q.params[1]===SUCCESSOR_ACTION));
});
test('wrong OTP consumes exactly one attempt and never records confirmation',async t=>{
 enabled(t);const f=fixture(),l=ledger(),i=await issued(f,l);
 const base={...updated(f,1000),ticket:i.ticket,reserveAttemptOnce:r=>l.persist(r,'consume')};
 await assert.rejects(confirm({...base,otp:i.otp==='00000000'?'00000001':'00000000'}),/OTP_INVALID_ONE_SHOT_BURNED/);
 await assert.rejects(confirm({...base,otp:i.otp}),/ATTEMPT_NOT_UNIQUELY_RESERVED/);
 assert.equal(l.rows.has('attempts'),true);assert.equal(l.rows.has('confirmations'),false);
});
test('changed scope or historical purpose cannot spend the successor attempt',async t=>{
 enabled(t);const f=fixture(),l=ledger(),i=await issued(f,l);
 let calls=0;const base={...updated(f,1000),ticket:i.ticket,otp:i.otp,reserveAttemptOnce:async()=>{calls++;return {accepted:true,rowCount:1}}};
 for(const change of [
  {explicitAction:OLD},{ticket:i.ticket.replace('successor-v4','recovery-v1')},{ticket:i.ticket.replace('successor-v4','successor-v1')},{ticket:i.ticket.replace('successor-v4','successor-v2')},{ticket:i.ticket.replace('successor-v4','successor-v3')},
  {sessionToken:f.sessionToken+'changed'},{authorizationManifest:{...f.authorizationManifest,successorId:randomUUID()}},
  {parentFacts:{...base.parentFacts,bridgeStatus:'RUNNING'}},
  {reviewEvidence:{...f.reviewEvidence,reviewer:f.reviewEvidence.author}},
  {nowMs:t0+300000,dbObservedAt:stamp(300000),parentFacts:{...base.parentFacts,dbObservedAt:stamp(300000)},predecessorSnapshot:{...base.predecessorSnapshot,dbObservedAt:stamp(300000)}}
 ])await assert.rejects(confirm({...base,...change}),/B00106_/);
 await assert.rejects(oldConfirm(base),/RECOVERY_EXPLICIT_ACTION_REQUIRED/);
 await assert.rejects(oldIssue({...f}),/RECOVERY_EXPLICIT_ACTION_REQUIRED/);
 assert.equal(calls,0);
});
test('existing legacy ledger adapters reject new action; successor adapters reject historical action',async t=>{
 enabled(t);const f=fixture(),l=ledger(),i=await issued(f,l),n=l.trace.length;
 await assert.rejects(oldWriteIssue({client:l.client('writer','issue'),record:i.record}),/EXACT_ACTION/);
 await assert.rejects(oldReadIssue({client:l.client('reader','issue'),record:i.record}),/EXACT_ACTION/);
 await assert.rejects(writeIssue({client:l.client('writer','issue'),record:{...i.record,action:OLD}}),/EXACT_ACTION/);
 await assert.rejects(readIssue({client:l.client('reader','issue'),record:{...i.record,action:OLD}}),/EXACT_ACTION/);
 assert.equal(l.trace.length,n);
});
test('successor consent readback refuses old rows, changed manifest and invalid chronology',async t=>{
 enabled(t);const f=fixture(),l=ledger(),i=await issued(f,l);let a;
 await confirm({...updated(f,1000),ticket:i.ticket,otp:i.otp,reserveAttemptOnce:async r=>{a=r;return l.persist(r,'consume')}});
 await l.persist(a,'confirm');
 const base={authorizationManifest:f.authorizationManifest,historicalReceiptSha256:f.historicalReceiptSha256,
 reviewEvidence:f.reviewEvidence,dbObservedAt:stamp(2000),issue:l.rows.get('issues'),attempt:l.rows.get('attempts'),confirmation:l.rows.get('confirmations')};
 assert.equal(inspectConsent(base).exactLedgerBinding,true);
 assert.equal(inspectConsent({...base,dbObservedAt:stamp(86400000)}).exactLedgerBinding,true);
 assert.throws(()=>inspectB00106RecoveryConsent(base),/LEDGER_BINDING/);
 for(const change of [
  {issue:{...base.issue,action:OLD}},
  {authorizationManifest:{...f.authorizationManifest,successorId:randomUUID()}},
  {authorizationManifest:{...f.authorizationManifest,exclusionSha256:h('8')}},
  {confirmation:{...base.confirmation,consent_sha256:h('8')}},
  {dbObservedAt:stamp(500)}
 ])assert.throws(()=>inspectConsent({...base,...change}),/B00106_/);
});
