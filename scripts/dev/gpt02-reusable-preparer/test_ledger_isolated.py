#!/usr/bin/env python3
"""PG17 disposable fixture only. Uses existing real internal preparation fixture.
No hosted DB / network / published ports / host credentials or source mutation."""
import pathlib,subprocess,time,uuid
HERE=pathlib.Path(__file__).resolve().parent
PARENT=HERE.parent
NAME='gpt02-reusable-'+uuid.uuid4().hex[:12]
DB='gpt02_core_preparation_isolated'
def run(args,**kw): return subprocess.run(args,text=True,capture_output=True,**kw)
def cmd(db=DB,user='postgres'): return ['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U',user,'-d',db]
def sql(s,fail=None,db=DB,user='postgres'):
 p=run(cmd(db,user),input=s)
 if fail: assert p.returncode!=0 and fail in p.stderr,(fail,p.stdout,p.stderr)
 else: assert p.returncode==0,(p.stdout,p.stderr)
 return p.stdout.strip()
def locked():
 sql("ALTER ROLE gpt02_core_prep_login NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';")
def lease(seconds=90,limit=1):
 sql(f"DO $$ BEGIN EXECUTE format('ALTER ROLE gpt02_core_prep_login LOGIN PASSWORD %L CONNECTION LIMIT {limit} VALID UNTIL %L','synthetic-only',clock_timestamp()+interval '{seconds} seconds'); END $$;")
def issue(t,seconds=150):
 return sql(f"""INSERT INTO gpt02_stage.preparation_grants(grant_id,request_id,nonce_digest,claims_sha256,owner_signature_sha256,issuer_signature_sha256,project_ref,purpose,company_id,task_id,pic_id,pic_audit_id,instruction_sha256,owner_subject,issued_at,expires_at)
 SELECT gen_random_uuid(),gen_random_uuid(),encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
 encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),
 encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),'xssrfshdrtdfupgqwfdw','prepare-only','default',t.id,5,3000+t.id,
 encode(sha256(convert_to(t.description,'UTF8')),'hex'),'google_fixture_super_admin',clock_timestamp()-interval '1 second',clock_timestamp()+interval '{seconds} seconds'
 FROM public.ai_tasks t WHERE t.id={t} RETURNING grant_id;""")
def query(t,description=None):
 description=description or f'Synthetic coding instruction for task {t}'
 return f"SELECT created,dispatch_permitted FROM gpt02_stage.prepare_core_task('default',{t},'GPT02 DEV coding lifecycle','Travelintrips/Core-AI-Foundation','develop','{description}');"
def invoke(t,fail=None,description=None):
 return sql("SET SESSION AUTHORIZATION gpt02_core_prep_login;"+query(t,description),fail)
def counts(t):
 return sql(f"SELECT (SELECT count(*) FROM gpt02_stage.core_preparations WHERE hub_task_id={t})||'|'||(SELECT count(*) FROM public.ai_execution_jobs WHERE task_id={t})||'|'||(SELECT count(*) FROM ai_platform.ai_coding_bridge_commands);")
def state(t):
 return sql(f"SELECT state FROM gpt02_stage.preparation_grants WHERE task_id={t} ORDER BY issued_at DESC LIMIT 1;")
def revoke(t):
 sql(f"UPDATE gpt02_stage.preparation_grants SET state='revoked',closed_at=clock_timestamp() WHERE task_id={t} AND state='issued';")
p=run(['docker','image','inspect','postgres:17-alpine']);assert p.returncode==0,'existing PG17 image required'
p=run(['docker','run','--pull=never','-d','--name',NAME,'--network','none','--memory','512m','-e','POSTGRES_PASSWORD=synthetic-only','postgres:17-alpine']);assert p.returncode==0,p.stderr
try:
 for _ in range(60):
  p=run(cmd('postgres'),input='SELECT 1;'); logs=run(['docker','logs',NAME])
  if p.returncode==0 and 'PostgreSQL init process complete' in logs.stdout+logs.stderr: break
  time.sleep(1)
 else: raise RuntimeError('fixture not ready')
 sql('CREATE DATABASE '+DB+';',db='postgres')
 sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE dev_gpt02_relock_catalog_auditor NOLOGIN; CREATE SCHEMA gpt02_guard; CREATE SCHEMA gpt02_private; GRANT USAGE ON SCHEMA gpt02_guard TO dev_gpt02_relock_catalog_auditor;")
 policies=(PARENT/'gpt02-core-preparer-rls-candidate.sql').read_text()
 fixture=(PARENT/'gpt02-core-task-preparation-isolated.sql').read_text().replace('-- GPT02_PREPARER_RLS_POLICY_INJECTION_POINT',policies)
 sql(fixture)
 sql("""ALTER TABLE public.ai_tasks ADD COLUMN description text, ADD COLUMN source text NOT NULL DEFAULT 'manual';
 ALTER FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) RENAME TO prepare_core_task_v1_internal;
 REVOKE EXECUTE ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM gpt02_core_prep_login;
 INSERT INTO public.ai_tasks(id,company_id,status,title,assigned_to_id,assigned_to,description,source)
 SELECT n,'default','new_inquiry','Synthetic task '||n,5,'Synthetic PIC','Synthetic coding instruction for task '||n,'manual'
 FROM unnest(ARRAY[200,201,202,203,204,205,206,207,208,209]) n;
 INSERT INTO public.audit_logs(id,company_id,entity_id,action,after,user_email)
 SELECT 3000+id,'default',id::text,'gpt02_pic_assigned',jsonb_build_object('taskId',id,'companyId','default','memberId',5,'memberName','Synthetic PIC','actorIdentity',jsonb_build_object('id','google_fixture_super_admin','version',1,'role','super_admin','email','admin@example.invalid'),'operatorApprovalGranted',false,'commandDispatched',false)::text,'admin@example.invalid'
 FROM public.ai_tasks WHERE id BETWEEN 200 AND 209;""")
 locked()
 ledger=(HERE/'ledger.sql.in').read_text();wrapper=(HERE/'wrapper.sql.in').read_text()
 sql(ledger,'REUSABLE_PREPARER_FIXTURE_ONLY',db='postgres')
 sql(wrapper,'REUSABLE_PREPARER_FIXTURE_ONLY',db='postgres')
 sql(ledger);sql(wrapper)
 assert sql("SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='gpt02_stage.preparation_grants'::regclass;")=='t'
 for role in ('anon','authenticated','service_role','gpt02_core_prep_login'):
  assert sql(f"SELECT has_table_privilege('{role}','gpt02_stage.preparation_grants','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') OR has_any_column_privilege('{role}','gpt02_stage.preparation_grants','SELECT,INSERT,UPDATE,REFERENCES');")=='f'
 assert sql("SELECT has_table_privilege('gpt02_core_prep_owner','gpt02_stage.preparation_grants','INSERT,DELETE,TRUNCATE') OR has_column_privilege('gpt02_core_prep_owner','gpt02_stage.preparation_grants','instruction_sha256','UPDATE');")=='f'
 assert sql("SELECT has_function_privilege('gpt02_core_prep_login','gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text)','EXECUTE');")=='f'
 pin=sql("SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid='gpt02_stage.prepare_core_task(text,integer,text,text,text,text)'::regprocedure;")
 issue(200)
 # Second issued grant blocked even before credential activation.
 try: issue(201)
 except AssertionError as e: assert 'gpt02_one_issued_preparation_grant' in str(e),e
 else: raise AssertionError('second issued grant accepted')
 invoke(200,'PREP_GRANT_ROLE_WINDOW_DENIED')
 lease()
 invoke(201,'PREP_GRANT_NOT_ACTIVE')
 invoke(200,'PREP_GRANT_PERSISTED_SCOPE_DENIED','Wrong synthetic instruction')
 sql("SET SESSION AUTHORIZATION gpt02_core_prep_login; UPDATE gpt02_stage.preparation_grants SET state='revoked';",'permission denied')
 sql("SET SESSION AUTHORIZATION gpt02_core_prep_login; SELECT * FROM gpt02_stage.prepare_core_task_v1_internal('default',200,'x','x','x','x');",'permission denied')
 assert counts(200)=='0|0|0' and state(200)=='issued'
 assert invoke(200)=='t|f' and counts(200)=='1|1|0' and state(200)=='consumed'
 invoke(200,'PREP_GRANT_NOT_ACTIVE')
 try: issue(201)
 except AssertionError as e: assert 'PREP_GRANT_REQUIRES_CLOSED_PREPARER' in str(e),e
 else: raise AssertionError('new grant while role open')
 locked()
 try: issue(200)
 except AssertionError as e: assert 'gpt02_one_nonrevoked_preparation_per_task' in str(e),e
 else: raise AssertionError('new grant issued for previously consumed task')
 issue(201);lease()
 # Two fixture sessions impersonate the same login solely to exercise
 # serialization despite production connlimit=1. psql streams the first result
 # before commit; the second call must wait and then fail without duplicates.
 a=subprocess.Popen(cmd(),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 a.stdin.write("SET SESSION AUTHORIZATION gpt02_core_prep_login; BEGIN;"+query(201)+"SELECT pg_sleep(2); COMMIT;\n");a.stdin.close()
 assert a.stdout.readline().strip()=='t|f'
 invoke(201,'PREP_GRANT_NOT_ACTIVE')
 assert a.wait(timeout=10)==0,a.stderr.read()
 assert counts(201)=='1|1|0' and state(201)=='consumed'
 assert sql("SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') FROM pg_proc WHERE oid='gpt02_stage.prepare_core_task(text,integer,text,text,text,text)'::regprocedure;")==pin
 locked()
 issue(202);lease()
 # Simulate lost client transaction: all real fixture Core/Hub rows and grant
 # consumption must roll back together; subsequent attempt uses same grant.
 assert sql("SET SESSION AUTHORIZATION gpt02_core_prep_login; BEGIN;"+query(202)+"ROLLBACK;")=='t|f'
 assert counts(202)=='0|0|0' and state(202)=='issued'
 assert invoke(202)=='t|f' and counts(202)=='1|1|0' and state(202)=='consumed';locked()
 issue(203)
 # New audit after issuance invalidates the old grant.
 sql("INSERT INTO public.audit_logs SELECT 9000,company_id,entity_id,action,after,user_email FROM public.audit_logs WHERE id=3203;")
 lease();invoke(203,'PREP_GRANT_PERSISTED_SCOPE_DENIED');assert counts(203)=='0|0|0';locked();revoke(203)
 issue(204);lease(limit=2);invoke(204,'PREP_GRANT_ROLE_WINDOW_DENIED');locked();revoke(204)
 issue(205)
 sql("UPDATE gpt02_stage.preparation_grants SET expires_at=clock_timestamp()-interval '1 sec' WHERE task_id=205;",'PREP_GRANT_TRANSITION_DENIED')
 revoke(205);lease();invoke(205,'PREP_GRANT_NOT_ACTIVE');locked()
 sql("UPDATE gpt02_stage.preparation_grants SET state='issued',closed_at=NULL WHERE task_id=205;",'PREP_GRANT_TRANSITION_DENIED')
 issue(206,seconds=1);time.sleep(1.4)
 invoke(206,'PREP_GRANT_NOT_ACTIVE');assert state(206)=='issued' and counts(206)=='0|0|0';revoke(206)
 sql("""INSERT INTO gpt02_stage.preparation_grants(grant_id,request_id,nonce_digest,claims_sha256,owner_signature_sha256,issuer_signature_sha256,project_ref,purpose,company_id,task_id,pic_id,pic_audit_id,instruction_sha256,owner_subject,issued_at,expires_at)
 SELECT gen_random_uuid(),gen_random_uuid(),nonce_digest,encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),owner_signature_sha256,issuer_signature_sha256,project_ref,purpose,company_id,task_id,pic_id,pic_audit_id,instruction_sha256,owner_subject,clock_timestamp()-interval '1 second',clock_timestamp()+interval '60 seconds' FROM gpt02_stage.preparation_grants WHERE task_id=206;""",'nonce_digest')
 sql("DELETE FROM gpt02_stage.preparation_grants WHERE task_id=200;",'PREP_GRANT_HISTORY_APPEND_ONLY')
 sql("TRUNCATE gpt02_stage.preparation_grants;",'PREP_GRANT_HISTORY_APPEND_ONLY')
 assert sql("SELECT count(*) FROM public.ai_execution_jobs WHERE task_id IN (200,201,202) AND status='prepared' AND progress=0 AND command_id IS NULL AND worker_id IS NULL AND callback_verified=false AND attestation_verified=false AND final_ack_verified=false;")=='3'
 assert sql("SELECT count(*) FROM ai_platform.ai_coding_bridge_commands;")=='0'
 # Exact generic relock body recognizes same wrapper hash and exact active
 # ledger window, never preserves a canary or post-consumption login.
 relock=(HERE/'relock.sql.in').read_text()
 sql(relock,'REUSABLE_PREPARER_FIXTURE_ONLY',db='postgres');sql(relock)
 def watchdog():
  return sql("SET SESSION AUTHORIZATION dev_gpt02_relock_catalog_auditor; SELECT role_locked,sessions_remaining,operational_active FROM gpt02_guard.relock_task183_preparer();")
 assert watchdog()=='t|0|f'
 issue(207);assert watchdog()=='t|0|f' and state(207)=='issued'
 lease();assert watchdog()=='f|0|t'
 assert invoke(207)=='t|f' and state(207)=='consumed'
 assert watchdog()=='t|0|f'
 issue(208,seconds=1);time.sleep(1.4)
 assert watchdog()=='t|0|f' and state(208)=='revoked'
 issue(209,seconds=40);lease(seconds=90)
 assert watchdog()=='t|0|f' and state(209)=='revoked' and counts(209)=='0|0|0'
 assert sql("SELECT NOT rolcanlogin AND rolconnlimit=0 AND rolpassword IS NULL FROM pg_authid WHERE rolname='gpt02_core_prep_login';")=='t'
 print('PASS: fixture-only guard, force RLS, private ACL, single active grant, exact scope, real internal atomic consumption, concurrent/replay denial, rollback, same wrapper across 200/201/202, PIC/audit/role drift, expiry, nonce uniqueness, immutable history, stable independent relock (valid grant, consumed/expired/role mismatch), zero command/ACK and locked login')
finally:
 p=run(['docker','rm','-f','-v',NAME]);assert p.returncode==0,p.stderr
