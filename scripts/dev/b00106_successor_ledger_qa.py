"""Isolated database check of the reviewed successor action constraint candidate."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

ROOT=Path(__file__).resolve().parent
DB='b00106_recovery_qa'
PARENT='978fd789-c82f-487a-8a6c-ba5039f0bf5c'
OLD='APPROVE_EXACT_CST_DEV_B00106_RECOVERY_GENERATION_V1'
NEW='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V1'
ISSUER='ai_task_b00106_v2_owner_issuer_dev'
READER='ai_task_b00106_owner_approval_reader_dev'
WRITER='ai_task_b00106_consent_writer_dev'
I='ai_task_bridge.b00106_recovery_otp_issues'
A='ai_task_bridge.b00106_recovery_otp_attempts'
C='ai_task_bridge.b00106_recovery_otp_confirmations'
SQL=(ROOT/'b00106-successor-action-ledger-review-candidate.sql').read_text()
BASE=(ROOT/'b00106-recovery-action-ledger-fixture.sql').read_text()

def run_successor_ledger_tests(psql, *, local_pg16=False):
    count=0
    def check(label,sql,role='postgres',db=DB,expected=None,error=None):
        nonlocal count
        r=psql(sql,role=role,db=db)
        if error:
            assert r.returncode!=0 and error in r.stderr,(label,r.stderr[-800:])
        else:
            assert r.returncode==0,(label,r.stderr[-800:])
            if expected is not None: assert r.stdout.strip()==str(expected),(label,r.stdout)
        count+=1
        print('successor_ledger_'+label+'=PASS',flush=True)
        return r.stdout.strip()
    def quote(v): return "'"+v+"'"
    def record(action=NEW,**overrides):
        old=action==OLD
        r=dict(job_id=PARENT,action=action,historical_receipt_sha256='a'*64,
          snapshot_sha256=('b' if old else '7')*64,candidate_sha='9'*40,
          review_evidence_sha256='c'*64,ticket_sha256=('d' if old else '8')*64,
          issue_nonce_sha256=('e' if old else '6')*64)
        r.update(overrides)
        return r
    def insert(table,r,extra_cols='',extra_values=''):
        return 'INSERT INTO '+table+'('+','.join(r)+extra_cols+') VALUES('+','.join(quote(v) for v in r.values())+extra_values+');'
    def issue(action=NEW,ttl=300,**kw):
        r=record(action,**kw);r['owner_session_sha256']='f'*64
        return insert(I,r,',issued_at,expires_at',f",statement_timestamp(),statement_timestamp()+interval '{ttl} seconds'")
    def attempt(action=NEW,table=A,**kw):
        r=record(action);r.update(consent_sha256=('1' if action==OLD else '4')*64,
            otp_attempt_sha256=('2' if action==OLD else '5')*64);r.update(kw)
        return insert(table,r)
    gate="SET cst.b00106_successor_ledger_fixture='DISPOSABLE_ONLY';\n"
    check('create_database','CREATE DATABASE '+DB,db='postgres')
    check('schema_roles',f'CREATE SCHEMA ai_task_bridge; GRANT USAGE ON SCHEMA ai_task_bridge TO {ISSUER},{READER},{WRITER};')
    # CI runs the unchanged PG17 fixture guard. Local PG16 compatibility test
    # uses the exact same table/policy/trigger DDL after its version gate;
    # it never modifies the checked-in baseline or a hosted DB.
    baseline='BEGIN;\n'+BASE.split('END $guard$;',1)[1] if local_pg16 else "SET cst.b00106_recovery_fixture='DISPOSABLE_PG17_ONLY';\n"+BASE
    check('original_layout',baseline)
    check('old_issue',issue(OLD),ISSUER)
    check('old_attempt',attempt(OLD),ISSUER)
    check('old_confirmation',attempt(OLD,C),WRITER)
    hist="SELECT encode(sha256(convert_to((SELECT to_jsonb(i)::text FROM "+I+" i WHERE action='"+OLD+"')||(SELECT to_jsonb(a)::text FROM "+A+" a WHERE action='"+OLD+"')||(SELECT to_jsonb(c)::text FROM "+C+" c WHERE action='"+OLD+"'),'UTF8')),'hex');"
    before=check('old_digest',hist)
    check('new_action_default_denied',issue(),ISSUER,error='42501')
    check('review_gate_default_off',SQL,error='SUCCESSOR_LEDGER_EXPLICIT_GATE_REQUIRED')
    check('candidate_applies',gate+SQL)
    check('repeat_migration_denied',gate+SQL,error='SUCCESSOR_LEDGER_OLD_ACTION_MISMATCH_OR_ALREADY_APPLIED')
    check('unknown_action_denied',issue('UNAPPROVED_ACTION'),ISSUER,error='42501')
    check('wrong_parent_denied',issue(job_id='10000000-0000-4000-8000-000000000003'),ISSUER,error='42501')
    check('old_nonce_reuse_denied',issue(issue_nonce_sha256='e'*64),ISSUER,error='23505')
    check('old_ticket_reuse_denied',issue(ticket_sha256='d'*64),ISSUER,error='23505')
    check('new_attempt_without_issue_denied',attempt(),ISSUER,error='23514')
    check('new_issue',issue(),ISSUER)
    check('new_issue_replay_denied',issue(),ISSUER,error='23505')
    check('wrong_manifest_denied',attempt(snapshot_sha256='b'*64),ISSUER,error='23514')
    check('cross_purpose_ticket_denied',attempt(ticket_sha256='d'*64,issue_nonce_sha256='e'*64),ISSUER,error='23514')
    check('confirmation_before_attempt_denied',attempt(NEW,C),WRITER,error='23503')
    # Two fixture-only postgres sessions assume the INSERT-only role so the
    # unique-key race is tested, not masked by its real connection limit=1.
    with ThreadPoolExecutor(max_workers=2) as pool:
        results=list(pool.map(lambda _:psql('SET ROLE '+ISSUER+'; '+attempt(),db=DB),range(2)))
    assert sorted(r.returncode==0 for r in results)==[False,True]
    assert '23505' in next(r.stderr for r in results if r.returncode!=0)
    count+=1;print('successor_ledger_concurrent_attempt_one_winner=PASS',flush=True)
    check('issuer_cannot_confirm',attempt(NEW,C),ISSUER,error='42501')
    check('reader_cannot_confirm',attempt(NEW,C),READER,error='42501')
    check('wrong_attempt_hash_denied',attempt(NEW,C,otp_attempt_sha256='3'*64),WRITER,error='23503')
    check('confirmation',attempt(NEW,C),WRITER)
    check('confirmation_replay_denied',attempt(NEW,C),WRITER,error='23505')
    check('reader_action_specific','SELECT (SELECT count(*) FROM '+I+' WHERE action='+quote(NEW)+")||':'||(SELECT count(*) FROM "+A+' WHERE action='+quote(NEW)+")||':'||(SELECT count(*) FROM "+C+' WHERE action='+quote(NEW)+');',READER,expected='1:1:1')
    check('historical_rows_unchanged',hist,expected=before)
    check('reader_no_update','UPDATE '+I+' SET action=action;',READER,error='42501')
    check('issuer_no_select','SELECT * FROM '+I,ISSUER,error='42501')
    check('writer_no_select','SELECT * FROM '+C,WRITER,error='42501')
    check('all_old_and_new_rows',f"SELECT (SELECT count(*) FROM {I})||':'||(SELECT count(*) FROM {A})||':'||(SELECT count(*) FROM {C});",READER,expected='2:2:2')
    # Expired issue still rejects a new attempt, regardless of action.
    check('expired_attempt_denied',f"BEGIN; DELETE FROM {C} WHERE action='{NEW}'; DELETE FROM {A} WHERE action='{NEW}'; UPDATE {I} SET issued_at=clock_timestamp()-interval '5 minutes',expires_at=clock_timestamp()-interval '1 second',created_at=clock_timestamp()-interval '4 minutes' WHERE action='{NEW}'; "+attempt()+" ROLLBACK;",error='23514')
    print(f'SUCCESSOR_LEDGER_QA={count}/{count} PASS; EXISTING_TABLES_AND_ROLES; NO_LIVE_CHANGE',flush=True)
    return count
