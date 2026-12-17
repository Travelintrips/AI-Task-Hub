"""Opt-in LOCAL PG17 QA for the fixed nonce preparation/rollback SQL.

Reuses the approved PG17 extracted runtime and public 12-event Node fixture.
No hosted target, system install, live credentials, pg connector or OS custody.
The original isolated schema stays unchanged; this tests the new DDL boundaries.
"""
from pathlib import Path
from datetime import datetime, timedelta, timezone
import base64
import hashlib
import json
import os
import pwd
import re
import secrets
import shutil
import socket
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
SQL_ROOT = ROOT/'scripts/dev/b00106-linux-nonce-preparation'
DB = 'b00106_linux_nonce_prepare_isolated_20261210'
JOB = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'
BATCH = 'cca69bba-0582-474b-aec8-1c478afbf09e'
EVENT = 'b00106-postnative-v2-custodian:' + JOB
WRITER = 'ai_task_b00106_v2_custodian_event_writer_dev'
READER = 'ai_task_b00106_observer_dev'
NONCES = 'ai_task_bridge.b00106_linux_custody_nonce_consumptions'
EVENTS = 'ai_task_bridge.job_events'
PURPOSE = 'CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2'
SOURCE = '3f4fd7d8bdfd9254e987b462eb93dc56da718299'
OLD_READER_DEADLINE = '2026-12-07T16:35:08.222119Z'
OPTIN = 'DISPOSABLE_LOCAL_PG17_NONCE_PREPARATION_ONLY'
ENTRIES = {'b00106-linux-nonce-prepare-dev.sql','b00106-linux-nonce-rollback-dev.sql',
           'b00106-linux-nonce-prepare-fixture.sql','b00106-linux-nonce-rollback-fixture.sql'}

def sha(value):
    return hashlib.sha256(value.encode() if isinstance(value,str) else value).hexdigest()

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False)

def literal(value):
    return 'NULL' if value is None else "'"+str(value).replace("'","''")+"'"

def iso(value):
    return value.isoformat(timespec='milliseconds').replace('+00:00','Z')

def nonce_pair(ttl_seconds=30):
    observed = datetime.now(timezone.utc)
    expiry = observed+timedelta(seconds=ttl_seconds)
    custodian,verifier,host = [sha(x) for x in ['fixture-custodian','fixture-verifier','fixture-host']]
    enrollment = {'kind':'B00106_V2_LINUX_CUSTODY_ENROLLMENT','version':1,
      'environment':'CST-DEV','projectRef':'xssrfshdrtdfupgqwfdw','platform':'linux',
      'bridgeJobId':JOB,'eventId':EVENT,'sourceCommit':SOURCE,'custodianKeySha256':custodian,
      'verifierKeySha256':verifier,'hostIdentitySha256':host,'principal':'cst_fixture_custodian','uid':61000}
    enrollment_json = canonical(enrollment)
    enrollment_sha = sha('CST_DEV_B00106_V2_LINUX_ENROLLMENT_CONFIGURATION_V1\n'+enrollment_json+'\n')
    nonce = secrets.token_bytes(32)
    attestation = {'version':2,'environment':'CST-DEV','platform':'linux','jobId':JOB,
      'eventId':'B00106_V2_CUSTODIAN_EVENT13','purpose':PURPOSE,'sourceSha256':sha(SOURCE),
      'payloadSha256':sha('synthetic-sql-contract-only'),'custodianKeySha256':custodian,
      'hostIdentitySha256':host,'enrollmentSha256':enrollment_sha,
      'principal':'cst_fixture_custodian','uid':61000,'observedAt':iso(observed),'expiresAt':iso(expiry),
      'nonce':base64.urlsafe_b64encode(nonce).decode().rstrip('=')}
    attestation_json = canonical(attestation)
    payload = {'scope':'CST-DEV-B00106-POSTNATIVE-V2','authProof':{'version':1,'signature':'A'*86}}
    fields = {
      'nonce_sha256':sha(nonce),'job_id':JOB,'event_id':EVENT,'purpose':PURPOSE,
      'attestation_sha256':sha('CST_DEV_B00106_LINUX_ENROLLED_OS_ATTESTATION_V2\n'+attestation_json+'\n'),
      'payload_sha256':attestation['payloadSha256'],'event_payload_sha256':sha(canonical(payload)),
      'source_sha256':sha(SOURCE),'custodian_key_sha256':custodian,'verifier_key_sha256':verifier,
      'host_identity_sha256':host,'enrollment_sha256':enrollment_sha,
      'principal':'cst_fixture_custodian','uid':61000,'observed_at':iso(observed),'expires_at':iso(expiry),
      'attestation_json':attestation_json,'attestation_signature':'A'*86,'enrollment_json':enrollment_json}
    insert_nonce = 'INSERT INTO '+NONCES+'('+','.join(fields)+') VALUES('+','.join(map(literal,fields.values()))+');'
    insert_event = 'INSERT INTO '+EVENTS+'(job_id,event_id,kind,sender,payload) VALUES('+','.join(map(literal,
      [JOB,EVENT,'B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED','cst-dev-independent-source-verifier',
       canonical(payload)]))+');'
    return insert_nonce,insert_event

def main():
    if os.name!='posix' or os.uname().sysname!='Linux' or os.geteuid()!=0:
        raise RuntimeError('NONCE_PREPARATION_FIXTURE_REQUIRES_LINUX_ROOT')
    if os.environ.get('B00106_LINUX_NONCE_PREPARATION_FIXTURE')!=OPTIN:
        raise RuntimeError('EXPLICIT_NONCE_PREPARATION_FIXTURE_OPTIN_REQUIRED')
    node = Path(os.environ['B00106_QA_NODE']).resolve(strict=True)
    pg_bin = Path(os.environ['B00106_QA_PG_BIN']).resolve(strict=True)
    pg_share = Path(os.environ['B00106_QA_PG_SHARE']).resolve(strict=True)
    pg_lib = Path(os.environ['B00106_QA_PG_LIB']).resolve(strict=True)
    pg = pwd.getpwnam('postgres')
    if pg.pw_uid<=0 or pg.pw_gid<=0 or shutil.disk_usage('/var/tmp').free<256*1024*1024:
        raise RuntimeError('EXISTING_UNPRIVILEGED_POSTGRES_AND_SPACE_REQUIRED')
    for name in ['initdb','postgres','pg_ctl','psql']:
        if not (pg_bin/name).is_file():raise RuntimeError('EXTRACTED_PG17_RUNTIME_REQUIRED')
    sources = {p.name:sha(p.read_bytes()) for p in sorted(SQL_ROOT.glob('*.sql'))}
    if len(sources)!=7 or not ENTRIES.issubset(sources):
        raise RuntimeError('EXACT_SEVEN_SQL_SOURCE_FILES_REQUIRED')
    # The table/check/FK/unique contract is byte-identical to the reviewed fixture.
    proposed = (SQL_ROOT/'b00106-linux-nonce-prepare-body.sql').read_text()
    existing = (ROOT/'scripts/dev/b00106-v2-linux-custody-nonce.isolated.sql').read_text()
    def table_definition(text):
        return text[text.index('CREATE TABLE '):text.index('-- Native FK')]
    if table_definition(proposed)!=table_definition(existing):
        raise RuntimeError('REVIEWED_NONCE_TABLE_CONSTRAINT_CONTRACT_CHANGED')
    account_before = {p:sha(Path(p).read_bytes()) for p in ['/etc/passwd','/etc/group']}
    env = {'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','LC_ALL':'C.UTF-8'}
    pg_env = {**env,'LD_LIBRARY_PATH':str(pg_lib)}
    def drop():
        os.setgroups([]);os.setgid(pg.pw_gid);os.setuid(pg.pw_uid)
    def run(args,*,input=None,environment=None,unprivileged=False,timeout=30):
        return subprocess.run([str(x) for x in args],input=input,text=True,stdout=subprocess.PIPE,
          stderr=subprocess.PIPE,env=environment or env,preexec_fn=drop if unprivileged else None,
          timeout=timeout)
    node_version = run([node,'--version']).stdout.strip()
    pg_version = run([pg_bin/'postgres','--version'],environment=pg_env).stdout.strip()
    if not re.fullmatch(r'v24\.\d+\.\d+',node_version) or not re.search(r'\b17\.\d+\b',pg_version):
        raise RuntimeError('SUPPORTED_NODE24_AND_PG17_REQUIRED')
    tmp = Path(tempfile.mkdtemp(prefix='b00106-nonce-preparation-pg17-',dir='/var/tmp'))
    os.chmod(tmp,0o755)
    cluster = tmp/'cluster';cluster.mkdir(mode=0o700);os.chown(cluster,pg.pw_uid,pg.pw_gid)
    data = cluster/'data'
    passwords = {name:secrets.token_urlsafe(32) for name in ['postgres',WRITER,READER]}
    pwfile = cluster/'initdb-password';pwfile.write_text(passwords['postgres']+'\n')
    os.chmod(pwfile,0o600);os.chown(pwfile,pg.pw_uid,pg.pw_gid)
    with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    started=False;checks=[];evidence=None
    def checked(result,stage):
        if result.returncode:
            safe=result.stderr
            for password in passwords.values():safe=safe.replace(password,'[REDACTED_SYNTHETIC]')
            digest=re.search(r'B00106_NONCE_PREPARATION_CATALOG_CHANGED:([a-f0-9]{64})',safe)
            print(json.dumps({'kind':'B00106_NONCE_PREPARATION_QA_FAILURE','stage':stage,
              'sqlStates':sorted(set(re.findall(r'ERROR:\s+([A-Z0-9]{5}):',safe))),
              'errors':re.findall(r'(?m)^.*ERROR:.*$',safe)[:2],
              'catalogSha256':digest.group(1) if digest else None}),flush=True)
            raise RuntimeError('NONCE_PREPARATION_LOCAL_COMMAND_FAILED:'+stage)
        return result
    def passed(name):checks.append(name);print('PASS '+name,flush=True)
    try:
        checked(run([pg_bin/'initdb','-D',data,'-L',pg_share,'-U','postgres','-A','scram-sha-256',
          '--pwfile',pwfile,'--no-instructions','--encoding=UTF8','--locale=C'],
          environment=pg_env,unprivileged=True,timeout=60),'initdb')
        pwfile.unlink();cert=data/'fixture-ca.crt';key=data/'fixture-server.key'
        checked(run(['/usr/bin/openssl','req','-x509','-newkey','rsa:2048','-nodes','-sha256',
          '-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1',
          '-addext','basicConstraints=critical,CA:TRUE','-keyout',key,'-out',cert]),'tls-fixture')
        for p in [cert,key]:os.chmod(p,0o600);os.chown(p,pg.pw_uid,pg.pw_gid)
        (data/'pg_hba.conf').write_text('hostssl all all 127.0.0.1/32 scram-sha-256\n'
          'host all all 127.0.0.1/32 reject\nhost all all ::1/128 reject\n')
        options=f"-h 127.0.0.1 -p {port} -c unix_socket_directories='' -c ssl=on "
        options+=f'-c ssl_cert_file={cert} -c ssl_key_file={key} -c password_encryption=scram-sha-256 -c timezone=UTC '
        options+=f'-c dynamic_library_path={pg_bin.parent}/lib'
        checked(run([pg_bin/'pg_ctl','-D',data,'-o',options,'-l',cluster/'server.log','-w','start'],
          environment=pg_env,unprivileged=True,timeout=60),'cluster-start');started=True
        def sql(statement='',*,role='postgres',database=DB,entry=None,check=True):
            command=[pg_bin/'psql','-X','-w','-q','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose',
              '-h','127.0.0.1','-p',port,'-U',role,'-d',database,'-At']
            if entry is not None:
                if entry not in ENTRIES:raise RuntimeError('FIXED_ENTRYPOINT_REQUIRED')
                command+=['-f',SQL_ROOT/entry];input_text=None
            else:command+=['-f','-'];input_text=statement+'\n'
            result=run(command,input=input_text,environment={**pg_env,'PGPASSWORD':passwords[role],
              'PGSSLMODE':'verify-full','PGSSLROOTCERT':str(cert),'PGCONNECT_TIMEOUT':'5',
              'PGPASSFILE':str(tmp/'no-passfile'),'PGSSLCERT':str(cert),'PGSSLKEY':str(key)})
            return checked(result,entry or 'fixture-sql') if check else result
        def reject(entry,code):
            result=sql(entry=entry,check=False)
            if result.returncode==0 or code not in result.stderr:
                if result.returncode:checked(result,'expected-'+code)
                raise RuntimeError('EXPECTED_EXACT_SQL_REJECTION_MISSING:'+code)
        sql('CREATE DATABASE '+DB,database='postgres')
        export_path=ROOT/'artifacts/api-server/src/lib/b00106-v2-linux-fixed-db-adapter.test.mjs'
        seed=json.loads(checked(run([node,export_path],environment={**env,'NODE_ENV':'test',
          'APP_ENV':'development','B00106_FIXED_DB_EXPORT_FIXTURE':'PUBLIC_DISPOSABLE_ROWS_ONLY'}),
          'public-fixture-export').stdout)
        if set(seed)!={'row','events'} or len(seed['events'])!=12 or seed['row']['id']!=JOB:
            raise RuntimeError('FIXED_PUBLIC_TWELVE_EVENT_HISTORY_REQUIRED')
        setup=f"""
CREATE SCHEMA ai_task_bridge;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE ROLE {WRITER} NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
 NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 0 VALID UNTIL '2000-01-01T00:00:00Z';
CREATE ROLE {READER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
 NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 1 VALID UNTIL '{OLD_READER_DEADLINE}';
CREATE TABLE public.autonomous_batches(id uuid PRIMARY KEY,company_id text);
CREATE TABLE public.autonomous_batch_jobs(batch_id uuid,job_key text,bridge_job_id uuid);
CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY,source text,external_id text);
INSERT INTO public.autonomous_batches VALUES('{BATCH}','default');
INSERT INTO public.autonomous_batch_jobs VALUES('{BATCH}','B001-06','{JOB}');
INSERT INTO ai_task_bridge.jobs VALUES('{JOB}','OPENCLAW','batch:{BATCH}:job:B001-06');
CREATE TABLE {EVENTS}(id uuid PRIMARY KEY,job_id uuid NOT NULL REFERENCES ai_task_bridge.jobs(id)
 ON DELETE RESTRICT,event_id text NOT NULL UNIQUE,kind text NOT NULL,sender text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{{}}'::jsonb,received_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE {EVENTS} ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE {EVENTS} ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA ai_task_bridge TO {WRITER},{READER};
GRANT INSERT(job_id,event_id,kind,sender,payload) ON {EVENTS} TO {WRITER};
GRANT SELECT ON {EVENTS} TO {READER};
CREATE POLICY b00106_observer_events ON {EVENTS} FOR SELECT TO {READER} USING(job_id='{JOB}'::uuid);
CREATE POLICY b00106_v2_custodian_event13_insert_dev ON {EVENTS} FOR INSERT TO {WRITER}
 WITH CHECK(job_id='{JOB}'::uuid AND event_id='{EVENT}'
 AND kind='B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED' AND sender='cst-dev-independent-source-verifier'
 AND jsonb_typeof(payload)='object' AND payload->>'scope'='CST-DEV-B00106-POSTNATIVE-V2'
 AND jsonb_typeof(payload->'authProof')='object' AND payload#>>'{{authProof,version}}'='1'
 AND coalesce(payload#>>'{{authProof,signature}}','') ~ '^[A-Za-z0-9_-]{{86}}$');
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_issues(job_id uuid);
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_consumptions(job_id uuid);
"""
        for event in seed['events']:
            setup+='INSERT INTO '+EVENTS+'(id,job_id,event_id,kind,sender,payload,received_at) VALUES('
            setup+=','.join(map(literal,[event['id'],JOB,event['event_id'],event['kind'],event['sender'],
              canonical(event['payload']),event['received_at']]))+');\n'
        sql(setup)
        initial_events=sql("SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY id)::text,'UTF8')),'hex') FROM "+EVENTS+' e').stdout.strip()
        reject('b00106-linux-nonce-prepare-dev.sql','B00106_NONCE_PREPARATION_LIVE_TARGET_REJECTED')
        passed('LIVE_ENTRY_REJECTS_LOOPBACK_FIXTURE')
        sql("UPDATE ai_task_bridge.jobs SET source='WRONG' WHERE id='"+JOB+"'")
        reject('b00106-linux-nonce-prepare-fixture.sql','B00106_NONCE_PREPARATION_JOB_HISTORY_CHANGED')
        sql("UPDATE ai_task_bridge.jobs SET source='OPENCLAW' WHERE id='"+JOB+"'")
        passed('WRONG_JOB_STATE_FAILS_WITHOUT_DDL')
        sql(f'GRANT INSERT ON {EVENTS} TO {WRITER}')
        reject('b00106-linux-nonce-prepare-fixture.sql','B00106_NONCE_PREPARATION_EVENT_GRANTS_CHANGED')
        sql(f'REVOKE INSERT ON {EVENTS} FROM {WRITER}')
        sql(f'GRANT INSERT(job_id,event_id,kind,sender,payload) ON {EVENTS} TO {WRITER}')
        passed('BROADER_EXISTING_WRITER_GRANT_REJECTED')
        sql('CREATE POLICY bad_public_insert ON '+EVENTS+' FOR INSERT TO PUBLIC WITH CHECK(true)')
        reject('b00106-linux-nonce-prepare-fixture.sql','B00106_NONCE_PREPARATION_EVENT_POLICY_CHANGED')
        sql('DROP POLICY bad_public_insert ON '+EVENTS)
        passed('EXTRA_PUBLIC_POLICY_REJECTED')
        sql(entry='b00106-linux-nonce-prepare-fixture.sql')
        state=sql(f"SELECT relforcerowsecurity,(SELECT NOT rolcanlogin AND rolconnlimit=0 FROM pg_roles WHERE rolname='{WRITER}') FROM pg_class WHERE oid='{EVENTS}'::regclass").stdout.strip()
        if state!='t|t':raise RuntimeError('DORMANT_FORCE_POSTCONDITION_FAILED')
        passed('EXACT_PREPARATION_CATALOG_AND_FORCE_WITH_DORMANT_WRITER')
        reject('b00106-linux-nonce-prepare-fixture.sql','B00106_NONCE_PREPARATION_EVENT_TABLE_STATE_CHANGED')
        passed('PREPARATION_RERUN_REJECTED')
        if sql('SELECT 1',role=WRITER,check=False).returncode==0:
            raise RuntimeError('MIGRATION_UNEXPECTEDLY_ENABLED_LOGIN')
        passed('WRITER_LOGIN_REMAINS_DISABLED')
        future=iso(datetime.now(timezone.utc)+timedelta(minutes=5))
        sql(f"ALTER ROLE {WRITER} LOGIN CONNECTION LIMIT 1 PASSWORD {literal(passwords[WRITER])} VALID UNTIL {literal(future)};"
            f"ALTER ROLE {READER} PASSWORD {literal(passwords[READER])} VALID UNTIL {literal(future)};")
        # Export existing application SQL without creating any Node database client.
        module=(ROOT/'artifacts/api-server/src/lib/b00106-v2-linux-fixed-db-adapter.mjs').as_uri()
        exported=checked(run([node,'--input-type=module','-e',
          "import {B00106_FIXED_DB_NONCE_CATALOG_SQL as writerSql,B00106_FIXED_DB_READER_CATALOG_SQL as readerSql} from "+json.dumps(module)+";console.log(JSON.stringify({writerSql,readerSql}));"]),
          'catalog-contract-export')
        exported_sql=json.loads(exported.stdout)
        catalog_sql=exported_sql['writerSql']
        catalog=json.loads(sql('SELECT row_to_json(q) FROM ('+catalog_sql+') q',role=WRITER).stdout)
        expected_cols=sorted(['nonce_sha256','job_id','event_id','purpose','attestation_sha256','payload_sha256',
          'event_payload_sha256','source_sha256','custodian_key_sha256','verifier_key_sha256','host_identity_sha256',
          'enrollment_sha256','principal','uid','observed_at','expires_at','attestation_json',
          'attestation_signature','enrollment_json'])
        expected_scope=f"((job_id = '{JOB}'::uuid) AND (event_id = '{EVENT}'::text) AND (purpose = '{PURPOSE}'::text))"
        expected_keys=['FOREIGN KEY (event_id) REFERENCES ai_task_bridge.job_events(event_id) DEFERRABLE INITIALLY DEFERRED',
          'PRIMARY KEY (nonce_sha256)','UNIQUE (job_id, event_id)']
        if not (catalog['rls'] and catalog['force_rls'] and catalog['owned_by_writer'] is False
          and catalog['broad_insert'] is False and catalog['excess_privilege'] is False
          and catalog['insert_columns']==expected_cols and catalog['policy_count']==1
          and catalog['exact_policy']==expected_scope
          and catalog['invoker_commit_guard_count']==1 and catalog['key_constraints']==expected_keys):
            raise RuntimeError('ACTUAL_ADAPTER_CATALOG_CONTRACT_MISMATCH')
        reader_catalog=json.loads(sql('SELECT row_to_json(q) FROM ('+exported_sql['readerSql']+
          ') q WHERE q.table_name='+literal(NONCES),role=READER).stdout)
        if not (reader_catalog['relation_kind']=='r' and reader_catalog['rls']
          and reader_catalog['force_rls'] and reader_catalog['owned_by_reader'] is False
          and reader_catalog['can_select'] and reader_catalog['can_mutate'] is False
          and reader_catalog['policies']==[{'name':'b00106_linux_custody_nonce_read_dev',
            'command':'r','permissive':True,'exact_role':True,'using':expected_scope,'check':None}]):
            raise RuntimeError('ACTUAL_ADAPTER_READER_CATALOG_CONTRACT_MISMATCH')
        passed('DIRECT_TLS_ROLES_ACTUAL_ADAPTER_CATALOG_AND_NINETEEN_COLUMNS')
        for statement,role in [(f'SELECT * FROM {NONCES}',WRITER),
            (f"INSERT INTO {NONCES}(consumed_at) VALUES(now())",WRITER),
            (f"INSERT INTO {NONCES}(nonce_sha256) VALUES('{'a'*64}')",READER)]:
            denied=sql(statement,role=role,check=False)
            if denied.returncode==0 or not re.search(r'ERROR:\s+42501:',denied.stderr):
                raise RuntimeError('EXCESS_LEDGER_PRIVILEGE_ACCEPTED')
        passed('WRITER_READ_OR_GENERATED_COLUMN_AND_OBSERVER_INSERT_DENIED')
        nonce,event=nonce_pair(ttl_seconds=2)
        expired=sql('BEGIN;'+nonce+event+'SELECT pg_sleep(2.2);COMMIT;',role=WRITER,check=False)
        if expired.returncode==0 or 'B00106_LINUX_NONCE_EXPIRED_AT_COMMIT' not in expired.stderr:
            raise RuntimeError('DEFERRED_FRESHNESS_GUARD_NOT_EXECUTED')
        if sql(f'SELECT count(*) FROM {NONCES}').stdout.strip()!='0':
            raise RuntimeError('EXPIRED_PAIR_PARTIALLY_PERSISTED')
        passed('ACTUAL_DEFERRED_COMMIT_EXPIRY_ROLLS_BACK_PAIR')
        nonce,event=nonce_pair()
        sql('BEGIN;'+nonce+event+'COMMIT;',role=WRITER)
        counts=sql(f'SELECT (SELECT count(*) FROM {NONCES}),(SELECT count(*) FROM {EVENTS})',role=READER).stdout.strip()
        if counts!='1|13':raise RuntimeError('INDEPENDENT_READER_PAIR_MISSING')
        passed('ACTUAL_NONCE_EVENT_PAIR_VISIBLE_TO_SCOPED_READER')
        sql(f"ALTER ROLE {WRITER} NOLOGIN CONNECTION LIMIT 0 VALID UNTIL '2000-01-01T00:00:00Z';"
            f"ALTER ROLE {READER} VALID UNTIL '{OLD_READER_DEADLINE}';")
        reject('b00106-linux-nonce-rollback-fixture.sql','B00106_NONCE_PREPARATION_JOB_HISTORY_CHANGED')
        if sql(f'SELECT (SELECT count(*) FROM {NONCES}),(SELECT count(*) FROM {EVENTS})').stdout.strip()!='1|13':
            raise RuntimeError('ROLLBACK_REMOVED_COMMITTED_EVIDENCE')
        passed('ROLLBACK_REFUSES_COMMITTED_NONCE_AND_EVENT13')
        # These removals are fixture administrator cleanup, never part of rollback SQL.
        sql(f'TRUNCATE {NONCES}')
        reject('b00106-linux-nonce-rollback-fixture.sql','B00106_NONCE_PREPARATION_JOB_HISTORY_CHANGED')
        sql(f"DELETE FROM {EVENTS} WHERE event_id={literal(EVENT)}")
        passed('ROLLBACK_REFUSES_EVENT13_EVEN_WITH_EMPTY_LEDGER')
        sql(f'GRANT SELECT ON {NONCES} TO {WRITER}')
        reject('b00106-linux-nonce-rollback-fixture.sql','B00106_NONCE_PREPARATION_CATALOG_CHANGED')
        sql(f'REVOKE SELECT ON {NONCES} FROM {WRITER}')
        passed('ROLLBACK_REFUSES_CATALOG_DRIFT')
        sql(entry='b00106-linux-nonce-rollback-fixture.sql')
        final=sql(f"SELECT to_regclass('{NONCES}') IS NULL,"
          f"(SELECT NOT relforcerowsecurity FROM pg_class WHERE oid='{EVENTS}'::regclass),"
          f"(SELECT count(*) FROM {EVENTS}),"
          "(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_issues),"
          "(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_consumptions)").stdout.strip()
        final_events=sql("SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(e) ORDER BY id)::text,'UTF8')),'hex') FROM "+EVENTS+' e').stdout.strip()
        if final!='t|t|12|0|0' or final_events!=initial_events:
            raise RuntimeError('EMPTY_ROLLBACK_BASELINE_NOT_RESTORED')
        passed('EMPTY_ROLLBACK_RESTORES_FORCE_AND_EXACT_TWELVE_EVENT_BASELINE')
        if sources!={p.name:sha(p.read_bytes()) for p in sorted(SQL_ROOT.glob('*.sql'))}:
            raise RuntimeError('SQL_SOURCE_CHANGED_DURING_QA')
        evidence={'kind':'B00106_NONCE_PREPARATION_PG17_LOCAL_QA','checks':checks,
          'pass':len(checks),'fail':0,'nodeVersion':node_version,'postgresVersion':pg_version,
          'sourceSha256':sources,'tableConstraintContractUnchanged':True,
          'directTlsScramWriterAndReader':True,'fixtureOnly':True,'hostedTargetsReached':False,
          'syntheticSignaturesCryptographicallyVerified':False,'liveAuthorityGranted':False,
          'finalLedgerAbsent':True,'finalForceRls':False,'eventCount':12,'event13Count':0,
          'otpIssues':0,'otpConsumptions':0,'writerLoginEnabled':False,'liveChanges':0,
          'observedAtUtc':iso(datetime.now(timezone.utc))}
    finally:
        if started or (data/'postmaster.pid').exists():
            checked(run([pg_bin/'pg_ctl','-D',data,'-m','immediate','-w','stop'],
              environment=pg_env,unprivileged=True,timeout=40),'cluster-stop')
        shutil.rmtree(tmp)
        if tmp.exists() or account_before!={p:sha(Path(p).read_bytes()) for p in account_before}:
            raise RuntimeError('FIXTURE_CLEANUP_OR_ACCOUNT_INVARIANT_FAILED')
        print('NONCE_PREPARATION_CLUSTER_AND_SYNTHETIC_CREDENTIALS_CLEANUP=COMPLETE',flush=True)
    if evidence is not None:
        print(json.dumps({**evidence,'cleanupComplete':True,'osAccountsUnchanged':True},sort_keys=True),flush=True)

if __name__=='__main__':
    main()
