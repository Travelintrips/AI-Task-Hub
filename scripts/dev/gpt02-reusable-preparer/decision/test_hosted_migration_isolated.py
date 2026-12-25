#!/usr/bin/env python3
"""Run ONLY against an isolated network-none disposable PG17 container."""
import pathlib, subprocess, time, uuid, json, hashlib
HERE=pathlib.Path(__file__).resolve().parent
PARENT=HERE.parent.parent
DB='gpt02_core_preparation_isolated'
NAME='gpt02-decision-'+uuid.uuid4().hex[:12]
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
 sql("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE dev_gpt02_relock_catalog_auditor NOLOGIN; CREATE SCHEMA gpt02_guard; CREATE SCHEMA gpt02_private; GRANT USAGE ON SCHEMA gpt02_guard TO dev_gpt02_relock_catalog_auditor;")
 policies=(PARENT/'gpt02-core-preparer-rls-candidate.sql').read_text()
 internal=(PARENT/'gpt02-core-task-preparation-isolated.sql').read_text().replace('-- GPT02_PREPARER_RLS_POLICY_INJECTION_POINT',policies)
 sql(internal)
 sql("""ALTER TABLE public.ai_tasks ADD COLUMN description text, ADD COLUMN source text NOT NULL DEFAULT 'manual';
 ALTER FUNCTION gpt02_stage.prepare_core_task(text,integer,text,text,text,text) RENAME TO prepare_core_task_v1_internal;
 REVOKE EXECUTE ON FUNCTION gpt02_stage.prepare_core_task_v1_internal(text,integer,text,text,text,text) FROM gpt02_core_prep_login;
 INSERT INTO public.ai_tasks(id,company_id,status,title,assigned_to_id,assigned_to,description,source)
 SELECT n,'default','new_inquiry','Synthetic task '||n,5,'Synthetic PIC','Synthetic coding instruction for task '||n,'manual'
 FROM unnest(ARRAY[200,201,202,203,204]) n;
 INSERT INTO public.audit_logs(id,company_id,entity_id,action,after,user_email)
 SELECT 3000+id,'default',id::text,'gpt02_pic_assigned',jsonb_build_object('taskId',id,'companyId','default','memberId',5,'memberName','Synthetic PIC','actorIdentity',jsonb_build_object('id','google_fixture_super_admin','version',1,'role','super_admin','email','admin@example.invalid'),'operatorApprovalGranted',false,'commandDispatched',false)::text,'admin@example.invalid'
 FROM public.ai_tasks WHERE id BETWEEN 200 AND 204;
 ALTER ROLE gpt02_core_prep_login NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';""")
 sql((HERE.parent/'relock.sql.in').read_text())
 repo_root=HERE.parents[4]
 migration=(repo_root/'supabase'/'migrations'/'20261225132118_task200_hosted_cst_dev_runtime.sql').read_text()
 # The disposable fixture DB name differs from the hosted Supabase database name.
 # Change only the target-name guard in this temporary test string, never in the committed migration.
 migration=migration.replace("current_database()<>'postgres'","current_database()<>'gpt02_core_preparation_isolated'")
 rollback=(HERE/'decision-rollback.sql.in').read_text()
 sql(migration)
 roles=['dev_gpt02_decision_writer','dev_gpt02_decision_owner_reader','dev_gpt02_decision_issuer_reader','gpt02_decision_function_owner']
 assert sql("SELECT count(*) FROM pg_roles WHERE rolname LIKE '%gpt02_decision_%' AND NOT rolcanlogin AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolsuper AND rolconnlimit=0;")=='4'
 def literal(v): return "'"+str(v).replace("'","''")+"'"
 def mk(task=200,ttl=120000):
  now=int(time.time()*1000);hashval=lambda v:hashlib.sha256(v.encode()).hexdigest()
  c=dict(v=1,environment='DEV',project='xssrfshdrtdfupgqwfdw',purpose='prepare-only',companyId='default',taskId=task,picId=5,picAuditId=3000+task,instructionSha256=hashval('Synthetic coding instruction for task '+str(task)),ownerSubject='google_fixture_super_admin',requestId=str(uuid.uuid4()),grantId=str(uuid.uuid4()),nonceDigest=hashval(str(uuid.uuid4())),issuedAtMs=now-1000,expiresAtMs=now+ttl)
  canonical=json.dumps(c,separators=(',',':'));return c,canonical,hashval(canonical),now-2000
 def record(t,action='APPROVE_PREPARE_ONLY',role=roles[0],fail=None,commit=True,google=None):
  c,canonical,digest,verified=t; id=str(uuid.uuid4()); query='SELECT gpt02_stage.record_prepare_owner_decision('+','.join([literal(canonical),literal(action),literal(id),str(verified if google is None else google),literal(digest)])+');'
  result=sql('SET SESSION AUTHORIZATION '+role+'; BEGIN ISOLATION LEVEL SERIALIZABLE; '+query+(' COMMIT;' if commit else ' ROLLBACK;'),fail);return id if fail else result
 def read(t,role=roles[1],fail=None):
  c,_,digest,_=t; query='SELECT gpt02_stage.read_prepare_owner_decision('+','.join([str(c['taskId']),literal(c['ownerSubject']),literal(c['requestId']),literal(c['grantId']),literal(digest)])+');'
  result=sql('SET SESSION AUTHORIZATION '+role+'; BEGIN ISOLATION LEVEL SERIALIZABLE; '+query+' COMMIT;',fail);return None if fail else json.loads(result)
 t=mk(204); read(t,fail='PREP_DECISION_NOT_ACTIVE');record(t,role=roles[1],fail='permission denied');record(t,google=1,fail='PREP_DECISION_WINDOW_DENIED')
 record(t,commit=False);assert sql('SELECT count(*) FROM gpt02_stage.prepare_owner_decisions;')=='0'
 approved=record(t);a=read(t);b=read(t,roles[2]);assert a==b and a['decision']['decisionId']==approved and a['facts']['picId']==5 and a['facts']['freshGoogleSuperAdmin'] is True
 record(t,fail='duplicate key');
 # A different requestId for the same task is still one-shot and cannot mint a second approval.
 t_again=mk(204);record(t_again,fail='duplicate key');
 read(t,roles[0],fail='permission denied')
 sql('SET SESSION AUTHORIZATION '+roles[2]+'; SELECT * FROM gpt02_stage.prepare_owner_decisions;','permission denied')
 sql('UPDATE gpt02_stage.prepare_owner_decisions SET task_id=201;','PREP_DECISION_APPEND_ONLY');sql('DELETE FROM gpt02_stage.prepare_owner_decisions;','PREP_DECISION_APPEND_ONLY');sql('TRUNCATE gpt02_stage.prepare_owner_decisions;','PREP_DECISION_APPEND_ONLY')
 # Close the synthetic preparer login first so the rollback test reaches
 # the active-decision guard instead of stopping at the role-closure guard.
 sql("ALTER ROLE gpt02_core_prep_login NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';")
 sql(rollback,'PREP_DECISION_ROLLBACK_ACTIVE');record(t,'REVOKE_PREPARE_ONLY');read(t,fail='PREP_DECISION_NOT_ACTIVE');read(t,roles[2],fail='PREP_DECISION_NOT_ACTIVE')
 assert sql('SELECT count(*) FROM gpt02_stage.prepare_owner_decisions;')=='2'
 # Real ledger issuance gate: synthetic evidence row, not a live signature or grant.
 # Adapter tests cryptographically verify distinct ephemeral signatures separately.
 from datetime import datetime,timezone
 def issue_query(t):
  c,_,digest,_=t
  iso=lambda ms:datetime.fromtimestamp(ms/1000,timezone.utc).isoformat(timespec='milliseconds')
  e=dict(grant_id=c['grantId'],request_id=c['requestId'],nonce_digest=c['nonceDigest'],claims_sha256=digest,owner_signature_sha256='a'*64,issuer_signature_sha256='b'*64,project_ref=c['project'],purpose=c['purpose'],company_id=c['companyId'],task_id=c['taskId'],pic_id=c['picId'],pic_audit_id=c['picAuditId'],instruction_sha256=c['instructionSha256'],owner_subject=c['ownerSubject'],issued_at=iso(c['issuedAtMs']),expires_at=iso(c['expiresAtMs']))
  return 'SET SESSION AUTHORIZATION dev_gpt02_prepare_issuer; BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT gpt02_stage.issue_prepare_evidence('+literal(json.dumps(e))+'::jsonb);'
 def issue(t,fail=None,commit=False): return sql(issue_query(t)+(' COMMIT;' if commit else ' ROLLBACK;'),fail)
 issue(t,fail='PREP_DECISION_ISSUANCE_DENIED'); u=mk(201);issue(u,fail='PREP_DECISION_ISSUANCE_DENIED');record(u);assert issue(u)==u[0]['grantId'];assert sql('SELECT count(*) FROM gpt02_stage.preparation_grants;')=='0'
 record(u,'REVOKE_PREPARE_ONLY');issue(u,fail='PREP_DECISION_ISSUANCE_DENIED')
 # Concurrent revoke and issuance: explicit overlap while issuer holds the
 # task advisory lock. Revocation must be denied or serialization-aborted.
 v=mk(202,ttl=12000);record(v)
 proc=subprocess.Popen(['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','postgres','-d',DB],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 try:
  proc.stdin.write(issue_query(v)+'\n');proc.stdin.flush()
  assert proc.stdout.readline().strip()==v[0]['grantId']
  c,canon,digest,verified=v; rid=str(uuid.uuid4()); rev_query='SET SESSION AUTHORIZATION '+roles[0]+'; BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT gpt02_stage.record_prepare_owner_decision('+','.join([literal(canon),literal('REVOKE_PREPARE_ONLY'),literal(rid),str(verified),literal(digest)])+'); COMMIT;'
  racer=subprocess.Popen(['docker','exec','-i',NAME,'psql','-X','-Atq','-v','ON_ERROR_STOP=1','-U','postgres','-d',DB],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
  racer.stdin.write(rev_query+'\n');racer.stdin.close();racer.stdin=None
  time.sleep(.5);proc.stdin.write('COMMIT;\n');proc.stdin.close();proc.stdin=None
  out,err=proc.communicate(timeout=10); assert proc.returncode==0,(out,err)
  out,err=racer.communicate(timeout=10);assert racer.returncode!=0 and ('could not serialize access' in err or 'PREP_DECISION_ALREADY_ISSUED' in err),(out,err)
 finally:
  if proc.poll() is None: proc.kill();proc.wait()
  if 'racer' in locals() and racer.poll() is None: racer.kill();racer.wait()
 assert sql("SELECT state FROM gpt02_stage.preparation_grants WHERE task_id=202;")=='issued'
 sql(rollback,'PREP_DECISION_ROLLBACK_ISSUED_GRANT')
 # Existing watchdog intentionally preserves an unexpired grant while the role is closed.
 assert sql("SET SESSION AUTHORIZATION dev_gpt02_relock_catalog_auditor; SELECT role_locked,sessions_remaining,operational_active FROM gpt02_guard.relock_task183_preparer();")=='t|0|f'
 assert sql("SELECT state FROM gpt02_stage.preparation_grants WHERE task_id=202;")=='issued'
 time.sleep(max(0,(v[0]['expiresAtMs']-int(time.time()*1000))/1000)+.2)
 assert sql("SET SESSION AUTHORIZATION dev_gpt02_relock_catalog_auditor; SELECT role_locked,sessions_remaining,operational_active FROM gpt02_guard.relock_task183_preparer();")=='t|0|f'
 assert sql("SELECT state FROM gpt02_stage.preparation_grants WHERE task_id=202;")=='revoked'
 assert sql('SELECT count(*) FROM ai_platform.ai_coding_bridge_commands;')=='0'
 # Full isolated Task200 composition: decision -> independent synthetic signatures
 # -> issuer grant -> exact-task preparation -> atomic grant consumption.
 # Use the exact Task200 identity end-to-end; task203 grants must never
 # satisfy the fixed Task200 preparer.
 w=mk(200,ttl=90000);record(w)
 assert issue(w,commit=True)==w[0]['grantId']
 # The hosted migration already creates the exact Task200 preparation wrapper.
 sql("DO $$ BEGIN EXECUTE format('ALTER ROLE gpt02_core_prep_login LOGIN PASSWORD %L CONNECTION LIMIT 1 VALID UNTIL %L','synthetic-only',clock_timestamp()+interval '60 seconds'); END $$;")
 prepared=sql("SET SESSION AUTHORIZATION gpt02_core_prep_login; BEGIN ISOLATION LEVEL SERIALIZABLE; SELECT created::text||'|'||dispatch_permitted::text FROM gpt02_stage.prepare_core_task200('default','GPT02 DEV coding lifecycle','Travelintrips/Core-AI-Foundation','develop','Synthetic coding instruction for task 200'); COMMIT;")
 assert prepared=='true|false',prepared
 assert sql("SELECT state FROM gpt02_stage.preparation_grants WHERE task_id=200;")=='consumed'
 assert sql("SELECT count(*) FROM gpt02_stage.core_preparations WHERE company_id='default' AND hub_task_id=200;")=='1'
 assert sql("SELECT count(*) FROM public.ai_execution_jobs WHERE company_id='default' AND task_id=200 AND status='prepared' AND command_id IS NULL AND NOT final_ack_verified;")=='1'
 assert sql("SELECT count(*) FROM ai_platform.ai_coding_bridge_commands;")=='0'
 assert sql("SELECT count(*) FROM public.ai_execution_jobs WHERE task_id=200 AND (command_id IS NOT NULL OR final_ack_verified);")=='0'
 sql((HERE/'../operational'/'task200-preparation-rollback.sql.in').read_text(),'TASK200_ROLLBACK_REQUIRES_NO_SESSION_OR_EVIDENCE')
 # Close the synthetic preparer login so rollback reaches the active-decision guard.
 sql("ALTER ROLE gpt02_core_prep_login NOLOGIN CONNECTION LIMIT 0 PASSWORD NULL VALID UNTIL '2000-01-01';")
 sql(rollback,'PREP_DECISION_ROLLBACK_ACTIVE')
 print('PASS: PG17 Task200 Owner decision, issuer grant, exact-task preparation and atomic consumption; no command, dispatch or ACK; rollback refuses live preparation evidence')
 print('PASS: scoped fixture migration, independent read roles, denied stale proof/replay/direct ACL, append-only revoke, atomic issue/revoke race, relock, active rollback refusal, sealed evidence after rollback, zero dispatch/ACK')
finally:
 p=run(['docker','rm','-f','-v',NAME]);assert p.returncode==0,p.stderr
