"""LOCAL ONLY: one Linux Node24 process owns DB snapshot, OS admission and readback.

Reuses the existing disposable nonce SQL and public twelve-event Node fixture.
The separate eleven-check migration fixture remains unchanged. No hosted target,
live key/enrollment, application connector, system package install or service.
"""
from __future__ import annotations
from pathlib import Path
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
import pwd
import re
import secrets
import shutil
import signal
import socket
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
DB = 'b00106_linux_migration_isolated_20261209'
JOB = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'
BATCH = 'cca69bba-0582-474b-aec8-1c478afbf09e'
EVENT = 'b00106-postnative-v2-custodian:' + JOB
KIND = 'B00106_POSTNATIVE_V2_CUSTODIAN_VERIFIED'
SENDER = 'cst-dev-independent-source-verifier'
SCOPE = 'CST-DEV-B00106-POSTNATIVE-V2'
PURPOSE = 'CST_DEV_B00106_EVENT13_LINUX_ENROLLED_CUSTODY_ONLY_V2'
WRITER = 'ai_task_b00106_v2_custodian_event_writer_dev'
READER = 'ai_task_b00106_observer_dev'
EVENTS = 'ai_task_bridge.job_events'
NONCES = 'ai_task_bridge.b00106_linux_custody_nonce_consumptions'
POLICY_SHA = '9d410b49697885adbeef1a1ddc081cfa9113c55e7c478ea117e42be1b4d82c6c'
OPTIN = 'ACTUAL_LINUX_OS_AND_PG17_ONLY'
CASE_ENV = 'B00106_EVENT13_ONESHOT_PG17_CASE'

def sha(data):
    return hashlib.sha256(data.encode() if isinstance(data, str) else data).hexdigest()

def canon(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)

def iso(value):
    return value.isoformat(timespec='milliseconds').replace('+00:00', 'Z')

def lit(value):
    if value is None:
        return 'NULL'
    return "'" + str(value).replace("'", "''") + "'"

def main():
    if os.name != 'posix' or os.uname().sysname != 'Linux' or os.geteuid() != 0:
        raise RuntimeError('COMPOSED_FIXTURE_REQUIRES_LINUX_ROOT')
    if os.environ.get('B00106_FIXED_DB_OS_COMPOSED_FIXTURE') != OPTIN:
        raise RuntimeError('EXPLICIT_COMPOSED_LOCAL_OPTIN_REQUIRED')
    pg = pwd.getpwnam('postgres')
    if pg.pw_uid <= 0 or pg.pw_gid <= 0:
        raise RuntimeError('EXISTING_UNPRIVILEGED_POSTGRES_REQUIRED')
    node = Path(os.environ['B00106_QA_NODE']).resolve(strict=True)
    pg_bin = Path(os.environ['B00106_QA_PG_BIN']).resolve(strict=True)
    pg_share = Path(os.environ.get('B00106_QA_PG_SHARE', str(pg_bin.parents[3]/'share/postgresql/17')))
    pg_libraries = os.environ.get('B00106_QA_PG_LIB', '')
    for name in ['initdb','pg_ctl','psql','postgres']:
        if not (pg_bin/name).is_file():
            raise RuntimeError('EXACT_PG17_BINARIES_REQUIRED')
    if shutil.disk_usage('/var/tmp').free < 256 * 1024 * 1024:
        raise RuntimeError('INSUFFICIENT_COMPOSED_FIXTURE_DISK')
    accounts = {p:sha(Path(p).read_bytes()) for p in ['/etc/passwd','/etc/group']}
    clean_env = {k:v for k,v in os.environ.items() if not k.startswith(('PG','LD_'))
                 and k not in ['NODE_OPTIONS','NODE_PATH','NODE_TEST_CONTEXT','PYTHONPATH','PYTHONHOME',
                               'B00106_FIXED_DB_INTEGRATION_JSON','B00106_FIXED_DB_EXPORT_FIXTURE',CASE_ENV]}
    clean_env['PATH'] = '/usr/bin:/bin'
    pg_env = dict(clean_env)
    if pg_libraries:
        pg_env['LD_LIBRARY_PATH'] = pg_libraries

    def drop_postgres():
        os.setgroups([])
        os.setgid(pg.pw_gid)
        os.setuid(pg.pw_uid)

    def run(args, *, env=None, stdin=None, timeout=40, unprivileged=False, check=True, quiet=False):
        result = subprocess.run([str(x) for x in args], input=stdin, text=True,
          env=env if env is not None else clean_env, timeout=timeout,
          preexec_fn=drop_postgres if unprivileged else None,
          stdout=subprocess.DEVNULL if quiet else subprocess.PIPE,
          stderr=subprocess.DEVNULL if quiet else subprocess.PIPE)
        if check and result.returncode:
            raise RuntimeError('LOCAL_COMPOSED_COMMAND_FAILED:'+Path(str(args[0])).name)
        return result

    node_version = run([node,'--version']).stdout.strip()
    if not re.fullmatch(r'v24\.\d+\.\d+',node_version):
        raise RuntimeError('SUPPORTED_NODE24_REQUIRED')
    pg_version = run([pg_bin/'postgres','--version'],env=pg_env).stdout.strip()
    if not re.search(r'\b17\.\d+\b',pg_version):
        raise RuntimeError('POSTGRES17_REQUIRED')
    tmp = Path(tempfile.mkdtemp(prefix='b00106-composed-pg17-',dir='/var/tmp'))
    os.chmod(tmp,0o755)
    cluster = tmp/'cluster'
    cluster.mkdir(mode=0o700)
    os.chown(cluster,pg.pw_uid,pg.pw_gid)
    data = cluster/'data'
    passwords = {role:secrets.token_urlsafe(32) for role in ['qa_admin',WRITER,READER]}
    password_file = cluster/'initdb-password'
    password_file.write_text(passwords['qa_admin']+'\n',encoding='ascii')
    os.chmod(password_file,0o600)
    os.chown(password_file,pg.pw_uid,pg.pw_gid)
    started = False
    evidence = None
    node_output = ''
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port = sock.getsockname()[1]
    try:
        run([pg_bin/'initdb','-D',data,'-L',pg_share,'-U','qa_admin','-A','scram-sha-256',
             '--pwfile',password_file,'--no-instructions','--encoding=UTF8','--locale=C'],
             env=pg_env,unprivileged=True,timeout=60)
        password_file.unlink()
        cert = data/'fixture-ca.crt'
        key = data/'fixture-server.key'
        run(['/usr/bin/openssl','req','-x509','-newkey','rsa:2048','-nodes','-sha256',
             '-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1',
             '-addext','basicConstraints=critical,CA:TRUE','-keyout',key,'-out',cert])
        for path in [cert,key]:
            os.chmod(path,0o600)
            os.chown(path,pg.pw_uid,pg.pw_gid)
        (data/'pg_hba.conf').write_text('hostssl all all 127.0.0.1/32 scram-sha-256\n'
          'host all all 127.0.0.1/32 reject\nhost all all ::1/128 reject\n',encoding='ascii')
        options = (f"-h 127.0.0.1 -p {port} -c unix_socket_directories='' -c ssl=on "
          f'-c ssl_cert_file={cert} -c ssl_key_file={key} -c password_encryption=scram-sha-256 '
          f'-c dynamic_library_path={pg_bin.parent}/lib')
        run([pg_bin/'pg_ctl','-D',data,'-o',options,'-l',cluster/'server.log','-w','start'],
             env=pg_env,unprivileged=True,quiet=True,timeout=60)
        started = True

        def sql(statement, role='qa_admin', database=DB, check=True, password=None, sslmode='verify-full'):
            env = {**pg_env,'PGPASSWORD':password if password is not None else passwords[role],
              'PGSSLMODE':sslmode,'PGSSLROOTCERT':str(cert),'PGSSLCERT':str(cert),'PGSSLKEY':str(key),
              'PGCONNECT_TIMEOUT':'5','PGPASSFILE':str(tmp/'no-pgpass-file')}
            result = run([pg_bin/'psql','-X','-w','-q','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose',
              '-h','127.0.0.1','-p',port,'-U',role,'-d',database,'-At','-f','-'],
              env=env,stdin=statement+'\n',check=False,timeout=20)
            if check and result.returncode:
                codes = sorted(set(re.findall(r'ERROR:\s+([A-Z0-9]{5}):',result.stderr)))
                raise RuntimeError('COMPOSED_FIXTURE_SQL_REJECTED:'+','.join(codes))
            return result

        sql('CREATE DATABASE '+DB,database='postgres')
        # Same event table and exact policy predicate as migration-pg17-local.py.
        setup = f"""
CREATE SCHEMA ai_task_bridge;
CREATE ROLE {WRITER} NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
 NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 0 VALID UNTIL '2000-01-01';
CREATE ROLE {READER} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
 NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 1
 PASSWORD {lit(passwords[READER])} VALID UNTIL 'infinity';
CREATE TABLE {EVENTS}(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),job_id uuid NOT NULL,event_id text NOT NULL UNIQUE,
 kind text NOT NULL,sender text NOT NULL,payload jsonb NOT NULL DEFAULT '{{}}'::jsonb,
 received_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE {EVENTS} ENABLE ROW LEVEL SECURITY;
ALTER TABLE {EVENTS} FORCE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA ai_task_bridge TO {WRITER},{READER};
GRANT INSERT(job_id,event_id,kind,sender,payload) ON {EVENTS} TO {WRITER};
GRANT SELECT ON {EVENTS} TO {READER};
CREATE POLICY b00106_observer_events ON {EVENTS} FOR SELECT TO {READER}
 USING(job_id='{JOB}'::uuid);
CREATE POLICY b00106_v2_custodian_event13_insert_dev ON {EVENTS}
 AS PERMISSIVE FOR INSERT TO {WRITER} WITH CHECK (
 job_id='{JOB}'::uuid AND event_id='{EVENT}' AND kind='{KIND}' AND sender='{SENDER}'
 AND jsonb_typeof(payload)='object' AND payload->>'scope'='{SCOPE}'
 AND jsonb_typeof(payload->'authProof')='object' AND payload#>>'{{authProof,version}}'='1'
 AND coalesce(payload#>>'{{authProof,signature}}','') ~ '^[A-Za-z0-9_-]{{86}}$');
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_issues(id integer);
CREATE TABLE ai_task_bridge.b00106_v2_action_otp_consumptions(id integer);
"""
        sql(setup)
        predicate_hash = sql("SELECT encode(sha256(convert_to(pg_get_expr(polwithcheck,polrelid),'UTF8')),'hex') "
          f"FROM pg_policy WHERE polrelid='{EVENTS}'::regclass AND polname='b00106_v2_custodian_event13_insert_dev'").stdout.strip()
        if predicate_hash != POLICY_SHA:
            raise RuntimeError('EXISTING_WRITER_POLICY_HASH_CHANGED')
        schema_path = ROOT/'scripts/dev/b00106-v2-linux-custody-nonce.isolated.sql'
        schema = schema_path.read_text(encoding='utf8')
        sql("SET cst.b00106_linux_migration_fixture='DISPOSABLE_LOCAL_PG17_ONLY';\n"+schema)
        test_path = ROOT/'artifacts/api-server/src/lib/b00106-v2-linux-fixed-db-adapter.test.mjs'
        node_env = {**clean_env,'NODE_ENV':'test','APP_ENV':'development',
                    'B00106_FIXED_DB_EXPORT_FIXTURE':'PUBLIC_DISPOSABLE_ROWS_ONLY'}
        exported = run([node,test_path],env=node_env,timeout=20)
        seed = json.loads(exported.stdout)
        if set(seed) != {'row','events'} or len(seed['events']) != 12:
            raise RuntimeError('EXACT_PUBLIC_HISTORY_EXPORT_REQUIRED')
        row, events = seed['row'], seed['events']
        if row['id'] != JOB or row['batch_id'] != BATCH or any(e['event_id'] == EVENT for e in events):
            raise RuntimeError('EXACT_PUBLIC_JOB_HISTORY_REQUIRED')
        deadline = iso(datetime.now(timezone.utc)+timedelta(minutes=10))
        seed_sql = f"""
BEGIN;
CREATE TABLE public.autonomous_batches(id uuid PRIMARY KEY,company_id text NOT NULL);
CREATE TABLE public.autonomous_batch_jobs(batch_id uuid NOT NULL,job_key text NOT NULL,status text NOT NULL,
 evidence jsonb NOT NULL,bridge_callback_id text NOT NULL,bridge_job_id uuid NOT NULL);
CREATE TABLE ai_task_bridge.jobs(id uuid PRIMARY KEY,source text NOT NULL,external_id text NOT NULL,
 status text NOT NULL,owner text,lease_token uuid,lease_until timestamptz,callback_id text,
 callback_received_at timestamptz,result_verified_at timestamptz);
INSERT INTO public.autonomous_batches VALUES('{BATCH}'::uuid,'default');
INSERT INTO public.autonomous_batch_jobs VALUES('{BATCH}'::uuid,'B001-06',{lit(row['batch_status'])},
 {lit(canon(row['evidence']))}::jsonb,{lit(row['expected_callback_id'])},'{JOB}'::uuid);
INSERT INTO ai_task_bridge.jobs VALUES('{JOB}'::uuid,{lit(row['source'])},{lit(row['external_id'])},
 {lit(row['bridge_status'])},{lit(row['owner'])},{lit(row['lease_token'])}::uuid,
 {lit(row['lease_until'])}::timestamptz,{lit(row['callback_id'])},
 {lit(row['callback_received_at'])}::timestamptz,{lit(row['result_verified_at'])}::timestamptz);
ALTER TABLE public.autonomous_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.autonomous_batch_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_task_bridge.jobs ENABLE ROW LEVEL SECURITY;
REVOKE CREATE ON SCHEMA public FROM PUBLIC,{READER},{WRITER};
GRANT USAGE ON SCHEMA public TO {READER};
GRANT SELECT ON public.autonomous_batches,public.autonomous_batch_jobs,ai_task_bridge.jobs TO {READER};
CREATE POLICY b00106_observer_batch ON public.autonomous_batches FOR SELECT TO {READER}
 USING(id='{BATCH}'::uuid AND company_id='default');
CREATE POLICY b00106_observer_batch_job ON public.autonomous_batch_jobs FOR SELECT TO {READER}
 USING(batch_id='{BATCH}'::uuid AND job_key='B001-06');
CREATE POLICY b00106_observer_bridge ON ai_task_bridge.jobs FOR SELECT TO {READER}
 USING(id='{JOB}'::uuid AND source='OPENCLAW' AND external_id='batch:{BATCH}:job:B001-06');
ALTER POLICY b00106_linux_custody_nonce_fixture_insert ON {NONCES} RENAME TO b00106_linux_custody_nonce_insert_dev;
ALTER POLICY b00106_linux_custody_nonce_fixture_read ON {NONCES} RENAME TO b00106_linux_custody_nonce_read_dev;
ALTER POLICY b00106_linux_custody_nonce_read_dev ON {NONCES}
 USING(job_id='{JOB}'::uuid AND event_id='{EVENT}' AND purpose='{PURPOSE}');
ALTER FUNCTION ai_task_bridge.b00106_linux_nonce_fixture_commit_freshness()
 RENAME TO b00106_linux_nonce_commit_freshness_dev;
ALTER TRIGGER b00106_linux_nonce_fixture_commit_freshness ON {NONCES}
 RENAME TO b00106_linux_nonce_commit_freshness_dev;
ALTER ROLE {READER} VALID UNTIL {lit(deadline)};
ALTER ROLE {READER} SET default_transaction_read_only=on;
ALTER ROLE {WRITER} LOGIN CONNECTION LIMIT 1 PASSWORD {lit(passwords[WRITER])} VALID UNTIL {lit(deadline)};
"""
        for event in events:
            values = [lit(event['id'])+'::uuid',lit(JOB)+'::uuid',lit(event['event_id']),
              lit(event['kind']),lit(event['sender']),lit(canon(event['payload']))+'::jsonb',
              lit(event['received_at'])+'::timestamptz']
            seed_sql += f"INSERT INTO {EVENTS}(id,job_id,event_id,kind,sender,payload,received_at) VALUES("+','.join(values)+');\n'
        sql(seed_sql+'COMMIT;')
        def counts():
            return sql(f"SELECT (SELECT count(*) FROM {NONCES}),(SELECT count(*) FROM {EVENTS} WHERE job_id='{JOB}'::uuid)",role=READER).stdout.strip()
        if counts() != '0|12':
            raise RuntimeError('EXACT_PRECOMPOSED_COUNTS_REQUIRED')
        if sql('SELECT 1',role=WRITER,check=False,password='wrong-disposable-password').returncode == 0:
            raise RuntimeError('WRONG_PASSWORD_ACCEPTED')
        if sql('SELECT 1',role=WRITER,check=False,sslmode='disable').returncode == 0:
            raise RuntimeError('NON_TLS_ACCEPTED')
        node_env.pop('B00106_FIXED_DB_EXPORT_FIXTURE')
        node_env.update({'B00106_LINUX_FIXED_DB_FIXTURE_ENABLED':'DISPOSABLE_LOCAL_PG17_FIXED_ADAPTER_ONLY',
          'B00106_FIXED_DB_OS_COMPOSED_FIXTURE':OPTIN})
        # The same exact five-field fixture input is passed to all Node cases.
        # qa_admin remains only in this Python process and never reaches Node.
        integration_json = canon({'port':port,'caPem':cert.read_text(encoding='ascii'),
          'readerPassword':passwords[READER],'writerPassword':passwords[WRITER],'credentialDeadline':deadline})

        def node_suite(path, name, expected_tests, title_prefix, case=None):
            nonlocal node_output
            env = {**node_env,'B00106_FIXED_DB_INTEGRATION_JSON':integration_json}
            if case is not None:
                if case not in ['confirmed','application-ack-loss']:
                    raise RuntimeError('EXACT_ONESHOT_COMPOSED_CASE_REQUIRED')
                env[CASE_ENV] = case
            child = subprocess.Popen([str(node),'--test','--test-reporter=tap',str(path)],
              env=env,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,start_new_session=True)
            try:
                stdout, stderr = child.communicate(timeout=180)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid,signal.SIGTERM)
                try:
                    stdout, stderr = child.communicate(timeout=8)
                except subprocess.TimeoutExpired:
                    os.killpg(child.pid,signal.SIGKILL)
                    stdout, stderr = child.communicate(timeout=5)
                raise RuntimeError('COMPOSED_NODE_TEST_TIMEOUT_NO_RETRY')
            finally:
                env.pop('B00106_FIXED_DB_INTEGRATION_JSON',None)
            output = stdout+'\n'+stderr
            for password in passwords.values():
                output = output.replace(password,'[REDACTED_SYNTHETIC_CREDENTIAL]')
            node_output += '# suite '+name+'\n'+output+'\n'
            if child.returncode:
                codes = sorted(set(re.findall(r'\bB00106_[A-Z0-9_]{3,100}\b',output)))
                # Fixed errors only. No raw diagnostic environment/credentials.
                print(json.dumps({'kind':'B00106_COMPOSED_TEST_FAILURE','suite':name,
                  'exitCode':child.returncode,'applicationErrors':codes[-12:]}),flush=True)
                raise RuntimeError('COMPOSED_NODE_TEST_FAILED')
            if not re.search(r'(?m)^ok \d+ - '+re.escape(title_prefix),stdout):
                raise RuntimeError('ACTUAL_COMPOSED_NODE_TEST_NOT_EXECUTED')
            metrics = {}
            for metric in ['tests','pass','fail','skipped']:
                found = re.search(r'(?m)^# '+metric+r' (\d+)$',stdout)
                if not found:
                    raise RuntimeError('EXACT_COMPOSED_TEST_METRICS_REQUIRED')
                metrics[metric] = int(found.group(1))
            if metrics['tests'] != expected_tests or metrics['pass'] != expected_tests or metrics['fail'] or metrics['skipped']:
                raise RuntimeError('COMPOSED_TEST_PASS_WITHOUT_SKIP_REQUIRED')
            return metrics

        one_shot_path = ROOT/'scripts/dev/b00106-linux-event13-one-shot.pg17.test.mjs'
        suites = []
        # Preserve the original 18 tests. Each extra case uses a fresh Node
        # process and begins only after Python resets its owned fixture pair.
        for name, path, number, title, case in [
          ('original-adapter-18',test_path,18,'ACTUAL NODE PG17 + LINUX OS:',None),
          ('one-shot-confirmed',one_shot_path,1,'ACTUAL ONE-SHOT PG17 + LINUX OS: confirmed','confirmed'),
          ('one-shot-application-ack-loss',one_shot_path,1,
           'ACTUAL ONE-SHOT PG17 + LINUX OS: application-ack-loss','application-ack-loss')]:
            if counts() != '0|12':
                raise RuntimeError('EXACT_PRECOMPOSED_COUNTS_REQUIRED')
            metrics = node_suite(path,name,number,title,case)
            if counts() != '1|13':
                raise RuntimeError('ACTUAL_COMPOSED_PAIR_NOT_COMMITTED')
            sql(f"TRUNCATE {NONCES}; DELETE FROM {EVENTS} WHERE event_id={lit(EVENT)};")
            if counts() != '0|12':
                raise RuntimeError('COMPOSED_FIXTURE_RESET_FAILED')
            otp = sql('SELECT (SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_issues),'
                      '(SELECT count(*) FROM ai_task_bridge.b00106_v2_action_otp_consumptions)').stdout.strip()
            if otp != '0|0':
                raise RuntimeError('FIXTURE_OTP_ROWS_CHANGED')
            suites.append({'name':name,'metrics':metrics,'committedNonceAndEventCounts':'1/13',
              'resetNonceAndEventCounts':'0/12','ownerOtpRows':'0/0'})
        aggregate = {metric:sum(s['metrics'][metric] for s in suites)
                     for metric in ['tests','pass','fail','skipped']}
        evidence = {'kind':'B00106_ACTUAL_LINUX_OS_PG17_COMPOSED_QA','nodeVersion':node_version,
          'postgresVersion':pg_version,'nodeTestSuite':aggregate,'actualComposedIntegrationTests':3,
          'originalAdapterNodeTestSuite':suites[0],'oneShotNodeTestSuites':suites[1:],
          'acknowledgmentFaultScope':'application boundary after successful real adapter COMMIT; no network fault simulated',
          'sameNodeProcessOpaqueAdmission':True,'directScramTls':True,'independentDatabaseRoles':True,
          'fixtureOnly':True,'liveHostAdmissionProven':False,'liveDatabaseChanges':0,
          'liveAuthorityGranted':False,'finalFixtureNonceAndEventCounts':'0/12','ownerOtpRows':'0/0',
          'postgresProcessUid':pg.pw_uid,'postgresProcessGid':pg.pw_gid,
          'nonceSchemaSha256':sha(schema),'eventPolicySha256':predicate_hash,
          'observedAtUtc':iso(datetime.now(timezone.utc)),
          'releaseDecision':'NO_GO_LOCAL_DISPOSABLE_COMPOSITION_ONLY'}
    finally:
        if started or (data/'postmaster.pid').exists():
            stopped = run([pg_bin/'pg_ctl','-D',data,'-m','immediate','-w','stop'],
                           env=pg_env,unprivileged=True,quiet=True,check=False,timeout=40)
            if stopped.returncode:
                raise RuntimeError('COMPOSED_CLUSTER_CLEANUP_STOP_FAILED')
        shutil.rmtree(tmp)
        if tmp.exists():
            raise RuntimeError('COMPOSED_CLUSTER_FILES_REMAIN')
        if {p:sha(Path(p).read_bytes()) for p in accounts} != accounts:
            raise RuntimeError('OS_ACCOUNTS_CHANGED_DURING_COMPOSED_QA')
        print('COMPOSED_CLUSTER_AND_SYNTHETIC_CREDENTIALS_CLEANUP=COMPLETE',flush=True)
    if evidence is not None:
        print(node_output,end='' if node_output.endswith('\n') else '\n',flush=True)
        print(json.dumps({**evidence,'cleanupComplete':True,'osAccountsUnchanged':True},sort_keys=True),flush=True)

if __name__ == '__main__':
    main()
