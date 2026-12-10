-- Shared catalog checks only; no credentials, role changes, activation or persistent helper.
-- This fragment requires a fixed entrypoint and fresh admin session.
-- READ COMMITTED plus explicit relation locks observes state after lock acquisition.
-- This administrative DDL mode does not change the runtime writer's SERIALIZABLE transaction.
CREATE TEMP VIEW b00106_linux_nonce_migration_baseline AS
WITH target AS (
 SELECT c.oid,c.relname,n.nspname,c.relowner,c.relrowsecurity,c.relforcerowsecurity,c.relacl,c.relkind,c.relispartition,c.relnamespace
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE c.oid='ai_task_bridge.job_events'::regclass
), relevant_role_ids AS (
 SELECT relowner AS oid FROM target
 UNION SELECT a.grantee FROM target t CROSS JOIN LATERAL aclexplode(t.relacl) a WHERE a.grantee<>0
 UNION SELECT unnest(p.polroles) FROM pg_catalog.pg_policy p JOIN target t ON p.polrelid=t.oid
 UNION SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('aicore_dev_runtime','ai_task_hostinger','postgres','ai_task_b00106_observer_dev','ai_task_b00106_failure_writer_dev','ai_task_b00106_ack_writer_dev','ai_task_b00106_v2_custodian_event_writer_dev')
), snapshot AS (
 SELECT jsonb_build_object(
  'database',current_database(),'serverVersionNum',current_setting('server_version_num'),
  'table',(SELECT jsonb_build_object('name',nspname||'.'||relname,'owner',pg_get_userbyid(relowner),'rls',relrowsecurity,'forceRls',relforcerowsecurity,'kind',relkind,'isPartition',relispartition,'children',(SELECT count(*) FROM pg_catalog.pg_inherits i WHERE i.inhparent=target.oid),'parents',(SELECT count(*) FROM pg_catalog.pg_inherits i WHERE i.inhrelid=target.oid)) FROM target),
  'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,'roles',(SELECT jsonb_agg(CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x) END ORDER BY CASE WHEN x=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x) END) FROM unnest(p.polroles) x),'using',pg_get_expr(p.polqual,p.polrelid),'withCheck',pg_get_expr(p.polwithcheck,p.polrelid)) ORDER BY p.polname) FROM pg_catalog.pg_policy p JOIN target t ON p.polrelid=t.oid),
  'roles',(SELECT jsonb_agg(jsonb_build_object('name',r.rolname,'login',r.rolcanlogin,'superuser',r.rolsuper,'bypassRls',r.rolbypassrls,'inherit',r.rolinherit,'createDb',r.rolcreatedb,'createRole',r.rolcreaterole,'replication',r.rolreplication,'connectionLimit',r.rolconnlimit,'validUntil',r.rolvaliduntil) ORDER BY r.rolname) FROM pg_catalog.pg_roles r WHERE r.oid IN (SELECT oid FROM relevant_role_ids)),
  'memberships',(SELECT COALESCE(jsonb_agg(jsonb_build_object('role',pg_get_userbyid(m.roleid),'member',pg_get_userbyid(m.member),'admin',m.admin_option,'inherit',m.inherit_option,'set',m.set_option) ORDER BY m.roleid,m.member),'[]'::jsonb) FROM pg_catalog.pg_auth_members m WHERE m.roleid IN (SELECT oid FROM relevant_role_ids) OR m.member IN (SELECT rr.oid FROM relevant_role_ids rr JOIN pg_catalog.pg_roles r2 ON r2.oid=rr.oid WHERE r2.rolname<>'postgres')),
  'schemaAccess',(SELECT jsonb_agg(jsonb_build_object('role',r.rolname,'usage',has_schema_privilege(r.oid,t.relnamespace,'USAGE'),'create',has_schema_privilege(r.oid,t.relnamespace,'CREATE')) ORDER BY r.rolname) FROM pg_catalog.pg_roles r CROSS JOIN target t WHERE r.oid IN (SELECT oid FROM relevant_role_ids)),
  'tableAcl',(SELECT COALESCE(jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY a.grantee,a.privilege_type),'[]'::jsonb) FROM target t CROSS JOIN LATERAL aclexplode(t.relacl) a),
  'columnAcl',(SELECT COALESCE(jsonb_agg(jsonb_build_object('column',at.attname,'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,'privilege',a.privilege_type,'grantable',a.is_grantable) ORDER BY at.attname,a.grantee,a.privilege_type),'[]'::jsonb) FROM pg_catalog.pg_attribute at JOIN target t ON at.attrelid=t.oid CROSS JOIN LATERAL aclexplode(at.attacl) a WHERE at.attnum>0 AND NOT at.attisdropped),
  'constraints',(SELECT jsonb_agg(jsonb_build_object('name',c.conname,'type',c.contype,'validated',c.convalidated,'definition',pg_get_constraintdef(c.oid)) ORDER BY c.conname) FROM pg_catalog.pg_constraint c JOIN target t ON c.conrelid=t.oid),
  'noninternalTriggers',(SELECT COALESCE(jsonb_agg(jsonb_build_object('name',tr.tgname,'enabled',tr.tgenabled,'function',tr.tgfoid::regproc::text,'functionOwner',pg_get_userbyid(p.proowner),'securityDefiner',p.prosecdef) ORDER BY tr.tgname),'[]'::jsonb) FROM pg_catalog.pg_trigger tr JOIN target t ON tr.tgrelid=t.oid JOIN pg_catalog.pg_proc p ON p.oid=tr.tgfoid WHERE NOT tr.tgisinternal),
  'b00106',jsonb_build_object(
    'eventRowsSha256',(SELECT encode(sha256(convert_to(COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]'::jsonb)::text,'UTF8')),'hex') FROM ai_task_bridge.job_events e WHERE e.job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
    'eventCount',(SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
    'event13Count',(SELECT count(*) FROM ai_task_bridge.job_events WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid AND (event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c' OR kind='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED')),
    'otpIssues',(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_issues WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid),
    'otpConsumptions',(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_consumptions WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)
  )
 ) AS value
)
SELECT value AS baseline FROM snapshot;

CREATE FUNCTION pg_temp.b00106_linux_nonce_preflight(operation text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $guard$
DECLARE target text; writer oid; reader oid; events oid; snapshot jsonb; normalized jsonb;
BEGIN
 IF (SELECT count(*) FROM pg_temp.b00106_linux_nonce_migration_context)<>1
    OR operation NOT IN ('prepare','rollback')
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_FIXED_ENTRY_REQUIRED'; END IF;
 SELECT c.target INTO target FROM pg_temp.b00106_linux_nonce_migration_context c;
 IF current_user<>'postgres' OR session_user<>current_user
    OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
    OR current_setting('transaction_isolation')<>'read committed'
    OR current_setting('transaction_read_only')<>'off'
    OR NOT COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false)
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_DIRECT_PG17_TLS_ADMIN_REQUIRED'; END IF;
 -- Session context selects a fixed entrypoint; it is not hostname/Owner authority.
 -- The live executor must independently pin DNS and CA with sslmode=verify-full.
 IF target='CST_DEV_PREPARATION' THEN
  IF current_database()<>'postgres' OR inet_server_addr() IS NULL
     OR inet_server_port()<>5432 OR inet_server_addr() <<= '127.0.0.0/8'::inet
     OR inet_server_addr()='::1'::inet
     OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres'
        AND rolcanlogin AND NOT rolsuper AND rolbypassrls)
  THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_LIVE_TARGET_REJECTED'; END IF;
 ELSIF target='ISOLATED_PG17_PREPARATION_TEST' THEN
  IF current_database()<>'b00106_linux_nonce_prepare_isolated_20261210'
     OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet
     OR inet_server_port() NOT BETWEEN 1025 AND 65535
     OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres' AND rolsuper)
  THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_FIXTURE_TARGET_REJECTED'; END IF;
 ELSE RAISE EXCEPTION 'B00106_NONCE_PREPARATION_FIXED_ENTRY_REQUIRED';
 END IF;
 events:=to_regclass('ai_task_bridge.job_events');
 IF events IS NULL
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_EVENT_TABLE_STATE_CHANGED'; END IF;
 LOCK TABLE ai_task_bridge.job_events IN ACCESS EXCLUSIVE MODE;
 IF NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=events
    AND c.relkind='r' AND NOT c.relispartition AND c.relrowsecurity
    AND c.relforcerowsecurity=(operation='rollback')
    AND c.relowner='postgres'::regrole)
    OR EXISTS(SELECT 1 FROM pg_inherits WHERE inhparent=events OR inhrelid=events)
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_EVENT_TABLE_STATE_CHANGED'; END IF;
 -- PUBLIC defaults are revoked on each new object. Unknown named-role defaults
 -- are not silently removed or accepted; their live scope needs separate review.
 IF EXISTS(SELECT 1 FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    WHERE d.defaclrole='postgres'::regrole AND d.defaclobjtype IN ('r','f')
     AND d.defaclnamespace IN (0,'ai_task_bridge'::regnamespace)
     AND a.grantee NOT IN (0,'postgres'::regrole))
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_DEFAULT_GRANTS_CHANGED'; END IF;
 IF operation='prepare' THEN
  IF to_regclass('ai_task_bridge.b00106_linux_custody_nonce_consumptions') IS NOT NULL
     OR to_regprocedure('ai_task_bridge.b00106_linux_nonce_commit_freshness_dev()') IS NOT NULL
  THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_LEDGER_ALREADY_EXISTS'; END IF;
 ELSE
  IF to_regclass('ai_task_bridge.b00106_linux_custody_nonce_consumptions') IS NULL
  THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_LEDGER_MISSING'; END IF;
  LOCK TABLE ai_task_bridge.b00106_linux_custody_nonce_consumptions IN ACCESS EXCLUSIVE MODE;
 END IF;
 SELECT oid INTO writer FROM pg_roles WHERE rolname='ai_task_b00106_v2_custodian_event_writer_dev'
  AND NOT rolcanlogin AND rolconnlimit=0 AND NOT rolsuper AND NOT rolbypassrls
  AND NOT rolinherit AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication
  AND rolvaliduntil='2000-01-01T00:00:00Z'::timestamptz;
 SELECT oid INTO reader FROM pg_roles WHERE rolname='ai_task_b00106_observer_dev'
  AND rolcanlogin AND rolconnlimit=1 AND NOT rolsuper AND NOT rolbypassrls
  AND NOT rolinherit AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication
  AND isfinite(rolvaliduntil) AND rolvaliduntil<=clock_timestamp();
 IF writer IS NULL OR reader IS NULL
    OR EXISTS(SELECT 1 FROM pg_auth_members WHERE member IN (writer,reader))
    OR EXISTS(SELECT 1 FROM pg_stat_activity
       WHERE usename='ai_task_b00106_v2_custodian_event_writer_dev')
    OR NOT has_schema_privilege(writer,'ai_task_bridge','USAGE')
    OR NOT has_schema_privilege(reader,'ai_task_bridge','USAGE')
    OR has_schema_privilege(writer,'ai_task_bridge','CREATE')
    OR has_schema_privilege(reader,'ai_task_bridge','CREATE')
    OR has_schema_privilege(writer,'public','CREATE')
    OR has_schema_privilege(reader,'public','CREATE')
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_DORMANT_ROLES_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE',
      'REFERENCES','TRIGGER','MAINTAIN']) p(priv) WHERE has_table_privilege(writer,events,p.priv))
    OR has_any_column_privilege(writer,events,'SELECT')
    OR has_any_column_privilege(writer,events,'UPDATE')
    OR has_any_column_privilege(writer,events,'REFERENCES')
    OR (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a
      WHERE a.attrelid=events AND a.attnum>0 AND NOT a.attisdropped
      AND has_column_privilege(writer,events,a.attnum,'INSERT'))
       IS DISTINCT FROM ARRAY['event_id','job_id','kind','payload','sender']::text[]
    OR EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=events
      AND a.attnum>0 AND NOT a.attisdropped
      AND has_column_privilege(writer,events,a.attnum,'INSERT WITH GRANT OPTION'))
    OR NOT has_table_privilege(reader,events,'SELECT')
    OR EXISTS(SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE',
      'REFERENCES','TRIGGER','MAINTAIN']) p(priv) WHERE has_table_privilege(reader,events,p.priv))
    OR has_any_column_privilege(reader,events,'INSERT')
    OR has_any_column_privilege(reader,events,'UPDATE')
    OR has_any_column_privilege(reader,events,'REFERENCES')
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_EVENT_GRANTS_CHANGED'; END IF;
 IF (SELECT count(*) FROM pg_policy WHERE polrelid=events AND polcmd IN ('a','*')
      AND (0::oid=ANY(polroles) OR writer=ANY(polroles)))<>1
    OR (SELECT count(*) FROM pg_policy WHERE polrelid=events AND polcmd IN ('r','*')
      AND (0::oid=ANY(polroles) OR reader=ANY(polroles)))<>1
    OR NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=events
      AND p.polname='b00106_v2_custodian_event13_insert_dev'
      AND p.polcmd='a' AND p.polpermissive AND p.polroles=ARRAY[writer]::oid[]
      AND encode(sha256(convert_to(pg_get_expr(p.polwithcheck,p.polrelid),'UTF8')),'hex')
       ='9d410b49697885adbeef1a1ddc081cfa9113c55e7c478ea117e42be1b4d82c6c')
    OR NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=events
      AND p.polname='b00106_observer_events' AND p.polcmd='r'
      AND p.polpermissive AND p.polroles=ARRAY[reader]::oid[]
      AND pg_get_expr(p.polqual,p.polrelid)
       ='(job_id = ''978fd789-c82f-487a-8a6c-ba5039f0bf5c''::uuid)')
    OR NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid=events
      AND conname='job_events_event_id_key' AND contype='u' AND convalidated
      AND pg_get_constraintdef(oid)='UNIQUE (event_id)')
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_EVENT_POLICY_CHANGED'; END IF;
 IF (SELECT count(*) FROM public.autonomous_batches a
      JOIN public.autonomous_batch_jobs j ON j.batch_id=a.id
      JOIN ai_task_bridge.jobs b ON b.id=j.bridge_job_id
      WHERE a.id='cca69bba-0582-474b-aec8-1c478afbf09e'::uuid AND a.company_id='default'
       AND j.job_key='B001-06' AND b.id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
       AND b.source='OPENCLAW'
       AND b.external_id='batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06')<>1
    OR (SELECT count(*) FROM ai_task_bridge.job_events
      WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)<>12
    OR EXISTS(SELECT 1 FROM ai_task_bridge.job_events
      WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid
       AND (event_id='b00106-postnative-v2-custodian:978fd789-c82f-487a-8a6c-ba5039f0bf5c'
        OR kind='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'))
    OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_issues
      WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)
    OR EXISTS(SELECT 1 FROM ai_task_bridge.b00106_v2_action_otp_consumptions
      WHERE job_id='978fd789-c82f-487a-8a6c-ba5039f0bf5c'::uuid)
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_JOB_HISTORY_CHANGED'; END IF;
 SELECT b.baseline INTO snapshot FROM pg_temp.b00106_linux_nonce_migration_baseline b;
 normalized:=jsonb_set(snapshot,'{table,forceRls}','false'::jsonb);
 IF target='CST_DEV_PREPARATION' AND
    encode(sha256(convert_to(normalized::text,'UTF8')),'hex')
      <>'39701b3802e05bf45a2805d2a4720b088475b6c0ad6d1f897e32a11900a0ee6c'
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_LIVE_BASELINE_CHANGED'; END IF;
 UPDATE pg_temp.b00106_linux_nonce_migration_context SET baseline=normalized;
END $guard$;

CREATE TEMP VIEW b00106_linux_nonce_installed_catalog AS
WITH target AS (
 SELECT c.* FROM pg_class c
 WHERE c.oid=to_regclass('ai_task_bridge.b00106_linux_custody_nonce_consumptions')
)
SELECT jsonb_build_object(
 'table',jsonb_build_object('owner',pg_get_userbyid(t.relowner),'kind',t.relkind,
  'rls',t.relrowsecurity,'force',t.relforcerowsecurity,'partition',t.relispartition,
  'persistence',t.relpersistence,'options',t.reloptions,
  'comment',obj_description(t.oid,'pg_class'),
  'parents',(SELECT count(*) FROM pg_inherits WHERE inhrelid=t.oid),
  'children',(SELECT count(*) FROM pg_inherits WHERE inhparent=t.oid)),
 'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,
  'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,
  'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,
  'generated',a.attgenerated,'collation',co.collname) ORDER BY a.attnum)
  FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
  LEFT JOIN pg_collation co ON co.oid=a.attcollation
  WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',(SELECT jsonb_agg(jsonb_build_object('name',c.conname,'type',c.contype,
  'validated',c.convalidated,'deferrable',c.condeferrable,'deferred',c.condeferred,
  'definition',pg_get_constraintdef(c.oid)) ORDER BY c.conname)
  FROM pg_constraint c WHERE c.conrelid=t.oid),
 'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,
  'permissive',p.polpermissive,'roles',(SELECT jsonb_agg(
    CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END ORDER BY
    CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END) FROM unnest(p.polroles) r),
  'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))
  ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=t.oid),
 'tableAcl',(SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
  'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)
  ORDER BY CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type),
  '[]'::jsonb) FROM aclexplode(COALESCE(t.relacl,acldefault('r',t.relowner))) a),
 'columnAcl',(SELECT COALESCE(jsonb_agg(jsonb_build_object('column',at.attname,
  'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
  'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)
  ORDER BY at.attname,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type),
  '[]'::jsonb) FROM pg_attribute at CROSS JOIN LATERAL aclexplode(at.attacl) a
  WHERE at.attrelid=t.oid AND at.attnum>0 AND NOT at.attisdropped),
 'triggers',(SELECT COALESCE(jsonb_agg(jsonb_build_object('name',tr.tgname,
  'enabled',tr.tgenabled,'definition',pg_get_triggerdef(tr.oid),
  'deferrable',tr.tgdeferrable,'deferred',tr.tginitdeferred) ORDER BY tr.tgname),'[]'::jsonb)
  FROM pg_trigger tr WHERE tr.tgrelid=t.oid AND NOT tr.tgisinternal),
 'rules',(SELECT COALESCE(jsonb_agg(pg_get_ruledef(r.oid) ORDER BY r.rulename),'[]'::jsonb)
  FROM pg_rewrite r WHERE r.ev_class=t.oid),
 'function',(SELECT jsonb_build_object('name',p.proname,'owner',pg_get_userbyid(p.proowner),
  'language',l.lanname,'returnType',format_type(p.prorettype,NULL),'kind',p.prokind,
  'securityDefiner',p.prosecdef,'strict',p.proisstrict,'returnsSet',p.proretset,
  'leakproof',p.proleakproof,'volatility',p.provolatile,'parallel',p.proparallel,
  'configuration',p.proconfig,'sourceSha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),
  'acl',(SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
    'grantor',pg_get_userbyid(a.grantor),'privilege',a.privilege_type,'grantable',a.is_grantable)
    ORDER BY CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,a.privilege_type),
    '[]'::jsonb) FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a))
  FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
  WHERE p.oid=to_regprocedure('ai_task_bridge.b00106_linux_nonce_commit_freshness_dev()'))
) AS catalog FROM target t;

CREATE FUNCTION pg_temp.b00106_linux_nonce_require_catalog()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $catalog$
DECLARE digest text;
BEGIN
 SELECT encode(sha256(convert_to(c.catalog::text,'UTF8')),'hex') INTO digest
 FROM pg_temp.b00106_linux_nonce_installed_catalog c;
 -- Pinned after actual PG17 fixture deparsing; no production calibration path.
 IF digest IS DISTINCT FROM 'c2fe3d49bbd0e519f04c9c2615f57b83799cbbda0694edea446c4033dac64e34'
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_CATALOG_CHANGED:%',COALESCE(digest,'ABSENT');
 END IF;
END $catalog$;

CREATE FUNCTION pg_temp.b00106_linux_nonce_postflight(operation text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $post$
DECLARE before_state jsonb; after_state jsonb; forced boolean;
BEGIN
 SELECT c.baseline INTO before_state FROM pg_temp.b00106_linux_nonce_migration_context c;
 SELECT b.baseline INTO after_state FROM pg_temp.b00106_linux_nonce_migration_baseline b;
 SELECT relforcerowsecurity INTO forced FROM pg_class
  WHERE oid='ai_task_bridge.job_events'::regclass;
 IF before_state IS NULL OR operation NOT IN ('prepare','rollback')
    OR forced IS DISTINCT FROM (operation='prepare')
    OR jsonb_set(after_state,'{table,forceRls}','false'::jsonb) IS DISTINCT FROM before_state
 THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_UNEXPECTED_EXISTING_STATE_CHANGE'; END IF;
 IF operation='prepare' THEN
  PERFORM pg_temp.b00106_linux_nonce_require_catalog();
  IF EXISTS(SELECT 1 FROM ai_task_bridge.b00106_linux_custody_nonce_consumptions)
  THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_NONEMPTY_NEW_LEDGER'; END IF;
 ELSE
  IF to_regclass('ai_task_bridge.b00106_linux_custody_nonce_consumptions') IS NOT NULL
     OR to_regprocedure('ai_task_bridge.b00106_linux_nonce_commit_freshness_dev()') IS NOT NULL
  THEN RAISE EXCEPTION 'B00106_NONCE_PREPARATION_ROLLBACK_INCOMPLETE'; END IF;
 END IF;
END $post$;
