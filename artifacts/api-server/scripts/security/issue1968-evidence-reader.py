#!/usr/bin/env python3
"""Issue #1968 independent evidence reader — CST-DEV only, source candidate.

This process has no signing key, HTTP, deployment, or worker capability.
PostgreSQL access remains read-only. The existing independent reader owns the
purpose-bound email OTP challenge, TLS delivery and durable one-shot verification.
Default OFF. Not installed or activated by this source file.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import sqlite3
import smtplib
import ssl
from contextlib import closing
from email.message import EmailMessage
import json
import os
import re
import socket
import stat
import struct
import sys
import time
from pathlib import Path
from typing import Any, Callable

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

ISSUE = 1968
ENVIRONMENT = "CST-DEV"
BASELINE = "bd179706aa2ee578f01d630145249db7e4c28549"
CANDIDATE = "823a17fcaa0edd047991dc327bfd39713ca8a649"
ARCHIVE = "9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5"
ROLLBACK = "c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2"

DB_ROLE = "issue1968_signer_evidence_reader"
DB_LOGIN_ROLE = "issue1968_evidence_reader_login"
REQUEST_KIND = "ISSUE1968_SIGNER_INDEPENDENT_EVIDENCE_REQUEST_V1"
RESPONSE_KIND = "ISSUE1968_SIGNER_INDEPENDENT_EVIDENCE_READBACK_V1"
API_ISSUE_REQUEST_KIND = "ISSUE1968_OWNER_OTP_ISSUE_REQUEST_V2"
API_ISSUE_RESPONSE_KIND = "ISSUE1968_OWNER_OTP_ISSUED_READBACK_V2"
API_ATTEMPT_REQUEST_KIND = "ISSUE1968_OWNER_OTP_ATTEMPT_READBACK_REQUEST_V2"
API_ATTEMPT_RESPONSE_KIND = "ISSUE1968_INDEPENDENT_ATTEMPT_READBACK_V2"
API_REVIEW_REQUEST_KIND = "ISSUE1968_OWNER_REVIEW_RECEIPT_READ_REQUEST_V1"
API_REVIEW_RESPONSE_KIND = "ISSUE1968_OWNER_REVIEW_RECEIPT_READBACK_V1"
API_OWNER_BINDING_REQUEST_KIND = "ISSUE1968_OWNER_AUTH_SESSION_BINDING_READ_REQUEST_V1"
API_OWNER_BINDING_RESPONSE_KIND = "ISSUE1968_OWNER_AUTH_SESSION_BINDING_READBACK_V1"
OPENCLAW_AUDIT_REQUEST_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_READ_REQUEST_V1"
OPENCLAW_AUDIT_RESPONSE_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_READBACK_V1"
OPENCLAW_AUDIT_ERROR_KIND = "ISSUE1968_OPENCLAW_AUDIT_CONTEXT_ERROR_V1"
OPENCLAW_AUDIT_RESPONSE_KEYS = {
    "kind", "runId", "executionId", "contextId", "createdAtMs", "agentId",
    "agentPrincipalVerified", "agentDefinitionVerified", "runtimeInstanceKind",
    "gatewayTrustDomainKind", "ingressKind", "ingressState", "coverageState",
    "contextSha256",
}
ERROR_KIND = "ISSUE1968_SIGNER_ERROR_V1"
REVIEW_RECEIPT_KIND = "ISSUE1968_OPENCLAW_REVIEW_RECEIPT_V1"
REVIEW_CLAIMS_KIND = "ISSUE1968_OPENCLAW_REVIEW_CLAIMS_V1"
REVIEW_DOMAIN = b"CST_DEV_ISSUE1968_OPENCLAW_REVIEW_RECEIPT_V1\0"
ATTEMPT_KIND = "ISSUE1968_ONE_SHOT_ATTEMPT_V1"
MAX_REQUEST = 16 * 1024
MAX_RESPONSE = 32 * 1024

HEX32 = re.compile(r"^[a-f0-9]{32}$")
HEX64 = re.compile(r"^[a-f0-9]{64}$")
GIT40 = re.compile(r"^[a-f0-9]{40}$")
UUID = re.compile(r"^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
IDENTITY_REF = re.compile(r"^[\x21-\x7e]{1,256}$")
RUN_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$")
B64URL_SIG = re.compile(r"^[A-Za-z0-9_-]{86}$")

REQUEST_KEYS = {
    "kind", "decisionSha256", "otpAttemptSha256", "otpTicketIdSha256",
    "ownerSubjectSha256", "reviewReceiptSha256", "baselineSha",
    "candidateSha", "archiveSha256", "rollbackPlanSha256",
}
ATTEMPT_KEYS = {
    "kind", "ticketId", "nonceSha256", "ownerGoogleUid",
    "ownerAuthSessionId", "ownerInternalUserId", "ownerEmailSha256",
    "ownerSessionSha256", "reviewReceiptSha256", "rollbackPlanSha256",
    "baselineSha", "candidateSha", "archiveSha256",
}
REVIEW_CLAIMS_KEYS = {
    "kind", "issue", "environment", "reviewerAgent", "executorAgent",
    "reviewedSignerSourceRepo", "reviewedSignerSourcePr", "reviewedSignerSourceSha",
    "reviewBundleSha256", "reviewedReleaseRepo", "reviewedBaselineSha",
    "reviewedCandidateSha", "reviewedArchiveSha256", "reviewedRollbackPlanSha256",
    "verdict", "reviewRunId", "reviewExecutionId", "reviewContextId", "issuedAtMs",
}
RECEIPT_KEYS = {"kind", "claims", "reviewerSpkiSha256", "signatureBase64url"}

OTP_SQL = """
SELECT ticket_id, ticket_id_sha256, nonce_sha256,
       owner_google_uid::text AS owner_google_uid,
       owner_google_uid_sha256,
       owner_auth_session_id::text AS owner_auth_session_id,
       owner_internal_user_id, owner_email_sha256, owner_session_sha256,
       review_receipt_sha256, rollback_plan_sha256, baseline_sha,
       candidate_sha, archive_sha256, scope, issued_at, expires_at,
       attempt_used_at, attempt_sha256
FROM ai_platform.issue1968_owner_otp_reservations
WHERE ticket_id_sha256 = %s
  AND owner_google_uid_sha256 = %s
  AND review_receipt_sha256 = %s
  AND baseline_sha = %s AND candidate_sha = %s
  AND archive_sha256 = %s AND rollback_plan_sha256 = %s
"""

OWNER_SQL = """
SELECT session_id::text AS session_id, user_id::text AS user_id,
       session_created_at, session_not_after, auth_email,
       email_confirmed_at, deleted_at, is_anonymous,
       internal_user_id, internal_email, internal_role, account_type,
       internal_status, must_change_password, google_identities
FROM ai_platform.issue1968_read_owner_auth_binding(
  %s::uuid, %s::uuid, %s::integer, %s::text
)
"""

OWNER_BINDING_SQL = OWNER_SQL

REVIEW_SQL = """
SELECT receipt_sha256, receipt_claims_json,
       reviewer_spki_sha256, signature_base64url
FROM ai_platform.issue1968_openclaw_review_receipts
WHERE receipt_sha256 = %s
"""
REVOCATION_SQL = """
SELECT receipt_sha256
FROM ai_platform.issue1968_review_receipt_revocations
WHERE receipt_sha256 = %s
LIMIT 1
"""

DB_FACTS_SQL = """
SELECT
  current_user::text AS current_user_name,
  session_user::text AS session_user_name,
  current_database()::text AS database_name,
  current_setting('server_version_num')::integer AS server_version_num,
  current_setting('transaction_read_only') = 'on' AS read_only,
  r.rolcanlogin AS can_login,
  r.rolbypassrls AS bypass_rls,
  r.rolsuper AS superuser,
  (SELECT login_role.rolcanlogin FROM pg_roles login_role WHERE login_role.rolname = session_user) AS session_user_can_login,
  (SELECT login_role.rolbypassrls FROM pg_roles login_role WHERE login_role.rolname = session_user) AS session_user_bypass_rls,
  (SELECT login_role.rolsuper FROM pg_roles login_role WHERE login_role.rolname = session_user) AS session_user_superuser,
  r.rolinherit AS evidence_role_inherit,
  (SELECT login_role.rolinherit FROM pg_roles login_role WHERE login_role.rolname = session_user) AS session_user_inherit,
  (
    (SELECT count(*) FROM pg_auth_members m
     WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)
       AND m.roleid = (SELECT oid FROM pg_roles WHERE rolname = current_user)
       AND m.set_option IS TRUE AND m.inherit_option IS FALSE AND m.admin_option IS FALSE) = 1
    AND (SELECT count(*) FROM pg_auth_members m
         WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
            OR m.roleid = (SELECT oid FROM pg_roles WHERE rolname = current_user)) = 1
    AND (SELECT count(*) FROM pg_auth_members m
         WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = session_user)
            OR m.roleid = (SELECT oid FROM pg_roles WHERE rolname = session_user)) = 1
  ) AS exact_role_membership,
  (SELECT COALESCE(bool_or(has_schema_privilege(current_user,n.oid,'CREATE')),false)
   FROM pg_namespace n
   WHERE n.nspname NOT IN ('pg_catalog','information_schema')) AS can_create,
  (has_schema_privilege(current_user, 'auth', 'USAGE')
   OR (SELECT bool_or(
     has_table_privilege(current_user, c.oid, 'SELECT')
     OR has_any_column_privilege(current_user, c.oid, 'SELECT')
   )
   FROM pg_class c
   JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='auth'
     AND c.relname IN ('users','sessions','identities'))) AS can_read_auth_direct,
  (SELECT bool_and(c.relrowsecurity) FROM pg_class c
    WHERE c.oid = ANY(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass,
      'ai_platform.issue1968_signed_owner_decisions'::regclass
    ])) AS rls_enabled,
  (SELECT bool_and(c.relforcerowsecurity) FROM pg_class c
    WHERE c.oid = ANY(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass,
      'ai_platform.issue1968_signed_owner_decisions'::regclass
    ])) AS force_rls,
  (SELECT bool_or(has_any_column_privilege(current_user, c.oid, 'INSERT'))
    FROM pg_class c WHERE c.oid = ANY(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass,
      'ai_platform.issue1968_signed_owner_decisions'::regclass
    ])) AS can_insert,
  (SELECT bool_or(has_any_column_privilege(current_user, c.oid, 'UPDATE'))
    FROM pg_class c WHERE c.oid = ANY(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass,
      'ai_platform.issue1968_signed_owner_decisions'::regclass
    ])) AS can_update,
  (SELECT bool_or(has_table_privilege(current_user, c.oid, 'DELETE'))
    FROM pg_class c WHERE c.oid = ANY(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass,
      'ai_platform.issue1968_signed_owner_decisions'::regclass
    ])) AS can_delete,
  (SELECT bool_or(has_table_privilege(current_user, c.oid, 'TRUNCATE'))
    FROM pg_class c WHERE c.oid = ANY(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass,
      'ai_platform.issue1968_signed_owner_decisions'::regclass
    ])) AS can_truncate,
  ((SELECT bool_and(has_any_column_privilege(current_user, t, 'SELECT'))
    FROM unnest(ARRAY[
      'ai_platform.issue1968_owner_otp_reservations'::regclass,
      'ai_platform.issue1968_openclaw_review_receipts'::regclass,
      'ai_platform.issue1968_review_receipt_revocations'::regclass
    ]) AS x(t))
    AND has_function_privilege(
      current_user,
      'ai_platform.issue1968_read_owner_auth_binding(uuid,uuid,integer,text)',
      'EXECUTE'
    )) AS can_read_required,
  (
    NOT EXISTS (
      SELECT 1 FROM (VALUES
        ('issue1968_owner_otp_reservations','ticket_id'),
        ('issue1968_owner_otp_reservations','ticket_id_sha256'),
        ('issue1968_owner_otp_reservations','nonce_sha256'),
        ('issue1968_owner_otp_reservations','owner_google_uid'),
        ('issue1968_owner_otp_reservations','owner_google_uid_sha256'),
        ('issue1968_owner_otp_reservations','owner_auth_session_id'),
        ('issue1968_owner_otp_reservations','owner_internal_user_id'),
        ('issue1968_owner_otp_reservations','owner_email_sha256'),
        ('issue1968_owner_otp_reservations','owner_session_sha256'),
        ('issue1968_owner_otp_reservations','review_receipt_sha256'),
        ('issue1968_owner_otp_reservations','rollback_plan_sha256'),
        ('issue1968_owner_otp_reservations','baseline_sha'),
        ('issue1968_owner_otp_reservations','candidate_sha'),
        ('issue1968_owner_otp_reservations','archive_sha256'),
        ('issue1968_owner_otp_reservations','scope'),
        ('issue1968_owner_otp_reservations','issued_at'),
        ('issue1968_owner_otp_reservations','expires_at'),
        ('issue1968_owner_otp_reservations','attempt_used_at'),
        ('issue1968_owner_otp_reservations','attempt_sha256'),
        ('issue1968_openclaw_review_receipts','receipt_sha256'),
        ('issue1968_openclaw_review_receipts','receipt_claims_json'),
        ('issue1968_openclaw_review_receipts','reviewer_spki_sha256'),
        ('issue1968_openclaw_review_receipts','signature_base64url'),
        ('issue1968_review_receipt_revocations','receipt_sha256')
      ) AS allowed(table_name,column_name)
      WHERE NOT has_column_privilege(
        current_user, 'ai_platform.' || allowed.table_name,
        allowed.column_name, 'SELECT'
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='ai_platform'
        AND c.relname IN ('issue1968_owner_otp_reservations',
          'issue1968_openclaw_review_receipts','issue1968_review_receipt_revocations')
        AND (
          has_table_privilege(current_user,c.oid,'SELECT')
          OR has_table_privilege(current_user,c.oid,'INSERT')
          OR has_table_privilege(current_user,c.oid,'UPDATE')
          OR has_table_privilege(current_user,c.oid,'DELETE')
          OR has_table_privilege(current_user,c.oid,'TRUNCATE')
          OR has_table_privilege(current_user,c.oid,'REFERENCES')
          OR has_table_privilege(current_user,c.oid,'TRIGGER')
          OR has_any_column_privilege(current_user,c.oid,'REFERENCES')
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE n.nspname='ai_platform'
        AND c.relname IN ('issue1968_owner_otp_reservations',
          'issue1968_openclaw_review_receipts','issue1968_review_receipt_revocations')
        AND a.attnum>0 AND NOT a.attisdropped
        AND (has_column_privilege(current_user,c.oid,a.attnum,'SELECT')
          OR has_column_privilege(current_user,c.oid,a.attnum,'REFERENCES'))
        AND NOT EXISTS (
          SELECT 1 FROM (VALUES
            ('issue1968_owner_otp_reservations','ticket_id'),
            ('issue1968_owner_otp_reservations','ticket_id_sha256'),
            ('issue1968_owner_otp_reservations','nonce_sha256'),
            ('issue1968_owner_otp_reservations','owner_google_uid'),
            ('issue1968_owner_otp_reservations','owner_google_uid_sha256'),
            ('issue1968_owner_otp_reservations','owner_auth_session_id'),
            ('issue1968_owner_otp_reservations','owner_internal_user_id'),
            ('issue1968_owner_otp_reservations','owner_email_sha256'),
            ('issue1968_owner_otp_reservations','owner_session_sha256'),
            ('issue1968_owner_otp_reservations','review_receipt_sha256'),
            ('issue1968_owner_otp_reservations','rollback_plan_sha256'),
            ('issue1968_owner_otp_reservations','baseline_sha'),
            ('issue1968_owner_otp_reservations','candidate_sha'),
            ('issue1968_owner_otp_reservations','archive_sha256'),
            ('issue1968_owner_otp_reservations','scope'),
            ('issue1968_owner_otp_reservations','issued_at'),
            ('issue1968_owner_otp_reservations','expires_at'),
            ('issue1968_owner_otp_reservations','attempt_used_at'),
            ('issue1968_owner_otp_reservations','attempt_sha256'),
            ('issue1968_openclaw_review_receipts','receipt_sha256'),
            ('issue1968_openclaw_review_receipts','receipt_claims_json'),
            ('issue1968_openclaw_review_receipts','reviewer_spki_sha256'),
            ('issue1968_openclaw_review_receipts','signature_base64url'),
            ('issue1968_review_receipt_revocations','receipt_sha256')
          ) AS allowed(table_name,column_name)
          WHERE allowed.table_name=c.relname AND allowed.column_name=a.attname
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog','information_schema')
        AND c.relkind IN ('r','p','v','m','f')
        AND NOT (n.nspname='ai_platform' AND c.relname IN (
          'issue1968_owner_otp_reservations',
          'issue1968_openclaw_review_receipts','issue1968_review_receipt_revocations'))
        AND (
          has_table_privilege(current_user,c.oid,'SELECT')
          OR has_any_column_privilege(current_user,c.oid,'SELECT')
          OR has_table_privilege(current_user,c.oid,'INSERT')
          OR has_any_column_privilege(current_user,c.oid,'INSERT')
          OR has_any_column_privilege(current_user,c.oid,'UPDATE')
          OR has_table_privilege(current_user,c.oid,'DELETE')
          OR has_table_privilege(current_user,c.oid,'TRUNCATE')
          OR has_table_privilege(current_user,c.oid,'REFERENCES')
          OR has_table_privilege(current_user,c.oid,'TRIGGER')
          OR has_any_column_privilege(current_user,c.oid,'REFERENCES')
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='ai_platform'
        AND p.oid <> 'ai_platform.issue1968_read_owner_auth_binding(uuid,uuid,integer,text)'::regprocedure
        AND has_function_privilege(current_user,p.oid,'EXECUTE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog','information_schema')
        AND has_schema_privilege(current_user,n.oid,'USAGE')
        AND p.prosecdef IS TRUE
        AND p.oid <> 'ai_platform.issue1968_read_owner_auth_binding(uuid,uuid,integer,text)'::regprocedure
        AND has_function_privilege(current_user,p.oid,'EXECUTE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class s
      JOIN pg_namespace n ON n.oid=s.relnamespace
      WHERE s.relkind='S'
        AND n.nspname NOT IN ('pg_catalog','information_schema')
        AND (
          has_sequence_privilege(current_user,s.oid,'USAGE')
          OR has_sequence_privilege(current_user,s.oid,'SELECT')
          OR has_sequence_privilege(current_user,s.oid,'UPDATE')
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname NOT IN ('pg_catalog','information_schema')
        AND c.relkind IN ('r','p','v','m','f')
        AND (
          has_table_privilege(session_user,c.oid,'SELECT')
          OR has_any_column_privilege(session_user,c.oid,'SELECT')
          OR has_table_privilege(session_user,c.oid,'INSERT')
          OR has_any_column_privilege(session_user,c.oid,'INSERT')
          OR has_any_column_privilege(session_user,c.oid,'UPDATE')
          OR has_table_privilege(session_user,c.oid,'UPDATE')
          OR has_table_privilege(session_user,c.oid,'DELETE')
          OR has_table_privilege(session_user,c.oid,'TRUNCATE')
          OR has_table_privilege(session_user,c.oid,'REFERENCES')
          OR has_table_privilege(session_user,c.oid,'TRIGGER')
          OR has_any_column_privilege(session_user,c.oid,'REFERENCES')
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class s
      JOIN pg_namespace n ON n.oid=s.relnamespace
      WHERE s.relkind='S'
        AND n.nspname NOT IN ('pg_catalog','information_schema')
        AND (
          has_sequence_privilege(session_user,s.oid,'USAGE')
          OR has_sequence_privilege(session_user,s.oid,'SELECT')
          OR has_sequence_privilege(session_user,s.oid,'UPDATE')
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog','information_schema')
        AND has_schema_privilege(session_user,n.oid,'USAGE')
        AND p.prosecdef IS TRUE
        AND has_function_privilege(session_user,p.oid,'EXECUTE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_namespace n
      WHERE n.nspname NOT IN ('pg_catalog','information_schema')
        AND has_schema_privilege(session_user,n.oid,'CREATE')
    )
    AND NOT has_schema_privilege(session_user,'auth','USAGE')
    AND NOT has_database_privilege(current_user,current_database(),'CREATE')
    AND NOT has_database_privilege(session_user,current_database(),'CREATE')
    AND has_database_privilege(session_user,current_database(),'CONNECT')
  ) AS reader_grants_exact
FROM pg_roles r
WHERE r.rolname = current_user
"""


class EvidenceError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def deny(code: str) -> None:
    raise EvidenceError(code)


def set_evidence_role(conn: Any) -> None:
    """Switch the restricted LOGIN principal into the NOLOGIN evidence role."""
    conn.execute("SET ROLE issue1968_signer_evidence_reader")


def exact(value: Any, keys: set[str]) -> bool:
    return type(value) is dict and set(value) == keys


def canonical(value: Any) -> bytes:
    return json.dumps(
        value, sort_keys=True, separators=(",", ":"),
        ensure_ascii=False, allow_nan=False
    ).encode("utf-8")


def sha256(value: bytes | str) -> str:
    if isinstance(value, str):
        value = value.encode("utf-8")
    return hashlib.sha256(value).hexdigest()


def timestamp_ms(value: Any) -> int:
    if not hasattr(value, "timestamp"):
        deny("DATABASE_TIMESTAMP_INVALID")
    try:
        return int(value.timestamp() * 1000)
    except Exception:
        deny("DATABASE_TIMESTAMP_INVALID")


def validate_request(request: Any) -> None:
    if not exact(request, REQUEST_KEYS) or request.get("kind") != REQUEST_KIND:
        deny("REQUEST_SHAPE_INVALID")
    for key in ("decisionSha256", "otpAttemptSha256", "otpTicketIdSha256",
                "ownerSubjectSha256", "reviewReceiptSha256"):
        if not isinstance(request.get(key), str) or not HEX64.fullmatch(request[key]):
            deny("REQUEST_DIGEST_INVALID")
    if (request.get("baselineSha") != BASELINE
            or request.get("candidateSha") != CANDIDATE
            or request.get("archiveSha256") != ARCHIVE
            or request.get("rollbackPlanSha256") != ROLLBACK):
        deny("REQUEST_SCOPE_MISMATCH")


def verify_database_facts(row: dict[str, Any]) -> dict[str, Any]:
    if not row:
        deny("DATABASE_ROLE_PROOF_MISSING")
    if (row.get("current_user_name") != DB_ROLE
            or row.get("session_user_name") != DB_LOGIN_ROLE
            or row.get("database_name") != "postgres"
            or type(row.get("server_version_num")) is not int
            or row["server_version_num"] < 170000
            or row.get("read_only") is not True
            or row.get("can_login") is not False
            or row.get("bypass_rls") is not False
            or row.get("superuser") is not False
            or row.get("session_user_can_login") is not True
            or row.get("session_user_bypass_rls") is not False
            or row.get("session_user_superuser") is not False
            or row.get("evidence_role_inherit") is not False
            or row.get("session_user_inherit") is not False
            or row.get("exact_role_membership") is not True
            or row.get("reader_grants_exact") is not True
            or row.get("can_create") is not False
            or row.get("rls_enabled") is not True
            or row.get("force_rls") is not True
            or row.get("can_insert") is not False
            or row.get("can_update") is not False
            or row.get("can_delete") is not False
            or row.get("can_truncate") is not False
            or row.get("can_read_auth_direct") is not False
            or row.get("can_read_required") is not True):
        deny("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED")
    return {
        "environment": ENVIRONMENT,
        "serverVersionNum": row["server_version_num"],
        "currentUser": row["current_user_name"],
        "sessionUser": row["session_user_name"],
        "readOnly": True,
        "rlsEnabled": True,
        "forceRls": True,
        "directAuthAccess": False,
        "bypassRls": False,
        "superuser": False,
        "canInsert": False,
        "canUpdate": False,
        "canDelete": False,
        "canTruncate": False,
        "exactRoleMembership": True,
        "readerGrantsExact": True,
    }


def load_reviewer_public_key(pem: str, expected_pin: str) -> Ed25519PublicKey:
    if not isinstance(pem, str) or len(pem) > 2048 or not HEX64.fullmatch(expected_pin or ""):
        deny("REVIEWER_PUBLIC_KEY_OR_PIN_REQUIRED")
    try:
        key = serialization.load_pem_public_key(pem.encode("ascii"))
    except Exception:
        deny("REVIEWER_PUBLIC_KEY_INVALID")
    if not isinstance(key, Ed25519PublicKey):
        deny("REVIEWER_ED25519_ONLY")
    der = key.public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo
    )
    if sha256(der) != expected_pin:
        deny("REVIEWER_PUBLIC_KEY_PIN_MISMATCH")
    return key


def verify_review_receipt(row: dict[str, Any], *, public_key: Ed25519PublicKey,
                          reviewer_pin: str, expected_source_sha: str,
                          expected_source_bundle_sha: str,
                          now_ms: int) -> tuple[dict[str, Any], str]:
    if not row:
        deny("SIGNED_REVIEW_RECEIPT_NOT_PERSISTED")
    claims = row.get("receipt_claims_json")
    if isinstance(claims, str):
        try:
            claims = json.loads(claims)
        except Exception:
            deny("REVIEW_RECEIPT_CLAIMS_INVALID")
    if not exact(claims, REVIEW_CLAIMS_KEYS):
        deny("REVIEW_RECEIPT_CLAIMS_SHAPE_INVALID")
    if (claims.get("kind") != REVIEW_CLAIMS_KIND
            or claims.get("issue") != ISSUE
            or claims.get("environment") != ENVIRONMENT
            or claims.get("reviewerAgent") != "cst-engineering-reviewer"
            or claims.get("executorAgent") != "gpt02-dev"
            or claims.get("reviewerAgent") == claims.get("executorAgent")
            or claims.get("reviewedSignerSourceRepo") != "Travelintrips/AI-Task-Hub"
            or claims.get("reviewedSignerSourcePr") != 360
            or claims.get("reviewedSignerSourceSha") != expected_source_sha
            or claims.get("reviewBundleSha256") != expected_source_bundle_sha
            or claims.get("reviewedReleaseRepo") != "Travelintrips/Core-AI-Foundation"
            or claims.get("reviewedBaselineSha") != BASELINE
            or claims.get("reviewedCandidateSha") != CANDIDATE
            or claims.get("reviewedArchiveSha256") != ARCHIVE
            or claims.get("reviewedRollbackPlanSha256") != ROLLBACK
            or claims.get("verdict") != "PASS_SCOPED_SOURCE_ONLY"
            or not isinstance(claims.get("reviewRunId"), str)
            or not RUN_ID.fullmatch(claims["reviewRunId"])
            or not isinstance(claims.get("reviewExecutionId"), str)
            or not IDENTITY_REF.fullmatch(claims["reviewExecutionId"])
            or not isinstance(claims.get("reviewContextId"), str)
            or not IDENTITY_REF.fullmatch(claims["reviewContextId"])
            or type(claims.get("issuedAtMs")) is not int
            or claims["issuedAtMs"] <= 0
            or claims["issuedAtMs"] > now_ms + 30_000):
        deny("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID")
    signature_text = row.get("signature_base64url")
    if not isinstance(signature_text, str) or not B64URL_SIG.fullmatch(signature_text):
        deny("REVIEW_RECEIPT_SIGNATURE_FORMAT_INVALID")
    try:
        signature = base64.urlsafe_b64decode(
            signature_text + "=" * ((4 - len(signature_text) % 4) % 4)
        )
    except Exception:
        deny("REVIEW_RECEIPT_SIGNATURE_FORMAT_INVALID")
    if len(signature) != 64 or base64.urlsafe_b64encode(signature).decode().rstrip("=") != signature_text:
        deny("REVIEW_RECEIPT_SIGNATURE_NONCANONICAL")
    envelope = {
        "kind": REVIEW_RECEIPT_KIND,
        "claims": claims,
        "reviewerSpkiSha256": row.get("reviewer_spki_sha256"),
        "signatureBase64url": signature_text,
    }
    if envelope["reviewerSpkiSha256"] != reviewer_pin:
        deny("REVIEW_RECEIPT_REVIEWER_PIN_MISMATCH")
    receipt_sha = sha256(canonical(envelope))
    if row.get("receipt_sha256") != receipt_sha:
        deny("REVIEW_RECEIPT_DIGEST_MISMATCH")
    try:
        public_key.verify(signature, REVIEW_DOMAIN + canonical(claims))
    except Exception:
        deny("REVIEW_RECEIPT_SIGNATURE_NOT_VERIFIED")
    return claims, receipt_sha


def validate_openclaw_audit_readback(response: dict[str, Any], claims: dict[str, Any],
                                      *, now_ms: int) -> dict[str, Any]:
    if not exact(response, OPENCLAW_AUDIT_RESPONSE_KEYS):
        deny("OPENCLAW_AUDIT_READBACK_SHAPE_INVALID")
    created_at = response.get("createdAtMs")
    if (response.get("kind") != OPENCLAW_AUDIT_RESPONSE_KIND
            or response.get("runId") != claims.get("reviewRunId")
            or response.get("executionId") != claims.get("reviewExecutionId")
            or response.get("contextId") != claims.get("reviewContextId")
            or response.get("agentId") != "cst-engineering-reviewer"
            or response.get("agentPrincipalVerified") is not True
            or response.get("agentDefinitionVerified") is not True
            or response.get("runtimeInstanceKind") != "embedded"
            or response.get("gatewayTrustDomainKind") != "gateway-cell"
            or response.get("ingressKind") != "gateway-client"
            or response.get("ingressState") != "present"
            or response.get("coverageState") not in ("unattributed", "attribution-only")
            or not isinstance(response.get("contextSha256"), str)
            or not HEX64.fullmatch(response["contextSha256"])
            or type(created_at) is not int or created_at <= 0
            or created_at > now_ms + 30_000
            or now_ms - created_at > 30 * 24 * 60 * 60 * 1000
            or claims.get("issuedAtMs", 0) < created_at - 30_000
            or claims.get("issuedAtMs", 0) > now_ms + 30_000):
        deny("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH")
    return response


def audit_socket_custody(socket_path:str,expected_uid:int,expected_gid:int):
    p=Path(socket_path)
    try:
        parent=os.lstat(p.parent)
        item=os.lstat(p)
    except OSError:
        deny("OPENCLAW_AUDIT_READER_UNAVAILABLE")
    if (not p.is_absolute() or p.resolve()!=p or
            not stat.S_ISDIR(parent.st_mode) or stat.S_ISLNK(parent.st_mode)
            or parent.st_gid!=expected_gid
            or not stat.S_ISSOCK(item.st_mode) or stat.S_ISLNK(item.st_mode)
            or item.st_uid!=expected_uid or item.st_gid!=expected_gid
            or stat.S_IMODE(item.st_mode)!=0o660):
        deny("OPENCLAW_AUDIT_READER_SOCKET_CUSTODY_INVALID")
    custody=(parent.st_uid,stat.S_IMODE(parent.st_mode))
    if custody==(0,0o750):
        inherited=True
    elif custody==(expected_uid,0o710):
        inherited=False
    else:
        deny("OPENCLAW_AUDIT_READER_SOCKET_CUSTODY_INVALID")
    return parent,item,inherited


def read_openclaw_audit_context_socket(request: dict[str, Any], *,
                                       socket_path: str, expected_uid: int,
                                       expected_gid: int) -> dict[str, Any]:
    if (not exact(request, {"kind", "runId", "executionId", "contextId", "reviewerAgentId"})
            or request.get("kind") != OPENCLAW_AUDIT_REQUEST_KIND
            or request.get("reviewerAgentId") != "cst-engineering-reviewer"
            or not isinstance(request.get("runId"), str)
            or not RUN_ID.fullmatch(request["runId"])
            or not isinstance(request.get("executionId"), str)
            or not IDENTITY_REF.fullmatch(request["executionId"])
            or not isinstance(request.get("contextId"), str)
            or not IDENTITY_REF.fullmatch(request["contextId"])):
        deny("OPENCLAW_AUDIT_READ_REQUEST_INVALID")
    parent,item,inherited=audit_socket_custody(socket_path,expected_uid,expected_gid)
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.settimeout(3.0)
            sock.connect(socket_path)
            peer = sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
            pid, uid, gid = struct.unpack("3i", peer)
            if pid<=0 or ((uid,gid)!=(expected_uid,expected_gid)
                    and not (inherited and (pid,uid,gid)==(1,0,0))):
                deny("OPENCLAW_AUDIT_READER_PEER_MISMATCH")
            after_parent,after_item,after_inherited=audit_socket_custody(socket_path,expected_uid,expected_gid)
            def identity(s): return (s.st_dev,s.st_ino,s.st_uid,s.st_gid,s.st_mode)
            if (identity(parent)!=identity(after_parent) or identity(item)!=identity(after_item)
                    or inherited!=after_inherited):
                deny("OPENCLAW_AUDIT_READER_SOCKET_CUSTODY_INVALID")
            send_frame(sock, request, MAX_REQUEST)
            response = read_frame(sock, MAX_RESPONSE)
    except EvidenceError:
        raise
    except Exception:
        deny("OPENCLAW_AUDIT_READER_UNAVAILABLE")
    if response.get("kind") == OPENCLAW_AUDIT_ERROR_KIND:
        if (not exact(response, {"kind", "code"})
                or not isinstance(response.get("code"), str)
                or not re.fullmatch(r"[A-Z0-9_]{1,80}", response["code"])):
            deny("OPENCLAW_AUDIT_REMOTE_ERROR_SHAPE")
        deny("OPENCLAW_AUDIT_REMOTE_" + response["code"])
    return response


def build_evidence(request: dict[str, Any], *, database_row: dict[str, Any],
                   otp_rows: list[dict[str, Any]], owner_rows: list[dict[str, Any]],
                   review_rows: list[dict[str, Any]], revocation_rows: list[dict[str, Any]],
                   reviewer_public_key_pem: str, reviewer_pin: str,
                   expected_source_sha: str, expected_source_bundle_sha: str,
                   audit_context_reader: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
                   now_ms: int | None = None, phase: str = "consumed") -> dict[str, Any]:
    now = int(time.time() * 1000) if now_ms is None else now_ms
    if phase not in ("issued", "consumed"):
        deny("OTP_PHASE_INVALID")
    validate_request(request)
    if not GIT40.fullmatch(expected_source_sha or ""):
        deny("EXPECTED_SIGNER_SOURCE_SHA_REQUIRED")
    if not HEX64.fullmatch(expected_source_bundle_sha or ""):
        deny("EXPECTED_SIGNER_SOURCE_BUNDLE_SHA256_REQUIRED")
    if audit_context_reader is None:
        deny("OPENCLAW_AUDIT_READER_REQUIRED")
    database = verify_database_facts(database_row)
    if len(otp_rows) != 1:
        deny("OTP_RESERVATION_NOT_UNIQUE")
    row = otp_rows[0]
    ticket_id = row.get("ticket_id")
    owner_uid = row.get("owner_google_uid")
    if (not isinstance(ticket_id, str) or not HEX32.fullmatch(ticket_id)
            or not isinstance(owner_uid, str) or not UUID.fullmatch(owner_uid)
            or not isinstance(row.get("owner_auth_session_id"), str)
            or not UUID.fullmatch(row["owner_auth_session_id"])
            or type(row.get("owner_internal_user_id")) is not int
            or row["owner_internal_user_id"] < 1):
        deny("OTP_OWNER_BINDING_INVALID")
    attempt = {
        "kind": ATTEMPT_KIND,
        "ticketId": ticket_id,
        "nonceSha256": row.get("nonce_sha256"),
        "ownerGoogleUid": owner_uid,
        "ownerAuthSessionId": row.get("owner_auth_session_id"),
        "ownerInternalUserId": row.get("owner_internal_user_id"),
        "ownerEmailSha256": row.get("owner_email_sha256"),
        "ownerSessionSha256": row.get("owner_session_sha256"),
        "reviewReceiptSha256": row.get("review_receipt_sha256"),
        "rollbackPlanSha256": row.get("rollback_plan_sha256"),
        "baselineSha": row.get("baseline_sha"),
        "candidateSha": row.get("candidate_sha"),
        "archiveSha256": row.get("archive_sha256"),
    }
    if (not HEX64.fullmatch(attempt["nonceSha256"] or "")
            or not HEX64.fullmatch(attempt["ownerEmailSha256"] or "")
            or not HEX64.fullmatch(attempt["ownerSessionSha256"] or "")
            or not HEX64.fullmatch(attempt["reviewReceiptSha256"] or "")
            or attempt["rollbackPlanSha256"] != ROLLBACK
            or attempt["baselineSha"] != BASELINE
            or attempt["candidateSha"] != CANDIDATE
            or attempt["archiveSha256"] != ARCHIVE
            or row.get("scope") != "ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV"):
        deny("OTP_ATTEMPT_SCOPE_INVALID")
    if phase == "consumed" and row.get("attempt_used_at") is None:
        deny("OTP_ATTEMPT_NOT_CONSUMED")
    if phase == "issued" and (row.get("attempt_used_at") is not None or row.get("attempt_sha256") is not None):
        deny("OTP_ATTEMPT_ALREADY_CONSUMED")
    ticket_sha = sha256(ticket_id)
    owner_sha = sha256(owner_uid)
    attempt_sha = sha256(canonical(attempt))
    if (row.get("ticket_id_sha256") != ticket_sha
            or row.get("owner_google_uid_sha256") != owner_sha
            or (phase == "consumed" and row.get("attempt_sha256") != attempt_sha)
            or request["otpAttemptSha256"] != attempt_sha
            or request["otpTicketIdSha256"] != ticket_sha
            or request["ownerSubjectSha256"] != owner_sha
            or request["reviewReceiptSha256"] != attempt["reviewReceiptSha256"]):
        deny("OTP_ATTEMPT_DIGEST_OR_OWNER_BINDING_MISMATCH")
    issued_ms = timestamp_ms(row.get("issued_at"))
    expires_ms = timestamp_ms(row.get("expires_at"))
    consumed_ms = timestamp_ms(row.get("attempt_used_at")) if phase == "consumed" else None
    if (expires_ms <= issued_ms or expires_ms - issued_ms > 90_000
            or issued_ms > now or (phase == "issued" and expires_ms <= now)
            or (phase == "consumed" and (consumed_ms < issued_ms or consumed_ms > expires_ms or consumed_ms > now))):
        deny("OTP_CONSUMPTION_TIME_INVALID")

    if len(owner_rows) != 1:
        deny("OWNER_AUTH_SESSION_NOT_UNIQUE")
    owner = owner_rows[0]
    email = owner.get("auth_email")
    normalized_email = email.strip().lower() if isinstance(email, str) else ""
    google_identities = owner.get("google_identities")
    exact_google_identity = (
        isinstance(google_identities, list) and len(google_identities) == 1
        and type(google_identities[0]) is dict
        and set(google_identities[0]) == {"userId", "provider", "providerId"}
        and google_identities[0].get("userId") == owner_uid
        and google_identities[0].get("provider") == "google"
        and isinstance(google_identities[0].get("providerId"), str)
        and bool(google_identities[0]["providerId"].strip())
        and bool(IDENTITY_REF.fullmatch(google_identities[0]["providerId"]))
    )
    not_after = owner.get("session_not_after")
    created_at = owner.get("session_created_at")
    if (owner.get("session_id") != attempt["ownerAuthSessionId"]
            or owner.get("user_id") != owner_uid
            or owner.get("internal_user_id") != attempt["ownerInternalUserId"]
            or owner.get("internal_role") != "owner"
            or owner.get("account_type") != "internal"
            or owner.get("internal_status") != "active"
            or owner.get("must_change_password") is not False
            or not normalized_email
            or owner.get("internal_email", "").strip().lower() != normalized_email
            or sha256(normalized_email) != attempt["ownerEmailSha256"]
            or owner.get("email_confirmed_at") is None
            or owner.get("deleted_at") is not None
            or owner.get("is_anonymous") is not False
            or not exact_google_identity
            or created_at is None
            or timestamp_ms(created_at) > now + 30_000
            or not_after is None
            or timestamp_ms(not_after) <= now):
        deny("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID")

    if len(review_rows) != 1:
        deny("SIGNED_REVIEW_RECEIPT_NOT_UNIQUE")
    reviewer_public_key = load_reviewer_public_key(reviewer_public_key_pem, reviewer_pin)
    claims, receipt_sha = verify_review_receipt(
        review_rows[0], public_key=reviewer_public_key,
        reviewer_pin=reviewer_pin, expected_source_sha=expected_source_sha,
        expected_source_bundle_sha=expected_source_bundle_sha, now_ms=now
    )
    audit_readback = audit_context_reader({
        "kind": OPENCLAW_AUDIT_REQUEST_KIND,
        "runId": claims["reviewRunId"],
        "executionId": claims["reviewExecutionId"],
        "contextId": claims["reviewContextId"],
        "reviewerAgentId": claims["reviewerAgent"],
    })
    validate_openclaw_audit_readback(audit_readback, claims, now_ms=now)
    if receipt_sha != attempt["reviewReceiptSha256"]:
        deny("REVIEW_RECEIPT_DOES_NOT_MATCH_OTP")
    if revocation_rows:
        deny("REVIEW_RECEIPT_REVOKED")

    return {
        "kind": RESPONSE_KIND,
        "verifiedAtMs": now,
        "decisionSha256": request["decisionSha256"],
        "otpAttemptSha256": attempt_sha,
        "otpAttemptPersisted": True,
        "otpAttemptConsumed": phase == "consumed",
        **({"_ownerEmailForDelivery": normalized_email} if phase == "issued" else {}),
        "otpIssuedAtMs": issued_ms,
        "otpExpiresAtMs": expires_ms,
        "otpConsumedAtMs": consumed_ms,
        "otpTicketIdSha256": ticket_sha,
        "ownerSubjectSha256": owner_sha,
        "ownerRole": "super_admin",
        "ownerIdentityVerified": True,
        "ownerSessionMatched": True,
        "reviewReceiptSha256": receipt_sha,
        "reviewReceiptPersisted": True,
        "reviewReceiptSignatureVerified": True,
        "reviewerAgent": claims["reviewerAgent"],
        "executorAgent": claims["executorAgent"],
        "reviewerDistinctFromExecutor": True,
        "reviewedSignerSourceSha": claims["reviewedSignerSourceSha"],
        "reviewedBaselineSha": claims["reviewedBaselineSha"],
        "reviewedCandidateSha": claims["reviewedCandidateSha"],
        "reviewedArchiveSha256": claims["reviewedArchiveSha256"],
        "reviewedRollbackPlanSha256": claims["reviewedRollbackPlanSha256"],
        "database": database,
    }


def read_evidence_from_database(request: dict[str, Any], *, conninfo: str,
                                reviewer_public_key_pem: str, reviewer_pin: str,
                                expected_source_sha: str, expected_source_bundle_sha: str,
                                audit_context_reader: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
                                now_ms: int | None = None,
                                connect_factory=None, phase: str = "consumed") -> dict[str, Any]:
    validate_request(request)
    if connect_factory is None:
        try:
            import psycopg
            from psycopg.rows import dict_row
        except Exception:
            deny("PSYCOPG3_REQUIRED")
        connect_factory = lambda: psycopg.connect(
            conninfo, connect_timeout=5, autocommit=True, row_factory=dict_row
        )
    try:
        with connect_factory() as conn:
            set_evidence_role(conn)
            with conn.transaction():
                conn.execute("SET TRANSACTION READ ONLY")
                database_row = conn.execute(DB_FACTS_SQL).fetchone()
                otp_rows = conn.execute(OTP_SQL, (
                    request["otpTicketIdSha256"], request["ownerSubjectSha256"],
                    request["reviewReceiptSha256"], BASELINE, CANDIDATE, ARCHIVE, ROLLBACK
                )).fetchall()
                if len(otp_rows) != 1:
                    return build_evidence(
                        request, database_row=database_row, otp_rows=otp_rows,
                        owner_rows=[], review_rows=[], revocation_rows=[],
                        reviewer_public_key_pem=reviewer_public_key_pem,
                        reviewer_pin=reviewer_pin, expected_source_sha=expected_source_sha,
                        expected_source_bundle_sha=expected_source_bundle_sha,
                        audit_context_reader=audit_context_reader, now_ms=now_ms, phase=phase
                    )
                otp = otp_rows[0]
                owner_rows = conn.execute(OWNER_SQL, (
                    otp["owner_auth_session_id"], otp["owner_google_uid"],
                    otp["owner_internal_user_id"], otp["owner_email_sha256"]
                )).fetchall()
                review_rows = conn.execute(REVIEW_SQL, (
                    request["reviewReceiptSha256"],
                )).fetchall()
                revocation_rows = conn.execute(REVOCATION_SQL, (
                    request["reviewReceiptSha256"],
                )).fetchall()
                return build_evidence(
                    request, database_row=database_row, otp_rows=otp_rows,
                    owner_rows=owner_rows, review_rows=review_rows,
                    revocation_rows=revocation_rows,
                    reviewer_public_key_pem=reviewer_public_key_pem,
                    reviewer_pin=reviewer_pin,
                    expected_source_sha=expected_source_sha,
                    expected_source_bundle_sha=expected_source_bundle_sha,
                    audit_context_reader=audit_context_reader, now_ms=now_ms, phase=phase
                )
    except EvidenceError:
        raise
    except Exception:
        deny("DATABASE_READ_FAILED")



def read_review_receipt_from_database(receipt_sha: str, *, conninfo: str,
                                     reviewer_public_key_pem: str,
                                     reviewer_pin: str,
                                     expected_source_sha: str,
                                     expected_source_bundle_sha: str,
                                     audit_context_reader: Callable[[dict[str, Any]], dict[str, Any]] | None,
                                     now_ms: int | None = None) -> dict[str, Any]:
    if not HEX64.fullmatch(receipt_sha or ""):
        deny("REVIEW_RECEIPT_REQUEST_DIGEST_INVALID")
    try:
        import psycopg
        from psycopg.rows import dict_row
    except Exception:
        deny("PSYCOPG3_REQUIRED")
    now = int(time.time() * 1000) if now_ms is None else now_ms
    try:
        with psycopg.connect(conninfo, connect_timeout=5, autocommit=True,
                             row_factory=dict_row) as conn:
            set_evidence_role(conn)
            with conn.transaction():
                conn.execute("SET TRANSACTION READ ONLY")
                db_row = conn.execute(DB_FACTS_SQL).fetchone()
                verify_database_facts(db_row)
                review_rows = conn.execute(REVIEW_SQL, (receipt_sha,)).fetchall()
                revocations = conn.execute(REVOCATION_SQL, (receipt_sha,)).fetchall()
                if len(review_rows) != 1:
                    deny("SIGNED_REVIEW_RECEIPT_NOT_UNIQUE")
                public_key = load_reviewer_public_key(reviewer_public_key_pem, reviewer_pin)
                claims, verified_sha = verify_review_receipt(
                    review_rows[0], public_key=public_key, reviewer_pin=reviewer_pin,
                    expected_source_sha=expected_source_sha,
                    expected_source_bundle_sha=expected_source_bundle_sha, now_ms=now
                )
                if audit_context_reader is None:
                    deny("OPENCLAW_AUDIT_READER_REQUIRED")
                audit_readback = audit_context_reader({
                    "kind": OPENCLAW_AUDIT_REQUEST_KIND,
                    "runId": claims["reviewRunId"],
                    "executionId": claims["reviewExecutionId"],
                    "contextId": claims["reviewContextId"],
                    "reviewerAgentId": claims["reviewerAgent"],
                })
                validate_openclaw_audit_readback(audit_readback, claims, now_ms=now)
                if verified_sha != receipt_sha:
                    deny("REVIEW_RECEIPT_DIGEST_MISMATCH")
                if revocations:
                    deny("REVIEW_RECEIPT_REVOKED")
                return {
                    "kind": API_REVIEW_RESPONSE_KIND,
                    "reviewReceiptSha256": verified_sha,
                    "reviewReceiptPersisted": True,
                    "reviewReceiptSignatureVerified": True,
                    "reviewerExecutionIdentityVerified": True,
                    "reviewRunId": claims["reviewRunId"],
                    "reviewExecutionId": claims["reviewExecutionId"],
                    "reviewContextId": claims["reviewContextId"],
                    "reviewedSignerSourcePr": claims["reviewedSignerSourcePr"],
                    "reviewBundleSha256": claims["reviewBundleSha256"],
                    "reviewExecutionContextSha256": audit_readback["contextSha256"],
                    "reviewerAgent": claims["reviewerAgent"],
                    "executorAgent": claims["executorAgent"],
                    "reviewerDistinctFromExecutor": True,
                    "reviewedSignerSourceSha": claims["reviewedSignerSourceSha"],
                    "reviewedBaselineSha": claims["reviewedBaselineSha"],
                    "reviewedCandidateSha": claims["reviewedCandidateSha"],
                    "reviewedArchiveSha256": claims["reviewedArchiveSha256"],
                    "reviewedRollbackPlanSha256": claims["reviewedRollbackPlanSha256"],
                }
    except EvidenceError:
        raise
    except Exception:
        deny("DATABASE_READ_FAILED")


def build_owner_binding(request: dict[str, Any], *, owner_rows: list[dict[str, Any]],
                        now_ms: int | None = None) -> dict[str, Any]:
    expected = {"kind", "ownerGoogleUid", "ownerAuthSessionId", "ownerEmailSha256"}
    if (type(request) is not dict or set(request) != expected
            or request.get("kind") != API_OWNER_BINDING_REQUEST_KIND
            or not isinstance(request.get("ownerGoogleUid"), str)
            or not UUID.fullmatch(request["ownerGoogleUid"])
            or not isinstance(request.get("ownerAuthSessionId"), str)
            or not UUID.fullmatch(request["ownerAuthSessionId"])
            or not isinstance(request.get("ownerEmailSha256"), str)
            or not HEX64.fullmatch(request["ownerEmailSha256"])):
        deny("OWNER_AUTH_SESSION_BINDING_REQUEST_INVALID")
    now = int(time.time() * 1000) if now_ms is None else now_ms
    if len(owner_rows) != 1:
        deny("OWNER_AUTH_SESSION_NOT_UNIQUE")
    owner = owner_rows[0]
    email = owner.get("auth_email")
    normalized_email = email.strip().lower() if isinstance(email, str) else ""
    google_identities = owner.get("google_identities")
    exact_google_identity = (
        isinstance(google_identities, list) and len(google_identities) == 1
        and type(google_identities[0]) is dict
        and set(google_identities[0]) == {"userId", "provider", "providerId"}
        and google_identities[0].get("userId") == request["ownerGoogleUid"]
        and google_identities[0].get("provider") == "google"
        and isinstance(google_identities[0].get("providerId"), str)
        and bool(google_identities[0]["providerId"].strip())
        and bool(IDENTITY_REF.fullmatch(google_identities[0]["providerId"]))
    )
    not_after = owner.get("session_not_after")
    created_at = owner.get("session_created_at")
    internal_id = owner.get("internal_user_id")
    if (owner.get("session_id") != request["ownerAuthSessionId"]
            or owner.get("user_id") != request["ownerGoogleUid"]
            or type(internal_id) is not int or internal_id < 1
            or owner.get("internal_role") != "owner"
            or owner.get("account_type") != "internal"
            or owner.get("internal_status") != "active"
            or owner.get("must_change_password") is not False
            or not normalized_email
            or owner.get("internal_email", "").strip().lower() != normalized_email
            or sha256(normalized_email) != request["ownerEmailSha256"]
            or owner.get("email_confirmed_at") is None
            or owner.get("deleted_at") is not None
            or owner.get("is_anonymous") is not False
            or not exact_google_identity
            or created_at is None
            or timestamp_ms(created_at) > now + 30_000
            or not_after is None
            or timestamp_ms(not_after) <= now):
        deny("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID")
    return {
        "kind": API_OWNER_BINDING_RESPONSE_KIND,
        "matched": True,
        "verifiedDistinctReader": True,
        "ownerGoogleUid": request["ownerGoogleUid"],
        "ownerAuthSessionId": request["ownerAuthSessionId"],
        "ownerInternalUserId": internal_id,
        "ownerEmailSha256": request["ownerEmailSha256"],
    }


def read_owner_binding_from_database(request: dict[str, Any], *, conninfo: str,
                                     now_ms: int | None = None) -> dict[str, Any]:
    expected = {"kind", "ownerGoogleUid", "ownerAuthSessionId", "ownerEmailSha256"}
    if (type(request) is not dict or set(request) != expected
            or request.get("kind") != API_OWNER_BINDING_REQUEST_KIND):
        deny("OWNER_AUTH_SESSION_BINDING_REQUEST_INVALID")
    try:
        import psycopg
        from psycopg.rows import dict_row
    except Exception:
        deny("PSYCOPG3_REQUIRED")
    try:
        with psycopg.connect(conninfo, connect_timeout=5, autocommit=True,
                             row_factory=dict_row) as conn:
            set_evidence_role(conn)
            with conn.transaction():
                conn.execute("SET TRANSACTION READ ONLY")
                verify_database_facts(conn.execute(DB_FACTS_SQL).fetchone())
                rows = conn.execute(OWNER_BINDING_SQL, (
                    request["ownerAuthSessionId"], request["ownerGoogleUid"],
                    None, request["ownerEmailSha256"]
                )).fetchall()
                return build_owner_binding(request, owner_rows=rows, now_ms=now_ms)
    except EvidenceError:
        raise
    except Exception:
        deny("DATABASE_READ_FAILED")


class OwnerOtpAuthority:
    """Existing reader's private, durable challenge custody (no API-known code)."""
    BINDING_KEYS = ("otpAttemptSha256", "otpTicketIdSha256", "ownerSubjectSha256",
                    "reviewReceiptSha256", "otpIssuedAtMs", "otpExpiresAtMs")

    def __init__(self, state_dir: str | Path, *, owner_uid: str, send_otp):
        if not UUID.fullmatch(owner_uid or "") or not callable(send_otp):
            deny("OTP_AUTHORITY_CONFIGURATION_REQUIRED")
        self.owner_sha = sha256(owner_uid)
        self.send_otp = send_otp
        self.root = Path(state_dir)
        self.path = self.root / "challenges.sqlite"
        self._check_directory()
        # Exclusive creation prevents following pre-existing symlinks. No raw OTP
        # is written; each challenge has a random private HMAC key and MAC.
        try:
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_RDWR |
                         getattr(os, "O_NOFOLLOW", 0), 0o600)
        except FileExistsError:
            pass
        else:
            os.close(fd)
        with closing(self._connect()) as db, db:
            db.execute("""CREATE TABLE IF NOT EXISTS challenges (
                ticket TEXT PRIMARY KEY, binding TEXT NOT NULL, owner TEXT NOT NULL,
                expires INTEGER NOT NULL, key BLOB, mac BLOB,
                delivered INTEGER NOT NULL DEFAULT 0, burned_at INTEGER,
                verified_at INTEGER, consumed_at INTEGER
            )""")

    def _check_directory(self):
        s = os.lstat(self.root)
        if (not stat.S_ISDIR(s.st_mode) or stat.S_ISLNK(s.st_mode)
                or s.st_uid != os.geteuid() or s.st_gid != os.getegid()
                or stat.S_IMODE(s.st_mode) != 0o700
                or self.root.resolve() != self.root.absolute()):
            deny("OTP_AUTHORITY_STATE_CUSTODY_INVALID")

    def _connect(self):
        self._check_directory()
        s = os.lstat(self.path)
        if (not stat.S_ISREG(s.st_mode) or s.st_uid != os.geteuid()
                or s.st_gid != os.getegid() or s.st_nlink != 1
                or stat.S_IMODE(s.st_mode) != 0o600):
            deny("OTP_AUTHORITY_STATE_CUSTODY_INVALID")
        db = sqlite3.connect(self.path, timeout=3, isolation_level=None)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA synchronous=FULL")
        db.execute("PRAGMA journal_mode=DELETE")
        return db

    def _binding(self, evidence, now):
        if (evidence.get("ownerSubjectSha256") != self.owner_sha
                or evidence.get("ownerIdentityVerified") is not True
                or evidence.get("ownerSessionMatched") is not True
                or evidence.get("reviewReceiptSignatureVerified") is not True
                or any(not isinstance(evidence.get(k), str) or not HEX64.fullmatch(evidence[k])
                       for k in self.BINDING_KEYS[:4])):
            deny("OTP_AUTHORITY_OWNER_OR_REVIEW_MISMATCH")
        issued, expires = (evidence.get(k) for k in self.BINDING_KEYS[4:])
        if (type(issued) is not int or type(expires) is not int
                or not issued <= now < expires or not 0 < expires-issued <= 90_000):
            deny("OTP_AUTHORITY_EXPIRED")
        return evidence["otpTicketIdSha256"], sha256(canonical({
            k: evidence[k] for k in self.BINDING_KEYS
        }))

    @staticmethod
    def _mac(key, binding, otp):
        return hmac.digest(key, b"ISSUE1968_OWNER_EMAIL_OTP_V2\0" +
                           binding.encode("ascii") + b"\0" + otp.encode("ascii"), "sha256")

    def issue(self, evidence, *, now_ms=None):
        now = int(time.time()*1000) if now_ms is None else now_ms
        ticket, binding = self._binding(evidence, now)
        if evidence.get("otpAttemptConsumed") is not False:
            deny("OTP_ATTEMPT_ALREADY_CONSUMED")
        email = evidence.get("_ownerEmailForDelivery")
        if (not isinstance(email, str) or len(email)>254 or
                not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email)):
            deny("OTP_AUTHORITY_RECIPIENT_INVALID")
        code = f"{secrets.randbelow(100_000_000):08d}"
        key = secrets.token_bytes(32)
        with closing(self._connect()) as db:
            db.execute("BEGIN IMMEDIATE")
            try:
                db.execute("INSERT INTO challenges(ticket,binding,owner,expires,key,mac) VALUES(?,?,?,?,?,?)",
                           (ticket,binding,self.owner_sha,evidence["otpExpiresAtMs"],key,self._mac(key,binding,code)))
                db.commit()
            except sqlite3.IntegrityError:
                db.rollback()
                deny("OTP_AUTHORITY_ALREADY_ISSUED")
        # Delivery occurs only inside the trusted process, to the verified DB
        # email. A failed or ambiguous send never creates usable evidence.
        try:
            sent = self.send_otp(email, code)
        except Exception:
            sent = False
        if sent is not True:
            deny("OTP_AUTHORITY_EMAIL_DELIVERY_FAILED")
        with closing(self._connect()) as db:
            n = db.execute("UPDATE challenges SET delivered=1 WHERE ticket=? AND binding=? AND delivered=0",
                           (ticket,binding)).rowcount
            if n!=1: deny("OTP_AUTHORITY_DELIVERY_STATE_INVALID")
        return {"kind": API_ISSUE_RESPONSE_KIND, "delivered": True,
                "otpAttemptSha256": evidence["otpAttemptSha256"]}

    def verify(self, evidence, otp, *, now_ms=None):
        now = int(time.time()*1000) if now_ms is None else now_ms
        ticket, binding = self._binding(evidence, now)
        consumed = evidence.get("otpConsumedAtMs")
        if (evidence.get("otpAttemptConsumed") is not True or type(consumed) is not int
                or not evidence["otpIssuedAtMs"] <= consumed <= now):
            deny("OTP_ATTEMPT_NOT_CONSUMED")
        with closing(self._connect()) as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM challenges WHERE ticket=? AND binding=?",
                             (ticket,binding)).fetchone()
            if not row or row["delivered"]!=1 or row["burned_at"] is not None:
                db.rollback()
                deny("OTP_AUTHORITY_NOT_ISSUED_OR_ALREADY_BURNED")
            # Irreversible burn is durable BEFORE comparison, including malformed
            # and incorrect codes. The stored verifier is cleared at the burn.
            db.execute("UPDATE challenges SET burned_at=?,consumed_at=?,key=NULL,mac=NULL WHERE ticket=?",
                       (now,consumed,ticket))
            db.commit()
            if (not isinstance(otp,str) or not re.fullmatch(r"[0-9]{8}",otp)
                    or not isinstance(row["key"],bytes) or not isinstance(row["mac"],bytes)
                    or not hmac.compare_digest(self._mac(row["key"],binding,otp),row["mac"])):
                deny("OTP_WRONG_ATTEMPT_BURNED")
            if db.execute("UPDATE challenges SET verified_at=? WHERE ticket=? AND binding=? AND burned_at=? AND verified_at IS NULL",
                          (now,ticket,binding,now)).rowcount!=1:
                deny("OTP_AUTHORITY_VERIFICATION_STATE_INVALID")
        return now

    def attest(self, evidence, *, now_ms=None):
        now = int(time.time()*1000) if now_ms is None else now_ms
        ticket,binding = self._binding(evidence,now)
        with closing(self._connect()) as db:
            row=db.execute("SELECT delivered,burned_at,verified_at,consumed_at FROM challenges WHERE ticket=? AND binding=?",
                           (ticket,binding)).fetchone()
        if (evidence.get("otpAttemptConsumed") is not True or not row or row["delivered"]!=1
                or row["verified_at"] is None or row["verified_at"]!=row["burned_at"]
                or row["consumed_at"]!=evidence.get("otpConsumedAtMs")
                or not evidence["otpConsumedAtMs"]<=row["verified_at"]<=now
                or row["verified_at"]>=evidence["otpExpiresAtMs"]):
            deny("OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED")
        proof={k:evidence[k] for k in ("decisionSha256",*self.BINDING_KEYS[:4])}
        proof.update(kind="ISSUE1968_OWNER_OTP_VERIFICATION_PROOF_V1",otpVerifiedAtMs=row["verified_at"])
        return {**evidence,"otpCodeVerifiedIndependently":True,
                "otpVerifiedAtMs":row["verified_at"],
                "otpVerificationSha256":sha256(canonical(proof))}


def make_private_hostinger_delivery(config):
    if (not exact(config,{"host","port","username","password","from"})
            or config["host"]!="smtp.hostinger.com" or config["port"]!=465
            or config["from"]!=config["username"]
            or not isinstance(config["username"],str)
            or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",config["username"])
            or not isinstance(config["password"],str) or not config["password"]):
        deny("OTP_AUTHORITY_PRIVATE_SMTP_REQUIRED")
    tls=ssl.create_default_context()
    tls.minimum_version=ssl.TLSVersion.TLSv1_2
    def send(email,code):
        # The SMTP account must not also be the Owner's receiving mailbox.
        if email.casefold()==config["username"].casefold():
            deny("OTP_AUTHORITY_RECIPIENT_MUST_DIFFER_FROM_SENDER")
        msg=EmailMessage()
        msg["From"]=config["from"];msg["To"]=email
        msg["Subject"]="Persetujuan rilis OpenAI Default-OFF CST-DEV #1968"
        msg.set_content("Kode persetujuan DEV #1968: "+code)
        with smtplib.SMTP_SSL(config["host"],465,timeout=8,context=tls) as smtp:
            smtp.login(config["username"],config["password"])
            return smtp.send_message(msg)=={}
    return send


def _attempt_request(request, *, issuing):
    kind=API_ISSUE_REQUEST_KIND if issuing else API_ATTEMPT_REQUEST_KIND
    fields={"kind","attempt","attemptSha256"} if issuing else {"kind","attempt","attemptSha256","otp"}
    if not exact(request,fields) or request.get("kind")!=kind:
        deny("OTP_ATTEMPT_READBACK_REQUEST_SHAPE")
    attempt=request.get("attempt")
    if not exact(attempt,ATTEMPT_KEYS) or not HEX64.fullmatch(request.get("attemptSha256","")):
        deny("OTP_ATTEMPT_READBACK_REQUEST_INVALID")
    attempt_sha=sha256(canonical(attempt))
    if attempt_sha!=request["attemptSha256"]:
        deny("OTP_ATTEMPT_READBACK_DIGEST_MISMATCH")
    if (attempt.get("kind")!=ATTEMPT_KIND or not isinstance(attempt.get("ticketId"),str)
            or not HEX32.fullmatch(attempt["ticketId"]) or not isinstance(attempt.get("ownerGoogleUid"),str)
            or not UUID.fullmatch(attempt["ownerGoogleUid"])):
        deny("OTP_ATTEMPT_READBACK_REQUEST_INVALID")
    return attempt,{
        "kind":REQUEST_KIND,"decisionSha256":attempt_sha,"otpAttemptSha256":attempt_sha,
        "otpTicketIdSha256":sha256(attempt["ticketId"]),
        "ownerSubjectSha256":sha256(attempt["ownerGoogleUid"]),
        "reviewReceiptSha256":attempt["reviewReceiptSha256"],
        "baselineSha":BASELINE,"candidateSha":CANDIDATE,"archiveSha256":ARCHIVE,"rollbackPlanSha256":ROLLBACK,
    }


def issue_otp_from_database(request, *, authority, **database_args):
    attempt, check=_attempt_request(request,issuing=True)
    if authority is None: deny("OTP_AUTHORITY_DEFAULT_OFF")
    evidence=read_evidence_from_database(check,phase="issued",**database_args)
    return authority.issue(evidence)


def read_attempt_readback(request: dict[str, Any], *, conninfo: str,
                          reviewer_public_key_pem: str, reviewer_pin: str,
                          expected_source_sha: str, expected_source_bundle_sha: str,
                          audit_context_reader: Callable[[dict[str, Any]], dict[str, Any]],
                          authority=None) -> dict[str, Any]:
    attempt, check=_attempt_request(request,issuing=False)
    if authority is None: deny("OTP_AUTHORITY_DEFAULT_OFF")
    evidence=read_evidence_from_database(check,conninfo=conninfo,
        reviewer_public_key_pem=reviewer_public_key_pem,reviewer_pin=reviewer_pin,
        expected_source_sha=expected_source_sha,expected_source_bundle_sha=expected_source_bundle_sha,
        audit_context_reader=audit_context_reader)
    if any(evidence.get(k)!=check[k] for k in ("otpAttemptSha256","otpTicketIdSha256","ownerSubjectSha256","reviewReceiptSha256")):
        deny("OTP_ATTEMPT_READBACK_RECORD_MISMATCH")
    verified=authority.verify(evidence,request.get("otp"))
    return {"kind":API_ATTEMPT_RESPONSE_KIND,"matched":True,
        "verifiedDistinctReader":True,"otpCodeVerifiedIndependently":True,
        "otpVerifiedAtMs":verified,"persistedNonceSha256":attempt["nonceSha256"],
        "otpAttemptSha256":check["otpAttemptSha256"]}


def read_exact(sock: socket.socket, count: int) -> bytes:
    out = b""
    while len(out) < count:
        part = sock.recv(count - len(out))
        if not part:
            deny("FRAME_TRUNCATED")
        out += part
    return out


def read_frame(sock: socket.socket, limit: int) -> dict[str, Any]:
    size = struct.unpack("!I", read_exact(sock, 4))[0]
    if size < 2 or size > limit:
        deny("FRAME_LENGTH_INVALID")
    raw = read_exact(sock, size)
    try:
        value = json.loads(raw.decode("utf-8"))
    except Exception:
        deny("FRAME_JSON_INVALID")
    if type(value) is not dict or canonical(value) != raw:
        deny("FRAME_NONCANONICAL")
    return value


def send_frame(sock: socket.socket, value: dict[str, Any], limit: int = MAX_RESPONSE) -> None:
    raw = canonical(value)
    if len(raw) > limit:
        deny("FRAME_TOO_LARGE")
    sock.sendall(struct.pack("!I", len(raw)) + raw)


def resolve_signer_uid(configured_name: str, *, lookup=None) -> int:
    if configured_name != "cst1968-signer":
        deny("SIGNER_PEER_CONFIGURATION_REQUIRED")
    if lookup is None:
        try:
            import pwd
            lookup = pwd.getpwnam
        except Exception:
            deny("SIGNER_ACCOUNT_LOOKUP_UNAVAILABLE")
    try:
        account = lookup(configured_name)
    except Exception:
        deny("SIGNER_ACCOUNT_NOT_FOUND")
    if (getattr(account, "pw_name", None) != configured_name
            or type(getattr(account, "pw_uid", None)) is not int
            or account.pw_uid <= 0):
        deny("SIGNER_ACCOUNT_IDENTITY_INVALID")
    return account.pw_uid


def handle_client(conn: socket.socket, *, allowed_signer_uid: int,
                  allowed_signer_gid: int, allowed_api_uid: int,
                  allowed_api_gid: int, reader, review_reader,
                  attempt_reader, owner_binding_reader, issue_reader=None) -> None:
    try:
        peer = conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
        _pid, uid, gid = struct.unpack("3i", peer)
        request = read_frame(conn, MAX_REQUEST)
        if gid == allowed_signer_gid and uid == allowed_signer_uid:
            if request.get("kind") != REQUEST_KIND:
                deny("SIGNER_PEER_REQUEST_KIND_DENIED")
            response = reader(request)
        elif uid == allowed_api_uid and gid == allowed_api_gid:
            if request.get("kind") == API_REVIEW_REQUEST_KIND:
                if set(request) != {"kind", "reviewReceiptSha256"}:
                    deny("REVIEW_RECEIPT_READ_REQUEST_SHAPE")
                response = review_reader(request["reviewReceiptSha256"])
            elif request.get("kind") == API_ISSUE_REQUEST_KIND:
                if issue_reader is None: deny("OTP_AUTHORITY_DEFAULT_OFF")
                response = issue_reader(request)
            elif request.get("kind") == API_ATTEMPT_REQUEST_KIND:
                response = attempt_reader(request)
            elif request.get("kind") == API_OWNER_BINDING_REQUEST_KIND:
                response = owner_binding_reader(request)
            else:
                deny("API_PEER_REQUEST_KIND_DENIED")
        else:
            deny("UNTRUSTED_CLIENT_PEER")
    except EvidenceError as exc:
        response = {"kind": ERROR_KIND, "code": exc.code}
    except Exception:
        response = {"kind": ERROR_KIND, "code": "INTERNAL_DENY"}
    try:
        send_frame(conn, response)
    except Exception:
        pass


def load_regular_file(path: str, *, max_bytes: int = 16_384, private: bool = True) -> bytes:
    p = Path(path)
    try:
        st = os.lstat(p)
    except OSError:
        deny("CREDENTIAL_FILE_MISSING")
    if (stat.S_ISLNK(st.st_mode) or not stat.S_ISREG(st.st_mode)
            or st.st_size <= 0 or st.st_size > max_bytes
            or (private and stat.S_IMODE(st.st_mode) & 0o077)
            or (not private and stat.S_IMODE(st.st_mode) & 0o022)):

        deny("CREDENTIAL_FILE_CUSTODY_INVALID")
    return p.read_bytes()


def main() -> int:
    try:
        env = dict(os.environ)
        if env.get("CST_DEV_ISSUE1968_EVIDENCE_READER_ENABLED") != "true":
            deny("EVIDENCE_READER_DEFAULT_OFF")
        expected_source_sha = env.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA", "")
        if not GIT40.fullmatch(expected_source_sha):
            deny("EXPECTED_SIGNER_SOURCE_SHA_REQUIRED")
        expected_source_bundle_sha = env.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_BUNDLE_SHA256", "")
        if not HEX64.fullmatch(expected_source_bundle_sha):
            deny("EXPECTED_SIGNER_SOURCE_BUNDLE_SHA256_REQUIRED")
        reviewer_pin = env.get("CST_DEV_ISSUE1968_REVIEWER_SPKI_SHA256", "")
        if not HEX64.fullmatch(reviewer_pin):
            deny("REVIEWER_PIN_REQUIRED")
        allowed_uid_raw = env.get("CST_DEV_ISSUE1968_ALLOWED_SIGNER_UID", "")
        allowed_uid = resolve_signer_uid(allowed_uid_raw)
        allowed_gid_raw = env.get("CST_DEV_ISSUE1968_ALLOWED_SIGNER_GID", "")
        if not allowed_gid_raw.isdigit():
            deny("SIGNER_PEER_CONFIGURATION_REQUIRED")
        allowed_gid = int(allowed_gid_raw)
        api_uid_raw = env.get("CST_DEV_ISSUE1968_ALLOWED_API_UID", "")
        api_gid_raw = env.get("CST_DEV_ISSUE1968_ALLOWED_API_GID", "")
        if not api_uid_raw.isdigit() or not api_gid_raw.isdigit():
            deny("API_PEER_CONFIGURATION_REQUIRED")
        api_uid, api_gid = int(api_uid_raw), int(api_gid_raw)
        try:
            import grp
            signer_group = grp.getgrgid(allowed_gid)
        except KeyError:
            deny("SIGNER_GROUP_NOT_FOUND")
        if signer_group.gr_name != "cst-issue1968-signer-clients" or signer_group.gr_mem:
            deny("SIGNER_GROUP_MUST_BE_DEDICATED_AND_EMPTY")
        credentials_dir = env.get("CREDENTIALS_DIRECTORY", "")
        if not credentials_dir:
            deny("SYSTEMD_CREDENTIALS_REQUIRED")
        conninfo = load_regular_file(
            str(Path(credentials_dir) / "issue1968-evidence-reader-conninfo"),
            max_bytes=4096
        ).decode("utf-8").strip()
        if not conninfo or "sslmode=verify-full" not in conninfo:
            deny("TLS_VERIFIED_DATABASE_CONNINFO_REQUIRED")
        public_path = env.get(
            "CST_DEV_ISSUE1968_REVIEWER_PUBLIC_KEY",
            "/etc/cst-issue1968-dev/public/reviewer-public.pem"
        )
        reviewer_public_key_pem = load_regular_file(
            public_path, max_bytes=2048, private=False
        ).decode("ascii")
        try:
            from psycopg.conninfo import conninfo_to_dict
            db_cfg = conninfo_to_dict(conninfo)
        except Exception:
            deny("DATABASE_CONNINFO_INVALID")
        if (db_cfg.get("host") != "db.xssrfshdrtdfupgqwfdw.supabase.co"
                or db_cfg.get("dbname") != "postgres"
                or db_cfg.get("user") != DB_LOGIN_ROLE
                or db_cfg.get("port", "5432") != "5432"
                or db_cfg.get("sslmode") != "verify-full"):
            deny("CST_DEV_DATABASE_CONNINFO_SCOPE_INVALID")
        load_reviewer_public_key(reviewer_public_key_pem, reviewer_pin)

        audit_socket_path = env.get(
            "CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_SOCKET",
            "/run/cst1968-audit/read.sock"
        )
        audit_uid_raw = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_UID", "")
        audit_gid_raw = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_READER_GID", "")
        audit_socket_gid_raw = env.get("CST_DEV_ISSUE1968_OPENCLAW_AUDIT_SOCKET_GID", "")
        if not audit_uid_raw.isdigit() or not audit_gid_raw.isdigit() or not audit_socket_gid_raw.isdigit():
            deny("OPENCLAW_AUDIT_READER_PEER_CONFIGURATION_REQUIRED")
        audit_uid, audit_gid, audit_socket_gid = int(audit_uid_raw), int(audit_gid_raw), int(audit_socket_gid_raw)
        if (audit_socket_path!="/run/cst1968-audit/read.sock" or audit_uid<=0 or audit_gid<=0
                or audit_socket_gid!=audit_gid):
            deny("OPENCLAW_AUDIT_READER_SOCKET_CUSTODY_INVALID")
        audit_socket_custody(audit_socket_path,audit_uid,audit_gid)

        def audit_context_reader(request):
            return read_openclaw_audit_context_socket(
                request, socket_path=audit_socket_path,
                expected_uid=audit_uid, expected_gid=audit_gid
            )

        listen_fds = env.get("LISTEN_FDS", "")
        listen_pid = env.get("LISTEN_PID", "")
        if listen_fds != "1" or listen_pid != str(os.getpid()):
            deny("SYSTEMD_SOCKET_ACTIVATION_REQUIRED")
        socket_path = env.get(
            "CST_DEV_ISSUE1968_EVIDENCE_READER_SOCKET",
            "/run/cst1968-evidence/verify.sock"
        )
        parent = os.lstat(str(Path(socket_path).parent))
        sock_stat = os.lstat(socket_path)
        reader_uid = env.get("CST_DEV_ISSUE1968_EVIDENCE_READER_UID", "")
        reader_gid = env.get("CST_DEV_ISSUE1968_EVIDENCE_READER_GID", "")
        if not reader_uid.isdigit() or not reader_gid.isdigit():
            deny("EVIDENCE_READER_OS_IDENTITY_REQUIRED")
        if (stat.S_ISLNK(parent.st_mode) or not stat.S_ISDIR(parent.st_mode)
                or parent.st_uid != 0 or parent.st_gid != int(reader_gid)
                or stat.S_IMODE(parent.st_mode) != 0o750
                or stat.S_ISLNK(sock_stat.st_mode) or not stat.S_ISSOCK(sock_stat.st_mode)
                or sock_stat.st_uid != int(reader_uid) or sock_stat.st_gid != int(reader_gid)
                or stat.S_IMODE(sock_stat.st_mode) != 0o660):
            deny("EVIDENCE_READER_SOCKET_CUSTODY_INVALID")

        if (os.geteuid()!=int(reader_uid) or os.getegid()!=int(reader_gid)
                or api_uid in (0,int(reader_uid),allowed_uid) or allowed_uid in (0,int(reader_uid))):
            deny("OTP_AUTHORITY_PROCESS_IDENTITY_INVALID")
        authority=None
        if env.get("CST_DEV_ISSUE1968_OWNER_OTP_AUTHORITY_ENABLED")=="true":
            config=json.loads(load_regular_file(str(Path(credentials_dir)/"issue1968-owner-otp-smtp"),max_bytes=4096))
            authority=OwnerOtpAuthority("/var/lib/cst1968-evidence-otp",
                owner_uid=env.get("CST_DEV_ISSUE1968_OWNER_GOOGLE_UIDS",""),
                send_otp=make_private_hostinger_delivery(config))
        import socket
        server = socket.socket(fileno=3)
        server.setblocking(True)

        def reader(request):
            if authority is None: deny("OTP_AUTHORITY_DEFAULT_OFF")
            evidence = read_evidence_from_database(
                request, conninfo=conninfo,
                reviewer_public_key_pem=reviewer_public_key_pem,
                reviewer_pin=reviewer_pin,
                expected_source_sha=expected_source_sha,
                expected_source_bundle_sha=expected_source_bundle_sha,
                audit_context_reader=audit_context_reader
            )

            return authority.attest(evidence)

        def issue_reader(request):
            return issue_otp_from_database(request,authority=authority,conninfo=conninfo,
                reviewer_public_key_pem=reviewer_public_key_pem,reviewer_pin=reviewer_pin,
                expected_source_sha=expected_source_sha,expected_source_bundle_sha=expected_source_bundle_sha,
                audit_context_reader=audit_context_reader)

        def review_reader(receipt_sha):
            return read_review_receipt_from_database(
                receipt_sha, conninfo=conninfo,
                reviewer_public_key_pem=reviewer_public_key_pem,
                reviewer_pin=reviewer_pin,
                expected_source_sha=expected_source_sha,
                expected_source_bundle_sha=expected_source_bundle_sha,
                audit_context_reader=audit_context_reader
            )

        def attempt_reader(request):
            return read_attempt_readback(
                request, conninfo=conninfo,
                reviewer_public_key_pem=reviewer_public_key_pem,
                reviewer_pin=reviewer_pin,
                expected_source_sha=expected_source_sha,
                expected_source_bundle_sha=expected_source_bundle_sha,
                audit_context_reader=audit_context_reader,authority=authority
            )

        def owner_binding_reader(request):
            return read_owner_binding_from_database(
                request, conninfo=conninfo
            )

        while True:
            conn, _ = server.accept()
            try:
                conn.settimeout(5.0)
                handle_client(
                    conn, allowed_signer_uid=allowed_uid,
                    allowed_signer_gid=allowed_gid,
                    allowed_api_uid=api_uid, allowed_api_gid=api_gid,
                    reader=reader, review_reader=review_reader,
                    attempt_reader=attempt_reader,
                    owner_binding_reader=owner_binding_reader,issue_reader=issue_reader
                )
            finally:
                conn.close()
    except EvidenceError as exc:
        print("ISSUE1968_EVIDENCE_READER_REFUSED=" + exc.code, file=sys.stderr)
        return 78
    except Exception:
        print("ISSUE1968_EVIDENCE_READER_REFUSED=STARTUP_FAILURE", file=sys.stderr)
        return 78
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
