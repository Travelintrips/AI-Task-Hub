#!/usr/bin/env python3
from __future__ import annotations

import base64
import copy
import hashlib
import importlib.util
import unittest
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
        "google_identities": [{"userId": UID, "provider": "google", "providerId": "google-provider-subject"}],
    }
    database_row = {
        "current_user_name": READER.DB_ROLE,
        "session_user_name": READER.DB_LOGIN_ROLE,
        "database_name": "postgres",
        "server_version_num": 170000,
        "read_only": True,
        "can_login": False,
        "session_user_can_login": True,
        "session_user_bypass_rls": False,
        "session_user_superuser": False,
        "bypass_rls": False,
        "superuser": False,
        "can_create": False,
        "can_read_auth_direct": False,
        "rls_enabled": True,
        "force_rls": True,
        "can_insert": False,
        "can_update": False,
        "can_delete": False,
        "can_truncate": False,
        "can_read_required": True,
        "evidence_role_inherit": False,
        "session_user_inherit": False,
        "exact_role_membership": True,
        "reader_grants_exact": True,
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
        "runtimeInstanceKind": "embedded",
        "gatewayTrustDomainKind": "gateway-cell",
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

    def test_independent_authority_wrong_code_burn_cannot_sign(self):
        import os, tempfile
        with tempfile.TemporaryDirectory() as td:
            os.chmod(td,0o700)
            mail=[]
            authority=READER.OwnerOtpAuthority(td,owner_uid=UID,
                send_otp=lambda email,otp: mail.append((email,otp)) or True)
            initial=dict(self.f["otp_row"],attempt_used_at=None,attempt_sha256=None)
            issued=self.build(otp_rows=[initial],phase="issued",now_ms=NOW-2000)
            response=authority.issue(issued,now_ms=NOW-2000)
            self.assertEqual(response,{"kind":READER.API_ISSUE_RESPONSE_KIND,"delivered":True,
                                      "otpAttemptSha256":self.f["request"]["otpAttemptSha256"]})
            self.assertEqual(mail[0][0],"owner@invalid.example")
            used=self.build()
            with self.assertRaisesRegex(READER.EvidenceError,"OTP_WRONG_ATTEMPT_BURNED"):
                authority.verify(used,str((int(mail[0][1])+1)%100000000).zfill(8),now_ms=NOW)
            with self.assertRaisesRegex(READER.EvidenceError,"OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED"):
                authority.attest(used,now_ms=NOW)
            reopened=READER.OwnerOtpAuthority(td,owner_uid=UID,send_otp=lambda *_:False)
            with self.assertRaisesRegex(READER.EvidenceError,"OTP_AUTHORITY_NOT_ISSUED_OR_ALREADY_BURNED"):
                reopened.verify(used,mail[0][1],now_ms=NOW)

    def test_actual_reader_authority_and_signer_cross_service_contract(self):
        import os, tempfile
        from unittest.mock import patch
        spec=importlib.util.spec_from_file_location("issue1968_signer_contract",HERE/"issue1968-ed25519-signer.py")
        signer=importlib.util.module_from_spec(spec);spec.loader.exec_module(signer)
        with tempfile.TemporaryDirectory() as td, tempfile.TemporaryDirectory() as signing_dir:
            os.chmod(td,0o700);os.chmod(signing_dir,0o700)
            mail=[]
            authority=READER.OwnerOtpAuthority(td,owner_uid=UID,send_otp=lambda email,otp: mail.append((email,otp)) or True)
            initial=dict(self.f["otp_row"],attempt_used_at=None,attempt_sha256=None)
            authority.issue(self.build(otp_rows=[initial],phase="issued",now_ms=NOW-2000),now_ms=NOW-2000)
            private=Ed25519PrivateKey.generate()
            pin=sha(private.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo))
            decision={"kind":"ISSUE1968_OWNER_DEV_DECISION_V1","issue":1968,"environment":"CST-DEV",
                "action":signer.ACTION,"decision":signer.DECISION,"baselineSha":signer.BASELINE,
                "candidateSha":signer.CANDIDATE,"archiveSha256":signer.ARCHIVE,"rollbackPlanSha256":signer.ROLLBACK,
                "issuedAtMs":NOW,"otpAttemptSha256":self.f["request"]["otpAttemptSha256"],
                "otpTicketIdSha256":self.f["request"]["otpTicketIdSha256"],
                "ownerSubjectSha256":self.f["request"]["ownerSubjectSha256"],
                "reviewReceiptSha256":self.f["receipt_sha"]}
            raw=signer.PURPOSE+signer.canonical(decision)
            req={"kind":signer.REQ_KIND,"decisionSha256":sha(signer.canonical(decision)),
                 "signerSpkiSha256":pin,"signingBytes":base64.urlsafe_b64encode(raw).decode().rstrip("=")}
            def actual_reader(request):
                return authority.attest(self.build(request=request),now_ms=NOW)
            with patch.dict(os.environ,{"CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA":SOURCE_SHA}):
                # Even an exact persisted attempt + real review proof is not sufficient.
                with self.assertRaisesRegex(READER.EvidenceError,"OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED"):
                    signer.process_sign_request(req,private_key=private,pin=pin,evidence_reader=actual_reader,
                        state_dir=signing_dir,activation_expires_at_ms=NOW+60_000,now_ms=NOW)
                self.assertEqual(list(__import__("pathlib").Path(signing_dir).iterdir()),[])
                authority.verify(self.build(),mail[0][1],now_ms=NOW)
                result=signer.process_sign_request(req,private_key=private,pin=pin,evidence_reader=actual_reader,
                    state_dir=signing_dir,activation_expires_at_ms=NOW+60_000,now_ms=NOW)
                private.public_key().verify(base64.urlsafe_b64decode(result["signatureBase64url"]+"=="),raw)
                self.assertEqual(result["decisionSha256"],req["decisionSha256"])

    def test_postgres_receipt_claim_constraint_matches_exact_reader_contract(self):
        schema = (HERE / "issue1968-cstdev-schema-candidate-v2.sql").read_text(encoding="utf-8")
        for marker in ("receipt_claims_json ?& ARRAY[", "receipt_claims_json - ARRAY["):
            self.assertIn(marker, schema)
            block = schema.split(marker, 1)[1].split("]::text[]", 1)[0]
            keys = set(block.split("'")[1::2])
            self.assertEqual(keys, READER.REVIEW_CLAIMS_KEYS)
        self.assertIn("review_run_id text NOT NULL UNIQUE", schema)
        self.assertNotIn("review_run_id uuid NOT NULL UNIQUE", schema)
        self.assertNotIn("{1,256}", schema)
        self.assertIn("reviewRunId'=review_run_id", schema)
        self.assertNotIn("reviewRunId'=review_run_id::text", schema)
        for fragment in (
            "AND receipt_claims_json->>'reviewedSignerSourcePr'='360'",
            "AND receipt_claims_json->>'reviewBundleSha256' ~",
            "AND char_length(receipt_claims_json->>'reviewExecutionId') BETWEEN 1 AND 256",
            "AND receipt_claims_json->>'reviewExecutionId' !~ '[^!-~]'",
            "AND char_length(receipt_claims_json->>'reviewContextId') BETWEEN 1 AND 256",
            "AND receipt_claims_json->>'reviewContextId' !~ '[^!-~]'",

        ):
            self.assertIn(fragment, schema)

    def test_valid_evidence_binds_owner_otp_review_and_database(self):
        result = self.build()
        self.assertEqual(result["kind"], READER.RESPONSE_KIND)
        self.assertTrue(result["otpAttemptPersisted"])
        self.assertTrue(result["otpAttemptConsumed"])
        self.assertEqual(result["otpAttemptSha256"], self.f["otp_row"]["attempt_sha256"])
        self.assertNotIn("otpAttempt", result)
        self.assertEqual(set(result), {
            "kind","verifiedAtMs","decisionSha256","otpAttemptSha256",
            "otpAttemptPersisted","otpAttemptConsumed","otpIssuedAtMs",
            "otpExpiresAtMs","otpConsumedAtMs","otpTicketIdSha256",
            "ownerSubjectSha256","ownerRole","ownerIdentityVerified",
            "ownerSessionMatched","reviewReceiptSha256","reviewReceiptPersisted",
            "reviewReceiptSignatureVerified","reviewerAgent","executorAgent",
            "reviewerDistinctFromExecutor","reviewedSignerSourceSha",
            "reviewedBaselineSha","reviewedCandidateSha","reviewedArchiveSha256",
            "reviewedRollbackPlanSha256","database",
        })
        self.assertTrue(result["ownerIdentityVerified"])
        self.assertTrue(result["ownerSessionMatched"])
        self.assertTrue(result["reviewReceiptSignatureVerified"])
        self.assertNotIn("reviewerExecutionIdentityVerified", result)
        self.assertNotIn("reviewRunId", result)
        self.assertNotIn("reviewExecutionId", result)
        self.assertNotIn("reviewContextId", result)
        self.assertNotIn("reviewBundleSha256", result)
        self.assertNotIn("reviewExecutionContextSha256", result)
        self.assertEqual(result["reviewReceiptSha256"], self.f["review_row"]["receipt_sha256"])
        self.assertEqual(result["reviewedSignerSourceSha"], SOURCE_SHA)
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
        owner = dict(self.f["owner_row"], google_identities=[])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_google_identity_must_bind_exact_supabase_user_id(self):
        owner = dict(self.f["owner_row"], google_identities=[
            {"userId": "22222222-2222-4222-8222-222222222222",
             "provider": "google", "providerId": "google-provider-subject"}
        ])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_google_identity_must_use_google_provider(self):
        owner = dict(self.f["owner_row"], google_identities=[
            {"userId": UID, "provider": "github", "providerId": "google-provider-subject"}
        ])
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

    def test_owner_google_identity_must_have_exact_provider_subject(self):
        owner = dict(self.f["owner_row"], google_identities=[
            {"userId": UID, "provider": "google", "providerId": ""}
        ])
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

    def test_native_execution_must_be_embedded_openclaw_runtime(self):
        bad = dict(self.f["audit_readback"], runtimeInstanceKind="gateway")
        self.denied("OPENCLAW_AUDIT_EXECUTION_IDENTITY_MISMATCH",
                    audit_context_reader=lambda req: bad)

    def test_native_execution_must_use_gateway_trust_domain(self):
        bad = dict(self.f["audit_readback"], gatewayTrustDomainKind="local-runtime")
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

    def test_reader_role_must_not_have_direct_auth_access(self):
        for value in (True, None):
            with self.subTest(can_read_auth_direct=value):
                db = dict(self.f["database_row"], can_read_auth_direct=value)
                self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_database_facts_sql_explicitly_checks_auth_tables(self):
        self.assertIn("n.nspname='auth'", READER.DB_FACTS_SQL)
        for relation in ("users", "sessions", "identities"):
            with self.subTest(relation=relation):
                self.assertIn("'" + relation + "'", READER.DB_FACTS_SQL)
        self.assertIn("AS can_read_auth_direct", READER.DB_FACTS_SQL)
        self.assertIn("FROM pg_auth_members", READER.DB_FACTS_SQL)
        self.assertIn("AS exact_role_membership", READER.DB_FACTS_SQL)
        self.assertIn("AS reader_grants_exact", READER.DB_FACTS_SQL)
        self.assertIn("has_column_privilege", READER.DB_FACTS_SQL)
        self.assertIn("has_database_privilege", READER.DB_FACTS_SQL)
        self.assertIn("has_sequence_privilege", READER.DB_FACTS_SQL)
        self.assertIn("has_table_privilege(session_user", READER.DB_FACTS_SQL)
        self.assertIn("has_schema_privilege(session_user,'auth','USAGE')", READER.DB_FACTS_SQL)
        self.assertIn("prosecdef IS TRUE", READER.DB_FACTS_SQL)
        self.assertIn("'REFERENCES'", READER.DB_FACTS_SQL)
        self.assertIn("'TRIGGER'", READER.DB_FACTS_SQL)

    def test_login_to_no_login_role_membership_must_be_exact(self):
        db = dict(self.f["database_row"], exact_role_membership=False)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_reader_role_must_not_have_extra_memberships_or_grants(self):
        db = dict(self.f["database_row"], reader_grants_exact=False)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_evidence_and_login_roles_must_be_noinherit(self):
        for key in ("evidence_role_inherit", "session_user_inherit"):
            db = dict(self.f["database_row"], **{key: True})
            self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_signer_peer_uid_resolves_only_the_dedicated_static_account(self):
        account = type("Account", (), {"pw_name": "cst1968-signer", "pw_uid": 12345})()
        self.assertEqual(READER.resolve_signer_uid("cst1968-signer", lookup=lambda name: account), 12345)

    def test_signer_peer_uid_rejects_dynamic_or_unpinned_identity(self):
        for configured in ("dynamic", "12345", "gpt02-issuer-reader", ""):
            with self.subTest(configured=configured):
                with self.assertRaisesRegex(READER.EvidenceError, "SIGNER_PEER_CONFIGURATION_REQUIRED"):
                    READER.resolve_signer_uid(configured, lookup=lambda name: None)

    def test_reader_role_must_be_the_dedicated_login(self):
        db = dict(self.f["database_row"], current_user_name="postgres")
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_database_session_user_must_be_separate_login_principal(self):
        db = dict(self.f["database_row"], session_user_name=READER.DB_ROLE)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_effective_evidence_role_must_remain_nologin(self):
        db = dict(self.f["database_row"], can_login=True)
        self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_login_principal_must_not_bypass_rls_or_be_superuser(self):
        for key in ("session_user_bypass_rls", "session_user_superuser"):
            with self.subTest(key=key):
                db = dict(self.f["database_row"], **{key: True})
                self.denied("DATABASE_LEAST_PRIVILEGE_OR_RLS_REQUIRED", database_row=db)

    def test_schema_candidate_uses_login_to_no_login_membership_and_owner_auth_helper(self):
        schema = (HERE / "issue1968-cstdev-schema-candidate-v2.sql").read_text(encoding="utf-8")
        self.assertIn("CREATE ROLE issue1968_evidence_reader_login NOLOGIN", schema)
        self.assertIn("GRANT issue1968_signer_evidence_reader TO issue1968_evidence_reader_login", schema)
        self.assertIn("WITH ADMIN FALSE, INHERIT FALSE, SET TRUE", schema)
        self.assertIn("SECURITY DEFINER", schema)
        self.assertIn("SET search_path = pg_catalog, ai_platform, auth", schema)
        self.assertIn("i.user_id=u.id AND i.provider='google'", schema)
        self.assertIn("s.not_after IS NOT NULL AND s.not_after>clock_timestamp()", schema)
        self.assertIn("lower(btrim(iu.email))=lower(btrim(u.email))", schema)
        self.assertIn("u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL", schema)
        self.assertIn("REVOKE ALL ON FUNCTION ai_platform.issue1968_read_owner_auth_binding", schema)
        self.assertNotIn("GRANT USAGE ON SCHEMA auth TO issue1968_signer_evidence_reader", schema)
        self.assertNotIn("TO issue1968_signer_evidence_reader;", schema.split("ON auth.sessions", 1)[-1].split("CREATE POLICY", 1)[0])

    def test_evidence_reader_service_pins_static_signer_identity(self):
        unit = (HERE / "issue1968-evidence-reader-dev.service.candidate").read_text(encoding="utf-8")
        self.assertIn("Environment=CST_DEV_ISSUE1968_ALLOWED_SIGNER_UID=cst1968-signer", unit)
        self.assertNotIn("ALLOWED_SIGNER_UID=dynamic", unit)

    def test_evidence_connection_switches_to_no_login_role(self):
        class Connection:
            def __init__(self):
                self.statements = []

            def execute(self, statement):
                self.statements.append(statement)

        conn = Connection()
        READER.set_evidence_role(conn)
        self.assertEqual(
            conn.statements,
            ["SET ROLE issue1968_signer_evidence_reader"],
        )

    def test_wrong_request_scope_is_denied(self):
        request = dict(self.f["request"], candidateSha="0" * 40)
        self.denied("REQUEST_SCOPE_MISMATCH", request=request)

    def test_api_attempt_readback_is_exact_hash_bound_and_minimal(self):
        request = {
            "kind": READER.API_ATTEMPT_REQUEST_KIND,
            "attempt": self.f["attempt"],
            "attemptSha256": self.f["otp_row"]["attempt_sha256"],
            "otp": "18374629",
        }
        original = READER.read_evidence_from_database
        try:
            READER.read_evidence_from_database = lambda *a, **k: {
                "otpAttemptSha256": self.f["otp_row"]["attempt_sha256"],
                "otpTicketIdSha256": self.f["otp_row"]["ticket_id_sha256"],
                "ownerSubjectSha256": self.f["otp_row"]["owner_google_uid_sha256"],
                "reviewReceiptSha256": self.f["receipt_sha"],
            }
            result = READER.read_attempt_readback(
                request, conninfo="synthetic-only", reviewer_public_key_pem=self.f["public_pem"],
                reviewer_pin=self.f["reviewer_pin"], expected_source_sha=SOURCE_SHA,
                expected_source_bundle_sha=SOURCE_BUNDLE_SHA,
                audit_context_reader=lambda req: self.f["audit_readback"],
                authority=__import__("types").SimpleNamespace(verify=lambda e,otp: NOW if otp=="18374629" else READER.deny("OTP_WRONG_ATTEMPT_BURNED"))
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
            "otp": "18374629",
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

    def test_owner_binding_reader_rejects_missing_supabase_session_expiry(self):
        request = {
            "kind": READER.API_OWNER_BINDING_REQUEST_KIND,
            "ownerGoogleUid": UID,
            "ownerAuthSessionId": SESSION_ID,
            "ownerEmailSha256": self.f["attempt"]["ownerEmailSha256"],
        }
        owner = dict(self.f["owner_row"], session_not_after=None)
        with self.assertRaisesRegex(READER.EvidenceError, "OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID"):
            READER.build_owner_binding(request, owner_rows=[owner], now_ms=NOW)

    def test_build_evidence_rejects_missing_supabase_session_expiry(self):
        owner = dict(self.f["owner_row"], session_not_after=None)
        self.denied("OWNER_GOOGLE_SESSION_OR_SUPER_ADMIN_BINDING_INVALID", owner_rows=[owner])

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
