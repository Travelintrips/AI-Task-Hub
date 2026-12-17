// CST-DEV B001-06: explicit dedicated PostgreSQL principal admission.
// No role creation, credentials, DDL, claims, results, or ACKs.
// This guard checks an already connected client; it cannot create a trusted connection.
export const B00106_POSTNATIVE_READER_ROLE='ai_task_b00106_observer_dev';
const deny=x=>{throw Error('B00106_POSTNATIVE_READER_PRINCIPAL_'+x)};

// Fully pinned server-side SQL. Never parameterize the expected role from
// request headers, JWT user_metadata, model output, or agent text.
export const B00106_POSTNATIVE_READER_PRINCIPAL_SQL=String.raw`
SELECT current_user AS current_role,session_user AS login_role,
 current_setting('transaction_read_only') AS transaction_read_only,
 COALESCE((SELECT ssl FROM pg_catalog.pg_stat_ssl
           WHERE pid=pg_catalog.pg_backend_pid()),false) AS tls_active,
 r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,
 r.rolcreatedb,r.rolreplication,
 EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members am WHERE am.member=r.oid) AS has_role_membership,
 has_schema_privilege(current_user,'public','USAGE') AS public_usage,
 has_schema_privilege(current_user,'public','CREATE') AS public_create,
 has_schema_privilege(current_user,'ai_task_bridge','USAGE') AS bridge_usage,
 has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS bridge_create,
 COALESCE((SELECT c.relrowsecurity FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname='autonomous_batches' AND c.relkind IN ('r','p')),false) AS batches_rls,
 EXISTS(SELECT 1 FROM pg_catalog.pg_policies p
  WHERE p.schemaname='public' AND p.tablename='autonomous_batches'
  AND p.cmd IN ('SELECT','ALL')
  AND 'ai_task_b00106_observer_dev'::name=ANY(p.roles)
  AND p.qual IS NOT NULL AND lower(btrim(p.qual)) <> 'true') AS batches_scoped_policy,
 COALESCE((SELECT c.relrowsecurity FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname='autonomous_batch_jobs' AND c.relkind IN ('r','p')),false) AS batch_jobs_rls,
 EXISTS(SELECT 1 FROM pg_catalog.pg_policies p
  WHERE p.schemaname='public' AND p.tablename='autonomous_batch_jobs'
  AND p.cmd IN ('SELECT','ALL')
  AND 'ai_task_b00106_observer_dev'::name=ANY(p.roles)
  AND p.qual IS NOT NULL AND lower(btrim(p.qual)) <> 'true') AS batch_jobs_scoped_policy,
 COALESCE((SELECT c.relrowsecurity FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='ai_task_bridge' AND c.relname='jobs' AND c.relkind IN ('r','p')),false) AS bridge_jobs_rls,
 EXISTS(SELECT 1 FROM pg_catalog.pg_policies p
  WHERE p.schemaname='ai_task_bridge' AND p.tablename='jobs'
  AND p.cmd IN ('SELECT','ALL')
  AND 'ai_task_b00106_observer_dev'::name=ANY(p.roles)
  AND p.qual IS NOT NULL AND lower(btrim(p.qual)) <> 'true') AS bridge_jobs_scoped_policy,
 COALESCE((SELECT c.relrowsecurity FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='ai_task_bridge' AND c.relname='job_events' AND c.relkind IN ('r','p')),false) AS events_rls,
 EXISTS(SELECT 1 FROM pg_catalog.pg_policies p
  WHERE p.schemaname='ai_task_bridge' AND p.tablename='job_events'
  AND p.cmd IN ('SELECT','ALL')
  AND 'ai_task_b00106_observer_dev'::name=ANY(p.roles)
  AND p.qual IS NOT NULL AND lower(btrim(p.qual)) <> 'true') AS events_scoped_policy,
 has_table_privilege(current_user,'public.autonomous_batches','SELECT') AS batches_select,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','SELECT') AS batch_jobs_select,
 has_table_privilege(current_user,'ai_task_bridge.jobs','SELECT') AS bridge_jobs_select,
 has_table_privilege(current_user,'ai_task_bridge.job_events','SELECT') AS events_select,
 has_table_privilege(current_user,'public.autonomous_batches','INSERT') AS batches_insert,
 has_table_privilege(current_user,'public.autonomous_batches','UPDATE') AS batches_update,
 has_table_privilege(current_user,'public.autonomous_batches','DELETE') AS batches_delete,
 has_table_privilege(current_user,'public.autonomous_batches','TRUNCATE') AS batches_truncate,
 has_table_privilege(current_user,'public.autonomous_batches','REFERENCES') AS batches_references,
 has_table_privilege(current_user,'public.autonomous_batches','TRIGGER') AS batches_trigger,
 has_table_privilege(current_user,'public.autonomous_batches','MAINTAIN') AS batches_maintain,
 has_any_column_privilege(current_user,'public.autonomous_batches','INSERT') AS batches_column_insert,
 has_any_column_privilege(current_user,'public.autonomous_batches','UPDATE') AS batches_column_update,
 has_any_column_privilege(current_user,'public.autonomous_batches','REFERENCES') AS batches_column_references,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','INSERT') AS batch_jobs_insert,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','UPDATE') AS batch_jobs_update,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','DELETE') AS batch_jobs_delete,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','TRUNCATE') AS batch_jobs_truncate,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','REFERENCES') AS batch_jobs_references,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','TRIGGER') AS batch_jobs_trigger,
 has_table_privilege(current_user,'public.autonomous_batch_jobs','MAINTAIN') AS batch_jobs_maintain,
 has_any_column_privilege(current_user,'public.autonomous_batch_jobs','INSERT') AS batch_jobs_column_insert,
 has_any_column_privilege(current_user,'public.autonomous_batch_jobs','UPDATE') AS batch_jobs_column_update,
 has_any_column_privilege(current_user,'public.autonomous_batch_jobs','REFERENCES') AS batch_jobs_column_references,
 has_table_privilege(current_user,'ai_task_bridge.jobs','INSERT') AS bridge_jobs_insert,
 has_table_privilege(current_user,'ai_task_bridge.jobs','UPDATE') AS bridge_jobs_update,
 has_table_privilege(current_user,'ai_task_bridge.jobs','DELETE') AS bridge_jobs_delete,
 has_table_privilege(current_user,'ai_task_bridge.jobs','TRUNCATE') AS bridge_jobs_truncate,
 has_table_privilege(current_user,'ai_task_bridge.jobs','REFERENCES') AS bridge_jobs_references,
 has_table_privilege(current_user,'ai_task_bridge.jobs','TRIGGER') AS bridge_jobs_trigger,
 has_table_privilege(current_user,'ai_task_bridge.jobs','MAINTAIN') AS bridge_jobs_maintain,
 has_any_column_privilege(current_user,'ai_task_bridge.jobs','INSERT') AS bridge_jobs_column_insert,
 has_any_column_privilege(current_user,'ai_task_bridge.jobs','UPDATE') AS bridge_jobs_column_update,
 has_any_column_privilege(current_user,'ai_task_bridge.jobs','REFERENCES') AS bridge_jobs_column_references,
 has_table_privilege(current_user,'ai_task_bridge.job_events','INSERT') AS events_insert,
 has_table_privilege(current_user,'ai_task_bridge.job_events','UPDATE') AS events_update,
 has_table_privilege(current_user,'ai_task_bridge.job_events','DELETE') AS events_delete,
 has_table_privilege(current_user,'ai_task_bridge.job_events','TRUNCATE') AS events_truncate,
 has_table_privilege(current_user,'ai_task_bridge.job_events','REFERENCES') AS events_references,
 has_table_privilege(current_user,'ai_task_bridge.job_events','TRIGGER') AS events_trigger,
 has_table_privilege(current_user,'ai_task_bridge.job_events','MAINTAIN') AS events_maintain,
 has_any_column_privilege(current_user,'ai_task_bridge.job_events','INSERT') AS events_column_insert,
 has_any_column_privilege(current_user,'ai_task_bridge.job_events','UPDATE') AS events_column_update,
 has_any_column_privilege(current_user,'ai_task_bridge.job_events','REFERENCES') AS events_column_references
 FROM pg_catalog.pg_roles r
 WHERE r.rolname=current_user`.trim();
const positive=['rolcanlogin','tls_active','public_usage','bridge_usage',
 'batches_select','batch_jobs_select','bridge_jobs_select','events_select',
 'batches_rls','batch_jobs_rls','bridge_jobs_rls','events_rls',
 'batches_scoped_policy','batch_jobs_scoped_policy','bridge_jobs_scoped_policy','events_scoped_policy'];
const negative=['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication',
 'public_create','bridge_create','has_role_membership',
 'batches_insert','batches_update','batches_delete','batches_truncate','batches_references','batches_trigger','batches_maintain','batches_column_insert','batches_column_update','batches_column_references',
 'batch_jobs_insert','batch_jobs_update','batch_jobs_delete','batch_jobs_truncate','batch_jobs_references','batch_jobs_trigger','batch_jobs_maintain','batch_jobs_column_insert','batch_jobs_column_update','batch_jobs_column_references',
 'bridge_jobs_insert','bridge_jobs_update','bridge_jobs_delete','bridge_jobs_truncate','bridge_jobs_references','bridge_jobs_trigger','bridge_jobs_maintain','bridge_jobs_column_insert','bridge_jobs_column_update','bridge_jobs_column_references',
 'events_insert','events_update','events_delete','events_truncate','events_references','events_trigger','events_maintain','events_column_insert','events_column_update','events_column_references'];

/**
 * Fail closed unless session_user and current_user are the SAME pinned login
 * and the effective DB role has exactly the minimum direct table privileges.
 * This is a prerequisite, not a verified producer, custodian or Owner receipt.
 * RLS and a dedicated non-trivial SELECT policy on all four tables are REQUIRED
 * but are not sufficient to prove row isolation. Column-level mutation,
 * MAINTAIN privileges and all role memberships are denied. Other permissive
 * policies and SECURITY DEFINER functions still require separate DBA audit.
 * No policy is created or changed by this code.
 */
export async function requireB00106DedicatedReaderPrincipal(client){
 if(!client||typeof client.query!=='function')deny('DB_CLIENT_REQUIRED');
 const result=await client.query(B00106_POSTNATIVE_READER_PRINCIPAL_SQL);
 if(result?.rowCount!==1||result.rows?.length!==1)deny('UNIQUE_ROLE_REQUIRED');
 const role=result.rows[0];
 if(role.current_role!==B00106_POSTNATIVE_READER_ROLE||
    role.login_role!==B00106_POSTNATIVE_READER_ROLE)
   deny('DEDICATED_LOGIN_REQUIRED');
 if(role.transaction_read_only!=='on')deny('READ_ONLY_TRANSACTION_REQUIRED');
 if(positive.some(k=>role[k]!==true))deny('SELECT_RLS_POLICY_OR_TLS_UNVERIFIED');
 if(negative.some(k=>role[k]!==false))deny('EXCESS_DATABASE_PRIVILEGE');
 return Object.freeze({
  role:B00106_POSTNATIVE_READER_ROLE,readOnly:true,tlsVerified:true,
  tableAccessVerified:true,dbEventProofVerified:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false,
  releaseDecision:'NO_GO'
 });
}
