#!/usr/bin/env python3
"""Separate relock-only PG17 source test; no active DB or host service."""
import pathlib, subprocess, time, uuid, json
HERE=pathlib.Path(__file__).resolve().parent
PARENT=HERE.parent.parent
DB='gpt02_core_preparation_isolated'
NAME='gpt02-release-relock-'+uuid.uuid4().hex[:12]
def run(args,**kw): return subprocess.run(args,text=True,capture_output=True,**kw)
def sql(s,fail=None,db=DB):
 p=run(['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],input=s)
 if fail: assert p.returncode!=0 and fail in p.stderr,(fail,p.stdout,p.stderr)
 else: assert p.returncode==0,(p.stdout,p.stderr)
 return p.stdout.strip()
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
 sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE dev_gpt02_relock_catalog_auditor NOLOGIN; CREATE SCHEMA gpt02_guard; CREATE SCHEMA gpt02_relock_audit; CREATE SCHEMA gpt02_private; GRANT USAGE ON SCHEMA gpt02_guard,gpt02_relock_audit TO dev_gpt02_relock_catalog_auditor;")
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

 # Only the synthetic auditor role in this isolated container is opened.
 sql("DO $$ BEGIN EXECUTE format('ALTER ROLE dev_gpt02_relock_catalog_auditor LOGIN NOINHERIT CONNECTION LIMIT 1 VALID UNTIL %L',clock_timestamp()+interval '120 seconds'); END $$;")
 def relock(expect_failure=False):
  p=run(['node',str(HERE/'relock-pg-fixture.mjs'),NAME])
  result=json.loads(p.stdout)
  if expect_failure:
   assert p.returncode==3 and result['error']=='REUSABLE_RELOCK_SCOPE_NOT_VERIFIED' and result['queryCount']==1,(p.stdout,p.stderr)
  else:
   assert p.returncode==0 and result['queryCount']==2 and result['evidence']['dispatchPermitted'] is False and result['evidence']['finalAckVerified'] is False,(p.stdout,p.stderr)
  return result
 assert relock()['evidence']['roleLocked'] is True
 sql('ALTER ROLE dev_gpt02_relock_catalog_auditor CONNECTION LIMIT 2;')
 relock(True)
 sql('ALTER ROLE dev_gpt02_relock_catalog_auditor CONNECTION LIMIT 1;')
 # Extra privilege in a protected table is denied before calling the guard.
 sql('GRANT SELECT(id) ON public.ai_tasks TO dev_gpt02_relock_catalog_auditor;')
 relock(True)
 sql('REVOKE SELECT(id) ON public.ai_tasks FROM dev_gpt02_relock_catalog_auditor;')
 assert relock()['evidence']['roleLocked'] is True
 sql("ALTER ROLE dev_gpt02_relock_catalog_auditor NOLOGIN CONNECTION LIMIT 0 VALID UNTIL '2000-01-01';")
 assert sql("SELECT count(*) FROM ai_platform.ai_coding_bridge_commands;")=='0'
 assert sql("SELECT count(*) FROM gpt02_stage.core_preparations WHERE hub_task_id=200;")=='0'
 print('PASS: exact reusable body, real PG catalog and session identity, dedicated guard only, role/privilege drift denies before guard, no command/ACK, fixture role closed')
finally:
 p=run(['docker','rm','-f','-v',NAME]);assert p.returncode==0,p.stderr
