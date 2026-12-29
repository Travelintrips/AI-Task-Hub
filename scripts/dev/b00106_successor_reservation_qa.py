"""Disposable B001-06 successor reservation proof; no production connector."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

DB = 'b00106_successor_qa'
PARENT = '978fd789-c82f-487a-8a6c-ba5039f0bf5c'
CHILD = '10000000-0000-4000-8000-000000000001'
OTHER = '10000000-0000-4000-8000-000000000002'
OLD = '20000000-0000-4000-8000-000000000003'
CANDIDATE = 'a' * 40
CONSENT = 'b' * 64
SQL = Path(__file__).with_name('b00106-successor-reservation-fixture.sql').read_text()

def run_successor_reservation_tests(psql):
    """Use ONLY the caller's already isolated local QA cluster."""
    count = 0
    def check(label, sql, expected=None, error=None, db=DB):
        nonlocal count
        r = psql(sql, db=db)
        if error:
            assert r.returncode != 0 and error in r.stderr, (label, r.stderr[-500:])
        else:
            assert r.returncode == 0, (label, r.stderr[-500:])
            if expected is not None:
                assert r.stdout.strip() == str(expected), (label, r.stdout)
        count += 1
        print('successor_' + label + '=PASS', flush=True)
        return r.stdout.strip()

    gate = "SET cst.b00106_successor_fixture='DISPOSABLE_ONLY';\n"
    check('create_disposable_database', 'CREATE DATABASE ' + DB, db='postgres')
    check('default_off', SQL, error='DISPOSABLE_SUCCESSOR_FIXTURE_REQUIRED')
    check('wrong_database_denied', gate + SQL, error='DISPOSABLE_SUCCESSOR_FIXTURE_REQUIRED', db='postgres')
    check('fixture_ddl', gate + SQL)
    check('synthetic_parent_and_evidence', f"""
      INSERT INTO successor_qa.jobs VALUES
       ('{PARENT}','OPENCLAW','batch:cca69bba-0582-474b-aec8-1c478afbf09e:job:B001-06',
       'historic-idempotency','BLOCKED','gpt02-dev','{OLD}',
       clock_timestamp()-interval '1 hour',NULL,NULL,NULL);
      INSERT INTO successor_qa.job_events(job_id,event_id,kind,sender,payload)
      SELECT '{PARENT}','archived-'||n,
       CASE WHEN n IN (2,5,8) THEN 'JOB_CLAIMED' ELSE 'ARCHIVED' END,
       'fixture',jsonb_build_object('original',n) FROM generate_series(1,13) n;
      INSERT INTO successor_qa.predecessor VALUES
       ('{PARENT}','PASS','FUNCTIONAL_COMPLETE_B00105 fixture','COMPLETED',true);
      INSERT INTO successor_qa.exclusion VALUES
       ('{PARENT}','{OLD}',successor_qa.history_hash('{PARENT}'),true,true);
      INSERT INTO successor_qa.approval VALUES
       ('{PARENT}','{CHILD}','FIXTURE_APPROVE_DISTINCT_SUCCESSOR',
       successor_qa.history_hash('{PARENT}'),'{CANDIDATE}','{CONSENT}',
       clock_timestamp()-interval '5 seconds',clock_timestamp()+interval '115 seconds',clock_timestamp());
    """)
    def call(child=CHILD, parent=PARENT, candidate=CANDIDATE, consent=CONSENT):
        return f"SELECT successor_qa.reserve_once('{parent}','{child}','{candidate}','{consent}');"
    def deny_change(label, change):
        check(label, 'BEGIN; ' + change + '; ' + call() + ' ROLLBACK;', 0)

    before = check('parent_history_hash', f"SELECT successor_qa.history_hash('{PARENT}');")
    parent_before = check('parent_row_hash', f"SELECT encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') FROM successor_qa.jobs j WHERE id='{PARENT}';")
    check('same_identity_denied', call(child=PARENT), 0)
    check('wrong_parent_denied', call(parent=OTHER), 0)
    check('wrong_child_denied', call(child=OTHER), 0)
    check('wrong_candidate_denied', call(candidate='c'*40), 0)
    check('wrong_consent_denied', call(consent='c'*64), 0)
    deny_change('expired_lease_alone_denied', "UPDATE successor_qa.jobs SET status='RUNNING'")
    deny_change('active_lease_denied', "UPDATE successor_qa.jobs SET lease_until=clock_timestamp()+interval '1 hour'")
    deny_change('old_worker_not_quiescent_denied', "UPDATE successor_qa.exclusion SET old_worker_quiescent=false")
    deny_change('supersession_unverified_denied', "UPDATE successor_qa.exclusion SET supersession_verified=false")
    deny_change('missing_predecessor_denied', "DELETE FROM successor_qa.predecessor")
    deny_change('unverified_predecessor_denied', "UPDATE successor_qa.predecessor SET independently_verified=false")
    deny_change('missing_exclusion_denied', "DELETE FROM successor_qa.exclusion")
    deny_change('missing_approval_denied', "DELETE FROM successor_qa.approval")
    deny_change('historical_otp_purpose_denied', "UPDATE successor_qa.approval SET action='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'")
    deny_change('expired_approval_denied', "UPDATE successor_qa.approval SET expires_at=clock_timestamp()-interval '1 second'")
    deny_change('stale_confirmation_denied', "UPDATE successor_qa.approval SET issued_at=clock_timestamp()-interval '150 seconds',confirmed_at=clock_timestamp()-interval '130 seconds',expires_at=clock_timestamp()+interval '100 seconds'")
    deny_change('historical_payload_changed_denied', "UPDATE successor_qa.job_events SET payload='{}'::jsonb WHERE event_id='archived-1'")
    deny_change('callback_present_denied', "UPDATE successor_qa.jobs SET callback_id='fixture'")
    check('no_child_before_authorized_fixture', f"SELECT count(*) FROM successor_qa.jobs WHERE id<>'{PARENT}';", 0)
    check('inject_atomic_failure', "ALTER TABLE successor_qa.job_events ADD CONSTRAINT no_child_fixture CHECK(kind<>'SUCCESSOR_RESERVED_FIXTURE');")
    check('reservation_insert_rollback', call(), error='23514')
    check('no_partial_child', f"SELECT count(*) FROM successor_qa.jobs WHERE id<>'{PARENT}';", 0)
    check('remove_failure_fixture', 'ALTER TABLE successor_qa.job_events DROP CONSTRAINT no_child_fixture;')
    # Both independent DB sessions carry the same valid synthetic authorization;
    # only a single reservation may survive contention on the locked parent.
    with ThreadPoolExecutor(max_workers=2) as workers:
        results = list(workers.map(lambda _: psql(call(), db=DB), range(2)))
    assert all(r.returncode == 0 for r in results), [r.stderr for r in results]
    assert sorted(int(r.stdout.strip()) for r in results) == [0, 1]
    count += 1
    print('successor_concurrent_exactly_one_winner=PASS', flush=True)
    check('replay_denied', call(), 0)
    check('second_child_denied', call(child=OTHER), 0)
    check('exact_one_blocked_child', f"""SELECT count(*) FROM successor_qa.jobs
       WHERE id='{CHILD}' AND status='BLOCKED' AND lease_token IS NULL AND lease_until IS NULL
       AND callback_id IS NULL AND result_verified_at IS NULL;""", 1)
    check('exact_one_reservation_event', f"SELECT count(*) FROM successor_qa.job_events WHERE job_id='{CHILD}' AND kind='SUCCESSOR_RESERVED_FIXTURE' AND payload->>'grantsExecution'='false';", 1)
    check('old_history_byte_digest_unchanged', f"SELECT successor_qa.history_hash('{PARENT}');", before)
    check('old_row_digest_unchanged', f"SELECT encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex') FROM successor_qa.jobs j WHERE id='{PARENT}';", parent_before)
    check('no_new_claim_result_or_ack', f"SELECT count(*) FROM successor_qa.job_events WHERE job_id='{CHILD}' AND kind IN ('JOB_CLAIMED','RESULT_RECORDED','CALLBACK_ACK');", 0)
    print(f'SUCCESSOR_RESERVATION_QA={count}/{count} PASS; FIXTURE_ONLY; NO_RUNTIME_AUTHORITY', flush=True)
    return count
