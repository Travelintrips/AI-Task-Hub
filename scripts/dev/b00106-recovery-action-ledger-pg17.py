#!/usr/bin/env python3
"""Disposable, network-none PG17 fixture only. No hosted connection or runtime authority."""
from concurrent.futures import ThreadPoolExecutor
from b00106_successor_reservation_qa import run_successor_reservation_tests
from b00106_successor_ledger_qa import run_successor_ledger_tests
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
    # Claim CAS uses the real three-table fixture, never hosted data.
    # All job/event/reservation tables live in a separate synthetic schema.
    expect('cas_fixture_ddl',psql((ROOT/'b00106-recovery-claim-cas-fixture.sql').read_text()))
    old='00000000-0000-4000-8000-000000000103'
    new1='00000000-0000-4000-8000-000000000104'
    new2='00000000-0000-4000-8000-000000000105'
    expect('cas_history_fixture',psql(f'''
      INSERT INTO recovery_claim_qa.jobs VALUES('{JOB}','RUNNING','{old}',clock_timestamp()-interval '1 hour','{'b'*64}',NULL,NULL);
      INSERT INTO recovery_claim_qa.events(job_id,event_id,kind)
      SELECT '{JOB}','historic-'||n,CASE WHEN n IN (2,5,8) THEN 'JOB_CLAIMED' ELSE 'ARCHIVED' END
      FROM generate_series(1,13) n;
    '''))
    def cas(new=new1,snapshot='b'*64,candidate='9'*40,consent='1'*64):
        return psql(f"SELECT recovery_claim_qa.claim_once('{JOB}','{old}','{new}','{snapshot}','{candidate}','{consent}');")
    def cas_expect(label,r,value):
        expect(label,r)
        assert r.stdout.strip()==str(value),(label,r.stdout)
    cas_expect('cas_wrong_snapshot',cas(snapshot='7'*64),0)
    cas_expect('cas_wrong_candidate',cas(candidate='8'*40),0)
    cas_expect('cas_wrong_consent',cas(consent='3'*64),0)
    expect('cas_active_fixture',psql("UPDATE recovery_claim_qa.jobs SET lease_until=clock_timestamp()+interval '1 hour';"))
    cas_expect('cas_active_lease_denied',cas(),0)
    expect('cas_callback_fixture',psql("UPDATE recovery_claim_qa.jobs SET lease_until=clock_timestamp()-interval '1 hour',callback_id='fixture-callback';"))
    cas_expect('cas_callback_denied',cas(),0)
    expect('cas_result_fixture',psql("UPDATE recovery_claim_qa.jobs SET callback_id=NULL,result_verified_at=clock_timestamp();"))
    cas_expect('cas_result_denied',cas(),0)
    expect('cas_extra_event_fixture',psql(f"UPDATE recovery_claim_qa.jobs SET result_verified_at=NULL; INSERT INTO recovery_claim_qa.events(job_id,event_id,kind) VALUES('{JOB}','extra-fixture','ARCHIVED');"))
    cas_expect('cas_extra_event_denied',cas(),0)
    expect('cas_restore_fixture',psql("DELETE FROM recovery_claim_qa.events WHERE event_id='extra-fixture';"))
    # Temporarily alter ONLY synthetic records within a rollback transaction.
    # This proves absence of confirmation and stale consent deny the claim.
    call=f"SELECT recovery_claim_qa.claim_once('{JOB}','{old}','{new1}','{'b'*64}','{'9'*40}','{'1'*64}');"
    cas_expect('cas_missing_confirmation_denied',psql(
        'BEGIN; DELETE FROM '+CONFIRM+'; '+call+' ROLLBACK;'),0)
    cas_expect('cas_stale_confirmation_denied',psql(
        "BEGIN; UPDATE "+ISSUE+" SET issued_at=issued_at-interval '180 seconds',expires_at=expires_at-interval '180 seconds',created_at=created_at-interval '180 seconds'; "
        "UPDATE "+ATTEMPT+" SET attempted_at=attempted_at-interval '180 seconds'; "
        "UPDATE "+CONFIRM+" SET confirmed_at=confirmed_at-interval '180 seconds'; "
        +call+' ROLLBACK;'),0)
    # Inject a fixture-only insert failure; the reservation, lease and new
    # events must all roll back together.
    expect('cas_rollback_fixture',psql("ALTER TABLE recovery_claim_qa.events ADD CONSTRAINT fixture_no_new_claim CHECK (kind<>'RECOVERY_CONSENT_CONFIRMED');"))
    expect('cas_insert_failure',cas(),False,'23514')
    cas_expect('cas_reservation_rolled_back',psql('SELECT count(*) FROM recovery_claim_qa.reservations;'),0)
    cas_expect('cas_history_rolled_back',psql('SELECT count(*) FROM recovery_claim_qa.events;'),13)
    cas_expect('cas_lease_rolled_back',psql(f"SELECT count(*) FROM recovery_claim_qa.jobs WHERE lease_token='{old}';"),1)
    expect('cas_remove_fixture_constraint',psql('ALTER TABLE recovery_claim_qa.events DROP CONSTRAINT fixture_no_new_claim;'))
    with ThreadPoolExecutor(max_workers=2) as workers:
        results=list(workers.map(cas,[new1,new2]))
    for r in results: assert r.returncode==0,r.stderr
    assert sorted(int(r.stdout.strip()) for r in results)==[0,1]
    count+=1
    print('cas_concurrent_exactly_one_winner=PASS',flush=True)
    cas_expect('cas_replay_denied',cas(),0)
    cas_expect('cas_one_reservation',psql('SELECT count(*) FROM recovery_claim_qa.reservations;'),1)
    cas_expect('cas_four_claims',psql("SELECT count(*) FROM recovery_claim_qa.events WHERE kind='JOB_CLAIMED';"),4)
    cas_expect('cas_one_consent_event',psql("SELECT count(*) FROM recovery_claim_qa.events WHERE kind='RECOVERY_CONSENT_CONFIRMED';"),1)
    cas_expect('cas_historic_events_unchanged',psql("SELECT count(*) FROM recovery_claim_qa.events WHERE event_id LIKE 'historic-%';"),13)
    expect('short_lived_issue',psql(issue(2),ISSUER,'b00106_recovery_qa_expiry'))
    time.sleep(2.2)
    expect('expired_attempt_denied',psql(attempt(),ISSUER,'b00106_recovery_qa_expiry'),False,'23514')
    print(f'PG17_RECOVERY_LEDGER_QA={count}/{count} PASS; NO_LIVE_DB; NO_APPROVAL_OR_EXECUTION',flush=True)
    run_successor_reservation_tests(psql)
    run_successor_ledger_tests(psql)
finally:
    if started:
        run(['docker','rm','-f',NAME])
