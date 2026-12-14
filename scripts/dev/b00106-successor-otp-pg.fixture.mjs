// Full local registry OTP composition. Real PostgreSQL rows, real HMAC and
// TLS, three independent DB principals. Google identity, review and mail
// delivery are explicit synthetic fixtures. No live runtime authority.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer,request} from 'node:http';
import {createB00106SuccessorOtpHandlers} from '../../artifacts/api-server/src/lib/b00106-recovery-owner-otp-http.mjs';
import {createB00106OwnerMailPort} from '../../artifacts/api-server/src/lib/b00106-owner-smtp-mail.mjs';
import {B006_BATCH,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B00106_PREDECESSOR_BRIDGE,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {SUCCESSOR_ACTION,SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {issueB00106SuccessorOwnerOtpFixture as issueOtp,confirmB00106SuccessorOwnerOtpFixtureOnce as confirmOtp}
 from '../../artifacts/api-server/src/lib/b00106-v2-owner-command-otp.mjs';
import {reserveB00106SuccessorIssueFixture as writeIssue,consumeB00106SuccessorAttemptFixture as writeAttempt,
 recordB00106SuccessorConfirmationFixture as writeConfirm,readB00106SuccessorIssueFixture as readIssue,
 readB00106SuccessorAttemptFixture as readAttempt,readB00106SuccessorConfirmationFixture as readConfirm}
 from '../../artifacts/api-server/src/lib/b00106-v2-action-ledger-port.mjs';
import {readB00106SuccessorConsentFixture as readConsent} from '../../artifacts/api-server/src/lib/b00106-recovery-consent-readback.mjs';
const DB='b00106_successor_registry_qa',ISSUER='ai_task_b00106_v2_owner_issuer_dev',
 READER='ai_task_b00106_owner_approval_reader_dev',WRITER='ai_task_b00106_consent_writer_dev';
const one=q=>{assert.equal(q.rowCount,1);return q.rows[0]};
const file=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8');
function exactReplace(s,old,next){assert.equal(s.split(old).length,2);return s.replace(old,next)}
export async function prepareSuccessorOtpRegistryFixture({admin,Client,dsn,successorId,reserveAfterConfirm}){
 assert.equal(typeof reserveAfterConfirm,'function');
 const p=one(await admin.query("SELECT current_database() AS db,current_user AS actor,session_user AS login,current_setting('cst.b00106_successor_fixture',true) AS marker,current_setting('server_version_num')::int AS version,(inet_server_addr()='127.0.0.1'::inet OR inet_server_addr() <<= '172.16.0.0/12'::inet) AS local"));
 assert.equal(process.env.NODE_ENV,'test');assert.equal(process.env.NODE_TEST_CONTEXT,'child-v8');
 assert.equal(process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY,'true');
 assert.equal(p.db,DB);assert.equal(p.actor,'postgres');assert.equal(p.login,'postgres');
 assert.equal(p.marker,'DISPOSABLE_REGISTRY_ONLY');assert.equal(p.local,true);
 assert.ok(p.version>=160000&&p.version<180000);
 const u=new URL(dsn);assert.equal(u.hostname,'127.0.0.1');assert.equal(u.pathname,'/'+DB);
 assert.equal(u.username,'postgres');assert.equal(u.password,'');
 const ca=process.env.B00106_SUCCESSOR_TEST_CA_PEM;
 assert.ok(typeof ca==='string'&&ca.includes('-----BEGIN CERTIFICATE-----'),'Disposable TLS CA required');
 process.env.APP_ENV='development';process.env.B00106_SUCCESSOR_OTP_FIXTURE_ENABLED='true';
 // Only the disposable database name/version fixture guards differ. Table,
 // constraint, FK, freshness trigger and policy DDL remain exactly the tested
 // reviewed files. The hosted branch of the candidate is not changed.
 await admin.query(`CREATE ROLE ${ISSUER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 1;
 CREATE ROLE ${READER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 1;
 CREATE ROLE ${WRITER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT 2;
 GRANT USAGE ON SCHEMA ai_task_bridge TO ${ISSUER},${READER},${WRITER}`);
 let baseline=file('b00106-recovery-action-ledger-fixture.sql');
 baseline=exactReplace(baseline,"'b00106_recovery_qa','b00106_recovery_qa_expiry'","'"+DB+"'");
 baseline=exactReplace(baseline,"NOT BETWEEN 170000 AND 179999","NOT BETWEEN 160000 AND 179999");
 await admin.query("SET cst.b00106_recovery_fixture='DISPOSABLE_PG17_ONLY'");
 await admin.query(baseline);
 let candidate=file('b00106-successor-action-ledger-review-candidate.sql');
 candidate=exactReplace(candidate,"current_database()='b00106_recovery_qa'","current_database()='"+DB+"'");
 await admin.query("SET cst.b00106_successor_ledger_fixture='DISPOSABLE_ONLY'");
 await admin.query(candidate);
 const v1='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1';
 const h=x=>x.repeat(64);
 const issueV1="INSERT INTO ai_task_bridge.b00106_recovery_otp_issues(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,owner_session_sha256,issued_at,expires_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,statement_timestamp()-interval '6 minutes',statement_timestamp()-interval '1 minute',statement_timestamp()-interval '5 minutes')";
 await admin.query(issueV1,[PARENT,v1,h('1'),h('2'),'c'.repeat(40),h('3'),h('4'),h('5'),h('6')]);
 const oldHash=async()=>one(await admin.query("SELECT encode(sha256(convert_to(to_jsonb(i)::text,'UTF8')),'hex') AS h FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE job_id=$1 AND action=$2",[PARENT,v1])).h;
 const retry=file('b00106-successor-otp-reissue-review-candidate.sql');
 await assert.rejects(admin.query(retry),/SUCCESSOR_OTP_REISSUE_EXPLICIT_GATE_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("SET cst.b00106_successor_otp_reissue_fixture='DISPOSABLE_ONLY'");
 // First prove a still-live V1 cannot authorize a second issue. Test-only clock fixture.
 await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_issues SET issued_at=statement_timestamp()-interval '1 second',expires_at=statement_timestamp()+interval '299 seconds',created_at=statement_timestamp() WHERE action=$1",[v1]);
 await assert.rejects(admin.query(retry),/SUCCESSOR_OTP_REISSUE_UNUSED_EXPIRED_V1_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_issues SET issued_at=statement_timestamp()-interval '6 minutes',expires_at=statement_timestamp()-interval '1 minute',created_at=statement_timestamp()-interval '5 minutes' WHERE action=$1",[v1]);
 const preservedV1=await oldHash();
 await admin.query(retry);assert.equal(await oldHash(),preservedV1);
 await assert.rejects(admin.query(retry),/SUCCESSOR_OTP_REISSUE_LEDGER_LAYOUT_CHANGED/);await admin.query('ROLLBACK');
 // Model the exact second incident: V2 correctly confirmed, never reserved.
 // Only the disposable fixture moves timestamps to simulate elapsed time.
 const v2='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V2';
 const oldCommon=[PARENT,v2,h('7'),h('8'),'d'.repeat(40),h('9'),h('a'),h('b')];
 await admin.query("INSERT INTO ai_task_bridge.b00106_recovery_otp_issues(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,owner_session_sha256,issued_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,statement_timestamp()-interval '1 second',statement_timestamp()+interval '299 seconds')",[...oldCommon,h('c')]);
 const oldCols='(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,consent_sha256,otp_attempt_sha256)';
 const oldValues=' VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)';
 for(const t of ['attempts','confirmations'])await admin.query('INSERT INTO ai_task_bridge.b00106_recovery_otp_'+t+oldCols+oldValues,[...oldCommon,h('d'),h('e')]);
 const migrateV3=file('b00106-successor-otp-v3-review-candidate.sql');
 await assert.rejects(admin.query(migrateV3),/SUCCESSOR_OTP_REISSUE_EXPLICIT_GATE_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("SET cst.b00106_successor_otp_v3_fixture='DISPOSABLE_ONLY'");
 await assert.rejects(admin.query(migrateV3),/SUCCESSOR_OTP_V3_EXPIRED_CONFIRMED_V2_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_issues SET issued_at=issued_at-interval '10 minutes',expires_at=expires_at-interval '10 minutes',created_at=created_at-interval '10 minutes' WHERE action=$1",[v2]);
 await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_attempts SET attempted_at=attempted_at-interval '10 minutes' WHERE action=$1",[v2]);
 await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_confirmations SET confirmed_at=confirmed_at-interval '10 minutes' WHERE action=$1",[v2]);
 const preservedV2=async()=>Promise.all(['issues','attempts','confirmations'].map(async table=>one(await admin.query("SELECT encode(sha256(convert_to(to_jsonb(x)::text,'UTF8')),'hex') AS h FROM ai_task_bridge.b00106_recovery_otp_"+table+" x WHERE job_id=$1 AND action=$2",[PARENT,v2])).h));
 const v2Digests=await preservedV2();
 await admin.query(migrateV3);assert.equal(await oldHash(),preservedV1);assert.deepEqual(await preservedV2(),v2Digests);
 await assert.rejects(admin.query(migrateV3),/SUCCESSOR_OTP_REISSUE_LEDGER_LAYOUT_CHANGED/);await admin.query('ROLLBACK');
 console.log('V1_V2_HISTORICAL_ROWS_PRESERVED_V3_MIGRATION=PASS');
 async function connectRole(role){
  const x=new URL(dsn);x.username=role;
  const c=new Client({connectionString:x.href,ssl:{ca,rejectUnauthorized:true,servername:'localhost'},connectionTimeoutMillis:5000,query_timeout:15000});
  await c.connect();
  try{
   const state=one(await c.query("SELECT current_user AS actor,session_user AS login,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls"));
   assert.deepEqual(state,{actor:role,login:role,tls:true});
   return c;
  }catch(e){await c.end();throw e}
 }
 async function withRole(role,fn){const c=await connectRole(role);try{return await fn(c)}finally{await c.end()}}
 const context=async()=>{
  const parentFacts=one(await admin.query(SUCCESSOR_PARENT_FACTS_SQL,[B006_BATCH,'B001-06',PARENT])).facts;
  const predecessorSnapshot=one(await admin.query(B00106_PREDECESSOR_SQL,[B006_BATCH,'B001-05',B00106_PREDECESSOR_BRIDGE])).snapshot;
  parentFacts.dbObservedAt=new Date(parentFacts.dbObservedAt).toISOString();
  predecessorSnapshot.dbObservedAt=new Date(predecessorSnapshot.dbObservedAt).toISOString();
  return {parentFacts,predecessorSnapshot,dbObservedAt:parentFacts.dbObservedAt,nowMs:Date.parse(parentFacts.dbObservedAt)};
 };
 const initial=await context(),candidateSha='a'.repeat(40);
 const predecessor=inspectB00106SuccessorPredecessor(initial.predecessorSnapshot);
 const reviewEvidence={headSha:candidateSha,ciHeadSha:candidateSha,author:'fixture-author',reviewer:'fixture-independent-reviewer',
  reviewId:'12345',state:'APPROVED',ciConclusion:'success',reviewedAt:new Date(initial.nowMs-1000).toISOString()};
 const authorizationManifest={successorId,candidateSha,reviewEvidenceSha256:evidenceHash(reviewEvidence),
  parentRowSha256:initial.parentFacts.parentRowSha256,historySha256:initial.parentFacts.historySha256,
  oldFenceSha256:initial.parentFacts.oldFenceSha256,predecessorAcceptanceSha256:predecessor.acceptanceSha256,
  exclusionSha256:evidenceHash('DISPOSABLE_TEST_ONLY_EXCLUSION'),action:SUCCESSOR_ACTION};
 const base={authorizationManifest,reviewEvidence,historicalReceiptSha256:evidenceHash('DISPOSABLE_TEST_HISTORICAL_RECEIPT'),
  user:{id:1,role:'super_admin',companyId:'default',email:'fixture-owner@example.invalid',authSource:'supabase_google_identity',
   authSupabaseId:randomUUID(),authVerifiedAt:initial.nowMs-1000},sessionToken:['fixtureHeader'.repeat(4),'fixturePayload'.repeat(4),'fixtureSignature'.repeat(4)].join('.'),
  env:{NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'fixture-only-session-secret-never-hosted'},
  secretBase64url:randomBytes(32).toString('base64url'),explicitAction:SUCCESSOR_ACTION};
 let code,deliveries=0,portCalls=0,mailFactoryUnavailable=true;
 const env={...base.env,B00106_SUCCESSOR_OTP_HTTP_ENABLED:'true',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
  B00106_OWNER_CSRF_SECRET_BASE64URL:randomBytes(32).toString('base64url')};
 const googleAccessToken='fixture-provider-token-never-hosted',token=base.sessionToken;
 const ports={candidateSha,secretBase64url:base.secretBase64url,preflightLedger:async()=>true,
  withIssuer:()=>connectRole(ISSUER),withConsentWriter:()=>connectRole(WRITER),withReader:()=>connectRole(READER),
  reserveHttpAttemptOnce:async()=>true,readCurrentReview:async()=>reviewEvidence,
  reserveConfirmedSuccessor:async()=>{
   const readback=await withRole(READER,c=>readConsent({client:c,authorizationManifest,historicalReceiptSha256:base.historicalReceiptSha256,reviewEvidence}));
   return reserveAfterConfirm(readback);
  },
  readCurrentSnapshot:async()=>({...await context(),authorizationManifest,historicalReceiptSha256:base.historicalReceiptSha256}),
  deliverOwnerOtp:async({owner})=>mailFactoryUnavailable?null:createB00106OwnerMailPort({purpose:'successor',verifiedOwnerEmail:owner.verifiedOwnerEmail,
   env:{...env,SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',SMTP_USER:'sender@example.invalid',SMTP_FROM:'sender@example.invalid',SMTP_PASS:'synthetic-only'},
   // Exercise the actual SMTP adapter and its exact subject/body/recipient checks.
   // Only the transport network is simulated.
   createTransport:()=>({sendMail:async message=>{
    assert.equal(message.to,base.user.email);assert.equal(message.subject,'OTP successor khusus B001-06 CST-DEV');
    code=message.text.match(/\b\d{8}\b/)?.[0];assert.equal(code?.length,8);deliveries++;
    return {accepted:[base.user.email],rejected:[]}
   }})})};
 const opts={env,getPorts:async()=>{portCalls++;return ports},verifyOwner:async({req,googleAccessToken:provided})=>{
  assert.equal(provided,googleAccessToken);
  return {verifiedGoogleOwner:true,googleIdentityProof:{verifiedGoogleOwner:true},user:req.user,
   verifiedOwnerEmail:req.user.email,sessionToken:token};
 }};
 const handlers=createB00106SuccessorOtpHandlers(opts);
 const off=createB00106SuccessorOtpHandlers({...opts,env:{...env,B00106_SUCCESSOR_OTP_HTTP_ENABLED:'false'}});
 // Real loopback HTTP, actual handler and actual TLS ledger ports. Only the
 // signed-session/provider identity and SMTP delivery are synthetic.
 const server=createServer(async(req,res)=>{
  try{
   const [_,mode,phase]=req.url.split('/');
   if(!['on','off'].includes(mode)||!['status','issue','confirm'].includes(phase)){res.writeHead(404);res.end();return}
   if(req.headers.authorization==='Bearer '+token)req.user=base.user;
   const chunks=[];let size=0;
   for await(const chunk of req){size+=chunk.length;if(size>16384)throw Error('fixture body limit');chunks.push(chunk)}
   req.body=chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):undefined;
   const response={set:(k,v)=>res.setHeader(k,v),status:n=>{res.statusCode=n;return response},
    json:v=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(v));return response}};
   await (mode==='off'?off:handlers)[phase](req,response);
  }catch{if(!res.headersSent)res.writeHead(500);res.end()}
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 const call=(phase,body,{mode='on',origin='https://dev-ai-task.cstlogistic.co.id',auth=token,csrf}={})=>new Promise((resolve,reject)=>{
  const data=body===undefined?undefined:JSON.stringify(body);
  const req=request({hostname:'127.0.0.1',port:server.address().port,path:'/'+mode+'/'+phase,
   method:phase==='status'?'GET':'POST',headers:{Host:'dev-ai-task.cstlogistic.co.id',Origin:origin,Authorization:'Bearer '+auth,
   ...(csrf?{'x-b00106-successor-csrf':csrf}:{}),...(data?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}:{})}},
   res=>{const chunks=[];res.on('data',b=>chunks.push(b));res.on('error',reject);res.on('end',()=>{try{resolve({status:res.statusCode,data:JSON.parse(Buffer.concat(chunks).toString())})}catch(e){reject(e)}})});
  req.on('error',reject);req.end(data);
 });
 let matched;
 try{
  assert.equal((await call('status',undefined,{mode:'off'})).status,404);assert.equal(portCalls,0);
  assert.equal((await call('status',undefined,{auth:'invalid'})).status,403);
  const ready=await call('status');assert.equal(ready.status,200);assert.equal(ready.data.action,SUCCESSOR_ACTION);
  assert.equal(ready.data.configured,true);const csrf=ready.data.csrf;
  const body={csrf,googleAccessToken,explicitAction:SUCCESSOR_ACTION};
  assert.equal((await call('issue',body,{origin:'https://wrong.invalid',csrf})).status,403);
  assert.equal((await call('issue',{...body,explicitAction:'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'},{csrf})).status,403);
  assert.equal((await call('issue',{...body,candidateSha},{csrf})).status,403);
  const rejectedFactory=await call('issue',body,{csrf});assert.equal(rejectedFactory.status,409);
  assert.equal((await admin.query("SELECT count(*)::int AS n FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=$1",[SUCCESSOR_ACTION])).rows[0].n,0);
  assert.equal(deliveries,0);mailFactoryUnavailable=false;
  const issued=await call('issue',body,{csrf});assert.equal(issued.status,202,issued.data.error);
  assert.match(issued.data.ticket,/^b00106-successor-v3\./);assert.equal(deliveries,1);
  assert.equal((await call('issue',body,{csrf})).status,409);
  const confirmation={...body,ticket:issued.data.ticket,otp:code};
  assert.equal((await call('confirm',confirmation,{csrf:'wrong'})).status,403);
  const confirmed=await call('confirm',confirmation,{csrf});assert.equal(confirmed.status,200,confirmed.data.error);
  matched=confirmed.data;assert.equal(matched.ownerOtpCodeMatched,true);
  assert.equal(matched.ownerApprovalRecorded,false,'fixture is not live approval');
  assert.equal(matched.fixtureConfirmationReadback,true);
  assert.equal(matched.successorReserved,true);assert.equal(matched.reservationPending,false);
  assert.equal((await call('confirm',confirmation,{csrf})).status,409);
 }finally{await new Promise(resolve=>server.close(resolve))}
 const readback=await withRole(READER,c=>readConsent({client:c,authorizationManifest,
  historicalReceiptSha256:base.historicalReceiptSha256,reviewEvidence}));
 assert.equal(readback.readerPrincipalAndLedgerGrantsChecked,true);
 assert.equal(readback.intent.successorId,successorId);
 assert.equal(readback.intent.consentSha256,matched.consentSha256);
 const counts=one(await admin.query("SELECT (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_issues) AS issues,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_attempts) AS attempts,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_confirmations) AS confirmations"));
 assert.deepEqual(counts,{issues:3,attempts:2,confirmations:2});
 assert.deepEqual(await preservedV2(),v2Digests);
 assert.equal(await oldHash(),preservedV1);
 assert.equal((await admin.query("SELECT count(*)::int AS n FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE action=$1",[v1])).rows[0].n,0);
 const oldAttempt="INSERT INTO ai_task_bridge.b00106_recovery_otp_attempts(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,consent_sha256,otp_attempt_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
 await assert.rejects(withRole(ISSUER,c=>c.query(oldAttempt,[PARENT,v1,h('1'),h('2'),'c'.repeat(40),h('3'),h('4'),h('5'),h('7'),h('8')])),e=>['42501','23514'].includes(e.code));
 await assert.rejects(withRole(ISSUER,c=>c.query(oldAttempt,[...oldCommon,h('d'),h('e')])),e=>['42501','23514'].includes(e.code));
 console.log('V1_V2_PRESERVED_V3_ONE_SHOT_AND_AUTO_RESERVE=PASS; actual SMTP adapter; no historical overwrite');
 console.log('SUCCESSOR_REAL_HTTP_TLS_OTP_LEDGER=PASS; loopback HTTP, three separate principals; V1/V2 preserved; V3 1 issue/attempt/confirmation and automatic reservation; real SMTP adapter with mock transport and identity; no hosted data');
 return readback;
}
