#!/usr/bin/env python3
"""Run ONLY against an isolated network-none disposable PG17 container."""
import pathlib, subprocess, time, uuid, json
HERE=pathlib.Path(__file__).resolve().parent
PARENT=HERE.parent.parent
DB='gpt02_core_preparation_isolated'
NAME='gpt02-issuer-'+uuid.uuid4().hex[:12]
def run(args,**kw): return subprocess.run(args,text=True,capture_output=True,**kw)
def sql(s,fail=None,db=DB):
 p=run(['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],input=s)
 if fail: assert p.returncode!=0 and fail in p.stderr,(fail,p.stdout,p.stderr)
 else: assert p.returncode==0,(p.stdout,p.stderr)
 return p.stdout.strip()
def evidence(task):
 p=run(['node',str(HERE/'issue-evidence-fixture.mjs'),str(task)])
 assert p.returncode==0,p.stderr
 return json.loads(p.stdout)
def call(e,commit=True,fail=None):
 data=json.dumps(e).replace("'","''")
 return sql("SET SESSION AUTHORIZATION dev_gpt02_prepare_issuer; BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT gpt02_stage.issue_prepare_evidence('"+data+"'::jsonb);"+(" COMMIT;" if commit else " ROLLBACK;"),fail)
def state(t):
 return sql(f'SELECT state FROM gpt02_stage.preparation_grants WHERE task_id={t};')
def count():
 return sql("SELECT count(*) FROM gpt02_stage.preparation_grants;")
p=run(['docker','image','inspect','postgres:17-alpine']);assert p.returncode==0,'existing PG17 image required'
p=run(['docker','run','--pull=never','-d','--name',NAME,'--network','none','--memory','512m','--cpus','1','--pids-limit','100','-e','POSTGRES_PASSWORD=synthetic-only','postgres:17-alpine']);assert p.returncode==0,p.stderr
try:
 for _ in range(60):
  p=run(['docker','exec','-i',NAME,'psql','-X','-Atq','-U','postgres','-d','postgres'],input='SELECT 1;')
  logs=run(['docker','logs',NAME])
  if p.returncode==0 and 'PostgreSQL init process complete' in logs.stdout+logs.stderr: break
  time.sleep(1)
 else: raise RuntimeError('fixture not ready')
 sql('CREATE DATABASE '+DB+';',db='postgres')
 sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE dev_gpt02_relock_catalog_auditor NOLOGIN; CREATE SCHEMA gpt02_guard; CREATE SCHEMA gpt02_private; GRANT USAGE ON SCHEMA gpt02_guard TO dev_gpt02_relock_catalog_auditor;")
 policies=(PARENT/'gpt02-core-preparer-rls-candidate.sql').read_text()
 internal=(PARENT/'gpt02-core-task-preparation-isolated.sql').read_text().replace('-- GPT02_PREPARER_RLS_POLICY_INJECTION_POINT',policies)
 sql(internal)
 sql("""ALTER TABLE public.ai_tasks ADD COLUMN description text, ADD COLUMN source text NOT NULL DEFAULT 'manual';
 ALTER FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) RENAME TO prepare_core_task_v1_internal;
 REVOKE EXECUTE ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM gpt02_core_prep_login;
 INSERT INTO public.ai_tasks(id,company_id,status,title,assigned_to_id,assigned_to,description,source)
 SELECT n,'default','new_inquiry','Synthetic task '||n,5,'Synthetic PIC','Synthetic coding instruction for task '||n,'manual'
 FROM unnest(ARRAY[200,201,202,203]) n;
 INSERT INTO public.audit_logs(id,company_id,entity_id,action,after,user_email)
 SELECT 3000+id,'default',id::text,'gpt02_pic_assigned',jsonb_build_object('taskId',id,'companyId','default','memberId',5,'memberName','Synthetic PIC','actorIdentity',jsonb_build_object('id','google_fixture_super_admin','version',1,'role','super_admin','email','admin@example.invalid'),'operatorApprovalGranted',false,'commandDispatched',false)::text,'admin@example.invalid'
 FROM public.ai_tasks WHERE id BETWEEN 200 AND 203;
 ALTER ROLE gpt02_core_prep_login NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';""")
 sql((HERE.parent/'ledger.sql.in').read_text())
 sql((HERE.parent/'wrapper.sql.in').read_text())
 sql((HERE.parent/'relock.sql.in').read_text())
 migration=(HERE/'issuer-migration.sql.in').read_text();rollback=(HERE/'issuer-rollback.sql.in').read_text()
 sql(migration,'PREP_ISSUER_FIXTURE_ONLY',db='postgres');sql(rollback,'PREP_ISSUER_FIXTURE_ONLY',db='postgres')
 sql(migration)
 assert sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('dev_gpt02_prepare_issuer','gpt02_prepare_issuer_owner') AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolsuper AND rolconnlimit=0;")=='2'
 assert sql("SELECT has_any_column_privilege('dev_gpt02_prepare_issuer','gpt02_stage.preparation_grants','SELECT,INSERT,UPDATE') OR has_table_privilege('dev_gpt02_prepare_issuer','gpt02_stage.preparation_grants','DELETE,TRUNCATE') OR has_function_privilege('dev_gpt02_prepare_issuer','gpt02_stage.prepare_core_task(text,integer,text,text,text,text)','EXECUTE');")=='f'
 sql("SET SESSION AUTHORIZATION dev_gpt02_prepare_issuer; SELECT * FROM gpt02_stage.preparation_grants;",'permission denied')
 sql("SET SESSION AUTHORIZATION dev_gpt02_prepare_issuer; SELECT gpt02_stage.prepare_issuer_facts(200,'google_fixture_super_admin');",'PREP_ISSUER_SCOPE_DENIED')
 f=json.loads(sql("SET SESSION AUTHORIZATION dev_gpt02_prepare_issuer; BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT gpt02_stage.prepare_issuer_facts(200,'google_fixture_super_admin'); ROLLBACK;"))
 assert f['taskId']==200 and f['picId']==5 and f['picAuditId']==3200 and f['existingPreparationCount']==0 and 'freshGoogleSuperAdmin' not in f
 e=evidence(200);e_bad=dict(e,pic_audit_id=999)
 call(e_bad,fail='PREP_ISSUER_PERSISTED_FACTS_MISMATCH');assert count()=='0'
 assert call(e,commit=False)==e['grant_id'] and count()=='0'
 assert call(e)==e['grant_id'] and state(200)=='issued'
 call(e,fail='duplicate key')
 call(evidence(201),fail='gpt02_one_issued_preparation_grant')
 sql(rollback,'PREP_ISSUER_ROLLBACK_REQUIRES_CLOSED_NO_ISSUED')
 # Use existing isolated relock and preparation; no new authority on old roles.
 sql("DO $$ BEGIN EXECUTE format('ALTER ROLE gpt02_core_prep_login LOGIN PASSWORD %L CONNECTION LIMIT 1 VALID UNTIL %L','synthetic-only',clock_timestamp()+interval '90 seconds'); END $$;")
 assert sql("SET SESSION AUTHORIZATION gpt02_core_prep_login; SELECT created,dispatch_permitted FROM gpt02_stage.prepare_core_task('default',200,'GPT02 DEV coding lifecycle','Travelintrips/Core-AI-Foundation','develop','Synthetic coding instruction for task 200');")=='t|f'
 assert state(200)=='consumed'
 assert sql("SET SESSION AUTHORIZATION dev_gpt02_relock_catalog_auditor; SELECT role_locked,sessions_remaining,operational_active FROM gpt02_guard.relock_task183_preparer();")=='t|0|f'
 call(evidence(200),fail='PREP_ISSUER_PERSISTED_FACTS_MISMATCH')
 assert sql("SELECT count(*) FROM ai_platform.ai_coding_bridge_commands;")=='0'
 assert sql("SELECT count(*) FROM public.ai_execution_jobs WHERE task_id=200 AND command_id IS NULL AND NOT final_ack_verified;")=='1'
 sql(rollback)
 assert state(200)=='consumed'
 assert sql("SELECT count(*) FROM pg_roles WHERE rolname IN ('dev_gpt02_prepare_issuer','gpt02_prepare_issuer_owner');")=='0'
 assert sql("SELECT count(*) FROM pg_proc WHERE proname IN ('prepare_issuer_facts','issue_prepare_evidence');")=='0'
 print('PASS: new dedicated roles NOLOGIN, restricted function-only issuance, real signed evidence projection, serializable transaction, scope/replay/duplicate and rollback denial, atomic preparation+consumption, no dispatch/ACK, role closure, rollback preserves ledger history')
finally:
 p=run(['docker','rm','-f','-v',NAME]);assert p.returncode==0,p.stderr
