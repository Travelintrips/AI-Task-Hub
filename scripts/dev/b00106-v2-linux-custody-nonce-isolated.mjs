// Executable adapter for DISPOSABLE TESTS ONLY. Never a runtime entrypoint.
// No pg import, connector, credential loader, fallback endpoint or live grant.
import {TLSSocket} from 'node:tls';
import {
 requireB00106V2LinuxCustodyNonceCandidate,
 B00106_LINUX_CUSTODY_NONCE_COLUMNS,
 B00106_LINUX_CUSTODY_NONCE_INSERT_SQL
} from '../../artifacts/api-server/src/lib/b00106-v2-linux-custody-nonce-plan.mjs';
import {
 B00106_EVENT13_WRITER_ROLE,requireB00106Event13DedicatedWriterPrincipal
} from '../../artifacts/api-server/src/lib/b00106-v2-event13-writer-principal.mjs';
import {B00106_V2_EVENT13_ONESHOT_INSERT_SQL}
 from '../../artifacts/api-server/src/lib/b00106-v2-event13-insert-plan.mjs';

export const B00106_LINUX_MIGRATION_FIXTURE_DATABASE='b00106_linux_migration_isolated_20261209';
export const B00106_LINUX_MIGRATION_FIXTURE_OPTIN='DISPOSABLE_LOCAL_PG17_ONLY';
const fail=x=>{throw Error('B00106_LINUX_NONCE_ISOLATED_'+x)};
const ROLE=B00106_EVENT13_WRITER_ROLE;
const EXPECTED_POLICY="((job_id = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid) AND "+
 "(event_id = 'b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'::text) AND "+
 "(purpose = 'CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2'::text))";
export const B00106_LINUX_NONCE_FIXTURE_IDLE_SQL=
 "SELECT current_database()::text AS database_name";
export const B00106_LINUX_NONCE_FIXTURE_IDENTITY_SQL=
 "SELECT current_database()::text AS database_name,current_user::text AS actor,"+
 "session_user::text AS login,host(inet_server_addr()) AS server_address,"+
 "inet_server_port() AS server_port,current_setting('server_version_num')::int AS version,"+
 "current_setting('transaction_isolation') AS isolation,"+
 "current_setting('transaction_read_only') AS readonly,"+
 "(SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls";
export const B00106_LINUX_NONCE_FIXTURE_CLOCK_SQL=
 "SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint::text AS now_ms";
export const B00106_LINUX_NONCE_FIXTURE_CATALOG_SQL=[
 'SELECT c.relrowsecurity AS rls,c.relforcerowsecurity AS force_rls,',
 'c.relowner=r.oid AS owned_by_writer,',
 "has_table_privilege(current_user,c.oid,'INSERT') AS broad_insert,",
 "has_any_column_privilege(current_user,c.oid,'SELECT') AS can_select,",
 "has_any_column_privilege(current_user,c.oid,'UPDATE') AS can_update,",
 "has_any_column_privilege(current_user,c.oid,'REFERENCES') AS can_references,",
 "has_table_privilege(current_user,c.oid,'DELETE') AS can_delete,",
 "has_table_privilege(current_user,c.oid,'TRUNCATE') AS can_truncate,",
 "has_table_privilege(current_user,c.oid,'TRIGGER') AS can_trigger,",
 '(SELECT array_agg(a.attname::text ORDER BY a.attname::text)',
 ' FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped',
 " AND has_column_privilege(current_user,a.attrelid,a.attnum,'INSERT')) AS insert_columns,",
 '(SELECT pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_policy p',
 " WHERE p.polrelid=c.oid AND p.polname='b00106_linux_custody_nonce_fixture_insert'",
 " AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY[r.oid]::oid[]) AS exact_policy,",
 '(SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid',
 " AND p.polcmd IN ('a','*') AND (0::oid=ANY(p.polroles) OR r.oid=ANY(p.polroles))) AS policy_count,",
 '(SELECT count(*)::int FROM pg_constraint f WHERE f.conrelid=c.oid',
 " AND f.contype='f' AND f.condeferrable AND f.condeferred AND f.convalidated",
 " AND f.confrelid='ai_task_bridge.job_events'::regclass) AS deferred_event_fk_count,",
 '(SELECT count(*)::int FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid',
 " WHERE t.tgrelid=c.oid AND t.tgname='b00106_linux_nonce_fixture_commit_freshness'",
 " AND t.tgenabled='O' AND t.tgdeferrable AND t.tginitdeferred",
 ' AND NOT p.prosecdef) AS invoker_commit_guard_count',
 'FROM pg_roles r CROSS JOIN pg_class c WHERE r.rolname=current_user',
 "AND c.oid='ai_task_bridge.b00106_linux_custody_nonce_consumptions'::regclass"
].join(' ');

function onlyFixture(client){
 if(process.env.NODE_ENV!=='test'||process.env.APP_ENV!=='development'||
    process.env.NODE_TEST_CONTEXT!=='child-v8'||
    process.env.B00106_LINUX_MIGRATION_FIXTURE_ENABLED!==B00106_LINUX_MIGRATION_FIXTURE_OPTIN)
  fail('NO_GO_LIVE_NONCE_SCOPE_NOT_APPROVED');
 const settings=client?.connectionParameters,socket=client?.connection?.stream;
 if(typeof client?.query!=='function'||settings?.host!=='127.0.0.1'||
    settings.database!==B00106_LINUX_MIGRATION_FIXTURE_DATABASE||
    settings.user!==ROLE||!Number.isInteger(settings.port)||settings.port<=1024||
    settings.port>65535||settings.ssl?.rejectUnauthorized!==true||
    !settings.ssl.ca||settings.ssl.servername!=='localhost'||
    !(socket instanceof TLSSocket)||socket.encrypted!==true||socket.authorized!==true||
    socket.destroyed===true||socket.remoteAddress!=='127.0.0.1'||
    socket.remotePort!==settings.port||!['TLSv1.2','TLSv1.3'].includes(socket.getProtocol())||
    !socket.getPeerCertificate()?.raw)
  fail('EXACT_LOOPBACK_TLS_FIXTURE_CLIENT_REQUIRED');
}
async function requireIdleConnection(client){
 const connection=client.connection;
 if(typeof connection.on!=='function'||typeof connection.removeListener!=='function')
  fail('BACKEND_TRANSACTION_STATUS_REQUIRED');
 let status;
 const listener=message=>{status=message?.status};
 connection.on('readyForQuery',listener);
 let result;
 try{result=await client.query(B00106_LINUX_NONCE_FIXTURE_IDLE_SQL)}
 finally{connection.removeListener('readyForQuery',listener)}
 if(oneRow(result).database_name!==B00106_LINUX_MIGRATION_FIXTURE_DATABASE||status!=='I')
  fail('FRESH_UNSHARED_IDLE_CONNECTION_REQUIRED');
}
function oneRow(result){
 if(result?.rowCount!==1||result.rows?.length!==1)fail('EXACT_DB_ROW_REQUIRED');
 return result.rows[0];
}
async function fresh(client,bound){
 const value=oneRow(await client.query(B00106_LINUX_NONCE_FIXTURE_CLOCK_SQL));
 if(typeof value.now_ms!=='string'||!/^[0-9]+$/.test(value.now_ms))
  fail('DATABASE_CLOCK_REQUIRED');
 const now=Number(value.now_ms),r=bound.record;
 const observed=Date.parse(r.observedAt),expires=Date.parse(r.expiresAt);
 const proof=JSON.parse(bound.eventValues[4]).authProof;
 const issued=Date.parse(proof.issuedAt),signatureExpiry=Date.parse(proof.expiresAt);
 if(!Number.isSafeInteger(now)||now<=0||observed>now+5000||
    expires<=now||expires<=observed||expires-observed>90000||
    !Number.isFinite(issued)||!Number.isFinite(signatureExpiry)||issued>now+5000||
    now-issued>120000||signatureExpiry<=now||signatureExpiry<=issued||
    signatureExpiry-issued>120000)
  fail('DATABASE_FRESHNESS_REJECTED');
}
async function guards(client){
 const a=oneRow(await client.query(B00106_LINUX_NONCE_FIXTURE_IDENTITY_SQL));
 if(a.database_name!==B00106_LINUX_MIGRATION_FIXTURE_DATABASE||
    a.actor!==ROLE||a.login!==ROLE||a.server_address!=='127.0.0.1'||
    a.server_port!==client.connectionParameters.port||
    !Number.isInteger(a.version)||a.version<170000||a.version>=180000||
    a.isolation!=='serializable'||a.readonly!=='off'||a.tls!==true)
  fail('EXACT_DISPOSABLE_DB_IDENTITY_REQUIRED');
 await requireB00106Event13DedicatedWriterPrincipal(client);
 const g=oneRow(await client.query(B00106_LINUX_NONCE_FIXTURE_CATALOG_SQL));
 if(g.rls!==true||g.force_rls!==true||
    ['owned_by_writer','broad_insert','can_select','can_update','can_references',
     'can_delete','can_truncate','can_trigger'].some(k=>g[k]!==false)||
    !Array.isArray(g.insert_columns)||
    g.insert_columns.join('|')!==B00106_LINUX_CUSTODY_NONCE_COLUMNS.slice().sort().join('|')||
    g.exact_policy!==EXPECTED_POLICY||g.policy_count!==1||
    g.deferred_event_fk_count!==1||g.invoker_commit_guard_count!==1)
  fail('PROPOSED_NONCE_CATALOG_DRIFT');
}
function uncertain(cause,rollbackFailed=false){
 const error=Error('B00106_LINUX_NONCE_ISOLATED_COMMIT_OUTCOME_UNKNOWN_NO_RETRY',{cause});
 error.commitOutcomeUnknown=true;
 error.independentReconciliationRequired=true;
 error.retryAllowed=false;
 error.fixtureOnly=true;
 error.rollbackAlsoFailed=rollbackFailed;
 return error;
}

/** Live adapter remains unimplemented/unapproved. This owns one fixed
 * transaction; caller cannot choose SQL or SET CONSTRAINTS. A raw DB writer
 * can force deferred checks early, so the constraint trigger alone is NOT
 * a security guarantee against arbitrary SQL from a credential holder.
 * A separate authenticated reader must check both committed rows/freshness.
 */
export async function executeB00106V2LinuxCustodyNonceIsolated({client,candidate}={}){
 onlyFixture(client);
 const bound=requireB00106V2LinuxCustodyNonceCandidate(candidate);
 // Observe backend ReadyForQuery status, never accept caller-declared idle.
 // The caller must keep this test connection unshared for the whole call.
 await requireIdleConnection(client);
 let began=false,commitSent=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE');began=true;
  await client.query("SET LOCAL search_path=pg_catalog");
  await client.query("SET LOCAL lock_timeout='1s'");
  await client.query("SET LOCAL statement_timeout='5s'");
  await client.query("SET LOCAL idle_in_transaction_session_timeout='5s'");
  await guards(client);
  await fresh(client,bound);
  const nonce=await client.query(B00106_LINUX_CUSTODY_NONCE_INSERT_SQL,bound.nonceValues);
  if(nonce?.command!=='INSERT'||nonce.rowCount!==1)fail('EXACT_ONE_NONCE_INSERT_REQUIRED');
  const event=await client.query(B00106_V2_EVENT13_ONESHOT_INSERT_SQL,bound.eventValues);
  if(event?.command!=='INSERT'||event.rowCount!==1)fail('EXACT_ONE_EVENT_INSERT_REQUIRED');
  await fresh(client,bound);
  commitSent=true;
  const committed=await client.query('COMMIT');
  if(committed?.command!=='COMMIT')throw uncertain();
  return Object.freeze({
   kind:'B00106_DISPOSABLE_LINUX_NONCE_AND_EVENT13_TRANSACTION_COMMITTED',
   fixtureOnly:true,syntheticNonceRowsInserted:1,syntheticEventRowsInserted:1,
   independentPostCommitReadbackVerified:false,
   hostIdentityAuthenticated:false,privateKeyCustodyAuthenticated:false,
   liveLedgerScopeApproved:false,liveEvent13Authorized:false,
   ownerApprovalRecorded:false,grantsClaim:false,grantsWorker:false,grantsAck:false,
   releaseDecision:'NO_GO_LIVE_SCHEMA_AUTHORITY_AND_HOST_CUSTODY_REQUIRED'
  });
 }catch(error){
  let rollbackFailed=false;
  if(began)try{await client.query('ROLLBACK')}catch{rollbackFailed=true}
  if(commitSent)throw uncertain(error,rollbackFailed);
  if(rollbackFailed){
   const unknown=Error('B00106_LINUX_NONCE_ISOLATED_ROLLBACK_UNCONFIRMED_NO_RETRY',{cause:error});
   unknown.rollbackOutcomeUnknown=true;unknown.retryAllowed=false;unknown.fixtureOnly=true;
   throw unknown;
  }
  throw error;
 }
}
