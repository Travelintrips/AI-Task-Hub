#!/usr/bin/env python3
"""Disposable, network-none PG17 fixture only. No hosted connection or runtime authority."""
import os
import pathlib
import secrets
import subprocess
import time
import uuid
import sys

if sys.argv[1:] != ['DISPOSABLE_PG17_RECOVERY_LEDGER_ONLY']:
    raise SystemExit('Explicit isolated fixture argument required')
ROOT = pathlib.Path(__file__).resolve().parent
SQL = (ROOT / 'b00106-recovery-action-ledger-fixture.sql').read_text()
CSTDEV_SQL = (ROOT / 'b00106-recovery-action-ledger-cstdev-review-candidate.sql').read_text()
NAME = 'b00106-recovery-qa-' + uuid.uuid4().hex[:12]
ISSUER = 'ai_task_b00106_v2_owner_issuer_dev'
READER = 'ai_task_b00106_owner_approval_reader_dev'
CONFIRM_WRITER = 'ai_task_b00106_consent_writer_dev'
JOB = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'
ACTION = 'APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'
ISSUE = 'ai_task_bridge.b00106_recovery_otp_issues'
ATTEMPT = 'ai_task_bridge.b00106_recovery_otp_attempts'
CONFIRM = 'ai_task_bridge.b00106_recovery_otp_confirmations'
count = 0

def run(args, data=None):
    return subprocess.run(args, input=data, text=True, capture_output=True, timeout=30)

def psql(sql, role='postgres', db='postgres'):
    return run(['docker','exec','-i',NAME,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
                '-U',role,'-d',db], '\\set VERBOSITY verbose\n'+sql+'\n')

def expect(label, result, ok=True, code=None):
    global count
    assert (result.returncode==0)==ok, (label, result.stderr[-300:])
    if code: assert code in result.stderr, (label, result.stderr[-300:])
    count+=1
    print(label+'=PASS',flush=True)

def quote(x): return "'"+x+"'"
def bind(**overrides):
    data=dict(job_id=JOB,action=ACTION,historical_receipt_sha256='a'*64,
              snapshot_sha256='b'*64,candidate_sha='9'*40,
              review_evidence_sha256='c'*64,ticket_sha256='d'*64,
              issue_nonce_sha256='e'*64)
    data.update(overrides)
    return data

def insert(table, data, extra=''):
    return f"INSERT INTO {table} ({','.join(data)}{',' if extra else ''}{extra.split('|')[0] if extra else ''}) VALUES ({','.join(quote(v) for v in data.values())}{',' if extra else ''}{extra.split('|')[1] if extra else ''});"

def issue(ttl=300, **overrides):
    d=bind(**overrides)
    d['owner_session_sha256']='f'*64
    return insert(ISSUE,d,f"issued_at,expires_at|statement_timestamp(),statement_timestamp()+interval '{ttl} seconds'")

def attempt(**overrides):
    d=bind(**overrides)
    d['consent_sha256']='1'*64
    d['otp_attempt_sha256']='2'*64
    return insert(ATTEMPT,d)

started=False
try:
    r=run(['docker','run','-d','--rm','--network','none','--name',NAME,
           '--label','cst.qa=b00106-recovery-ledger','-e','POSTGRES_PASSWORD='+secrets.token_urlsafe(32),
           'postgres:17-alpine'])
    if r.returncode: raise RuntimeError('Disposable PG17 start failed')
    started=True
    for _ in range(60):
        if run(['docker','exec',NAME,'pg_isready','-U','postgres']).returncode==0:
            # The Docker entrypoint temporarily starts a local server during initialization.
            if run(['docker','exec',NAME,'sh','-c','test "$(cat /proc/1/comm)" = postgres']).returncode==0:
                break
        time.sleep(0.5)
    else: raise RuntimeError('Disposable PG17 not ready')
    for role in [ISSUER,READER,CONFIRM_WRITER]:
        expect('fixture_role_'+role, psql(f'CREATE ROLE {role} LOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS CONNECTION LIMIT {2 if role==CONFIRM_WRITER else 1};',db='postgres'))
    # The hosted migration is exercised against a synthetic postgres DB
    # with synthetic lineage, no network, and no mounted credentials.
    for role in ['anon','authenticated','service_role']:
        expect('fixture_api_role_'+role,psql(f'CREATE ROLE {role} NOLOGIN;'))
    expect('fixture_schema_postgres',psql(f'CREATE SCHEMA ai_task_bridge; GRANT USAGE ON SCHEMA ai_task_bridge TO {ISSUER},{READER},{CONFIRM_WRITER};'))
    expect('synthetic_lineage',psql("""
      CREATE SCHEMA supabase_migrations;
      CREATE TABLE supabase_migrations.schema_migrations(version text primary key,name text);
      INSERT INTO supabase_migrations.schema_migrations VALUES
       ('20261209090638','b00106_v2_exact_action_dormant_otp_ledgers_20261209'),
       ('20261207175104','b00106_v2_custodian_event13_nologin_stage_dev_20261208');
      CREATE TABLE ai_task_bridge.b00106_v2_action_otp_issues(sentinel text);
      CREATE TABLE ai_task_bridge.b00106_v2_action_otp_consumptions(sentinel text);
      INSERT INTO ai_task_bridge.b00106_v2_action_otp_issues VALUES('preserve-issue');
      INSERT INTO ai_task_bridge.b00106_v2_action_otp_consumptions VALUES('preserve-attempt');
      ALTER DEFAULT PRIVILEGES IN SCHEMA ai_task_bridge GRANT ALL ON TABLES TO anon, authenticated, service_role;
    """))
    gate="SET cst.verified_supabase_project_ref='xssrfshdrtdfupgqwfdw'; SET cst.b00106_recovery_migration_approval='EXPLICIT_REVIEWED_CST_DEV_RECOVERY_LEDGER_ONCE';\n"
    expect('hosted_default_off',psql(CSTDEV_SQL),False,'EXACT_CST_DEV_RECOVERY_MIGRATION_GATE_REQUIRED')
    expect('wrong_project',psql(gate.replace('xssrfshdrtdfupgqwfdw','wrong-project')+CSTDEV_SQL),False,'EXACT_CST_DEV_RECOVERY_MIGRATION_GATE_REQUIRED')
    expect('missing_lineage',psql(gate+CSTDEV_SQL),False,'DEV_MIGRATION_LINEAGE_MISMATCH')
    expect('lineage_complete',psql("INSERT INTO supabase_migrations.schema_migrations VALUES('20261207192103','b00106_event13_writer_expired_nologin_guard_dev_20261208');"))
    expect('hosted_candidate_ddl',psql(gate+CSTDEV_SQL))
    expect('migration_repeat_denied',psql(gate+CSTDEV_SQL),False,'RECOVERY_MIGRATION_ALREADY_PRESENT_OR_PARTIAL')
    r=psql("SELECT (SELECT sentinel FROM ai_task_bridge.b00106_v2_action_otp_issues)||':'||(SELECT sentinel FROM ai_task_bridge.b00106_v2_action_otp_consumptions);")
    expect('historical_sentinels_preserved',r)
    assert r.stdout.strip()=='preserve-issue:preserve-attempt'
    for role in ['anon','authenticated','service_role']:
        # NOLOGIN principals are simulated with SET ROLE in the local fixture.
        expect('api_select_denied_'+role,psql(f'SET ROLE {role}; SELECT * FROM '+ISSUE),False,'42501')
        expect('api_insert_denied_'+role,psql(f'SET ROLE {role}; '+issue()),False,'42501')
    db='b00106_recovery_qa_expiry'
    expect('fixture_database_'+db,psql(f'CREATE DATABASE {db};'))
    expect('fixture_schema_'+db,psql(f'CREATE SCHEMA ai_task_bridge; GRANT USAGE ON SCHEMA ai_task_bridge TO {ISSUER},{READER},{CONFIRM_WRITER};',db=db))
    expect('default_off_'+db,psql(SQL,db=db),False,'DISPOSABLE_RECOVERY_FIXTURE_REQUIRED')
    expect('ddl_'+db,psql("SET cst.b00106_recovery_fixture='DISPOSABLE_PG17_ONLY';\n"+SQL,db=db))
    expect('wrong_action',psql(issue(action='DESIGN_ONLY'),ISSUER),False)
    expect('wrong_job',psql(issue(job_id='11111111-1111-4111-8111-111111111111'),ISSUER),False)
    expect('ttl_301_refused',psql(issue(301),ISSUER),False,'23514')
    expect('issue_300',psql(issue(),ISSUER))
    expect('duplicate_issue_refused',psql(issue(),ISSUER),False,'23505')
    expect('issuer_select_denied',psql('SELECT * FROM '+ISSUE,ISSUER),False,'42501')
    expect('reader_insert_denied',psql(issue(),READER),False,'42501')
    expect('issuer_update_denied',psql("UPDATE "+ISSUE+" SET action=action;",ISSUER),False,'42501')
    expect('issuer_delete_denied',psql('DELETE FROM '+ISSUE,ISSUER),False,'42501')
    expect('reader_write_denied',psql('DELETE FROM '+ISSUE,READER),False,'42501')
    for field,value in [('snapshot_sha256','7'*64),('candidate_sha','8'*40),
                        ('review_evidence_sha256','6'*64),('ticket_sha256','5'*64),
                        ('issue_nonce_sha256','4'*64),('historical_receipt_sha256','3'*64)]:
        expect('attempt_wrong_'+field,psql(attempt(**{field:value}),ISSUER),False,'23514')
    confirm_sql=attempt().replace(ATTEMPT,CONFIRM,1)
    expect('confirmation_without_attempt_denied',psql(confirm_sql,CONFIRM_WRITER),False,'23503')
    expect('bound_attempt_once',psql(attempt(),ISSUER))
    expect('issuer_confirmation_denied',psql(confirm_sql,ISSUER),False,'42501')
    expect('reader_confirmation_denied',psql(confirm_sql,READER),False,'42501')
    expect('confirmation_writer_attempt_denied',psql(attempt(),CONFIRM_WRITER),False,'42501')
    expect('confirmation_writer_select_denied',psql('SELECT * FROM '+CONFIRM,CONFIRM_WRITER),False,'42501')
    expect('confirmation_wrong_attempt_denied',psql(confirm_sql.replace('2'*64,'3'*64),CONFIRM_WRITER),False,'23503')
    expect('fixture_confirmation_once',psql(confirm_sql,CONFIRM_WRITER))
    expect('confirmation_replay_denied',psql(confirm_sql,CONFIRM_WRITER),False,'23505')
    r=psql('SELECT count(*) FROM '+CONFIRM,READER)
    expect('confirmation_independent_readback',r)
    assert r.stdout.strip()=='1'
    expect('attempt_replay_denied',psql(attempt(),ISSUER),False,'23505')
    r=psql(f'SELECT (SELECT count(*) FROM {ISSUE})||\':\'||(SELECT count(*) FROM {ATTEMPT});',READER)
    expect('independent_reader',r)
    assert r.stdout.strip()=='1:1'
    expect('short_lived_issue',psql(issue(2),ISSUER,'b00106_recovery_qa_expiry'))
    time.sleep(2.2)
    expect('expired_attempt_denied',psql(attempt(),ISSUER,'b00106_recovery_qa_expiry'),False,'23514')
    print(f'PG17_RECOVERY_LEDGER_QA={count}/{count} PASS; NO_LIVE_DB; NO_APPROVAL_OR_EXECUTION',flush=True)
finally:
    if started:
        run(['docker','rm','-f',NAME])
