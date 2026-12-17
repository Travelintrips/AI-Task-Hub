// B001-06 SOURCE package: fixed DB protocol, no connector or credential loader.
// Default-OFF OS execution and DB clients remain separate from application routes.
// A bounded context constrains time; it is not Owner/host/credential authority.
import {TLSSocket,checkServerIdentity} from 'node:tls';
import {createHash,X509Certificate} from 'node:crypto';
import {canonicalJson} from './b00106-openai-solution.mjs';
import {B006_RECLAIM_BATCH as BATCH,B006_RECLAIM_BRIDGE as JOB,
 B006_RECLAIM_CALLBACK as CALLBACK} from './b00106-noeffect-reclaim.mjs';
import {inspectPostnativeV2,V2_CUSTODIAN_EVENT_ID as EVENT}
 from './b00106-postnative-v2-contract.mjs';
import {B00106_POSTNATIVE_READER_ROLE as READER,requireB00106DedicatedReaderPrincipal}
 from './b00106-postnative-reader-principal.mjs';
import {B00106_EVENT13_WRITER_ROLE as WRITER,requireB00106Event13DedicatedWriterPrincipal}
 from './b00106-v2-event13-writer-principal.mjs';
import {prepareB00106V2LinuxEnrolledEvent13Source}
 from './b00106-v2-linux-enrolled-source.mjs';
import {B00106_V2_EVENT13_ONESHOT_INSERT_SQL as EVENT_SQL}
 from './b00106-v2-event13-insert-plan.mjs';
import {B00106_LINUX_CUSTODY_NONCE_COLUMNS as COLUMNS,
 B00106_LINUX_CUSTODY_NONCE_INSERT_SQL as NONCE_SQL,
 B00106_LINUX_CUSTODY_NONCE_PROPOSED_TABLE as NONCE_TABLE,
 requireB00106V2LinuxCustodyNonceCandidate,
 inspectB00106V2LinuxCustodyNoncePostCommit}
 from './b00106-v2-linux-custody-nonce-plan.mjs';
import {B00106_LINUX_ENROLLED_ATTESTATION_PURPOSE as PURPOSE}
 from './b00106-v2-linux-custody-attestation.mjs';
import {runB00106LinuxOsProcess} from './b00106-v2-linux-os-process.mjs';

const HOST='db.xssrfshdrtdfupgqwfdw.supabase.co';
// Same independent public root pin as approved connector #6; no pg import.
const ROOT_CA='807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa';
export const B00106_FIXED_DB_FIXTURE_DATABASE='b00106_linux_migration_isolated_20261209';
export const B00106_FIXED_DB_FIXTURE_OPTIN='DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY';
const fail=x=>{throw Error('B00106_LINUX_FIXED_DB_'+x)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const snapshots=new WeakMap(),attempts=new WeakMap(),usedClients=new WeakSet();
const admissions=new WeakMap(),osRequestedSnapshots=new WeakSet();
const PROOF_FIELDS=['signedEvent','attestation','signature','enrollmentRoot',
 'enrollmentOwnerUid','trustRoot','trustOwnerUid'];
const scope="((job_id = '"+JOB+"'::uuid) AND (event_id = '"+EVENT+"'::text) AND (purpose = '"+PURPOSE+"'::text))";
const readerPolicies=Object.freeze({
 'public.autonomous_batches':['b00106_observer_batch',"((id = '"+BATCH+"'::uuid) AND (company_id = 'default'::text))"],
 'public.autonomous_batch_jobs':['b00106_observer_batch_job',"((batch_id = '"+BATCH+"'::uuid) AND (job_key = 'B001-06'::text))"],
 'ai_task_bridge.jobs':['b00106_observer_bridge',"((id = '"+JOB+"'::uuid) AND (source = 'OPENCLAW'::text) AND (external_id = 'batch:"+BATCH+":job:B001-06'::text))"],
 'ai_task_bridge.job_events':['b00106_observer_events',"(job_id = '"+JOB+"'::uuid)"],
 [NONCE_TABLE]:['b00106_linux_custody_nonce_read_dev',scope]
});
export const B00106_FIXED_DB_IDLE_SQL='SELECT current_database()::text AS database_name';
export const B00106_FIXED_DB_IDENTITY_SQL=String.raw`
SELECT current_database()::text AS database_name,current_user::text AS actor,
 session_user::text AS login,pg_backend_pid() AS backend_pid,
 host(inet_server_addr()) AS server_address,inet_server_port() AS server_port,
 current_setting('server_version_num')::int AS version,
 current_setting('transaction_isolation') AS isolation,
 current_setting('transaction_read_only') AS readonly,
 (SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls,
 r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolinherit,r.rolcreatedb,r.rolcreaterole,
 r.rolreplication,r.rolconnlimit,
 EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS has_membership,
 isfinite(r.rolvaliduntil) AS finite_credential_deadline,
 CASE WHEN isfinite(r.rolvaliduntil) THEN
 floor(extract(epoch FROM r.rolvaliduntil)*1000)::bigint::text END AS credential_deadline_ms,
 floor(extract(epoch FROM clock_timestamp())*1000)::bigint::text AS now_ms
FROM pg_roles r WHERE r.rolname=current_user`.trim();
export const B00106_FIXED_DB_READER_CATALOG_SQL=String.raw`
SELECT x.table_name,c.relkind::text AS relation_kind,c.relrowsecurity AS rls,
 c.relforcerowsecurity AS force_rls,c.relowner=r.oid AS owned_by_reader,
 has_table_privilege(current_user,c.oid,'SELECT') AS can_select,
 (has_any_column_privilege(current_user,c.oid,'INSERT') OR
  has_any_column_privilege(current_user,c.oid,'UPDATE') OR
  has_any_column_privilege(current_user,c.oid,'REFERENCES') OR
  has_table_privilege(current_user,c.oid,'DELETE') OR
  has_table_privilege(current_user,c.oid,'TRUNCATE') OR
  has_table_privilege(current_user,c.oid,'TRIGGER') OR
  has_table_privilege(current_user,c.oid,'MAINTAIN')) AS can_mutate,
 (SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,
  'permissive',p.polpermissive,'exact_role',p.polroles=ARRAY[r.oid]::oid[],
  'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))
  ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd IN ('r','*')
  AND (0::oid=ANY(p.polroles) OR r.oid=ANY(p.polroles))) AS policies
FROM (VALUES ('public.autonomous_batches'),('public.autonomous_batch_jobs'),
 ('ai_task_bridge.jobs'),('ai_task_bridge.job_events'),
 ('ai_task_bridge.b00106_linux_custody_nonce_consumptions')) x(table_name)
JOIN pg_class c ON c.oid=to_regclass(x.table_name)
CROSS JOIN pg_roles r WHERE r.rolname=current_user ORDER BY x.table_name`.trim();
export const B00106_FIXED_DB_NONCE_CATALOG_SQL=String.raw`
SELECT c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,
 c.relowner=r.oid AS owned_by_writer,
 has_table_privilege(current_user,c.oid,'INSERT') AS broad_insert,
 (has_any_column_privilege(current_user,c.oid,'SELECT') OR
  has_any_column_privilege(current_user,c.oid,'UPDATE') OR
  has_any_column_privilege(current_user,c.oid,'REFERENCES') OR
  has_table_privilege(current_user,c.oid,'DELETE') OR
  has_table_privilege(current_user,c.oid,'TRUNCATE') OR
  has_table_privilege(current_user,c.oid,'TRIGGER') OR
  has_table_privilege(current_user,c.oid,'MAINTAIN')) AS excess_privilege,
 (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a
  WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  AND has_column_privilege(current_user,a.attrelid,a.attnum,'INSERT')) AS insert_columns,
 (SELECT pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p
  WHERE p.polrelid=c.oid AND p.polname='b00106_linux_custody_nonce_insert_dev'
  AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY[r.oid]::oid[]) AS exact_policy,
 (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd IN ('a','*')
  AND (0::oid=ANY(p.polroles) OR r.oid=ANY(p.polroles))) AS policy_count,
 (SELECT array_agg(pg_get_constraintdef(f.oid) ORDER BY f.contype) FROM pg_constraint f
  WHERE f.conrelid=c.oid AND f.contype IN ('p','u','f') AND f.convalidated) AS key_constraints,
 (SELECT count(*)::int FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
  WHERE t.tgrelid=c.oid AND t.tgname='b00106_linux_nonce_commit_freshness_dev'
  AND t.tgenabled='O' AND t.tgdeferrable AND t.tginitdeferred
  AND NOT p.prosecdef AND p.pronamespace='ai_task_bridge'::regnamespace
  AND p.proname='b00106_linux_nonce_commit_freshness_dev') AS invoker_commit_guard_count
FROM pg_class c CROSS JOIN pg_roles r WHERE r.rolname=current_user
AND c.oid='ai_task_bridge.b00106_linux_custody_nonce_consumptions'::regclass`.trim();
export const B00106_FIXED_DB_JOB_SQL=
 'SELECT a.id::text AS batch_id,j.job_key,j.status AS batch_status,j.evidence,'+
 'j.bridge_callback_id::text AS expected_callback_id,b.id::text AS id,b.source,b.external_id,'+
 'b.status AS bridge_status,b.owner,b.lease_token::text AS lease_token,b.lease_until,'+
 'b.callback_id,b.callback_received_at,b.result_verified_at '+
 'FROM public.autonomous_batches a JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id '+
 'JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id '+
 "WHERE a.id=$1::uuid AND a.company_id='default' AND j.job_key='B001-06'";
export const B00106_FIXED_DB_EVENTS_SQL=
 'SELECT id::text,event_id,kind,sender,payload,received_at FROM ai_task_bridge.job_events '+
 'WHERE job_id=$1::uuid ORDER BY received_at,id LIMIT 15';
export const B00106_FIXED_DB_NONCE_READBACK_SQL=
 'SELECT '+COLUMNS.map(c=>['observed_at','expires_at'].includes(c)?c:c==='uid'?'uid::text':c).join(',')+
 ',consumed_at FROM '+NONCE_TABLE+' WHERE job_id=$1::uuid AND event_id=$2::text LIMIT 2';
export const B00106_FIXED_DB_EVENT_READBACK_SQL=
 'SELECT id::text,job_id::text,event_id,kind,sender,payload,received_at '+
 'FROM ai_task_bridge.job_events WHERE job_id=$1::uuid AND event_id=$2::text LIMIT 2';

function options(input,allowed){
 if(!input||typeof input!=='object'||Array.isArray(input)||
  Object.keys(input).some(k=>!allowed.includes(k))||
  !Object.values(Object.getOwnPropertyDescriptors(input)).every(d=>'value' in d))
  fail('EXACT_OPTIONS_REQUIRED');
 return input;
}
function contextOf(input){
 options(input,['operationId','notBefore','expiresAt','credentialDeadline']);
 if(Object.keys(input).length!==4||!uuid(input.operationId)||
  !['notBefore','expiresAt','credentialDeadline'].every(k=>iso(input[k])))
  fail('EXPLICIT_FINITE_CONTEXT_REQUIRED');
 const c={...input,start:Date.parse(input.notBefore),end:Date.parse(input.expiresAt),
  credentialEnd:Date.parse(input.credentialDeadline)};
 if(c.end<=c.start||c.end-c.start>120000||c.credentialEnd<c.end)
  fail('BOUNDED_OPERATION_CONTEXT_REQUIRED');
 return Object.freeze(c);
}
function sameContext(a,b){
 return ['operationId','notBefore','expiresAt','credentialDeadline'].every(k=>a[k]===b[k]);
}
function publicContext(c){
 return Object.freeze(Object.fromEntries(['operationId','notBefore','expiresAt','credentialDeadline']
  .map(k=>[k,c[k]])));
}
function snapshotFor(snapshot,c,fixture){
 const prior=snapshots.get(snapshot);
 if(!prior||prior.fixture!==fixture)fail('INDEPENDENT_SOURCE_SNAPSHOT_REQUIRED');
 if(!sameContext(prior.context,c))fail('BOUND_OPERATION_CONTEXT_CHANGED');
 return prior;
}
function estimatedSnapshotNow(prior,c){
 const elapsed=Number((process.hrtime.bigint()-prior.clockAnchorNs)/1000000n);
 if(!Number.isSafeInteger(elapsed)||elapsed<0)fail('MONOTONIC_SNAPSHOT_CLOCK_REQUIRED');
 return dbNow(String(prior.nowMs+elapsed),c);
}
function sourceFingerprint(source){
 const b=requireB00106V2LinuxCustodyNonceCandidate(source.nonceCandidate);
 return sha(canonicalJson({record:b.record,eventValues:b.eventValues}));
}
function checkOsSource(source,evidence,fixture){
 const r=requireB00106V2LinuxCustodyNonceCandidate(source.nonceCandidate).record;
 const enrolled=JSON.parse(r.enrollmentJson);
 options(evidence,['hostIdentitySha256','enrollmentSha256','trustManifestSha256',
  'custodian','verifier','observedAt','sourceManifestSha256']);
 if(Object.keys(evidence).length!==7||source.fixtureMode!==fixture||
  evidence.hostIdentitySha256!==r.hostIdentitySha256||
  evidence.enrollmentSha256!==source.enrollmentSha256||
  evidence.trustManifestSha256!==source.trustManifestSha256||evidence.observedAt!==r.observedAt||
  !/^[a-f0-9]{64}$/.test(evidence.sourceManifestSha256))fail('OS_SOURCE_BINDING_MISMATCH');
 for(const [role,uid] of [['custodian',r.uid],['verifier',enrolled.verifierUid]]){
  const actor=options(evidence[role],['pid','uid','gid']);
  if(Object.keys(actor).length!==3||!Number.isSafeInteger(actor.pid)||actor.pid<=0||
   actor.uid!==uid||actor.gid!==uid)fail('OS_ENROLLED_PRINCIPAL_MISMATCH');
 }
 if(evidence.custodian.pid===evidence.verifier.pid)fail('SEPARATE_OS_PROCESSES_REQUIRED');
}
async function disposeOsAssets(bound){
 if(bound.disposeStarted)return;
 bound.disposeStarted=true;
 try{await bound.dispose();bound.cleanupComplete=true}
 catch{bound.cleanupComplete=false;fail('OS_PUBLIC_FIXTURE_CLEANUP_FAILED')}
}
function mode(){
 if(process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==undefined){
  if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
   process.env.NODE_TEST_CONTEXT!=='child-v8'||
   process.env.B00106_LINUX_FIXED_DB_FIXTURE_ENABLED!==B00106_FIXED_DB_FIXTURE_OPTIN)
   fail('EXACT_DISPOSABLE_TEST_CONTEXT_REQUIRED');
  return true;
 }
 if(process.env.APP_ENV!=='development'||process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true')
  fail('INERT_DEFAULT_OFF');
 if(process.env.NODE_ENV==='test'||process.env.NODE_TEST_CONTEXT!==undefined||
  process.env.B00106_LINUX_OS_FIXTURE_ENABLED!==undefined)fail('LIVE_FIXTURE_CONTEXT_FORBIDDEN');
 return false;
}
function pinnedChain(peer){
 const seen=new Set();
 for(let depth=0;depth<6&&peer?.raw;depth++){
  const h=sha(peer.raw);if(seen.has(h))return false;seen.add(h);
  if(h===ROOT_CA)return depth>0;
  peer=peer.issuerCertificate;
 }
 return false;
}
function transport(client,role,fixture){
 const p=client?.connectionParameters,s=client?.connection?.stream;
 if(typeof client?.query!=='function'||typeof client?.end!=='function'||
  !p||p.user!==role||!(s instanceof TLSSocket)||s.encrypted!==true||
  s.authorized!==true||s.destroyed===true||p.ssl?.rejectUnauthorized!==true||
  p.ssl.checkServerIdentity!==undefined||
  !p.ssl.ca||!['TLSv1.2','TLSv1.3'].includes(s.getProtocol())||!s.getPeerCertificate()?.raw)
  fail('REAL_VERIFIED_TLS_CLIENT_REQUIRED');
 if(fixture){
  if(p.host!=='127.0.0.1'||p.database!==B00106_FIXED_DB_FIXTURE_DATABASE||
   !Number.isInteger(p.port)||p.port<=1024||p.port>65535||p.ssl.servername!=='localhost'||
   s.remoteAddress!=='127.0.0.1'||s.remotePort!==p.port)
   fail('EXACT_LOOPBACK_DISPOSABLE_TARGET_REQUIRED');
 }else{
  if(p.host!==HOST||p.port!==5432||p.database!=='postgres'||p.ssl.servername!==HOST||
   checkServerIdentity(HOST,s.getPeerCertificate())!==undefined||
   !pinnedChain(s.getPeerCertificate(true)))fail('PINNED_CST_DEV_TARGET_REQUIRED');
  let cert;try{cert=new X509Certificate(p.ssl.ca)}catch{fail('PINNED_CA_REQUIRED')}
  if(sha(cert.raw)!==ROOT_CA||!cert.ca||!cert.checkIssued(cert)||!cert.verify(cert.publicKey)||
   Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now())fail('PINNED_CA_REQUIRED');
 }
}
function one(result){
 if(result?.rowCount!==1||result.rows?.length!==1)fail('EXACT_DATABASE_ROW_REQUIRED');
 return result.rows[0];
}
function timestamp(value){
 if(!(value instanceof Date)&&typeof value!=='string')fail('INVALID_DATABASE_TIMESTAMP');
 const d=new Date(value);if(!Number.isFinite(d.getTime()))fail('INVALID_DATABASE_TIMESTAMP');
 return d.toISOString();
}
function freezeData(value){
 if(value&&typeof value==='object'){for(const v of Object.values(value))freezeData(v);Object.freeze(value)}
 return value;
}
function dbNow(value,c){
 if(typeof value!=='string'||!/^[0-9]+$/.test(value))fail('DATABASE_CLOCK_REQUIRED');
 const now=Number(value);
 if(!Number.isSafeInteger(now)||now<c.start||now>=c.end||now>=c.credentialEnd)
  fail('OPERATION_OR_CREDENTIAL_DEADLINE_EXPIRED');
 return now;
}
async function identity(client,role,fixture,c,readonly){
 const a=one(await client.query(B00106_FIXED_DB_IDENTITY_SQL));
 if(a.database_name!==(fixture?B00106_FIXED_DB_FIXTURE_DATABASE:'postgres')||
  a.actor!==role||a.login!==role||!Number.isInteger(a.backend_pid)||a.backend_pid<=0||
  a.server_port!==client.connectionParameters.port||
  (fixture&&a.server_address!=='127.0.0.1')||
  !Number.isInteger(a.version)||a.version<170000||a.version>=180000||
  a.isolation!==(readonly?'repeatable read':'serializable')||a.readonly!==(readonly?'on':'off')||
  a.tls!==true||a.rolcanlogin!==true||a.rolconnlimit!==1||
  ['rolsuper','rolbypassrls','rolinherit','rolcreatedb','rolcreaterole','rolreplication','has_membership'].some(k=>a[k]!==false))
  fail('EXACT_DIRECT_SCOPED_PRINCIPAL_REQUIRED');
 if(a.finite_credential_deadline!==true||a.credential_deadline_ms!==String(c.credentialEnd))
  fail('EXACT_FINITE_CREDENTIAL_DEADLINE_REQUIRED');
 return {nowMs:dbNow(a.now_ms,c),backendPid:a.backend_pid};
}
async function readerCatalog(client){
 await requireB00106DedicatedReaderPrincipal(client);
 const result=await client.query(B00106_FIXED_DB_READER_CATALOG_SQL);
 if(result?.rowCount!==5||result.rows?.length!==5)fail('EXACT_READER_TABLE_SET_REQUIRED');
 const seen=new Set();
 for(const r of result.rows){
  const p=readerPolicies[r.table_name];
  if(!p||seen.has(r.table_name)||r.relation_kind!=='r'||r.rls!==true||
   r.owned_by_reader!==false||r.can_select!==true||r.can_mutate!==false||
   (['ai_task_bridge.job_events',NONCE_TABLE].includes(r.table_name)&&r.force_rls!==true)||
   !Array.isArray(r.policies)||r.policies.length!==1)fail('SCOPED_READER_CATALOG_DRIFT');
  seen.add(r.table_name);const v=r.policies[0];
  if(v.name!==p[0]||v.command!=='r'||v.permissive!==true||v.exact_role!==true||
   v.using!==p[1]||v.check!==null)fail('EXACT_READER_POLICY_REQUIRED');
 }
}
async function nonceCatalog(client){
 await requireB00106Event13DedicatedWriterPrincipal(client);
 const g=one(await client.query(B00106_FIXED_DB_NONCE_CATALOG_SQL));
 const keys=['FOREIGN KEY (event_id) REFERENCES ai_task_bridge.job_events(event_id) DEFERRABLE INITIALLY DEFERRED',
  'PRIMARY KEY (nonce_sha256)','UNIQUE (job_id, event_id)'];
 if(g.rls!==true||g.force_rls!==true||g.owned_by_writer!==false||g.broad_insert!==false||
  g.excess_privilege!==false||!Array.isArray(g.insert_columns)||
  g.insert_columns.join('|')!==COLUMNS.slice().sort().join('|')||g.exact_policy!==scope||
  g.policy_count!==1||!Array.isArray(g.key_constraints)||g.key_constraints.join('|')!==keys.join('|')||
  g.invoker_commit_guard_count!==1)fail('EXACT_NONCE_CATALOG_REQUIRED');
}
async function begin(client,role,fixture,readonly){
 transport(client,role,fixture);
 if(usedClients.has(client))fail('FRESH_UNSHARED_CLIENT_REQUIRED');
 // Irrevocably reserve this client even on failure; do not share it with any caller.
 usedClients.add(client);
 const conn=client.connection;
 if(typeof conn.on!=='function'||typeof conn.removeListener!=='function')fail('BACKEND_STATUS_REQUIRED');
 let status;const listen=m=>{status=m?.status};conn.on('readyForQuery',listen);
 let r;try{r=await client.query(B00106_FIXED_DB_IDLE_SQL)}finally{conn.removeListener('readyForQuery',listen)}
 if(one(r).database_name!==(fixture?B00106_FIXED_DB_FIXTURE_DATABASE:'postgres')||status!=='I')
  fail('FRESH_IDLE_CLIENT_REQUIRED');
 try{
  const started=await client.query(readonly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':
   'BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');
  if(started?.command!=='BEGIN')fail('BEGIN_NOT_CONFIRMED');
 }catch(cause){
  const error=Error('B00106_LINUX_FIXED_DB_BEGIN_OUTCOME_UNKNOWN_NO_RETRY',{cause});
  error.transactionOutcomeUnknown=true;error.connectionMustClose=true;error.retryAllowed=false;
  error.independentReconciliationRequired=true;throw error;
 }
}
async function limits(client){
 for(const sql of ["SET LOCAL search_path=pg_catalog","SET LOCAL lock_timeout='1s'",
  "SET LOCAL statement_timeout='5s'","SET LOCAL idle_in_transaction_session_timeout='5s'"])
  if((await client.query(sql))?.command!=='SET')fail('TRANSACTION_LIMIT_NOT_CONFIRMED');
}
async function rollback(client,error){
 try{if((await client.query('ROLLBACK'))?.command!=='ROLLBACK')throw Error('ROLLBACK_NOT_CONFIRMED')}
 catch{error.rollbackOutcomeUnknown=true;error.independentReconciliationRequired=true;error.retryAllowed=false}
}
async function history(client,nowMs,count){
 const row={...one(await client.query(B00106_FIXED_DB_JOB_SQL,[BATCH]))};
 if(row.id!==JOB||row.batch_id!==BATCH||row.expected_callback_id!==CALLBACK)fail('EXACT_SCOPED_JOB_REQUIRED');
 row.lease_until=timestamp(row.lease_until);
 const r=await client.query(B00106_FIXED_DB_EVENTS_SQL,[JOB]);
 if(r?.rowCount!==count||r.rows?.length!==count)fail('EXACT_EVENT_COUNT_REQUIRED');
 const events=r.rows.map(e=>({...e,received_at:timestamp(e.received_at)}));
 const checked=inspectPostnativeV2({row,events,now:nowMs});
 if(checked.grantsClaim!==false||checked.readiness!==(count===12?'V2_NEW_TWO_PARTY_REVIEW_REQUIRED':'V2_OWNER_RECEIPT_REQUIRED'))
  fail('EXACT_UNCLAIMED_HISTORY_REQUIRED');
 return freezeData({row,previousEvents:events});
}

/** Fixed snapshot only; no connector, grants, credential refresh or host proof.
 * Caller exclusively owns each fresh client and MUST end it in finally. The
 * module never closes/rolls back a transaction found active on entry. Reserving
 * a client here prevents adapter reuse, not arbitrary SQL queued by other code.
 */
export async function readB00106V2LinuxFixedPreflight(input={}){
 const {client,context}=options(input,['client','context']);
 const c=contextOf(context),fixture=mode();let began=false;
 try{
  await begin(client,READER,fixture,true);began=true;await limits(client);
  const clockAnchorNs=process.hrtime.bigint();
  const a=await identity(client,READER,fixture,c,true);await readerCatalog(client);
  const data=await history(client,a.nowMs,12);
  await identity(client,READER,fixture,c,true);
  if((await client.query('COMMIT'))?.command!=='COMMIT')fail('READ_TRANSACTION_END_NOT_CONFIRMED');
  began=false;
  const result=Object.freeze({kind:'B00106_FIXED_DB_TWELVE_EVENT_SNAPSHOT',...data,nowMs:a.nowMs,
   operationId:c.operationId,fixtureOnly:fixture,databaseSnapshotAuthenticated:true,
   hostIdentityAuthenticated:false,privateKeyCustodyAuthenticated:false,liveEvent13Authorized:false,
   grantsClaim:false,grantsWorker:false,grantsAck:false,releaseDecision:'NO_GO_HOST_ADMISSION_NOT_BOUND'});
  snapshots.set(result,{...data,nowMs:a.nowMs,clockAnchorNs,client,backendPid:a.backendPid,fixture,context:c});
  return result;
 }catch(error){if(began)await rollback(client,error);throw error}
}
/** Only this function can mint an OS admission. It authenticates an existing
 * in-process snapshot before invoking the fixed OS process boundary. A copied
 * snapshot, JSON witness, callback or caller authentication flag cannot mint one.
 * One snapshot gets one OS request, including failures and explicit discard.
 */
export async function runB00106V2LinuxFixedOsAdmission(input={}){
 const {snapshot,context}=options(input,['snapshot','context']);
 const c=contextOf(context),fixture=mode(),prior=snapshotFor(snapshot,c,fixture);
 const before=estimatedSnapshotNow(prior,c);
 if(c.end-before<90000)fail('FULL_OS_PROOF_WINDOW_REQUIRED');
 if(osRequestedSnapshots.has(snapshot))fail('SNAPSHOT_OS_REQUEST_ALREADY_STARTED');
 // Reserve synchronously before the boundary's first asynchronous operation.
 osRequestedSnapshots.add(snapshot);
 const data=Object.freeze({row:prior.row,previousEvents:prior.previousEvents,nowMs:prior.nowMs});
 const scopedContext=publicContext(c);
 const request={kind:'B00106_LINUX_OS_BOUND_REQUEST',version:1,context:scopedContext,snapshot:data};
 let assets;
 try{
  const envelope=await runB00106LinuxOsProcess({snapshot:data,context:scopedContext});
  if(typeof envelope?.dispose==='function')assets={dispose:envelope.dispose,disposeStarted:false};
  options(envelope,['kind','version','requestSha256','contextSha256','snapshotSha256',
   'proof','osEvidence','fixtureOnly','writesPerformed','dispose']);
  if(Object.keys(envelope).length!==10||envelope.kind!=='B00106_LINUX_OS_BOUND_RESULT'||
   envelope.version!==1||envelope.fixtureOnly!==fixture||mode()!==fixture||
   envelope.writesPerformed!==0||!assets||
   envelope.requestSha256!==sha(canonicalJson(request)+'\n')||
   envelope.contextSha256!==sha(canonicalJson(scopedContext))||
   envelope.snapshotSha256!==sha(canonicalJson(data)))fail('EXACT_OS_PROCESS_RESULT_REQUIRED');
  options(envelope.proof,PROOF_FIELDS);
  if(Object.keys(envelope.proof).length!==(fixture?7:3)||
   (!fixture&&Object.keys(envelope.proof).some(k=>!PROOF_FIELDS.slice(0,3).includes(k))))
   fail('EXACT_OS_PROOF_OPTIONS_REQUIRED');
  const proof=freezeData(JSON.parse(canonicalJson(envelope.proof)));
  const osEvidence=freezeData(JSON.parse(canonicalJson(envelope.osEvidence)));
  const now=estimatedSnapshotNow(prior,c);
  const source=prepareB00106V2LinuxEnrolledEvent13Source({...proof,row:prior.row,
   previousEvents:prior.previousEvents,nowMs:now});
  const b=freshProof(source.nonceCandidate,now,c);checkOsSource(source,osEvidence,fixture);
  const admission=Object.freeze({kind:'B00106_FIXED_DB_OS_ADMISSION_HANDLE',
   operationId:c.operationId,fixtureOnly:fixture,requestSha256:envelope.requestSha256,
   nonceSha256:b.record.nonceSha256,eventPayloadSha256:b.record.eventPayloadSha256,
   osProcessBindingVerified:true,liveEvent13Authorized:false,ownerApprovalRecorded:false,
   grantsClaim:false,grantsWorker:false,grantsAck:false});
  admissions.set(admission,{...assets,snapshot,context:c,fixture,proof,osEvidence,
   proofSha256:sha(canonicalJson(proof)),sourceFingerprint:sourceFingerprint(source),state:'AVAILABLE'});
  return admission;
 }catch(error){
  if(assets)try{await disposeOsAssets(assets)}catch{error.osFixtureCleanupFailed=true}
  throw error;
 }
}
/** Release an unused handle and its public fixture configuration. This burns
 * the handle and does not make its snapshot eligible for another OS request.
 */
export async function discardB00106V2LinuxFixedOsAdmission(input={}){
 const {hostAdmission}=options(input,['hostAdmission']),bound=admissions.get(hostAdmission);
 if(!bound||bound.state!=='AVAILABLE')fail('UNUSED_OS_ADMISSION_REQUIRED');
 bound.state='DISCARDED';await disposeOsAssets(bound);
 return Object.freeze({kind:'B00106_FIXED_DB_OS_ADMISSION_DISCARDED',fixtureOnly:bound.fixture,
  writesPerformed:0,osFixtureCleanupComplete:bound.cleanupComplete,retryAllowed:false});
}
function freshProof(candidate,now,context){
 const b=requireB00106V2LinuxCustodyNonceCandidate(candidate),r=b.record;
 const p=JSON.parse(b.eventValues[4]).authProof;
 const issued=Date.parse(p.issuedAt),expiry=Date.parse(p.expiresAt),observed=Date.parse(r.observedAt);
 if(Date.parse(r.expiresAt)>context.end||expiry>context.end)
  fail('PROOF_EXCEEDS_OPERATION_DEADLINE');
 if(observed>now+5000||now-observed>90000||Date.parse(r.expiresAt)<=now||
  issued>now+5000||now-issued>120000||expiry<=now||expiry<=issued||expiry-issued>120000)
  fail('DATABASE_PROOF_FRESHNESS_REQUIRED');
 return b;
}
/** Live execution requires the retained result of the actual OS process.
 * Raw source proofs remain restricted to the exact disposable fixture path.
 * Both paths reverify source against their authenticated snapshot and DB clock.
 * The admission is consumed synchronously before BEGIN, including failures.
 */
export async function executeB00106V2LinuxFixedTransaction(input={}){
 const {client,snapshot,proof:suppliedProof,context,hostAdmission}=
  options(input,['client','snapshot','proof','context','hostAdmission']);
 const c=contextOf(context),fixture=mode();
 let osBinding,proof=suppliedProof;
 if(hostAdmission!==undefined||!fixture){
  osBinding=admissions.get(hostAdmission);
  if(!osBinding||osBinding.fixture!==fixture||osBinding.state!=='AVAILABLE')
   fail('TRUSTED_UNUSED_OS_PROCESS_ADMISSION_REQUIRED');
  if(suppliedProof!==undefined)fail('CALLER_PROOF_WITH_OS_ADMISSION_DENIED');
  if(osBinding.snapshot!==snapshot)fail('OS_ADMISSION_SNAPSHOT_MISMATCH');
  if(!sameContext(osBinding.context,c))fail('BOUND_OPERATION_CONTEXT_CHANGED');
  proof=osBinding.proof;
 }
 const prior=snapshotFor(snapshot,c,fixture);
 if(prior.client===client)fail('INDEPENDENT_SOURCE_SNAPSHOT_REQUIRED');
 options(proof,PROOF_FIELDS);
 if(osBinding){osBinding.state='CONSUMED';osBinding.writer=client}
 let began=false,commitSent=false,commitConfirmed=false,attempt,failure;
 try{
  await begin(client,WRITER,fixture,false);began=true;await limits(client);
  const a=await identity(client,WRITER,fixture,c,false);await nonceCatalog(client);
  if(a.backendPid===prior.backendPid||a.nowMs<prior.nowMs||a.nowMs-prior.nowMs>120000)
   fail('FRESH_INDEPENDENT_SNAPSHOT_REQUIRED');
  const source=prepareB00106V2LinuxEnrolledEvent13Source({...proof,row:prior.row,
   previousEvents:prior.previousEvents,nowMs:a.nowMs});
  const candidate=source.nonceCandidate,bound=freshProof(candidate,a.nowMs,c);
  if(source.fixtureMode!==fixture)fail('MATCHING_ENROLLMENT_MODE_REQUIRED');
  if(osBinding){
   if(sha(canonicalJson(proof))!==osBinding.proofSha256||
    sourceFingerprint(source)!==osBinding.sourceFingerprint)fail('OS_ADMITTED_SOURCE_CHANGED');
   checkOsSource(source,osBinding.osEvidence,fixture);
  }
  attempt=Object.freeze({kind:'B00106_FIXED_DB_ATTEMPT_HANDLE',operationId:c.operationId,
   fixtureOnly:fixture,osProcessBindingVerified:!!osBinding,
   nonceSha256:bound.record.nonceSha256,eventPayloadSha256:bound.record.eventPayloadSha256});
  attempts.set(attempt,{candidate,source,writer:client,writerPid:a.backendPid,context:c,fixture,osBinding,
   historicalSnapshotSha256:sha(canonicalJson({row:prior.row,events:prior.previousEvents}))});
  const n=await client.query(NONCE_SQL,bound.nonceValues);
  if(n?.command!=='INSERT'||n.rowCount!==1)fail('EXACT_ONE_NONCE_INSERT_REQUIRED');
  const e=await client.query(EVENT_SQL,bound.eventValues);
  if(e?.command!=='INSERT'||e.rowCount!==1)fail('EXACT_ONE_EVENT_INSERT_REQUIRED');
  const beforeCommit=await identity(client,WRITER,fixture,c,false);freshProof(candidate,beforeCommit.nowMs,c);
  commitSent=true;
  if((await client.query('COMMIT'))?.command!=='COMMIT')fail('COMMIT_NOT_CONFIRMED');
  began=false;commitConfirmed=true;
  return Object.freeze({kind:fixture?'B00106_FIXED_DISPOSABLE_NONCE_EVENT_TRANSACTION_COMMITTED':
   'B00106_FIXED_LINUX_OS_NONCE_EVENT_TRANSACTION_COMMITTED',attempt,
   fixtureOnly:fixture,...(fixture?{syntheticNonceRowsInserted:1,syntheticEventRowsInserted:1}:
    {nonceRowsInserted:1,eventRowsInserted:1}),osProcessBindingVerified:!!osBinding,
   independentReadbackVerified:false,hostIdentityAuthenticated:!fixture&&!!osBinding,
   privateKeyCustodyAuthenticated:!fixture&&!!osBinding,actualEvent13Recorded:!fixture,
   liveEvent13Authorized:false,ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false,
   releaseDecision:fixture?'NO_GO_DISPOSABLE_DB_FIXTURE_ONLY':'NO_GO_INDEPENDENT_POSTCOMMIT_READBACK_REQUIRED'});
 }catch(cause){
  if(commitSent){
   const error=Error('B00106_LINUX_FIXED_DB_COMMIT_OUTCOME_UNKNOWN_NO_RETRY',{cause});
   error.commitOutcomeUnknown=true;error.retryAllowed=false;error.independentReconciliationRequired=true;
   error.reconciliation=attempt;failure=error;if(began)await rollback(client,error);throw error;
  }
  failure=cause;if(began)await rollback(client,cause);throw cause;
 }finally{
  if(osBinding)try{await disposeOsAssets(osBinding)}catch{
   if(failure)failure.osFixtureCleanupFailed=true;
   else{
    const error=Error('B00106_LINUX_FIXED_DB_OS_PUBLIC_FIXTURE_CLEANUP_FAILED');
    error.transactionCommitted=commitConfirmed;error.retryAllowed=false;
    error.osFixtureCleanupFailed=true;error.independentReconciliationRequired=!!attempt;
    error.reconciliation=attempt;throw error;
   }
  }
 }
}
/** Reconciles the retained proof on a separate authenticated reader. A copied
 * handle/JSON cannot replace it; process-loss recovery needs the separately
 * reviewed durable intent/trust archive and is not implemented by this module.
 * Reconciliation cannot silently renew the original operation/credential window.
 */
export async function readB00106V2LinuxFixedPostCommit(input={}){
 const {client,attempt,context}=options(input,['client','attempt','context']);
 const c=contextOf(context),fixture=mode(),bound=attempts.get(attempt);
 if(!bound||bound.fixture!==fixture||bound.writer===client)
  fail('INDEPENDENT_RECONCILIATION_HANDLE_REQUIRED');
 if(!fixture&&!bound.osBinding)fail('TRUSTED_OS_PROCESS_ADMISSION_REQUIRED');
 if(!sameContext(bound.context,c))fail('BOUND_OPERATION_CONTEXT_CHANGED');
 let began=false;
 try{
  await begin(client,READER,fixture,true);began=true;await limits(client);
  const a=await identity(client,READER,fixture,c,true);await readerCatalog(client);
  if(a.backendPid===bound.writerPid)fail('SEPARATE_READER_SESSION_REQUIRED');
  const nonce={...one(await client.query(B00106_FIXED_DB_NONCE_READBACK_SQL,[JOB,EVENT]))};
  for(const k of ['observed_at','expires_at','consumed_at'])nonce[k]=timestamp(nonce[k]);
  const event={...one(await client.query(B00106_FIXED_DB_EVENT_READBACK_SQL,[JOB,EVENT]))};
  event.received_at=timestamp(event.received_at);
  const clock=await identity(client,READER,fixture,c,true);
  const comparison=inspectB00106V2LinuxCustodyNoncePostCommit({candidate:bound.candidate,
   observedNonceRow:nonce,observedEventRow:event,nowMs:clock.nowMs});
  // Expired matching rows are durable evidence only. Fresh history is checked
  // only on the path that could later serve as a fresh operational checkpoint.
  if(comparison.freshAtReadback){
   const after=await history(client,clock.nowMs,13);
   if(sha(canonicalJson({row:after.row,events:after.previousEvents.slice(0,12)}))!==bound.historicalSnapshotSha256)
    fail('HISTORICAL_SNAPSHOT_CHANGED');
  }
  if((await client.query('COMMIT'))?.command!=='COMMIT')fail('READ_TRANSACTION_END_NOT_CONFIRMED');
  began=false;
  return Object.freeze({kind:'B00106_FIXED_DB_INDEPENDENT_DUAL_READBACK',fixtureOnly:fixture,
   databaseReaderAuthenticated:true,rowContentsMatch:comparison.rowContentsMatch,
   freshAtReadback:comparison.freshAtReadback,status:comparison.status,
   osProcessBindingVerified:!!bound.osBinding,
   hostIdentityAuthenticated:!fixture&&!!bound.osBinding,
   privateKeyCustodyAuthenticated:!fixture&&!!bound.osBinding,actualEvent13Recorded:!fixture,
   liveEvent13Authorized:false,
   ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false,retryAllowed:false,
   releaseDecision:fixture?'NO_GO_DISPOSABLE_DB_FIXTURE_ONLY':comparison.freshAtReadback?
    'EVENT13_RECORDED_OWNER_RECEIPT_REQUIRED':'NO_GO_EXPIRED_POSTCOMMIT_EVIDENCE_ONLY'});
 }catch(error){if(began)await rollback(client,error);throw error}
}
