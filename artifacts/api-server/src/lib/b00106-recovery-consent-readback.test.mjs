import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BRIDGE} from './b00106-noeffect-reclaim.mjs';
import {POSTNATIVE_SOURCE} from './b00106-postnative-recovery.mjs';
import {inspectB00106RecoveryConsent as inspect,readB00106RecoveryConsent as read} from './b00106-recovery-consent-readback.mjs';
const h=x=>x.repeat(64),sha=x=>createHash('sha256').update(canonicalJson(x)).digest('hex');
const role='ai_task_b00106_owner_approval_reader_dev';
function fixture(){
 const reviewEvidence={headSha:'a'.repeat(40),ciHeadSha:'a'.repeat(40),author:'author-fixture',
 reviewer:'reviewer-fixture',reviewId:'1',state:'APPROVED',ciConclusion:'success',
 reviewedAt:'2026-12-13T00:00:00.000Z'};
 const common={job_id:B006_RECLAIM_BRIDGE,action:'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1',
 historical_receipt_sha256:h('b'),snapshot_sha256:h('c'),candidate_sha:reviewEvidence.headSha,
 review_evidence_sha256:sha(reviewEvidence),ticket_sha256:h('d'),issue_nonce_sha256:h('e')};
 const attempt={...common,consent_sha256:h('1'),otp_attempt_sha256:h('2'),
 attempted_at:'2026-12-13T00:02:00.000Z'};
 const {attempted_at,...rest}=attempt;
 return {issue:{...common,owner_session_sha256:h('f'),issued_at:'2026-12-13T00:01:00.000Z',
 expires_at:'2026-12-13T00:06:00.000Z',created_at:'2026-12-13T00:01:01.000Z'},
 attempt,confirmation:{...rest,confirmed_at:'2026-12-13T00:02:01.000Z'},
 checkpoint:{sourceCommit:POSTNATIVE_SOURCE,snapshotSha256:h('c'),
 historicalCustodianReceiptSha256:h('b'),dbObservedAt:'2026-12-13T00:02:02.000Z'},
 reviewEvidence,dbObservedAt:'2026-12-13T00:02:02.000Z'};
}
test('exact ledger binds confirmation without returning a claim, token, or execution authority',()=>{
 const f=fixture(),r=inspect(f);
 assert.equal(r.exactLedgerBinding,true);assert.equal(r.consentSha256,f.attempt.consent_sha256);
 assert.equal(r.grantsClaim,false);assert.equal(r.grantsExecution,false);assert.equal(r.grantsAck,false);
 assert.equal(r.independentDbAuthenticated,false);
 assert.equal(Object.hasOwn(r,'owner_session_sha256'),false);
});
for(const [name,change] of [
 ['missing confirmation',f=>delete f.confirmation],
 ['altered snapshot',f=>f.checkpoint.snapshotSha256=h('9')],
 ['old receipt mismatch',f=>f.checkpoint.historicalCustodianReceiptSha256=h('9')],
 ['wrong issue nonce',f=>f.attempt.issue_nonce_sha256=h('9')],
 ['mismatched attempt',f=>f.confirmation.otp_attempt_sha256=h('9')],
 ['mismatched consent',f=>f.confirmation.consent_sha256=h('9')],
 ['expired confirmation',f=>f.confirmation.confirmed_at=f.issue.expires_at],
 ['confirmation before attempt',f=>f.confirmation.confirmed_at=f.issue.created_at],
 ['confirmation after observation',f=>f.confirmation.confirmed_at='2026-12-13T00:03:00.000Z'],
 ['stale checkpoint',f=>f.checkpoint.dbObservedAt='2026-12-13T00:00:00.000Z'],
 ['different review',f=>f.reviewEvidence.reviewId='2'],
 ['self approval',f=>f.reviewEvidence.reviewer=f.reviewEvidence.author],
 ['failed CI',f=>f.reviewEvidence.ciConclusion='failure'],
 ['unknown row field',f=>f.confirmation.extra=true],
]){
 test('rejects '+name,()=>{const f=fixture();change(f);assert.throws(()=>inspect(f),/B00106_RECOVERY_CONSENT_READBACK_/);});
}
function clientFixture(f,{badPrincipal=false,badGrants=false,missing=false}={}){
 const statements=[];
 return {statements,async query(sql){
  statements.push(sql);
  if(sql.startsWith('BEGIN')||sql==='ROLLBACK')return {rowCount:0,rows:[]};
  if(sql.includes('FROM pg_roles'))return {rowCount:1,rows:[{actor:role,login:badPrincipal?'other':role,readonly:'on',tls:true,scoped:true}]};
  if(sql.includes('FROM pg_class'))return {rowCount:3,rows:Array.from({length:3},()=>({rls:true,sel:true,extra:badGrants}))};
  if(sql.includes('FROM ai_task_bridge.b00106_recovery_otp_issues'))return {rowCount:1,rows:[f.issue]};
  if(sql.includes('FROM ai_task_bridge.b00106_recovery_otp_attempts'))return {rowCount:1,rows:[f.attempt]};
  if(sql.includes('FROM ai_task_bridge.b00106_recovery_otp_confirmations'))return missing?{rowCount:0,rows:[]}:{rowCount:1,rows:[f.confirmation]};
  if(sql.startsWith('SELECT clock_timestamp()'))return {rowCount:1,rows:[{observed_at:new Date(f.dbObservedAt)}]};
  throw Error('unexpected fixture query');
 }};
}
test('reader verifies existing principal and all three records in one read-only transaction',async()=>{
 const f=fixture(),client=clientFixture(f),r=await read({client,checkpoint:f.checkpoint,reviewEvidence:f.reviewEvidence});
 assert.equal(r.readerPrincipalAndLedgerGrantsChecked,true);
 assert.equal(r.grantsClaim,false);
 assert.equal(client.statements[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.equal(client.statements.at(-1),'ROLLBACK');
 assert.ok(client.statements.every(sql=>/^(SELECT |BEGIN |ROLLBACK$)/.test(sql)));
});
for(const opts of [{badPrincipal:true},{badGrants:true},{missing:true}]){
 test('reader denies '+Object.keys(opts)[0]+' and rolls back',async()=>{
  const f=fixture(),client=clientFixture(f,opts);
  await assert.rejects(read({client,checkpoint:f.checkpoint,reviewEvidence:f.reviewEvidence}),/B00106_RECOVERY_CONSENT_READBACK_/);
  assert.equal(client.statements.at(-1),'ROLLBACK');
 });
}
