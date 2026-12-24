#!/usr/bin/env python3
"""Render review-only paired SQL and pinned supervisor variants; never executes them."""
import argparse,hashlib,pathlib
HERE=pathlib.Path(__file__).resolve().parent
WRAPPER=HERE.parent/'task200-preparer-release'
OLD_GUARD='418cac94a564b0dad2a83ad77dcf0d46dfae2fd75397fec52bba5d74d5e32d58'
NEW_GUARD='2b0c3d496086dd7dfef9e29e93d7f2785425944a80681f8e9f7957020269fd5b'
OLD_BODY='29b12f360e075433fb7590282b1a7605388f41b9b424c50ab2f7e7e85364b045'
NEW_BODY='e1e1599768a7b11692c8b5579ebd49aa6c1740df22c14738442ec465e75177bc'
HOST_SUPERVISOR='8e62d5bccf7a20148f7daaab310ec1e7deb4bd7c3e47eb98dc519d4b9da24bb0'
OLD_PIN="IN ('ce3ac99aae4e5a74925a1b8f79534587720e2931b979ac0474ca2fb595d04700','"+OLD_BODY+"')"
def sha(s): return hashlib.sha256(s.encode()).hexdigest()
def checked(name, expected):
    s=(HERE/name).read_text()
    if sha(s)!=expected: raise ValueError('guard definition drift')
    return s
def supervisor(source, transition):
    if sha(source)!=HOST_SUPERVISOR or source.count(OLD_PIN)!=1 or NEW_BODY in source:
        raise ValueError('exact active supervisor required')
    pins=[OLD_BODY,NEW_BODY] if transition else [NEW_BODY]
    return source.replace(OLD_PIN, "IN ("+','.join("'"+v+"'" for v in pins)+")")
def guard(expected):
    return f"""DO $paired_guard$
DECLARE p pg_catalog.pg_proc%ROWTYPE;
BEGIN
 IF current_user <> 'postgres' OR session_user <> 'postgres' THEN
   RAISE EXCEPTION 'TASK200_PAIR_ADMIN_REQUIRED';
 END IF;
 SELECT * INTO STRICT p FROM pg_catalog.pg_proc WHERE oid='gpt02_guard.relock_task183_preparer()'::pg_catalog.regprocedure;
 IF pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') IS DISTINCT FROM '{expected}'
 OR pg_catalog.pg_get_userbyid(p.proowner)<>'postgres' OR NOT p.prosecdef
 OR p.proacl::text IS DISTINCT FROM '{{postgres=X/postgres,dev_gpt02_relock_catalog_auditor=X/postgres}}'
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']
 THEN RAISE EXCEPTION 'TASK200_RELOCK_BASELINE_OR_ACL_DRIFT'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_authid WHERE rolname='gpt02_core_prep_login' AND NOT rolcanlogin AND rolconnlimit=0 AND rolpassword IS NULL
   AND rolvaliduntil<pg_catalog.clock_timestamp() AND NOT(rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication OR rolbypassrls))
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member='gpt02_core_prep_login'::pg_catalog.regrole)
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_stat_activity WHERE usename='gpt02_core_prep_login')
 THEN RAISE EXCEPTION 'TASK200_PAIR_REQUIRES_LOCKED_ROLE'; END IF;
END
$paired_guard$;
"""
def pair(up):
    before,after=(OLD_GUARD,NEW_GUARD) if up else (NEW_GUARD,OLD_GUARD)
    ddl=checked('relock-candidate.sql.in' if up else 'relock-baseline.sql.in',after)
    wrapper=(WRAPPER/('apply.sql.in' if up else 'rollback.sql.in')).read_text()
    expected='924a62894cadbcc79f5dc42774466164acd767ea84361798a79d88eaa7c1532d' if up else 'cfadd575d00cef24dd71cdb4d9dcde9955a606ef54fd1d62013d09503a886335'
    if sha(wrapper)!=expected: raise ValueError('PR605 exact wrapper package required')
    if wrapper.count('BEGIN;')!=1 or not wrapper.endswith('COMMIT;\n'): raise ValueError('unexpected wrapper transaction')
    body=wrapper.split('BEGIN;\n',1)[1].removesuffix('COMMIT;\n')
    # Hosted postgres already inherits the function owner, but cannot SET ROLE.
    # Verify exact inherited authority; never grant or impersonate the owner.
    owner_check="IF current_user <> 'gpt02_core_prep_owner' THEN"
    if body.count(owner_check)!=2: raise ValueError('unexpected owner guards')
    body=body.replace(owner_check, """IF current_user <> 'postgres' OR session_user <> 'postgres'
 OR NOT pg_catalog.pg_has_role(current_user,'gpt02_core_prep_owner','USAGE')
 OR pg_catalog.pg_has_role(current_user,'gpt02_core_prep_owner','SET')
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) THEN""")
    preflight="""DO $audit_gate$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.ai_tasks WHERE id=200 AND company_id='default' AND source='manual' AND status='new_inquiry' AND assigned_to_id=5
   AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(description,'UTF8')),'hex')='e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218')
 OR NOT EXISTS(SELECT 1 FROM public.audit_logs WHERE id=2672 AND company_id='default' AND entity_id='200' AND action='gpt02_task200_instruction_format_normalized'
   AND after::jsonb->'actorIdentity'->>'role'='super_admin'
   AND after::jsonb->'operatorApprovalGranted'='false'::jsonb
   AND after::jsonb->'dispatchPermitted'='false'::jsonb
   AND after::jsonb->'commandDispatched'='false'::jsonb
   AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(after::jsonb->>'description','UTF8')),'hex')='e8196024656bac13c4a680bb7bcd5b7804b7398c373f0b9643ea88fe64e97218')
 OR EXISTS(SELECT 1 FROM public.ai_execution_jobs WHERE task_id=200 AND company_id='default')
 OR EXISTS(SELECT 1 FROM gpt02_stage.core_preparations WHERE hub_task_id=200 AND company_id='default')
 THEN RAISE EXCEPTION 'TASK200_PAIR_AUDIT_OR_TASK_DRIFT'; END IF;
END
$audit_gate$;
""" if up else ''
    return ('-- REVIEW ONLY: NO ROLE ACTIVATION; NOT APPROVED FOR HOSTED SQL.\nBEGIN;\nSET LOCAL search_path TO pg_catalog;\nSET LOCAL lock_timeout TO \'3s\';\nSET LOCAL statement_timeout TO \'15s\';\n'+guard(before)+preflight+body+ddl.rstrip()+';\n'+guard(after)+'COMMIT;\n')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('mode',choices=['apply','rollback','transition-supervisor','final-supervisor']);p.add_argument('--baseline',type=pathlib.Path);a=p.parse_args()
    if a.mode.endswith('supervisor'):
        if a.baseline is None: p.error('--baseline required')
        print(supervisor(a.baseline.read_text(),a.mode.startswith('transition')),end='')
    else: print(pair(a.mode=='apply'),end='')
