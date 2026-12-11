#!/usr/bin/env python3
from __future__ import annotations

import base64
import copy
import hashlib
import importlib.util
import unittest
import re
from datetime import datetime, timezone

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

HERE = __import__("pathlib").Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location(
    "issue1968_evidence_reader", HERE / "issue1968-evidence-reader.py"
)
READER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(READER)

NOW = 1_797_000_000_000
UID = "11111111-1111-4111-8111-111111111111"
SESSION_ID = "44444444-4444-4444-8444-444444444444"
INTERNAL_ID = 7
SOURCE_SHA = "f" * 40
SOURCE_BUNDLE_SHA = "e" * 64
REVIEW_RUN_ID = "resp_55555555-5555-4555-8555-555555555555"
REVIEW_EXECUTION_ID = "66666666-6666-4666-8666-666666666666"
REVIEW_CONTEXT_ID = "77777777-7777-4777-8777-777777777777"


def sha(value):
    if isinstance(value, str):
        value = value.encode()
    return hashlib.sha256(value).hexdigest()


def dt(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc)


def make_fixture():
    private = Ed25519PrivateKey.generate()
    public = private.public_key()
    public_pem = public.public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    ).decode()
    public_der = public.public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    reviewer_pin = sha(public_der)

    claims = {
        "kind": READER.REVIEW_CLAIMS_KIND,
        "issue": 1968,
        "environment": "CST-DEV",
        "reviewerAgent": "cst-engineering-reviewer",
        "executorAgent": "gpt02-dev",
        "reviewedSignerSourceRepo": "Travelintrips/AI-Task-Hub",
        "reviewedSignerSourcePr": 360,
        "reviewedSignerSourceSha": SOURCE_SHA,
        "reviewBundleSha256": SOURCE_BUNDLE_SHA,
        "reviewedReleaseRepo": "Travelintrips/Core-AI-Foundation",
        "reviewedBaselineSha": READER.BASELINE,
        "reviewedCandidateSha": READER.CANDIDATE,
        "reviewedArchiveSha256": READER.ARCHIVE,
        "reviewedRollbackPlanSha256": READER.ROLLBACK,
        "verdict": "PASS_SCOPED_SOURCE_ONLY",
        "reviewRunId": REVIEW_RUN_ID,
        "reviewExecutionId": REVIEW_EXECUTION_ID,
        "reviewContextId": REVIEW_CONTEXT_ID,
        "issuedAtMs": NOW - 5000,
    }
    signature = private.sign(READER.REVIEW_DOMAIN + READER.canonical(claims))
    signature_text = base64.urlsafe_b64encode(signature).decode().rstrip("=")
    envelope = {
        "kind": READER.REVIEW_RECEIPT_KIND,
        "claims": claims,
        "reviewerSpkiSha256": reviewer_pin,
        "signatureBase64url": signature_text,
    }
    receipt_sha = sha(READER.canonical(envelope))

    attempt = {
        "kind": READER.ATTEMPT_KIND,
        "ticketId": "a" * 32,
        "nonceSha256": "b" * 64,
        "ownerGoogleUid": UID,
        "ownerAuthSessionId": SESSION_ID,
        "ownerInternalUserId": INTERNAL_ID,
        "ownerEmailSha256": sha("owner@invalid.example"),
        "ownerSessionSha256": "c" * 64,
        "reviewReceiptSha256": receipt_sha,
        "rollbackPlanSha256": READER.ROLLBACK,
        "baselineSha": READER.BASELINE,
        "candidateSha": READER.CANDIDATE,
        "archiveSha256": READER.ARCHIVE,
    }
    otp_row = {
        "ticket_id": attempt["ticketId"],
        "ticket_id_sha256": sha(attempt["ticketId"]),
        "nonce_sha256": attempt["nonceSha256"],
        "owner_google_uid": UID,
        "owner_google_uid_sha256": sha(UID),
        "owner_auth_session_id": SESSION_ID,
        "owner_internal_user_id": INTERNAL_ID,
        "owner_email_sha256": attempt["ownerEmailSha256"],
        "owner_session_sha256": attempt["ownerSessionSha256"],
        "review_receipt_sha256": receipt_sha,
        "rollback_plan_sha256": READER.ROLLBACK,
        "baseline_sha": READER.BASELINE,
        "candidate_sha": READER.CANDIDATE,
        "archive_sha256": READER.ARCHIVE,
        "scope": "ISSUE1968_OPENAI_DEFAULT_OFF_CST_DEV",
        "issued_at": dt(NOW - 60_000),
        "expires_at": dt(NOW + 30_000),
        "attempt_used_at": dt(NOW - 1000),
        "attempt_sha256": sha(READER.canonical(attempt)),
    }
    owner_row = {
        "session_id": SESSION_ID,
        "user_id": UID,
        "session_created_at": dt(NOW - 120_000),
        "session_not_after": dt(NOW + 3_600_000),
        "auth_email": "owner@invalid.example",
        "email_confirmed_at": dt(NOW - 86_400_000),
        "deleted_at": None,
        "is_anonymous": False,
        "internal_user_id": INTERNAL_ID,
        "internal_email": "owner@invalid.example",
        "internal_role": "owner",
        "account_type": "internal",
        "internal_status": "active",
        "must_change_password": False,
        "google_provider_ids": ["google-provider-subject"],
    }
    database_row = {
        "current_user_name": READER.DB_ROLE,
        "session_user_name": READER.DB_ROLE,
        "database_name": "postgres",
        "server_version_num": 170000,
        "read_only": True,
        "can_login": True,
        "bypass_rls": False,
        "superuser": False,
        "can_create": False,
        "rls_enabled": True,
        "force_rls": True,
        "can_insert": False,
        "can_update": False,
        "can_delete": False,
        "can_truncate": False,
        "can_read_required": True,
    }
    request = {
        "kind": READER.REQUEST_KIND,
        "decisionSha256": "d" * 64,
        "otpAttemptSha256": otp_row["attempt_sha256"],
        "otpTicketIdSha256": otp_row["ticket_id_sha256"],
        "ownerSubjectSha256": otp_row["owner_google_uid_sha256"],
        "reviewReceiptSha256": receipt_sha,
        "baselineSha": READER.BASELINE,
        "candidateSha": READER.CANDIDATE,
        "archiveSha256": READER.ARCHIVE,
        "rollbackPlanSha256": READER.ROLLBACK,
    }
    review_row = {
        "receipt_sha256": receipt_sha,
        "receipt_claims_json": claims,
        "reviewer_spki_sha256": reviewer_pin,
        "signature_base64url": signature_text,
    }
    audit_readback = {
        "kind": READER.OPENCLAW_AUDIT_RESPONSE_KIND,
        "runId": REVIEW_RUN_ID,
        "executionId": REVIEW_EXECUTION_ID,
        "contextId": REVIEW_CONTEXT_ID,
        "createdAtMs": NOW - 6000,
        "agentId": "cst-engineering-reviewer",
        "agentPrincipalVerified": True,
        "agentDefinitionVerified": True,
        "runtimeKind": "gateway",
        "ingressKind": "gateway-client",
        "ingressState": "present",
        "coverageState": "unattributed",
        "contextSha256": "9" * 64,
    }
    return {
        "private": private, "public_pem": public_pem, "reviewer_pin": reviewer_pin,
        "claims": claims, "attempt": attempt, "otp_row": otp_row,
        "owner_row": owner_row, "database_row": database_row,
        "request": request, "review_row": review_row, "receipt_sha": receipt_sha,
        "audit_readback": audit_readback,
    }


class EvidenceReaderTests(unittest.TestCase):
    def setUp(self):
        self.f = make_fixture()

    def build(self, **overrides):
        args = {
            "request": self.f["request"],
            "database_row": self.f["database_row"],
            "otp_rows": [self.f["otp_row"]],
            "owner_rows": [self.f["owner_row"]],
            "review_rows": [self.f["review_row"]],
            "revocation_rows": [],
            "reviewer_public_key_pem": self.f["public_pem"],
            "reviewer_pin": self.f["reviewer_pin"],
            "expected_source_sha": SOURCE_SHA,
            "expected_source_bundle_sha": SOURCE_BUNDLE_SHA,
            "audit_context_reader": lambda req: self.f["audit_readback"],
            "now_ms": NOW,
        }
        args.update(overrides)
        return READER.build_evidence(**args)

    def denied(self, code, **overrides):
        with self.assertRaisesRegex(READER.EvidenceError, code):
            self.build(**overrides)


    def test_postgres_receipt_claim_constraint_matches_exact_reader_contract(self):
        schema_path = HERE / "issue1968-cstdev-schema-candidate-v2.sql"
        schema = schema_path.read_text(encoding="utf-8")
        arrays = re.findall(
            r"receipt_claims_json\\s*(?:\\?\\s*&|-)\\s*ARRAY\\[(.*?)\\]::text\\[\\]",
            schema, re.IGNORECASE | re.DOTALL
        )
        self.assertEqual(len(arrays), 2, "SQL must enforce both required and exact claim keys")
        for block in arrays:
            keys = set(re.findall(r"'([A-Za-z][A-Za-z0-9]*)'", block))
            self.assertEqual(keys, READER.REVIEW_CLAIMS_KEYS)
        for fragment in (
            "reviewedSignerSourcePr'='360'",
            "reviewBundleSha256' ~ '^[a-f0-9]{64}        result = self.build()
        self.assertEqual(result["kind"], READER.RESPONSE_KIND)
        self.assertTrue(result["otpAttemptPersisted"])
        self.assertTrue(result["otpAttemptConsumed"])
        self.assertTrue(result["ownerIdentityVerified"])
        self.assertTrue(result["ownerSessionMatched"])
        self.assertTrue(result["reviewReceiptSignatureVerified"])
        self.assertTrue(result["reviewerExecutionIdentityVerified"])
        self.assertEqual(result["reviewRunId"], REVIEW_RUN_ID)
        self.assertEqual(result["reviewExecutionId"], REVIEW_EXECUTION_ID)
        self.assertEqual(result["reviewContextId"], REVIEW_CONTEXT_ID)
        self.assertEqual(result["reviewedSignerSourcePr"], 360)
        self.assertEqual(result["reviewBundleSha256"], SOURCE_BUNDLE_SHA)
        self.assertEqual(result["reviewExecutionContextSha256"], "9" * 64)
        self.assertEqual(result["ownerRole"], "super_admin")
        self.assertEqual(result["reviewedSignerSourceSha"], SOURCE_SHA)
        self.assertEqual(result["reviewedCandidateSha"], READER.CANDIDATE)
        self.assertEqual(result["database"]["currentUser"], READER.DB_ROLE)
        self.assertNotIn("auth_email", result)
        self.assertNotIn("sessionToken", result)

    def test_unconsumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=None, attempt_sha256=None)
        self.denied("OTP_ATTEMPT_NOT_CONSUMED", otp_rows=[row])

    def test_duplicate_otp_reservation_is_denied(self):
        self.denied("OTP_RESERVATION_NOT_UNIQUE",
                    otp_rows=[self.f["otp_row"], self.f["otp_row"]])

    def test_attempt_digest_mismatch_is_denied(self):
        row = dict(self.f["otp_row"], attempt_sha256="0" * 64)
        self.denied("OTP_ATTEMPT_DIGEST_OR_OWNER_BINDING_MISMATCH", otp_rows=[row])

    def test_owner_session_swap_is_denied(self):
        owner = dict(self.f["owner_row"], session_id="66666666-6666-4666-8666-666666666666")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_must_have_linked_google_identity(self):
        owner = dict(self.f["owner_row"], google_provider_ids=[])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_internal_role_must_be_active_super_admin(self):
        owner = dict(self.f["owner_row"], internal_role="staff")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_email_must_match_auth_and_internal_profile(self):
        owner = dict(self.f["owner_row"], auth_email="different@invalid.example")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_expired_or_late_consumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=dt(NOW + 31_000))
        row["attempt_sha256"] = sha(READER.canonical(self.f["attempt"]))
        self.denied("OTP_CONSUMPTION_TIME_INVALID", otp_rows=[row])

    def test_invalid_reviewer_signature_is_denied(self):
        review = dict(self.f["review_row"], signature_base64url="A" * 86)
        envelope = {
            "kind": READER.REVIEW_RECEIPT_KIND,
            "claims": review["receipt_claims_json"],
            "reviewerSpkiSha256": review["reviewer_spki_sha256"],
            "signatureBase64url": review["signature_base64url"],
        }
        new_receipt_sha = sha(READER.canonical(envelope))
        review["receipt_sha256"] = new_receipt_sha
        otp = dict(self.f["otp_row"], review_receipt_sha256=new_receipt_sha)
        attempt = dict(self.f["attempt"], reviewReceiptSha256=new_receipt_sha)
        otp["attempt_sha256"] = sha(READER.canonical(attempt))
        request = dict(self.f["request"], reviewReceiptSha256=new_receipt_sha,
                       otpAttemptSha256=otp["attempt_sha256"])
        self.denied("REVIEW_RECEIPT_SIGNATURE_NOT_VERIFIED", request=request,
                    otp_rows=[otp], review_rows=[review])

    def test_reviewed_source_sha_must_match_exact_signer_source(self):
        claims = dict(self.f["claims"], reviewedSignerSourceSha="0" * 40)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_bundle_digest_must_match_exact_pinned_bundle(self):
        claims = dict(self.f["claims"], reviewBundleSha256="0" * 64)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_pr_number_must_be_exact(self):
        claims = dict(self.f["claims"], reviewedSignerSourcePr=361)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_native_execution_context_must_be_present(self):
        self.denied("OPENCLAW_AUDIT_READER_REQUIRED", audit_context_reader=None)

    def test_native_execution_must_match_exact_agent_run_and_context(self):
        bad = dict(self.f["audit_readback"], agentId="main")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_be_gateway_not_local_cli(self):
        bad = dict(self.f["audit_readback"], ingressKind="local-cli")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_match_execution_id(self):
        bad = dict(self.f["audit_readback"], executionId="88888888-8888-4888-8888-888888888888")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_context_must_be_recent(self):
        bad = dict(self.f["audit_readback"], createdAtMs=NOW - 31 * 24 * 60 * 60 * 1000)
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_revoked_review_receipt_is_denied(self):
        self.denied("REVIEW_RECEIPT_REVOKED",
                    revocation_rows=[{"receipt_sha256": self.f["receipt_sha"]}])

    def test_reader_role_must_be_read_only_with_force_rls(self):
        db = dict(self.f["database_row"], can_insert=True)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_reader_role_must_be_the_dedicated_login(self):
        db = dict(self.f["database_row"], current_user_name="postgres")
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_wrong_request_scope_is_denied(self):
        request = dict(self.f["request"], candidateSha="0" * 40)
        self.denied("REQUEST_SCOPE_MISMATCH", request=request)

    def test_api_attempt_readback_is_exact_hash_bound_and_minimal(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": self.f["otp_row"]["attempt_sha256"],
        }
        original = READER.read_evidence_from_database
        try:
            READER.read_evidence_from_database = lambda *a, **k: {"otpAttempt": self.f["attempt"]}
            result = READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )
        finally:
            READER.read_evidence_from_database = original
        self.assertEqual(result["kind"], READER.API_ATTEMPT_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["persistedNonceSha256"], self.f["attempt"]["nonceSha256"])
        self.assertNotIn("ownerGoogleUid", result)

    def test_api_attempt_readback_rejects_wrong_attempt_digest_before_database(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": "0" * 64,
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OTP_ATTEMPT_READBACK_DIGEST_MISMATCH"):
            READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )

    def test_owner_binding_reader_resolves_exact_supabase_internal_owner_id(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        result = READER.build_owner_binding(
            request, owner_rows=[self.f["owner_row"]], now_ms=NOW
        )
        self.assertEqual(result["kind"], READER.API_OWNER_BINDING_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["ownerInternalUserId"], INTERNAL_ID)
        self.assertEqual(result["ownerEmailSha256"], request["ownerEmailSha256"])
        self.assertNotIn("auth_email", result)

    def test_owner_binding_reader_rejects_duplicate_internal_profiles(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_AUTH_SESSION_NOT_UNIQUE"):
            READER.build_owner_binding(
                request, owner_rows=[self.f["owner_row"], self.f["owner_row"]], now_ms=NOW
            )

    def test_owner_binding_reader_rejects_inactive_or_wrong_email_profile(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], internal_status="disabled")
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_owner_binding_reader_rejects_expired_supabase_session(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], session_not_after=dt(NOW - 1))
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_receipt_digest_must_match_signed_envelope(self):
        review = dict(self.f["review_row"], receipt_sha256="0" * 64)
        self.denied("REVIEW_RECEIPT_DIGEST_MISMATCH", review_rows=[review])


if __name__ == "__main__":
    unittest.main(verbosity=2)
",
            "reviewExecutionId' ~ '^[!-~]{1,256}        result = self.build()
        self.assertEqual(result["kind"], READER.RESPONSE_KIND)
        self.assertTrue(result["otpAttemptPersisted"])
        self.assertTrue(result["otpAttemptConsumed"])
        self.assertTrue(result["ownerIdentityVerified"])
        self.assertTrue(result["ownerSessionMatched"])
        self.assertTrue(result["reviewReceiptSignatureVerified"])
        self.assertTrue(result["reviewerExecutionIdentityVerified"])
        self.assertEqual(result["reviewRunId"], REVIEW_RUN_ID)
        self.assertEqual(result["reviewExecutionId"], REVIEW_EXECUTION_ID)
        self.assertEqual(result["reviewContextId"], REVIEW_CONTEXT_ID)
        self.assertEqual(result["reviewedSignerSourcePr"], 360)
        self.assertEqual(result["reviewBundleSha256"], SOURCE_BUNDLE_SHA)
        self.assertEqual(result["reviewExecutionContextSha256"], "9" * 64)
        self.assertEqual(result["ownerRole"], "super_admin")
        self.assertEqual(result["reviewedSignerSourceSha"], SOURCE_SHA)
        self.assertEqual(result["reviewedCandidateSha"], READER.CANDIDATE)
        self.assertEqual(result["database"]["currentUser"], READER.DB_ROLE)
        self.assertNotIn("auth_email", result)
        self.assertNotIn("sessionToken", result)

    def test_unconsumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=None, attempt_sha256=None)
        self.denied("OTP_ATTEMPT_NOT_CONSUMED", otp_rows=[row])

    def test_duplicate_otp_reservation_is_denied(self):
        self.denied("OTP_RESERVATION_NOT_UNIQUE",
                    otp_rows=[self.f["otp_row"], self.f["otp_row"]])

    def test_attempt_digest_mismatch_is_denied(self):
        row = dict(self.f["otp_row"], attempt_sha256="0" * 64)
        self.denied("OTP_ATTEMPT_DIGEST_OR_OWNER_BINDING_MISMATCH", otp_rows=[row])

    def test_owner_session_swap_is_denied(self):
        owner = dict(self.f["owner_row"], session_id="66666666-6666-4666-8666-666666666666")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_must_have_linked_google_identity(self):
        owner = dict(self.f["owner_row"], google_provider_ids=[])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_internal_role_must_be_active_super_admin(self):
        owner = dict(self.f["owner_row"], internal_role="staff")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_email_must_match_auth_and_internal_profile(self):
        owner = dict(self.f["owner_row"], auth_email="different@invalid.example")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_expired_or_late_consumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=dt(NOW + 31_000))
        row["attempt_sha256"] = sha(READER.canonical(self.f["attempt"]))
        self.denied("OTP_CONSUMPTION_TIME_INVALID", otp_rows=[row])

    def test_invalid_reviewer_signature_is_denied(self):
        review = dict(self.f["review_row"], signature_base64url="A" * 86)
        envelope = {
            "kind": READER.REVIEW_RECEIPT_KIND,
            "claims": review["receipt_claims_json"],
            "reviewerSpkiSha256": review["reviewer_spki_sha256"],
            "signatureBase64url": review["signature_base64url"],
        }
        new_receipt_sha = sha(READER.canonical(envelope))
        review["receipt_sha256"] = new_receipt_sha
        otp = dict(self.f["otp_row"], review_receipt_sha256=new_receipt_sha)
        attempt = dict(self.f["attempt"], reviewReceiptSha256=new_receipt_sha)
        otp["attempt_sha256"] = sha(READER.canonical(attempt))
        request = dict(self.f["request"], reviewReceiptSha256=new_receipt_sha,
                       otpAttemptSha256=otp["attempt_sha256"])
        self.denied("REVIEW_RECEIPT_SIGNATURE_NOT_VERIFIED", request=request,
                    otp_rows=[otp], review_rows=[review])

    def test_reviewed_source_sha_must_match_exact_signer_source(self):
        claims = dict(self.f["claims"], reviewedSignerSourceSha="0" * 40)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_bundle_digest_must_match_exact_pinned_bundle(self):
        claims = dict(self.f["claims"], reviewBundleSha256="0" * 64)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_pr_number_must_be_exact(self):
        claims = dict(self.f["claims"], reviewedSignerSourcePr=361)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_native_execution_context_must_be_present(self):
        self.denied("OPENCLAW_AUDIT_READER_REQUIRED", audit_context_reader=None)

    def test_native_execution_must_match_exact_agent_run_and_context(self):
        bad = dict(self.f["audit_readback"], agentId="main")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_be_gateway_not_local_cli(self):
        bad = dict(self.f["audit_readback"], ingressKind="local-cli")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_match_execution_id(self):
        bad = dict(self.f["audit_readback"], executionId="88888888-8888-4888-8888-888888888888")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_context_must_be_recent(self):
        bad = dict(self.f["audit_readback"], createdAtMs=NOW - 31 * 24 * 60 * 60 * 1000)
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_revoked_review_receipt_is_denied(self):
        self.denied("REVIEW_RECEIPT_REVOKED",
                    revocation_rows=[{"receipt_sha256": self.f["receipt_sha"]}])

    def test_reader_role_must_be_read_only_with_force_rls(self):
        db = dict(self.f["database_row"], can_insert=True)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_reader_role_must_be_the_dedicated_login(self):
        db = dict(self.f["database_row"], current_user_name="postgres")
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_wrong_request_scope_is_denied(self):
        request = dict(self.f["request"], candidateSha="0" * 40)
        self.denied("REQUEST_SCOPE_MISMATCH", request=request)

    def test_api_attempt_readback_is_exact_hash_bound_and_minimal(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": self.f["otp_row"]["attempt_sha256"],
        }
        original = READER.read_evidence_from_database
        try:
            READER.read_evidence_from_database = lambda *a, **k: {"otpAttempt": self.f["attempt"]}
            result = READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )
        finally:
            READER.read_evidence_from_database = original
        self.assertEqual(result["kind"], READER.API_ATTEMPT_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["persistedNonceSha256"], self.f["attempt"]["nonceSha256"])
        self.assertNotIn("ownerGoogleUid", result)

    def test_api_attempt_readback_rejects_wrong_attempt_digest_before_database(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": "0" * 64,
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OTP_ATTEMPT_READBACK_DIGEST_MISMATCH"):
            READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )

    def test_owner_binding_reader_resolves_exact_supabase_internal_owner_id(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        result = READER.build_owner_binding(
            request, owner_rows=[self.f["owner_row"]], now_ms=NOW
        )
        self.assertEqual(result["kind"], READER.API_OWNER_BINDING_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["ownerInternalUserId"], INTERNAL_ID)
        self.assertEqual(result["ownerEmailSha256"], request["ownerEmailSha256"])
        self.assertNotIn("auth_email", result)

    def test_owner_binding_reader_rejects_duplicate_internal_profiles(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_AUTH_SESSION_NOT_UNIQUE"):
            READER.build_owner_binding(
                request, owner_rows=[self.f["owner_row"], self.f["owner_row"]], now_ms=NOW
            )

    def test_owner_binding_reader_rejects_inactive_or_wrong_email_profile(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], internal_status="disabled")
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_owner_binding_reader_rejects_expired_supabase_session(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], session_not_after=dt(NOW - 1))
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_receipt_digest_must_match_signed_envelope(self):
        review = dict(self.f["review_row"], receipt_sha256="0" * 64)
        self.denied("REVIEW_RECEIPT_DIGEST_MISMATCH", review_rows=[review])


if __name__ == "__main__":
    unittest.main(verbosity=2)
",
            "reviewContextId' ~ '^[!-~]{1,256}        result = self.build()
        self.assertEqual(result["kind"], READER.RESPONSE_KIND)
        self.assertTrue(result["otpAttemptPersisted"])
        self.assertTrue(result["otpAttemptConsumed"])
        self.assertTrue(result["ownerIdentityVerified"])
        self.assertTrue(result["ownerSessionMatched"])
        self.assertTrue(result["reviewReceiptSignatureVerified"])
        self.assertTrue(result["reviewerExecutionIdentityVerified"])
        self.assertEqual(result["reviewRunId"], REVIEW_RUN_ID)
        self.assertEqual(result["reviewExecutionId"], REVIEW_EXECUTION_ID)
        self.assertEqual(result["reviewContextId"], REVIEW_CONTEXT_ID)
        self.assertEqual(result["reviewedSignerSourcePr"], 360)
        self.assertEqual(result["reviewBundleSha256"], SOURCE_BUNDLE_SHA)
        self.assertEqual(result["reviewExecutionContextSha256"], "9" * 64)
        self.assertEqual(result["ownerRole"], "super_admin")
        self.assertEqual(result["reviewedSignerSourceSha"], SOURCE_SHA)
        self.assertEqual(result["reviewedCandidateSha"], READER.CANDIDATE)
        self.assertEqual(result["database"]["currentUser"], READER.DB_ROLE)
        self.assertNotIn("auth_email", result)
        self.assertNotIn("sessionToken", result)

    def test_unconsumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=None, attempt_sha256=None)
        self.denied("OTP_ATTEMPT_NOT_CONSUMED", otp_rows=[row])

    def test_duplicate_otp_reservation_is_denied(self):
        self.denied("OTP_RESERVATION_NOT_UNIQUE",
                    otp_rows=[self.f["otp_row"], self.f["otp_row"]])

    def test_attempt_digest_mismatch_is_denied(self):
        row = dict(self.f["otp_row"], attempt_sha256="0" * 64)
        self.denied("OTP_ATTEMPT_DIGEST_OR_OWNER_BINDING_MISMATCH", otp_rows=[row])

    def test_owner_session_swap_is_denied(self):
        owner = dict(self.f["owner_row"], session_id="66666666-6666-4666-8666-666666666666")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_must_have_linked_google_identity(self):
        owner = dict(self.f["owner_row"], google_provider_ids=[])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_internal_role_must_be_active_super_admin(self):
        owner = dict(self.f["owner_row"], internal_role="staff")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_email_must_match_auth_and_internal_profile(self):
        owner = dict(self.f["owner_row"], auth_email="different@invalid.example")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_expired_or_late_consumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=dt(NOW + 31_000))
        row["attempt_sha256"] = sha(READER.canonical(self.f["attempt"]))
        self.denied("OTP_CONSUMPTION_TIME_INVALID", otp_rows=[row])

    def test_invalid_reviewer_signature_is_denied(self):
        review = dict(self.f["review_row"], signature_base64url="A" * 86)
        envelope = {
            "kind": READER.REVIEW_RECEIPT_KIND,
            "claims": review["receipt_claims_json"],
            "reviewerSpkiSha256": review["reviewer_spki_sha256"],
            "signatureBase64url": review["signature_base64url"],
        }
        new_receipt_sha = sha(READER.canonical(envelope))
        review["receipt_sha256"] = new_receipt_sha
        otp = dict(self.f["otp_row"], review_receipt_sha256=new_receipt_sha)
        attempt = dict(self.f["attempt"], reviewReceiptSha256=new_receipt_sha)
        otp["attempt_sha256"] = sha(READER.canonical(attempt))
        request = dict(self.f["request"], reviewReceiptSha256=new_receipt_sha,
                       otpAttemptSha256=otp["attempt_sha256"])
        self.denied("REVIEW_RECEIPT_SIGNATURE_NOT_VERIFIED", request=request,
                    otp_rows=[otp], review_rows=[review])

    def test_reviewed_source_sha_must_match_exact_signer_source(self):
        claims = dict(self.f["claims"], reviewedSignerSourceSha="0" * 40)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_bundle_digest_must_match_exact_pinned_bundle(self):
        claims = dict(self.f["claims"], reviewBundleSha256="0" * 64)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_pr_number_must_be_exact(self):
        claims = dict(self.f["claims"], reviewedSignerSourcePr=361)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_native_execution_context_must_be_present(self):
        self.denied("OPENCLAW_AUDIT_READER_REQUIRED", audit_context_reader=None)

    def test_native_execution_must_match_exact_agent_run_and_context(self):
        bad = dict(self.f["audit_readback"], agentId="main")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_be_gateway_not_local_cli(self):
        bad = dict(self.f["audit_readback"], ingressKind="local-cli")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_match_execution_id(self):
        bad = dict(self.f["audit_readback"], executionId="88888888-8888-4888-8888-888888888888")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_context_must_be_recent(self):
        bad = dict(self.f["audit_readback"], createdAtMs=NOW - 31 * 24 * 60 * 60 * 1000)
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_revoked_review_receipt_is_denied(self):
        self.denied("REVIEW_RECEIPT_REVOKED",
                    revocation_rows=[{"receipt_sha256": self.f["receipt_sha"]}])

    def test_reader_role_must_be_read_only_with_force_rls(self):
        db = dict(self.f["database_row"], can_insert=True)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_reader_role_must_be_the_dedicated_login(self):
        db = dict(self.f["database_row"], current_user_name="postgres")
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_wrong_request_scope_is_denied(self):
        request = dict(self.f["request"], candidateSha="0" * 40)
        self.denied("REQUEST_SCOPE_MISMATCH", request=request)

    def test_api_attempt_readback_is_exact_hash_bound_and_minimal(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": self.f["otp_row"]["attempt_sha256"],
        }
        original = READER.read_evidence_from_database
        try:
            READER.read_evidence_from_database = lambda *a, **k: {"otpAttempt": self.f["attempt"]}
            result = READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )
        finally:
            READER.read_evidence_from_database = original
        self.assertEqual(result["kind"], READER.API_ATTEMPT_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["persistedNonceSha256"], self.f["attempt"]["nonceSha256"])
        self.assertNotIn("ownerGoogleUid", result)

    def test_api_attempt_readback_rejects_wrong_attempt_digest_before_database(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": "0" * 64,
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OTP_ATTEMPT_READBACK_DIGEST_MISMATCH"):
            READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )

    def test_owner_binding_reader_resolves_exact_supabase_internal_owner_id(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        result = READER.build_owner_binding(
            request, owner_rows=[self.f["owner_row"]], now_ms=NOW
        )
        self.assertEqual(result["kind"], READER.API_OWNER_BINDING_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["ownerInternalUserId"], INTERNAL_ID)
        self.assertEqual(result["ownerEmailSha256"], request["ownerEmailSha256"])
        self.assertNotIn("auth_email", result)

    def test_owner_binding_reader_rejects_duplicate_internal_profiles(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_AUTH_SESSION_NOT_UNIQUE"):
            READER.build_owner_binding(
                request, owner_rows=[self.f["owner_row"], self.f["owner_row"]], now_ms=NOW
            )

    def test_owner_binding_reader_rejects_inactive_or_wrong_email_profile(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], internal_status="disabled")
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_owner_binding_reader_rejects_expired_supabase_session(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], session_not_after=dt(NOW - 1))
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_receipt_digest_must_match_signed_envelope(self):
        review = dict(self.f["review_row"], receipt_sha256="0" * 64)
        self.denied("REVIEW_RECEIPT_DIGEST_MISMATCH", review_rows=[review])


if __name__ == "__main__":
    unittest.main(verbosity=2)
",
        ):
            self.assertIn(fragment, schema)

    def test_valid_evidence_binds_owner_otp_review_and_database(self):
        result = self.build()
        self.assertEqual(result["kind"], READER.RESPONSE_KIND)
        self.assertTrue(result["otpAttemptPersisted"])
        self.assertTrue(result["otpAttemptConsumed"])
        self.assertTrue(result["ownerIdentityVerified"])
        self.assertTrue(result["ownerSessionMatched"])
        self.assertTrue(result["reviewReceiptSignatureVerified"])
        self.assertTrue(result["reviewerExecutionIdentityVerified"])
        self.assertEqual(result["reviewRunId"], REVIEW_RUN_ID)
        self.assertEqual(result["reviewExecutionId"], REVIEW_EXECUTION_ID)
        self.assertEqual(result["reviewContextId"], REVIEW_CONTEXT_ID)
        self.assertEqual(result["reviewedSignerSourcePr"], 360)
        self.assertEqual(result["reviewBundleSha256"], SOURCE_BUNDLE_SHA)
        self.assertEqual(result["reviewExecutionContextSha256"], "9" * 64)
        self.assertEqual(result["ownerRole"], "super_admin")
        self.assertEqual(result["reviewedSignerSourceSha"], SOURCE_SHA)
        self.assertEqual(result["reviewedCandidateSha"], READER.CANDIDATE)
        self.assertEqual(result["database"]["currentUser"], READER.DB_ROLE)
        self.assertNotIn("auth_email", result)
        self.assertNotIn("sessionToken", result)

    def test_unconsumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=None, attempt_sha256=None)
        self.denied("OTP_ATTEMPT_NOT_CONSUMED", otp_rows=[row])

    def test_duplicate_otp_reservation_is_denied(self):
        self.denied("OTP_RESERVATION_NOT_UNIQUE",
                    otp_rows=[self.f["otp_row"], self.f["otp_row"]])

    def test_attempt_digest_mismatch_is_denied(self):
        row = dict(self.f["otp_row"], attempt_sha256="0" * 64)
        self.denied("OTP_ATTEMPT_DIGEST_OR_OWNER_BINDING_MISMATCH", otp_rows=[row])

    def test_owner_session_swap_is_denied(self):
        owner = dict(self.f["owner_row"], session_id="66666666-6666-4666-8666-666666666666")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_must_have_linked_google_identity(self):
        owner = dict(self.f["owner_row"], google_provider_ids=[])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_internal_role_must_be_active_super_admin(self):
        owner = dict(self.f["owner_row"], internal_role="staff")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_email_must_match_auth_and_internal_profile(self):
        owner = dict(self.f["owner_row"], auth_email="different@invalid.example")
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_expired_or_late_consumed_otp_is_denied(self):
        row = dict(self.f["otp_row"], attempt_used_at=dt(NOW + 31_000))
        row["attempt_sha256"] = sha(READER.canonical(self.f["attempt"]))
        self.denied("OTP_CONSUMPTION_TIME_INVALID", otp_rows=[row])

    def test_invalid_reviewer_signature_is_denied(self):
        review = dict(self.f["review_row"], signature_base64url="A" * 86)
        envelope = {
            "kind": READER.REVIEW_RECEIPT_KIND,
            "claims": review["receipt_claims_json"],
            "reviewerSpkiSha256": review["reviewer_spki_sha256"],
            "signatureBase64url": review["signature_base64url"],
        }
        new_receipt_sha = sha(READER.canonical(envelope))
        review["receipt_sha256"] = new_receipt_sha
        otp = dict(self.f["otp_row"], review_receipt_sha256=new_receipt_sha)
        attempt = dict(self.f["attempt"], reviewReceiptSha256=new_receipt_sha)
        otp["attempt_sha256"] = sha(READER.canonical(attempt))
        request = dict(self.f["request"], reviewReceiptSha256=new_receipt_sha,
                       otpAttemptSha256=otp["attempt_sha256"])
        self.denied("REVIEW_RECEIPT_SIGNATURE_NOT_VERIFIED", request=request,
                    otp_rows=[otp], review_rows=[review])

    def test_reviewed_source_sha_must_match_exact_signer_source(self):
        claims = dict(self.f["claims"], reviewedSignerSourceSha="0" * 40)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_bundle_digest_must_match_exact_pinned_bundle(self):
        claims = dict(self.f["claims"], reviewBundleSha256="0" * 64)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_review_pr_number_must_be_exact(self):
        claims = dict(self.f["claims"], reviewedSignerSourcePr=361)
        review = dict(self.f["review_row"], receipt_claims_json=claims)
        self.denied("REVIEW_RECEIPT_SCOPE_OR_PROVENANCE_INVALID", review_rows=[review])

    def test_native_execution_context_must_be_present(self):
        self.denied("OPENCLAW_AUDIT_READER_REQUIRED", audit_context_reader=None)

    def test_native_execution_must_match_exact_agent_run_and_context(self):
        bad = dict(self.f["audit_readback"], agentId="main")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_be_gateway_not_local_cli(self):
        bad = dict(self.f["audit_readback"], ingressKind="local-cli")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_match_execution_id(self):
        bad = dict(self.f["audit_readback"], executionId="88888888-8888-4888-8888-888888888888")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_context_must_be_recent(self):
        bad = dict(self.f["audit_readback"], createdAtMs=NOW - 31 * 24 * 60 * 60 * 1000)
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_revoked_review_receipt_is_denied(self):
        self.denied("REVIEW_RECEIPT_REVOKED",
                    revocation_rows=[{"receipt_sha256": self.f["receipt_sha"]}])

    def test_reader_role_must_be_read_only_with_force_rls(self):
        db = dict(self.f["database_row"], can_insert=True)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_reader_role_must_be_the_dedicated_login(self):
        db = dict(self.f["database_row"], current_user_name="postgres")
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_wrong_request_scope_is_denied(self):
        request = dict(self.f["request"], candidateSha="0" * 40)
        self.denied("REQUEST_SCOPE_MISMATCH", request=request)

    def test_api_attempt_readback_is_exact_hash_bound_and_minimal(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": self.f["otp_row"]["attempt_sha256"],
        }
        original = READER.read_evidence_from_database
        try:
            READER.read_evidence_from_database = lambda *a, **k: {"otpAttempt": self.f["attempt"]}
            result = READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )
        finally:
            READER.read_evidence_from_database = original
        self.assertEqual(result["kind"], READER.API_ATTEMPT_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["persistedNonceSha256"], self.f["attempt"]["nonceSha256"])
        self.assertNotIn("ownerGoogleUid", result)

    def test_api_attempt_readback_rejects_wrong_attempt_digest_before_database(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": "0" * 64,
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OTP_ATTEMPT_READBACK_DIGEST_MISMATCH"):
            READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"]
            )

    def test_owner_binding_reader_resolves_exact_supabase_internal_owner_id(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        result = READER.build_owner_binding(
            request, owner_rows=[self.f["owner_row"]], now_ms=NOW
        )
        self.assertEqual(result["kind"], READER.API_OWNER_BINDING_RESPONSE_KIND)
        self.assertTrue(result["matched"])
        self.assertTrue(result["verifiedDistinctReader"])
        self.assertEqual(result["ownerInternalUserId"], INTERNAL_ID)
        self.assertEqual(result["ownerEmailSha256"], request["ownerEmailSha256"])
        self.assertNotIn("auth_email", result)

    def test_owner_binding_reader_rejects_duplicate_internal_profiles(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_AUTH_SESSION_NOT_UNIQUE"):
            READER.build_owner_binding(
                request, owner_rows=[self.f["owner_row"], self.f["owner_row"]], now_ms=NOW
            )

    def test_owner_binding_reader_rejects_inactive_or_wrong_email_profile(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], internal_status="disabled")
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_owner_binding_reader_rejects_expired_supabase_session(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], session_not_after=dt(NOW - 1))
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_receipt_digest_must_match_signed_envelope(self):
        review = dict(self.f["review_row"], receipt_sha256="0" * 64)
        self.denied("REVIEW_RECEIPT_DIGEST_MISMATCH", review_rows=[review])


if __name__ == "__main__":
    unittest.main(verbosity=2)
