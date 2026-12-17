// CST-DEV B001-06: source-only admission guard for a FUTURE narrowly scoped
// dedicated PostgreSQL V2 custodian-event13 writer session. No DB connection
// creation, SQL DML, credential provisioning, role change or release grant.
// The dormant NOLOGIN role is intentionally NOT sufficient in live DEV.
import {createHash} from 'node:crypto';
export const B00106_EVENT13_RLS_POLICY_SHA256='9d410b49697885adbeef1a1ddc081cfa9113c55e7c478ea117e42be1b4d82c6c';
const sha256=s=>createHash('sha256').update(s,'utf8').digest('hex');
export const B00106_EVENT13_WRITER_ROLE='ai_task_b00106_v2_custodian_event_writer_dev';
export const B00106_EVENT13_WRITER_COLUMNS=Object.freeze([
 'event_id','job_id','kind','payload','sender'
]);
const NAME=B00106_EVENT13_WRITER_ROLE;
const deny=x=>{throw Error('B00106_EVENT13_WRITER_PRINCIPAL_'+x)};
const BOOL_POS=['ssl_active','rolcanlogin','events_rls_enabled',
 'schema_bridge_usage'];
const BOOL_NEG=['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole',
 'rolreplication','rolinherit','has_role_membership','schema_bridge_create',
 'schema_public_create','role_owns_event_table',
 'events_table_select','events_table_insert','events_table_update','events_table_delete',
 'events_table_truncate','events_table_references','events_table_trigger',
 'events_any_column_select','events_any_column_update','events_any_column_references'];
export const B00106_EVENT13_WRITER_PRINCIPAL_SQL=String.raw`
SELECT current_user AS current_role,session_user AS login_role,
 current_setting('transaction_read_only') AS transaction_read_only,
 COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl
  WHERE pid=pg_catalog.pg_backend_pid()),false) AS ssl_active,
 r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreatedb,r.rolcreaterole,
 r.rolreplication,r.rolinherit,r.rolconnlimit,
 (r.rolvaliduntil IS NOT NULL AND r.rolvaliduntil > clock_timestamp()) AS password_not_expired,
 EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members am WHERE am.member=r.oid) AS has_role_membership,
 has_schema_privilege(current_user,'ai_task_bridge','USAGE') AS schema_bridge_usage,
 has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS schema_bridge_create,
 has_schema_privilege(current_user,'public','CREATE') AS schema_public_create,
 has_table_privilege(current_user,'ai_task_bridge.job_events','SELECT') AS events_table_select,
 has_table_privilege(current_user,'ai_task_bridge.job_events','INSERT') AS events_table_insert,
 has_table_privilege(current_user,'ai_task_bridge.job_events','UPDATE') AS events_table_update,
 has_table_privilege(current_user,'ai_task_bridge.job_events','DELETE') AS events_table_delete,
 has_table_privilege(current_user,'ai_task_bridge.job_events','TRUNCATE') AS events_table_truncate,
 has_table_privilege(current_user,'ai_task_bridge.job_events','REFERENCES') AS events_table_references,
 has_table_privilege(current_user,'ai_task_bridge.job_events','TRIGGER') AS events_table_trigger,
 has_any_column_privilege(current_user,'ai_task_bridge.job_events','SELECT') AS events_any_column_select,
 has_any_column_privilege(current_user,'ai_task_bridge.job_events','UPDATE') AS events_any_column_update,
 has_any_column_privilege(current_user,'ai_task_bridge.job_events','REFERENCES') AS events_any_column_references,
 (SELECT coalesce(array_agg(attname::text ORDER BY attname::text)
  FILTER (WHERE has_column_privilege(current_user,attrelid,attnum,'INSERT')),
   ARRAY[]::text[]) FROM pg_catalog.pg_attribute
   WHERE attrelid='ai_task_bridge.job_events'::regclass
   AND attnum>0 AND NOT attisdropped) AS actual_insert_columns,
 (SELECT relrowsecurity FROM pg_catalog.pg_class
  WHERE oid='ai_task_bridge.job_events'::regclass) AS events_rls_enabled,
 (SELECT relforcerowsecurity FROM pg_catalog.pg_class
  WHERE oid='ai_task_bridge.job_events'::regclass) AS events_force_rls,
 (SELECT relowner=r.oid FROM pg_catalog.pg_class
  WHERE oid='ai_task_bridge.job_events'::regclass) AS role_owns_event_table,
 (SELECT pg_get_expr(p.polwithcheck,p.polrelid) FROM pg_catalog.pg_policy p
  WHERE p.polrelid='ai_task_bridge.job_events'::regclass
  AND p.polname='b00106_v2_custodian_event13_insert_dev'
  AND p.polcmd='a' AND p.polpermissive
  AND p.polroles=ARRAY[r.oid]::oid[]) AS event13_actual_with_check,
 (SELECT count(*)::int FROM pg_catalog.pg_policy p
  WHERE p.polrelid='ai_task_bridge.job_events'::regclass
  AND p.polcmd IN ('a','*') AND
   (0::oid=ANY(p.polroles) OR r.oid=ANY(p.polroles))) AS applicable_insert_policy_count
FROM pg_catalog.pg_roles r WHERE r.rolname=current_user`.trim();

export async function requireB00106Event13DedicatedWriterPrincipal(client){
 if(!client||typeof client.query!=='function')deny('DB_CLIENT_REQUIRED');
 const result=await client.query(B00106_EVENT13_WRITER_PRINCIPAL_SQL);
 if(result?.rowCount!==1||result.rows?.length!==1)deny('UNIQUE_ROLE_NOT_VERIFIED');
 const role=result.rows[0];
 if(role.current_role!==NAME||role.login_role!==NAME)
  deny('EXACT_DIRECT_LOGIN_REQUIRED_NO_SET_ROLE');
 if(role.transaction_read_only!=='off'||role.password_not_expired!==true||
    role.rolconnlimit!==1)deny('ACTIVE_SCOPED_TTL_LOGIN_REQUIRED');
 for(const name of BOOL_POS)if(role[name]!==true)
  deny('TLS_OR_MINIMUM_DB_RLS_NOT_AUTHENTICATED');
 // FORCE RLS is an existing connector requirement, independent of the
 // non-owner/NOBYPASSRLS checks below. Missing catalog evidence fails closed.
 if(role.events_force_rls!==true)deny('FORCE_RLS_REQUIRED');
 for(const name of BOOL_NEG)if(role[name]!==false)
  deny('EXCESS_PRIVILEGE_OR_ROLE_MEMBERSHIP');
 // Pin the FULL PostgreSQL17 deparsed predicate (not merely its non-null
 // presence) and reject every extra applicable INSERT/ALL RLS policy,
 // including PUBLIC. Other named roles cannot apply because membership is
 // separately forbidden. Rebase on new database engine only after
 // re-running the disposable PG17 fingerprint tests; never accept DRIFT.
 if(typeof role.event13_actual_with_check!=='string'||
   sha256(role.event13_actual_with_check)!==B00106_EVENT13_RLS_POLICY_SHA256)
   deny('EXACT_EVENT13_RLS_PREDICATE_REQUIRED');
 if(role.applicable_insert_policy_count!==1)
   deny('EXTRA_PUBLIC_OR_ROLE_INSERT_POLICY_FORBIDDEN');
 if(!Array.isArray(role.actual_insert_columns)||
  role.actual_insert_columns.join('|')!==B00106_EVENT13_WRITER_COLUMNS.join('|'))
  deny('EXACT_FIVE_INSERT_COLUMNS_ONLY');
 // A valid SQL principal is only one boundary. The caller must still prove
 // custody of the fresh signed V2 event, independent readback and one-shot CAS.
 return Object.freeze({
  kind:'B00106_EVENT13_FUTURE_WRITER_PRINCIPAL_SOURCE_PRECHECK',
  exactWriterRole:NAME,sslAndRlsCatalogChecked:true,
  allowedInsertColumns:B00106_EVENT13_WRITER_COLUMNS,
  realClientCreatedOrAuthenticatedByThisModule:false,
  event13SignedByThisModule:false,event13Inserted:false,
  independentOsCustodianAuthenticated:false,
  independentReaderVerified:false,ownerApprovalRecorded:false,
  grantsClaim:false,grantsWorker:false,grantsAck:false,
  releaseDecision:'NO_GO_LIVE_CUSTODY_AND_POSTCOMMIT_READBACK_REQUIRED'
 });
}
