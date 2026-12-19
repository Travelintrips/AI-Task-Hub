import {requireReplacementReissueLayout,replacementOtpPolicy} from '../../artifacts/api-server/src/lib/b00106-replacement-reissue-policy.mjs';
// Full local registry OTP composition. Real PostgreSQL rows, real HMAC and
// TLS, three independent DB principals. Google identity, review and mail
// delivery are explicit synthetic fixtures. No live runtime authority.
import assert from 'node:assert/strict';
import {compareV4Ledger} from './b00106-automated-ledger.mjs';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer,request} from 'node:http';
import {createB00106SuccessorOtpHandlers} from '../../artifacts/api-server/src/lib/b00106-recovery-owner-otp-http.mjs';
import {readB00106SuccessorGenerationState,readB00106ReplacementGenerationState} from '../../artifacts/api-server/src/lib/b00106-recovery-runtime-ports.mjs';
import {createB00106OwnerMailPort} from '../../artifacts/api-server/src/lib/b00106-owner-smtp-mail.mjs';
import {B006_BATCH,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {B00106_PREDECESSOR_BRIDGE,B00106_PREDECESSOR_SQL,inspectB00106SuccessorPredecessor}
 from '../../artifacts/api-server/src/lib/b00106-successor-predecessor.mjs';
import {B006_RECLAIM_BRIDGE as PARENT} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
import {REPLACEMENT_ACTION,REPLACEMENT_ID} from '../../artifacts/api-server/src/lib/b00106-replacement-generation.mjs';
import {SUCCESSOR_ACTION,SUCCESSOR_PARENT_FACTS_SQL} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {issueB00106SuccessorOwnerOtpFixture as issueOtp,confirmB00106SuccessorOwnerOtpFixtureOnce as confirmOtp}
 from '../../artifacts/api-server/src/lib/b00106-v2-owner-command-otp.mjs';
import {reserveB00106SuccessorIssueFixture as writeIssue,consumeB00106SuccessorAttemptFixture as writeAttempt,
 recordB00106SuccessorConfirmationFixture as writeConfirm,readB00106SuccessorIssueFixture as readIssue,
 readB00106SuccessorAttemptFixture as readAttempt,readB00106SuccessorConfirmationFixture as readConfirm}
 from '../../artifacts/api-server/src/lib/b00106-v2-action-ledger-port.mjs';
import {readB00106SuccessorConsentFixture as readConsent} from '../../artifacts/api-server/src/lib/b00106-recovery-consent-readback.mjs';
import {reserveReplacementDisposableFixture} from './b00106-replacement-reservation.fixture.mjs';
import {replacementArchiveFixture} from '../../artifacts/api-server/src/lib/b00106-replacement-test-fixture.mjs';
import {issueB00106ReplacementOwnerOtpFixture as replacementIssue,confirmB00106ReplacementOwnerOtpFixtureOnce as replacementConfirm}
 from '../../artifacts/api-server/src/lib/b00106-v2-owner-command-otp.mjs';
import {reserveB00106ReplacementIssueFixture as replacementWriteIssue,consumeB00106ReplacementAttemptFixture as replacementWriteAttempt,
 recordB00106ReplacementConfirmationFixture as replacementWriteConfirm,readB00106ReplacementIssueFixture as replacementReadIssue,
 readB00106ReplacementAttemptFixture as replacementReadAttempt,readB00106ReplacementConfirmationFixture as replacementReadConfirm}
 from '../../artifacts/api-server/src/lib/b00106-v2-action-ledger-port.mjs';
import {readB00106ReplacementConsentFixture} from '../../artifacts/api-server/src/lib/b00106-recovery-consent-readback.mjs';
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
 // Seed only the known expired, unconfirmed historical V3 incident in
 // the marked disposable registry. The actual V4 migration pins live
 // row digests; this local fixture verifies its exact DDL and guards.
 const v3='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V3';
 await admin.query(issueV1,[PARENT,v3,h('f'),h('1'),'e'.repeat(40),h('2'),h('3'),h('7'),h('4')]);
 const historicalV3=async()=>one(await admin.query("SELECT encode(sha256(convert_to(to_jsonb(i)::text,'UTF8')),'hex') AS h FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE job_id=$1 AND action=$2",[PARENT,v3])).h;
 const v3Digest=await historicalV3();
 const migrateV4=file('b00106-successor-otp-v4-review-candidate.sql');
 await assert.rejects(admin.query(migrateV4),/SUCCESSOR_OTP_REISSUE_EXPLICIT_GATE_REQUIRED/);await admin.query('ROLLBACK');
 await admin.query("SET cst.b00106_successor_otp_v4_fixture='DISPOSABLE_ONLY'");
 await admin.query(migrateV4);
 assert.equal(await historicalV3(),v3Digest);assert.equal(await oldHash(),preservedV1);assert.deepEqual(await preservedV2(),v2Digests);
 await assert.rejects(admin.query(migrateV4),/SUCCESSOR_OTP_REISSUE_LEDGER_LAYOUT_CHANGED/);await admin.query('ROLLBACK');
 console.log('V1_V2_V3_PRESERVED_V4_SCHEMA=PASS');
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
 let code,deliveries=0,portCalls=0,mailFactoryUnavailable=true,readbackUnavailable=false,mailTransportUnavailable=false,receipt;
 const env={...base.env,B00106_SUCCESSOR_OTP_HTTP_ENABLED:'true',AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED:'false',
  B00106_OWNER_CSRF_SECRET_BASE64URL:randomBytes(32).toString('base64url')};
 const googleAccessToken='fixture-provider-token-never-hosted',token=base.sessionToken;
 const ports={candidateSha,secretBase64url:base.secretBase64url,preflightLedger:async()=>true,
  withIssuer:()=>connectRole(ISSUER),withConsentWriter:()=>connectRole(WRITER),
  withReader:()=>{if(readbackUnavailable)throw Error('SYNTHETIC_READER_INTERRUPTED_AFTER_COMMIT');return connectRole(READER)},
  readLedgerState:()=>withRole(READER,c=>readB00106SuccessorGenerationState(c)),
  reserveHttpAttemptOnce:async()=>true,readCurrentReview:async()=>reviewEvidence,
  reserveConfirmedSuccessor:async()=>{
   const readback=await withRole(READER,c=>readConsent({client:c,authorizationManifest,historicalReceiptSha256:base.historicalReceiptSha256,reviewEvidence}));
   receipt=await reserveAfterConfirm(readback);return receipt;
  },
  readConfirmedSuccessorReservation:async()=>receipt??null,
  readCurrentSnapshot:async()=>({...await context(),authorizationManifest,historicalReceiptSha256:base.historicalReceiptSha256}),
  deliverOwnerOtp:async({owner})=>mailFactoryUnavailable?null:createB00106OwnerMailPort({purpose:'successor',verifiedOwnerEmail:owner.verifiedOwnerEmail,
   env:{...env,SMTP_HOST:'smtp.hostinger.com',SMTP_PORT:'465',SMTP_USER:'sender@example.invalid',SMTP_FROM:'sender@example.invalid',SMTP_PASS:'synthetic-only'},
   // Exercise the actual SMTP adapter and its exact subject/body/recipient checks.
   // Only the transport network is simulated.
   createTransport:()=>({sendMail:async message=>{
    assert.equal(message.to,base.user.email);assert.equal(message.subject,'OTP successor khusus B001-06 CST-DEV');
    if(mailTransportUnavailable)throw Error('SYNTHETIC_SMTP_UNAVAILABLE');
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
  // Expiry projection is strictly test-only: the database was created
  // for this integration test above and no hosted DSN is accepted.
  // Shift synthetic timestamps oldest-first to emulate elapsed wall time
  // without waiting five minutes per case. Never remove an audit row.
  async function elapsedFixture(){
   assert.equal(process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY,'true');
   const marker=one(await admin.query("SELECT current_database() AS name,current_setting('cst.b00106_successor_fixture',true) AS marker"));
   assert.deepEqual(marker,{name:DB,marker:'DISPOSABLE_REGISTRY_ONLY'});
   const r=await admin.query("SELECT issue_nonce_sha256 FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=$1 ORDER BY issued_at",[SUCCESSOR_ACTION]);
   for(const x of r.rows){
    await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_issues SET issued_at=issued_at-interval '6 minutes',expires_at=expires_at-interval '6 minutes',created_at=created_at-interval '6 minutes' WHERE action=$1 AND issue_nonce_sha256=$2",[SUCCESSOR_ACTION,x.issue_nonce_sha256]);
    await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_attempts SET attempted_at=attempted_at-interval '6 minutes' WHERE action=$1 AND issue_nonce_sha256=$2",[SUCCESSOR_ACTION,x.issue_nonce_sha256]);
   }
   const status=await call('status');
   assert.equal(status.status,200);assert.equal(status.data.configured,true);assert.equal(status.data.issueAlreadyReserved,false);assert.equal(status.data.retryAfterExpiry,false);
   assert.equal(status.data.previousGenerations,r.rowCount);
  }
  // Exercise the actual scoped insert adapter below HTTP admission. The
  // database itself must reject a different active generation or a new
  // generation after correct confirmation. All inputs are synthetic.
  async function databaseRejectsAnotherIssue(){
   const t=Date.now()-1000;
   const hash=()=>randomBytes(32).toString('hex');
   const record={jobId:PARENT,action:SUCCESSOR_ACTION,historicalReceiptSha256:base.historicalReceiptSha256,
    snapshotSha256:evidenceHash(authorizationManifest),candidateSha,reviewEvidenceSha256:evidenceHash(reviewEvidence),
    ownerSessionSha256:hash(),ticketSha256:hash(),issueNonceSha256:hash(),
    issuedAt:new Date(t).toISOString(),expiresAt:new Date(t+300000).toISOString()};
   const before=await ports.readLedgerState();
   await assert.rejects(withRole(ISSUER,c=>writeIssue({client:c,record})),/DATABASE_REJECTED_NO_RETRY/);
   assert.equal((await ports.readLedgerState()).total_issues,before.total_issues);
  }
  async function activeCannotReissue(){
   const status=await call('status');
   assert.equal(status.status,200);assert.equal(status.data.issueAlreadyReserved,true);
   assert.equal(status.data.retryAfterExpiry,true);
   assert.ok(Date.parse(status.data.activeExpiresAt)>Date.now());
   assert.equal((await call('issue',body,{csrf})).status,409);
  }
  readbackUnavailable=true;
  const interrupted=await call('issue',body,{csrf});assert.equal(interrupted.status,409);assert.match(interrupted.data.error,/RECOVERY_ISSUE_RESERVATION_UNAVAILABLE/);
  readbackUnavailable=false;
  assert.equal(deliveries,0);
  await activeCannotReissue();await databaseRejectsAnotherIssue();await elapsedFixture();
  console.log('OTP_V4_COMMIT_THEN_READER_FAILURE_RECOVERABLE_AND_DB_ACTIVE_GUARD=PASS');
  mailTransportUnavailable=true;
  const smtpFailure=await call('issue',body,{csrf});assert.equal(smtpFailure.status,409);
  mailTransportUnavailable=false;assert.equal(deliveries,0);
  await activeCannotReissue();await elapsedFixture();
  console.log('OTP_V4_SMTP_FAILURE_RECOVERABLE=PASS');
  // The server delivered, but emulate a lost client response by discarding
  // its ticket. The only admissible recovery is a new expired generation.
  const lostResponse=await call('issue',body,{csrf});assert.equal(lostResponse.status,202);
  const lostTicket=lostResponse.data.ticket,lostCode=code;
  await activeCannotReissue();await elapsedFixture();
  console.log('OTP_V4_LOST_RESPONSE_RECOVERABLE=PASS');
  const wrong=await call('issue',body,{csrf});assert.equal(wrong.status,202);
  const wrongCode=code==='00000000'?'00000001':'00000000';
  assert.equal((await call('confirm',{...body,ticket:wrong.data.ticket,otp:wrongCode},{csrf})).status,409);
  assert.equal((await call('confirm',{...body,ticket:wrong.data.ticket,otp:code},{csrf})).status,409);
  await activeCannotReissue();await elapsedFixture();
  console.log('OTP_V4_WRONG_CODE_ONE_SHOT_AND_EXPIRY_RECOVERY=PASS');
  const issued=await call('issue',body,{csrf});assert.equal(issued.status,202,issued.data.error);
  assert.equal((await call('confirm',{...body,ticket:lostTicket,otp:lostCode},{csrf})).status,409);
  assert.match(issued.data.ticket,/^b00106-successor-v4\./);assert.equal(deliveries,3);
  assert.equal((await call('issue',body,{csrf})).status,409);
  const confirmation={...body,ticket:issued.data.ticket,otp:code};
  assert.equal((await call('confirm',confirmation,{csrf:'wrong'})).status,403);
  const confirmed=await call('confirm',confirmation,{csrf});assert.equal(confirmed.status,200,confirmed.data.error);
  matched=confirmed.data;assert.equal(matched.ownerOtpCodeMatched,true);
  assert.equal(matched.ownerApprovalRecorded,false,'fixture is not live approval');
  assert.equal(matched.fixtureConfirmationReadback,true);
  assert.equal(matched.successorReserved,true);assert.equal(matched.reservationPending,false);
  assert.equal((await call('confirm',confirmation,{csrf})).status,409);
  assert.equal((await call('issue',body,{csrf})).status,409);
  const done=await call('status');assert.equal(done.data.confirmationRecorded,true);assert.equal(done.data.successorReserved,true);assert.equal(done.data.configured,false);
  await databaseRejectsAnotherIssue();
  console.log('OTP_V4_DB_REISSUE_AFTER_CONFIRMATION_DENIED=PASS');
 }finally{await new Promise(resolve=>server.close(resolve))}
 const readback=await withRole(READER,c=>readConsent({client:c,authorizationManifest,
  historicalReceiptSha256:base.historicalReceiptSha256,reviewEvidence}));
 assert.equal(readback.readerPrincipalAndLedgerGrantsChecked,true);
 assert.equal(readback.intent.successorId,successorId);
 assert.equal(readback.intent.consentSha256,matched.consentSha256);
 // Read the real synthetic reservation through the dedicated TLS reader.
 // The comparison must select the confirmed nonce among older generations.
 const payload=one(await admin.query("SELECT payload FROM ai_task_bridge.job_events WHERE job_id=$1 AND kind='B00106_SUCCESSOR_RESERVED'",[successorId])).payload;
 const scope={successorId,originalCandidateSha:candidateSha,originalReservationSha256:evidenceHash(payload),
   originalAuthorizationManifestSha256:readback.manifestSha256,originalConfirmationRecordSha256:readback.confirmationRecordSha256};
 const audit={scope,reservation:payload,reviewEvidence};
 await withRole(READER,async c=>{
   const result=await compareV4Ledger(c,audit);
   assert.equal(result.confirmationRecordSha256,readback.confirmationRecordSha256);
   assert.deepEqual(Object.keys(result).sort(),['confirmationRecordSha256','observedAt']);
   await assert.rejects(compareV4Ledger(c,{...audit,scope:{...scope,originalConfirmationRecordSha256:h('0')}}),/RESERVATION_CHANGED/);
   await assert.rejects(compareV4Ledger(c,{...audit,reservation:{...payload,consentSha256:h('0')}}),/RESERVATION_CHANGED/);
   assert.equal((await c.query('SELECT 1')).rowCount,1);
 });
 await withRole(ISSUER,c=>assert.rejects(compareV4Ledger(c,audit),/AUTO_LEDGER_PRINCIPAL/));
 console.log('B00106_AUTOMATED_V4_LEDGER_TLS=PASS; original confirmation only, digest drift and issuer rejected');
 const counts=one(await admin.query("SELECT (SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_issues) AS issues,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_attempts) AS attempts,(SELECT count(*)::int FROM ai_task_bridge.b00106_recovery_otp_confirmations) AS confirmations"));
 assert.deepEqual(counts,{issues:8,attempts:3,confirmations:2});
 assert.equal(await historicalV3(),v3Digest);
 assert.deepEqual(await preservedV2(),v2Digests);
 assert.equal(await oldHash(),preservedV1);
 assert.equal((await admin.query("SELECT count(*)::int AS n FROM ai_task_bridge.b00106_recovery_otp_confirmations WHERE action=$1",[v1])).rows[0].n,0);
 const oldAttempt="INSERT INTO ai_task_bridge.b00106_recovery_otp_attempts(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,consent_sha256,otp_attempt_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
 await assert.rejects(withRole(ISSUER,c=>c.query(oldAttempt,[PARENT,v1,h('1'),h('2'),'c'.repeat(40),h('3'),h('4'),h('5'),h('7'),h('8')])),e=>['42501','23514'].includes(e.code));
 await assert.rejects(withRole(ISSUER,c=>c.query(oldAttempt,[...oldCommon,h('d'),h('e')])),e=>['42501','23514'].includes(e.code));
 // The schema experiment is rolled back before returning to the V4 lifecycle.
 // No hosted project, new roles, permissions, or actual OTP issuance involved.
 const replacementSql=file('b00106-replacement-otp-ledger-cstdev-review-apply.sql');
 const replacementRollback=file('b00106-replacement-otp-ledger-cstdev-review-rollback.sql');
 await assert.rejects(admin.query(replacementSql),/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
 const ledgerDigest=async(excludeReplacement=false)=>{
  const digests=[];
  for(const t of ['issues','attempts','confirmations'])digests.push(one(await admin.query(
   "SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text),'[]'::jsonb)::text,'UTF8')),'hex') AS h FROM ai_task_bridge.b00106_recovery_otp_"+t+" x"+(excludeReplacement?" WHERE action <> $1":""),excludeReplacement?[REPLACEMENT_ACTION]:[])).h);
  return digests;
 };
 const beforeReplacement=await ledgerDigest();
 await admin.query('BEGIN');
 try{
  await admin.query("SET LOCAL cst.b00106_replacement_otp_fixture='DISPOSABLE_ONLY'");
  await withRole(READER,async c=>{
   await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
   try{
    await c.query('SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues');
    await admin.query('SAVEPOINT ledger_lock');
    await assert.rejects(admin.query(replacementSql),e=>e.code==='55P03');
    await admin.query('ROLLBACK TO SAVEPOINT ledger_lock');
   }finally{await c.query('ROLLBACK')}
  });
  await admin.query(replacementSql);
  await admin.query('SAVEPOINT apply_replay');
  await assert.rejects(admin.query(replacementSql),/REPLACEMENT_OTP_LEDGER_LAYOUT_CHANGED/);
  await admin.query('ROLLBACK TO SAVEPOINT apply_replay');
  await admin.query(replacementRollback);
  await admin.query('SAVEPOINT rollback_replay');
  await assert.rejects(admin.query(replacementRollback),/REPLACEMENT_OTP_LEDGER_LAYOUT_CHANGED/);
  await admin.query('ROLLBACK TO SAVEPOINT rollback_replay');
  await admin.query(replacementSql); // proves exact inverse catalog pins
  assert.deepEqual(await ledgerDigest(),beforeReplacement);
  const replacementDigest=label=>evidenceHash('fixture:replacement-otp:'+label);
  const common=[PARENT,REPLACEMENT_ACTION,replacementDigest('receipt'),replacementDigest('manifest'),
   'f'.repeat(40),replacementDigest('review'),replacementDigest('ticket'),replacementDigest('nonce')];
  const session=replacementDigest('session'),consentDigest=replacementDigest('consent'),attemptDigest=replacementDigest('attempt');
  const insertIssue="INSERT INTO ai_task_bridge.b00106_recovery_otp_issues(job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,owner_session_sha256,issued_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,statement_timestamp()-interval '1 second',statement_timestamp()+interval '299 seconds')";
  await admin.query('SET LOCAL ROLE '+ISSUER);
  await admin.query('SAVEPOINT wrong_parent');
  await assert.rejects(admin.query(insertIssue,[successorId,...common.slice(1),session]),e=>e.code==='42501');
  await admin.query('ROLLBACK TO SAVEPOINT wrong_parent');
  await admin.query(insertIssue,[...common,session]);
  await admin.query('SAVEPOINT duplicate_issue');
  await assert.rejects(admin.query(insertIssue,[...common.slice(0,6),replacementDigest('duplicate-ticket'),replacementDigest('duplicate-nonce'),session]),e=>e.code==='23505'&&e.constraint==='b00106_otp_historical_issue_once');
  await admin.query('ROLLBACK TO SAVEPOINT duplicate_issue');
  await admin.query('SAVEPOINT wrong_nonce');
  await assert.rejects(admin.query(oldAttempt,[...common.slice(0,7),replacementDigest('wrong-nonce'),consentDigest,attemptDigest]),e=>e.code==='23514');
  await admin.query('ROLLBACK TO SAVEPOINT wrong_nonce');
  await admin.query(oldAttempt,[...common,consentDigest,attemptDigest]);
  await admin.query('RESET ROLE');await admin.query('SET LOCAL ROLE '+WRITER);
  await admin.query('INSERT INTO ai_task_bridge.b00106_recovery_otp_confirmations'+oldCols+oldValues,[...common,consentDigest,attemptDigest]);
  await admin.query('RESET ROLE');await admin.query('SET LOCAL ROLE '+READER);
  for(const t of ['issues','attempts','confirmations'])assert.equal((await admin.query('SELECT action FROM ai_task_bridge.b00106_recovery_otp_'+t+' WHERE action=$1',[REPLACEMENT_ACTION])).rowCount,1);
  await admin.query('RESET ROLE');
  await admin.query('SAVEPOINT rollback_history');
  await assert.rejects(admin.query(replacementRollback),/REPLACEMENT_OTP_ROLLBACK_HISTORY_EXISTS/);
  await admin.query('ROLLBACK TO SAVEPOINT rollback_history');
 }finally{await admin.query('ROLLBACK')}
 assert.deepEqual(await ledgerDigest(),beforeReplacement);
 console.log('B00106_REPLACEMENT_OTP_LEDGER_ROLLBACK_FIXTURE=PASS');
 // Now commit the reviewed fixture DDL in the disposable DB only. The real
 // ports below open their own transactions, so an outer rollback cannot be
 // used to clean up committed records. The CI database is destroyed afterward.
 await admin.query('BEGIN');
 try{
  await admin.query("SET LOCAL cst.b00106_replacement_otp_fixture='DISPOSABLE_ONLY'");
  await admin.query(replacementSql);await admin.query('COMMIT');
 }catch(e){await admin.query('ROLLBACK');throw e}
 if(process.env.B00106_REPLACEMENT_E2E_FIXTURE!=='true'){
  const {proof,reviewEvidence,exclusionSha256}=await runReplacementOtpRegistryFixture({admin,Client,dsn});
  assert.deepEqual(await ledgerDigest(true),beforeReplacement);
  const oldFlag=process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;
  process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED='true';
  try{
   await assert.rejects(reserveReplacementDisposableFixture({client:admin,reviewEvidence,exclusionSha256,readback:proof}),/EXACT_ROW_REQUIRED/);
  }finally{if(oldFlag===undefined)delete process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;else process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED=oldFlag;}
  assert.equal(one(await admin.query('SELECT count(*)::int AS n FROM ai_task_bridge.jobs WHERE id=$1',[REPLACEMENT_ID])).n,0);
  assert.deepEqual(await ledgerDigest(true),beforeReplacement);
  console.log('B00106_REPLACEMENT_ATOMIC_RESERVATION_MISSING_ARCHIVE_DENIED=PASS');
 }
 console.log('V1_V2_V3_PRESERVED_V4_RECOVERABLE_GENERATIONS_AUTO_RESERVE=PASS; actual SMTP adapter, synthetic failures, no historical overwrite');
 console.log('SUCCESSOR_REAL_HTTP_TLS_OTP_LEDGER=PASS; loopback HTTP, three separate principals; V1/V2/V3 preserved; V4 5 issues, 2 attempts, 1 confirmation and automatic reservation; real SMTP adapter with mock transport and identity; no hosted data');
 return readback;
}

export async function runReplacementOtpRegistryFixture({admin,Client,dsn,fixture=replacementArchiveFixture()}){
 const h=x=>x.repeat(64);
 const ca=process.env.B00106_SUCCESSOR_TEST_CA_PEM;
 async function withRole(role,fn){
  const u=new URL(dsn);u.username=role;
  const client=new Client({connectionString:u.href,ssl:{ca,rejectUnauthorized:true,servername:'localhost'},connectionTimeoutMillis:5000,query_timeout:15000});
  await client.connect();try{return await fn(client)}finally{await client.end()}
 }
 const previousReplacementFlag=process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;
 process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED='true';
 try{
  // The existing PG16 HTTP regression exercises the original one-shot
  // ledger. The reviewed reissue DDL is deliberately PG17-only. Never
  // weaken that gate or silently skip the PG17 replacement ACK case.
  const version=Number(one(await admin.query("SELECT current_setting('server_version_num') AS version")).version);
  const reissue=version>=170000&&version<180000;
  assert.ok(reissue||(version>=160000&&version<170000),'EXACT_SUPPORTED_FIXTURE_PG_MAJOR_REQUIRED');
  if(process.env.B00106_REPLACEMENT_E2E_FIXTURE==='true')assert.ok(reissue,'REPLACEMENT_ACK_REQUIRES_PG17');
  const reissueSql=file('b00106-replacement-reissue-cstdev-review-apply.sql');
  const inverse=file('b00106-replacement-reissue-cstdev-review-rollback.sql');
  const reviewSql=async(sql,marker)=>{
   await admin.query('BEGIN');
   try{
    await admin.query("SELECT set_config('cst.b00106_replacement_reissue_fixture',$1,true)",[marker]);
    await admin.query(sql);await admin.query('COMMIT');
   }catch(e){await admin.query('ROLLBACK');throw e}
  };
  const apply=()=>reviewSql(reissueSql,'DISPOSABLE_ONLY'),rollback=()=>reviewSql(inverse,'DISPOSABLE_ROLLBACK');
  const checkLayout=(cooldown=false)=>withRole(READER,async c=>{await c.query('BEGIN READ ONLY');try{return await requireReplacementReissueLayout(c,{cooldown})}finally{await c.query('ROLLBACK')}});
  const status=()=>withRole(READER,c=>readB00106ReplacementGenerationState(c,{cooldown:reissue}));
  const prior=label=>evidenceHash('expired-reissue:'+label);
  let oldRow;
  if(reissue){
   await assert.rejects(admin.query(reissueSql),/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
   await assert.rejects(admin.query(inverse),/EXACT_EXTERNAL_CSTDEV_APPROVAL_REQUIRED/);
   // Seed an expired historical replacement before the reviewed PG17 DDL.
   await admin.query(`INSERT INTO ai_task_bridge.b00106_recovery_otp_issues
    (job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,owner_session_sha256,issued_at,expires_at,created_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,statement_timestamp()-interval '21 minutes',statement_timestamp()-interval '16 minutes',statement_timestamp()-interval '20 minutes 59 seconds')`,
    [PARENT,REPLACEMENT_ACTION,prior('receipt'),prior('manifest'),'f'.repeat(40),prior('review'),prior('ticket'),prior('nonce'),prior('session')]);
   oldRow=one(await admin.query("SELECT to_jsonb(i) AS row FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE issue_nonce_sha256=$1",[prior('nonce')])).row;
   await withRole(READER,async c=>{
    await c.query('BEGIN READ ONLY');
    try{await c.query('SELECT count(*) FROM ai_task_bridge.b00106_recovery_otp_issues');
     await assert.rejects(apply(),e=>e.code==='55P03');
    }finally{await c.query('ROLLBACK')}
   });
   await apply();
   assert.equal(await checkLayout(),true);
   await assert.rejects(apply(),/BASELINE_REQUIRED/);
   await rollback();
   await assert.rejects(checkLayout(),/LAYOUT_NOT_APPLIED/);
   await assert.rejects(rollback(),/NEW_LAYOUT_MISMATCH/);
   assert.deepEqual(one(await admin.query("SELECT to_jsonb(i) AS row FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE issue_nonce_sha256=$1",[prior('nonce')])).row,oldRow);
   await apply();
   assert.equal(await checkLayout(),true);
   console.log('REPLACEMENT_REISSUE_REVIEW_APPLY_ROLLBACK_ROUNDTRIP_PASS');
   await admin.query('ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues DISABLE TRIGGER b00106_otp_replacement_issue_guard');
   try{await assert.rejects(checkLayout(),/LAYOUT_NOT_APPLIED/)}finally{await admin.query('ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues ENABLE TRIGGER b00106_otp_replacement_issue_guard')}
   assert.equal(await checkLayout(),true);
   console.log('REPLACEMENT_REISSUE_EXACT_LAYOUT_AND_DRIFT_GUARD_PASS');
   // Test-only historical second expired issue, representing the actual incident.
   // This database is disposable; never manipulate historical production rows.
   await admin.query('ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues DISABLE TRIGGER b00106_otp_replacement_issue_guard');
   try{
    await admin.query(`INSERT INTO ai_task_bridge.b00106_recovery_otp_issues
      (job_id,action,historical_receipt_sha256,snapshot_sha256,candidate_sha,review_evidence_sha256,ticket_sha256,issue_nonce_sha256,owner_session_sha256,issued_at,expires_at,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,statement_timestamp()-interval '42 minutes',statement_timestamp()-interval '37 minutes',statement_timestamp()-interval '41 minutes 59 seconds')`,
      [PARENT,REPLACEMENT_ACTION,prior('receipt2'),prior('manifest2'),'e'.repeat(40),prior('review2'),prior('ticket2'),prior('nonce2'),prior('session2')]);
   }finally{await admin.query('ALTER TABLE ai_task_bridge.b00106_recovery_otp_issues ENABLE TRIGGER b00106_otp_replacement_issue_guard')}
   const cooldownApply=file('b00106-otp-cooldown-cstdev-review-apply.sql'),cooldownRollback=file('b00106-otp-cooldown-cstdev-review-rollback.sql');
   const runCooldown=async sql=>{
    await admin.query('BEGIN');
    try{await admin.query("SET LOCAL cst.b00106_otp_cooldown_fixture='DISPOSABLE_ONLY'");await admin.query(sql);await admin.query('COMMIT');}
    catch(e){await admin.query('ROLLBACK');throw e}
   };
   await assert.rejects(admin.query(cooldownApply),/EXPLICIT_REVIEW_REQUIRED/);
   await runCooldown(cooldownApply);assert.equal(await checkLayout(true),true);
   await assert.rejects(checkLayout(),/LAYOUT_NOT_APPLIED/);
   await runCooldown(cooldownRollback);assert.equal(await checkLayout(),true);
   await runCooldown(cooldownApply);assert.equal(await checkLayout(true),true);
   const two=await status();assert.equal(two.total_issues,2);assert.equal(two.recent_issues,0);assert.equal(replacementOtpPolicy(two).mayIssue,true);
   console.log('REPLACEMENT_COOLDOWN_TWO_EXPIRED_RECOVERED_PASS');

  }else{
   // Even the exact disposable markers must NOT permit the new DDL on PG16.
   // Verify denial, unchanged index, missing new layout, and then preserve
   // the historical real TLS one-shot regression below.
   const historicalIndex=async()=>one(await admin.query("SELECT pg_get_indexdef('ai_task_bridge.b00106_otp_historical_issue_once'::regclass) AS definition")).definition;
   const before=await historicalIndex();
   assert.ok(before.includes('CREATE UNIQUE INDEX'));
   await assert.rejects(admin.query(reissueSql),/EXACT_ADMIN_PG17_REQUIRED/);
   await assert.rejects(admin.query(inverse),/EXACT_ADMIN_PG17_REQUIRED/);
   await assert.rejects(apply(),/EXACT_ADMIN_PG17_REQUIRED/);
   await assert.rejects(rollback(),/EXACT_ADMIN_PG17_REQUIRED/);
   assert.equal(await historicalIndex(),before);
   await assert.rejects(checkLayout(),/LAYOUT_NOT_APPLIED/);
   console.log('REPLACEMENT_REISSUE_PG16_APPLY_ROLLBACK_DENIED_LEGACY_LAYOUT_PRESERVED_PASS');
  }
  const priorState=await status();assert.equal(priorState.total_issues,reissue?2:0);assert.equal(priorState.issues,0);assert.equal(replacementOtpPolicy(priorState).mayIssue,true);
  const f=fixture;
  const current=async()=>one(await admin.query('SELECT clock_timestamp() AS at')).at.toISOString();
  const at=await current(),nowMs=Date.parse(at);
  const reviewEvidence={headSha:f.review.candidateSha,ciHeadSha:f.review.candidateSha,
   author:'fixture-author',reviewer:'fixture-reviewer',reviewId:'1',state:'APPROVED',ciConclusion:'success',
   reviewedAt:new Date(nowMs-1000).toISOString()};
  const base={scope:f.scope,archive:{...f.archive,observedAt:at},reviewEvidence,
   exclusionSha256:f.review.exclusionSha256,dbObservedAt:at,nowMs,explicitAction:REPLACEMENT_ACTION,
   secretBase64url:randomBytes(32).toString('base64url'),
   user:{id:1,role:'super_admin',companyId:'default',email:'fixture-owner@example.invalid',authSource:'supabase_google_identity',
    authSupabaseId:randomUUID(),authVerifiedAt:nowMs-1000},sessionToken:'fixture'.repeat(20),
   env:{NODE_ENV:'development',APP_ENV:'development',SESSION_SECRET:'fixture-only-replacement-session-secret'}};
  let otp,issueRecord,attemptRecord,deliveries=0;
  const refresh=async()=>{const now=await current();return {...base,nowMs:Date.parse(now),dbObservedAt:now,archive:{...base.archive,observedAt:now}}};
  const issueWithClient=async(client,record)=>{
   const saved=await replacementWriteIssue({client,record});
   if(saved.accepted){issueRecord=record;assert.equal((await withRole(READER,client=>replacementReadIssue({client,record}))).exactMatch,true)}
   return saved;
  };
  const issuePort=record=>withRole(ISSUER,client=>issueWithClient(client,record));
  const delivery=async message=>{deliveries++;otp=message.text.match(/\b\d{8}\b/)?.[0];return {ok:true}};
  // The real issuer has CONNECTION LIMIT 1. Simultaneous authentication
  // can reject both contenders before either runs SQL. Admit one TLS
  // session first and keep it open through both competing requests. The
  // second uses a separate session and must be denied by the connection
  // limit; after release a fresh duplicate must be denied by the ledger.

  if(reissue){
   // Test-only clock projection: two expired tickets within the rolling
   // window must block a new issue even at the native writer, not just UI.
   const times=(await admin.query("SELECT issue_nonce_sha256,issued_at::text,expires_at::text,created_at::text FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=$1 ORDER BY issued_at",[REPLACEMENT_ACTION])).rows;
   assert.equal(times.length,2);
   try{
    for(const [i,t] of times.entries()){
     const age=i===0?12:6;
     await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_issues SET issued_at=statement_timestamp()-$2::int*interval '1 minute',expires_at=statement_timestamp()-($2::int-5)*interval '1 minute',created_at=statement_timestamp()-$2::int*interval '1 minute'+interval '1 second' WHERE issue_nonce_sha256=$1",[t.issue_nonce_sha256,age]);
    }
    const limited=await status();assert.equal(limited.recent_issues,2);assert.equal(replacementOtpPolicy(limited).mayIssue,false);
    await assert.rejects(replacementIssue({...await refresh(),reserveIssuePermit:issuePort,deliverOtp:delivery}),/ISSUE_RESERVATION_UNAVAILABLE|ISSUE_NOT_UNIQUELY_RESERVED/);
    assert.equal(deliveries,0);
   }finally{
    for(const t of times)await admin.query("UPDATE ai_task_bridge.b00106_recovery_otp_issues SET issued_at=$2::timestamptz,expires_at=$3::timestamptz,created_at=$4::timestamptz WHERE issue_nonce_sha256=$1",[t.issue_nonce_sha256,t.issued_at,t.expires_at,t.created_at]);
   }
   assert.equal((await status()).recent_issues,0);
   console.log('REPLACEMENT_COOLDOWN_NATIVE_DENIAL_AND_EXPIRY_RECOVERY_PASS');
  }
  const first=await refresh(),second=await refresh();
  let contenderSqlState,contenderEntered=false;
  const competingPort=async record=>{
   try{return await withRole(ISSUER,client=>{contenderEntered=true;return issueWithClient(client,record)})}
   catch(e){contenderSqlState=e.code;throw e}
  };
  const concurrent=await withRole(ISSUER,client=>Promise.allSettled([
   replacementIssue({...first,reserveIssuePermit:record=>issueWithClient(client,record),deliverOtp:delivery}),
   replacementIssue({...second,reserveIssuePermit:competingPort,deliverOtp:delivery})
  ]));
  // Keep strict one winner plus an exact reason for the loser. Never
  // retry a failed/uncertain issue, relax CONNECTION LIMIT, or hide errors.
  assert.equal(concurrent[0].status,'fulfilled',concurrent[0].status==='rejected'?String(concurrent[0].reason?.message):undefined);
  assert.equal(concurrent[1].status,'rejected');
  assert.equal(contenderEntered,false);
  assert.equal(contenderSqlState,'53300');
  assert.match(String(concurrent[1].reason?.message),/ISSUE_RESERVATION_UNAVAILABLE/);
  const ticket=concurrent[0].value;
  console.log('REPLACEMENT_ISSUER_CONNECTION_LIMIT_CONTENDER_DENIED_PASS');
  console.log(reissue?'REPLACEMENT_REISSUE_CONCURRENT_ONE_WINNER_PASS':'REPLACEMENT_LEGACY_PG16_CONCURRENT_ONE_WINNER_PASS');
  const currentState=await status();assert.equal(currentState.total_issues,reissue?3:1);assert.equal(replacementOtpPolicy(currentState).mayIssue,false);assert.equal(replacementOtpPolicy(currentState).mayConfirm,true);
  assert.equal(ticket.action,REPLACEMENT_ACTION);assert.ok(otp);assert.equal(deliveries,1);
  await assert.rejects(replacementIssue({...await refresh(),reserveIssuePermit:issuePort,deliverOtp:delivery}),/ISSUE_RESERVATION_UNAVAILABLE|ISSUE_NOT_UNIQUELY_RESERVED/);
  assert.equal(deliveries,1);
  const attemptPort=async record=>{
   const saved=await withRole(ISSUER,client=>replacementWriteAttempt({client,record}));
   if(saved.accepted){attemptRecord=record;assert.equal((await withRole(READER,client=>replacementReadAttempt({client,record}))).exactMatch,true)}
   return saved;
  };
  const confirmInput=()=>({ticket:ticket.ticket,otp,reserveAttemptOnce:attemptPort});
  await assert.rejects(replacementConfirm({...await refresh(),...confirmInput(),exclusionSha256:h('0')}),/TICKET_BINDING_CHANGED/);
  const matched=await replacementConfirm({...await refresh(),...confirmInput()});
  assert.equal(matched.ownerOtpCodeMatched,true);assert.equal(matched.grantsAck,false);
  assert.equal(matched.consentSha256,attemptRecord.consentSha256);
  assert.equal((await withRole(WRITER,client=>replacementWriteConfirm({client,record:attemptRecord}))).accepted,true);
  assert.equal((await withRole(READER,client=>replacementReadConfirm({client,record:attemptRecord}))).exactMatch,true);
  const confirmedState=await status();assert.equal(confirmedState.confirmations,1);assert.equal(replacementOtpPolicy(confirmedState).terminal,true);
  await assert.rejects(replacementIssue({...await refresh(),reserveIssuePermit:issuePort,deliverOtp:delivery}),/ISSUE_RESERVATION_UNAVAILABLE|ISSUE_NOT_UNIQUELY_RESERVED/);assert.equal(deliveries,1);
  await assert.rejects(replacementConfirm({...await refresh(),...confirmInput()}),/ATTEMPT_RESERVATION_UNAVAILABLE|ATTEMPT_NOT_UNIQUELY_RESERVED/);
  assert.equal(one(await admin.query('SELECT count(*)::int AS n FROM ai_task_bridge.b00106_recovery_otp_issues WHERE action=$1',[REPLACEMENT_ACTION])).n,reissue?3:1);
  if(reissue){
   assert.deepEqual(one(await admin.query("SELECT to_jsonb(i) AS row FROM ai_task_bridge.b00106_recovery_otp_issues i WHERE issue_nonce_sha256=$1",[prior('nonce')])).row,oldRow);
   await assert.rejects(rollback(),/OR_ROLLBACK_HISTORY_REQUIRED|NEW_LAYOUT_MISMATCH/);
   assert.equal(await checkLayout(true),true);
   console.log('REPLACEMENT_REISSUE_ROLLBACK_AFTER_NEW_HISTORY_DENIED_PASS');
   console.log('REPLACEMENT_EXPIRED_REISSUE_HISTORY_PRESERVED_PASS');
  }else{
   await assert.rejects(checkLayout(),/LAYOUT_NOT_APPLIED/);
   console.log('REPLACEMENT_LEGACY_PG16_SINGLE_ISSUE_CONFIRMED_PASS');
  }
  const updated=await refresh();
  const proof=await withRole(READER,client=>readB00106ReplacementConsentFixture({client,...updated}));
  assert.equal(proof.manifestSha256,issueRecord.snapshotSha256);assert.equal(proof.operationId,REPLACEMENT_ID);
  assert.equal(proof.exactLedgerBinding,true);assert.equal(proof.readerPrincipalAndLedgerGrantsChecked,true);
  assert.equal(proof.authorityAuthenticated,false);assert.equal(proof.grantsReservation,false);assert.equal(proof.grantsAck,false);
  console.log('B00106_REPLACEMENT_REAL_TLS_OTP_LEDGER=PASS; actual committed three-role ledger; synthetic archive, identity, review and delivery; no live authority');
  return {proof,reviewEvidence,exclusionSha256:base.exclusionSha256};
 }finally{
  if(previousReplacementFlag===undefined)delete process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED;
  else process.env.B00106_REPLACEMENT_OTP_FIXTURE_ENABLED=previousReplacementFlag;
 }

}
