// Exact scoped observer admission for the successor readback. No write port,
// connection creation, privilege change, or execution authorization.
const ROLE='ai_task_b00106_observer_dev';
const TABLES=Object.freeze([
 'public.autonomous_batches','public.autonomous_batch_jobs','ai_task_bridge.jobs',
 'ai_task_bridge.job_events','ai_task_bridge.sessions','public.autonomous_batch_dispatch_outbox']);
const deny=x=>{throw Error('B00106_SUCCESSOR_OBSERVER_'+x)};
// Fingerprint all policies applicable to this identity (including PUBLIC)
// on the six relations. Unrelated existing caller policies are not included.
export const SUCCESSOR_OBSERVER_POLICY_SQL=`
SELECT count(*)::int AS count,
 encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object(
 'schema',schemaname,'table',tablename,'policy',policyname,'mode',permissive,
 'roles',roles::text,'cmd',cmd,'qual',qual,'check',with_check)
 ORDER BY schemaname,tablename,policyname),'[]'::jsonb)::text,'UTF8')),'hex') AS sha256
FROM pg_catalog.pg_policies
WHERE (schemaname||'.'||tablename)=ANY($1::text[])
 AND ($2::name=ANY(roles) OR 'public'::name=ANY(roles))`;
const PRIVILEGE_SQL=`
SELECT n.nspname||'.'||c.relname AS relation,c.relrowsecurity AS rls,
 has_table_privilege(current_user,c.oid,'SELECT') AS table_read,
 has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR
 has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS write_access,
 (SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname),'{}'::text[])
 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
  AND has_column_privilege(current_user,c.oid,a.attnum,'SELECT')) AS columns
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE (n.nspname||'.'||c.relname)=ANY($1::text[])`;
const PRINCIPAL_SQL=`
SELECT current_user::text AS actor,session_user::text AS login,
 current_setting('transaction_read_only') AS ro,current_setting('transaction_isolation') AS isolation,
 current_setting('server_version_num')::int AS version,
 r.rolcanlogin AND NOT(r.rolsuper OR r.rolbypassrls OR r.rolinherit OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
 AND NOT EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)
 AND NOT has_schema_privilege(current_user,'public','CREATE')
 AND NOT has_schema_privilege(current_user,'ai_task_bridge','CREATE') AS scoped
 FROM pg_roles r WHERE r.rolname=current_user`;
// Deparsed, ordered PostgreSQL policy catalog fingerprint from the actual
// disposable baseline + candidate DDL. Drift must fail closed, not self-enroll.
const EXPECTED_POLICY_SHA='ad911f71bbba1662825199be156bf3cbc2957eb1cf86de47e708e77dbb7790f4';
// Source-only candidate pin. The disposable PG17 fixture must confirm the
// actual deparsed catalog; the original scope remains pinned separately.
export const REPLACEMENT_OBSERVER_POLICY_SHA='50799eca5c94d6e666ba2f66182da393cfebf996426999b604a04fc7702d9385';
// Immutable fingerprint produced by the reviewed PostgreSQL 17 apply fixture.
// This is a catalog pin, not authority, host authentication or a role renewal.
export const REPLACEMENT_ACK_OBSERVER_POLICY_SHA='0874385cf0310e74ebad7e17b2fa196a9a6f64d02fef0d0792a4eeef25abdf46';
// Draft G3 fixture catalog fingerprint, not a live role grant.
export const GENERATION3_OBSERVER_POLICY_SHA='0c9cc5bc63ab55cff01435c11c91b491a31c93c093ff9ebb46611671deea71cc';
export async function readSuccessorObserverPolicyFingerprint(client){
 const q=await client.query(SUCCESSOR_OBSERVER_POLICY_SQL,[TABLES,ROLE]);
 if(q.rowCount!==1||q.rows?.length!==1)deny('POLICY_READBACK_REQUIRED');
 return q.rows[0];
}
// Must be called inside the same read-only snapshot as the actual readback.
// The existing direct TLS connector separately authenticates the transport.
export async function requireSuccessorObserverScope(client){
 return requireExactObserverScope(client,EXPECTED_POLICY_SHA);
}
export async function requireReplacementObserverScope(client){
 return requireExactObserverScope(client,REPLACEMENT_OBSERVER_POLICY_SHA);
}
// Use only after the caller's existing independently authenticated direct TLS
// connector and inside its read-only snapshot. No caller-selected pin.
export async function requireReplacementAckObserverScope(client){
 return requireExactObserverScope(client,REPLACEMENT_ACK_OBSERVER_POLICY_SHA);
}
// New G3 pin is separate. Old R11 readers continue to require the old fingerprint.
export async function requireGeneration3ObserverScope(client){
 return requireExactObserverScope(client,GENERATION3_OBSERVER_POLICY_SHA);
}
// Separate disposable-only scope: #468 covers reservation collision readback,
// not every subsequent replacement event. No live fingerprint is enrolled.
export async function requireReplacementLifecycleObserverScopeFixture(client,expectedPolicy){
 if(process.env.NODE_ENV!=='test'||process.env.NODE_TEST_CONTEXT!=='child-v8'||process.env.APP_ENV!=='development'||
  process.env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!=='true'||process.env.B00106_REPLACEMENT_E2E_FIXTURE!=='true'||
  !/^[a-f0-9]{64}$/.test(expectedPolicy??''))deny('REPLACEMENT_LIFECYCLE_FIXTURE_ONLY');
 const q=await client.query("SELECT current_database() AS db,current_setting('cst.b00106_successor_fixture',true) AS marker");
 if(q.rowCount!==1||q.rows[0]?.db!=='b00106_successor_registry_qa'||q.rows[0]?.marker!=='DISPOSABLE_REGISTRY_ONLY')
  deny('REPLACEMENT_LIFECYCLE_FIXTURE_ONLY');
 return requireExactObserverScope(client,expectedPolicy);
}
async function requireExactObserverScope(client,expectedPolicy){
 if(!client||typeof client.query!=='function')deny('CLIENT_REQUIRED');
 const a=await client.query(PRINCIPAL_SQL),p=a.rows?.[0];
 if(a.rowCount!==1||p?.actor!==ROLE||p.login!==ROLE||p.ro!=='on'||p.isolation!=='repeatable read'||
  p.scoped!==true||!Number.isInteger(p.version)||p.version<160000||p.version>=180000)
  deny('EXACT_READ_ONLY_PRINCIPAL_REQUIRED');
 const matrix=await client.query(PRIVILEGE_SQL,[TABLES]);
 if(matrix.rowCount!==6||new Set(matrix.rows.map(x=>x.relation)).size!==6)deny('RELATION_MATRIX_REQUIRED');
 for(const r of matrix.rows){
  const restricted=r.relation==='ai_task_bridge.sessions'?['job_id','last_seen_at']:
   r.relation==='public.autonomous_batch_dispatch_outbox'?['batch_id','job_key','status']:null;
  if(!TABLES.includes(r.relation)||r.rls!==true||r.write_access!==false||
   r.table_read!==(restricted===null)||!Array.isArray(r.columns)||
   (restricted?JSON.stringify(r.columns)!==JSON.stringify(restricted):r.columns.length===0))
   deny('RELATION_PRIVILEGE_DRIFT');
 }
 if(p.version>=170000){
  const m=await client.query("SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname||'.'||c.relname)=ANY($1::text[]) AND has_table_privilege(current_user,c.oid,'MAINTAIN')",[TABLES]);
  if(m.rowCount!==1||m.rows[0]?.count!==0)deny('MAINTAIN_PRIVILEGE_DENIED');
 }
 const fingerprint=await readSuccessorObserverPolicyFingerprint(client);
 if(fingerprint.count!==15||fingerprint.sha256!==expectedPolicy)deny('EXACT_POLICY_FINGERPRINT_REQUIRED');
 return Object.freeze({role:ROLE,scopePolicyVerified:true,readOnly:true,grantsExecution:false,
  grantsClaim:false,grantsAck:false,transportAuthenticatedByThisModule:false});
}

