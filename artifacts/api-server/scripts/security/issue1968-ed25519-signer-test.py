#!/usr/bin/env python3
from __future__ import annotations
import base64, hashlib, json, os, stat, tempfile, unittest
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
import importlib.util
from pathlib import Path

HERE=Path(__file__).resolve().parent
SPEC=importlib.util.spec_from_file_location("issue1968_signer",HERE/"issue1968-ed25519-signer.py")
SIGNER=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SIGNER)

NOW=1_797_000_000_000
UID="11111111-1111-4111-8111-111111111111"
def sha(v):
    if isinstance(v,str): v=v.encode()
    return hashlib.sha256(v).hexdigest()
def b64(v): return base64.urlsafe_b64encode(v).decode().rstrip("=")

def fixture():
    private=Ed25519PrivateKey.generate()
    public=private.public_key()
    pubder=public.public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
    pin=sha(pubder)
    attempt={
        "kind":"ISSUE1968_ONE_SHOT_ATTEMPT_V1",
        "ticketId":"a"*32,
        "nonceSha256":"b"*64,
        "ownerGoogleUid":UID,
        "ownerAuthSessionId":"44444444-4444-4444-8444-444444444444",
        "ownerInternalUserId":7,
        "ownerEmailSha256":"e"*64,
        "ownerSessionSha256":"c"*64,
        "reviewReceiptSha256":"d"*64,
        "rollbackPlanSha256":SIGNER.ROLLBACK,
        "baselineSha":SIGNER.BASELINE,
        "candidateSha":SIGNER.CANDIDATE,
        "archiveSha256":SIGNER.ARCHIVE,
    }
    decision={
        "kind":"ISSUE1968_OWNER_DEV_DECISION_V1",
        "issue":1968,
        "environment":"CST-DEV",
        "action":SIGNER.ACTION,
        "baselineSha":SIGNER.BASELINE,
        "candidateSha":SIGNER.CANDIDATE,
        "archiveSha256":SIGNER.ARCHIVE,
        "decision":SIGNER.DECISION,
        "issuedAtMs":NOW-500,
        "otpAttemptSha256":sha(SIGNER.canonical(attempt)),
        "otpTicketIdSha256":sha(attempt["ticketId"]),
        "ownerSubjectSha256":sha(UID),
        "reviewReceiptSha256":attempt["reviewReceiptSha256"],
        "rollbackPlanSha256":SIGNER.ROLLBACK,
    }
    raw=SIGNER.PURPOSE+SIGNER.canonical(decision)
    request={
        "kind":SIGNER.REQ_KIND,
        "signingBytes":b64(raw),
        "decisionSha256":sha(SIGNER.canonical(decision)),
        "signerSpkiSha256":pin,
    }
    evidence={
        "kind":SIGNER.EVIDENCE_RES,
        "verifiedAtMs":NOW,
        "decisionSha256":request["decisionSha256"],
        "otpAttemptSha256":decision["otpAttemptSha256"],
        "otpAttemptPersisted":True,
        "otpAttemptConsumed":True,
        "otpCodeVerifiedIndependently":True,
        "otpVerifiedAtMs":NOW-700,
        "otpIssuedAtMs":NOW-60_000,
        "otpExpiresAtMs":NOW+30_000,
        "otpConsumedAtMs":NOW-1_000,
        "otpTicketIdSha256":decision["otpTicketIdSha256"],
        "ownerSubjectSha256":decision["ownerSubjectSha256"],
        "ownerRole":"super_admin",
        "ownerIdentityVerified":True,
        "ownerSessionMatched":True,
        "reviewReceiptSha256":decision["reviewReceiptSha256"],
        "reviewReceiptPersisted":True,
        "reviewReceiptSignatureVerified":True,
        "reviewerAgent":"cst-engineering-reviewer",
        "executorAgent":"gpt02-dev",
        "reviewerDistinctFromExecutor":True,
        "reviewedSignerSourceSha":"a"*40,
        "reviewedBaselineSha":SIGNER.BASELINE,
        "reviewedCandidateSha":SIGNER.CANDIDATE,
        "reviewedArchiveSha256":SIGNER.ARCHIVE,
        "reviewedRollbackPlanSha256":SIGNER.ROLLBACK,
        "database":{
            "environment":"CST-DEV",
            "serverVersionNum":170000,
            "currentUser":"issue1968_signer_evidence_reader",
            "sessionUser":"issue1968_evidence_reader_login",
            "readOnly":True,
            "rlsEnabled":True,
            "forceRls":True,
            "directAuthAccess":False,
            "bypassRls":False,
            "superuser":False,
            "canInsert":False,
            "canUpdate":False,
            "canDelete":False,
            "canTruncate":False,
            "exactRoleMembership":True,
            "readerGrantsExact":True,
        },
    }
    proof={k:evidence[k] for k in ("decisionSha256","otpAttemptSha256","otpTicketIdSha256",
                                   "ownerSubjectSha256","reviewReceiptSha256")}
    proof.update(kind="ISSUE1968_OWNER_OTP_VERIFICATION_PROOF_V1",otpVerifiedAtMs=evidence["otpVerifiedAtMs"])
    evidence["otpVerificationSha256"]=sha(SIGNER.canonical(proof))
    return private,public,pin,request,evidence,decision,raw,attempt

class SignerTests(unittest.TestCase):
    def setUp(self):
        os.environ["CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA"]="a"*40
        self.private,self.public,self.pin,self.request,self.evidence,self.decision,self.raw,self.attempt=fixture()
        self.temp=tempfile.TemporaryDirectory()
        self.state=Path(self.temp.name)
        os.chmod(self.state,0o700)
        self.reader=lambda payload:self.evidence

    def tearDown(self):
        self.temp.cleanup()

    def call_sign(self,request=None,reader=None):
        return SIGNER.process_sign_request(
            self.request if request is None else request,
            private_key=self.private,pin=self.pin,
            evidence_reader=self.reader if reader is None else reader,
            state_dir=self.state,activation_expires_at_ms=NOW+60_000,now_ms=NOW,
        )

    def test_valid_request_requires_and_verifies_independent_evidence(self):
        response=self.call_sign()
        self.assertEqual(response["kind"],SIGNER.RES_KIND)
        sig=base64.urlsafe_b64decode(response["signatureBase64url"]+"==")
        self.public.verify(sig,self.raw)
        self.assertEqual(response["decisionSha256"],self.request["decisionSha256"])
        self.assertEqual(response["signerSpkiSha256"],self.pin)
        self.assertTrue((self.state/(self.decision["otpAttemptSha256"]+".used")).exists())
        self.assertNotIn("otpAttempt",self.evidence)
        self.assertNotIn("ownerGoogleUid",self.evidence)
        self.assertNotIn("ownerAuthSessionId",self.evidence)

    def test_replay_of_same_otp_attempt_is_denied(self):
        self.call_sign()
        with self.assertRaisesRegex(SIGNER.SignerError,"OTP_ATTEMPT_ALREADY_SIGNED"):
            self.call_sign()

    def test_reader_unavailable_fails_before_reserving_attempt(self):
        def missing(_): raise SIGNER.SignerError("INDEPENDENT_EVIDENCE_READER_UNAVAILABLE")
        with self.assertRaisesRegex(SIGNER.SignerError,"INDEPENDENT_EVIDENCE_READER_UNAVAILABLE"):
            self.call_sign(reader=missing)
        self.assertEqual(list(self.state.iterdir()),[])

    def test_unsigned_review_receipt_is_denied(self):
        self.evidence["reviewReceiptSignatureVerified"]=False
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNED_REVIEW_RECEIPT_READBACK_REQUIRED"):
            self.call_sign()
        self.assertEqual(list(self.state.iterdir()),[])

    def test_wrong_owner_identity_is_denied(self):
        self.evidence["ownerIdentityVerified"]=False
        with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_OTP_INDEPENDENT_READBACK_REQUIRED"):
            self.call_sign()
        self.assertEqual(list(self.state.iterdir()),[])

    def test_wrong_owner_session_is_denied(self):
        self.evidence["ownerSessionMatched"]=False
        with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_OTP_INDEPENDENT_READBACK_REQUIRED"):
            self.call_sign()

    def test_unconsumed_otp_is_denied(self):
        self.evidence["otpAttemptConsumed"]=False
        with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_OTP_INDEPENDENT_READBACK_REQUIRED"):
            self.call_sign()

    def test_consumed_attempt_without_independent_otp_success_is_denied(self):
        self.evidence["otpCodeVerifiedIndependently"]=False
        with self.assertRaisesRegex(SIGNER.SignerError,"OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED"):
            self.call_sign()
        self.assertEqual(list(self.state.iterdir()),[])

    def test_altered_otp_verification_digest_is_denied(self):
        self.evidence["otpVerificationSha256"]="0"*64
        with self.assertRaisesRegex(SIGNER.SignerError,"OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED"):
            self.call_sign()
        self.assertEqual(list(self.state.iterdir()),[])

    def test_wrong_review_candidate_is_denied(self):
        self.evidence["reviewedCandidateSha"]="f"*40
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNED_REVIEW_RECEIPT_READBACK_REQUIRED"):
            self.call_sign()

    def test_wrong_attempt_record_digest_is_denied(self):
        self.evidence["otpAttemptSha256"]="e"*64
        with self.assertRaisesRegex(SIGNER.SignerError,"OTP_ATTEMPT_DIGEST_MISMATCH"):
            self.call_sign()

    def test_writer_capability_on_reader_role_is_denied(self):
        self.evidence["database"]["canInsert"]=True
        with self.assertRaisesRegex(SIGNER.SignerError,"EVIDENCE_DATABASE_LEAST_PRIVILEGE_REQUIRED"):
            self.call_sign()

    def test_rls_not_forced_is_denied(self):
        self.evidence["database"]["forceRls"]=False
        with self.assertRaisesRegex(SIGNER.SignerError,"EVIDENCE_DATABASE_LEAST_PRIVILEGE_REQUIRED"):
            self.call_sign()

    def test_wrong_database_login_principal_is_denied(self):
        self.evidence["database"]["sessionUser"]="issue1968_signer_evidence_reader"
        with self.assertRaisesRegex(SIGNER.SignerError,"EVIDENCE_DATABASE_LEAST_PRIVILEGE_REQUIRED"):
            self.call_sign()

    def test_wrong_database_role_is_denied(self):
        self.evidence["database"]["currentUser"]="postgres"
        with self.assertRaisesRegex(SIGNER.SignerError,"EVIDENCE_DATABASE_LEAST_PRIVILEGE_REQUIRED"):
            self.call_sign()

    def test_wrong_signer_pin_is_denied_before_reader(self):
        req=dict(self.request)
        req["signerSpkiSha256"]="0"*64
        called=[]
        def reader(_): called.append(True); return self.evidence
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_PIN_MISMATCH"):
            self.call_sign(req,reader)
        self.assertEqual(called,[])

    def test_wrong_decision_scope_is_denied(self):
        req=dict(self.request)
        raw=SIGNER.PURPOSE+SIGNER.canonical({**self.decision,"environment":"PROD"})
        req["signingBytes"]=b64(raw)
        req["decisionSha256"]=sha(SIGNER.canonical({**self.decision,"environment":"PROD"}))
        with self.assertRaisesRegex(SIGNER.SignerError,"DECISION_SCOPE_MISMATCH"):
            self.call_sign(req)

    def test_stale_decision_is_denied(self):
        req=dict(self.request)
        d={**self.decision,"issuedAtMs":NOW-100_000}
        raw=SIGNER.PURPOSE+SIGNER.canonical(d)
        req["signingBytes"]=b64(raw)
        req["decisionSha256"]=sha(SIGNER.canonical(d))
        with self.assertRaisesRegex(SIGNER.SignerError,"DECISION_STALE"):
            self.call_sign(req)

    def test_default_off_refuses_startup(self):
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNING_DEFAULT_OFF"):
            SIGNER.startup_config({"CST_DEV_ISSUE1968_SIGNING_ENABLED":"false"},NOW)

    def test_systemd_unit_candidate_is_dormant_and_af_unix_only(self):
        unit=(HERE/"issue1968-ed25519-signer-dev.service.candidate").read_text(encoding="utf-8")
        self.assertIn("Environment=CST_DEV_ISSUE1968_SIGNING_ENABLED=false",unit)
        self.assertIn("Environment=CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA=",unit)
        self.assertIn("Environment=CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_FILE_SHA256=",unit)
        self.assertIn("PrivateNetwork=yes",unit)
        self.assertIn("RestrictAddressFamilies=AF_UNIX",unit)
        self.assertIn("User=cst1968-signer",unit)
        self.assertIn("Group=cst-issue1968-signer-clients",unit)
        self.assertIn("SupplementaryGroups=cst1968-evidences",unit)
        self.assertNotIn("DynamicUser=yes",unit)
        sysusers=(HERE/"issue1968-signer.sysusers.conf.candidate").read_text(encoding="utf-8")
        self.assertIn("u cst1968-signer",sysusers)
        self.assertIn("g cst-issue1968-signer-clients 994",sysusers)
        self.assertIn("LoadCredentialEncrypted=cst-issue1968-dev-private-key.pkcs8:",unit)
        for name in ("enable-signing","owner-otp-verification.json","independent-review-readback.json","reviewer-receipt.json"):
            self.assertIn("LoadCredential="+name+":/etc/cst-issue1968-dev/authorized/"+name,unit)
        self.assertIn("ConditionPathExists=/opt/cst-issue1968-signer-dev/issue1968-ed25519-signer.py",unit)
        self.assertIn("ExecStart=/usr/bin/python3 /opt/cst-issue1968-signer-dev/issue1968-ed25519-signer.py",unit)
        self.assertNotIn("/opt/cst-issue1968-signer-dev/signer.py",unit)
        self.assertNotIn("[Install]",unit)
        self.assertNotIn("WantedBy=",unit)

    def test_protocol_evidence_response_is_digest_only(self):
        protocol=(HERE/"issue1968-signer-evidence-reader-protocol.md").read_text(encoding="utf-8")
        self.assertIn("verifiedAtMs, decisionSha256, otpAttemptSha256",protocol)
        self.assertIn("must not include the raw OTP attempt",protocol)
        self.assertNotIn("otpAttempt must have exactly:",protocol)
        self.assertIn("otpAttemptSha256",SIGNER.EVIDENCE_KEYS)
        self.assertNotIn("otpAttempt",SIGNER.EVIDENCE_KEYS)

    def _write_test_credentials(self,*,directory_mode=0o500,private_mode=0o400,public_mode=0o400):
        root=self.state/"credentials"
        root.mkdir(mode=0o700)
        private_bytes=self.private.private_bytes(
            serialization.Encoding.DER,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        public_bytes=self.public.public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        private_path=root/"cst-issue1968-dev-private-key.pkcs8"
        public_path=root/"signer-public.pem"
        private_path.write_bytes(private_bytes)
        public_path.write_bytes(public_bytes)
        os.chmod(private_path,private_mode)
        os.chmod(public_path,public_mode)
        os.chmod(root,directory_mode)
        return root

    def test_load_keys_accepts_private_read_only_service_credentials(self):
        root=self._write_test_credentials()
        private,public=SIGNER.load_keys(str(root),self.pin)
        self.assertEqual(
            private.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo),
            public.public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo),
        )

    def test_load_keys_rejects_group_or_other_readable_private_key(self):
        root=self._write_test_credentials(private_mode=0o444)
        with self.assertRaisesRegex(SIGNER.SignerError,"SYSTEMD_CREDENTIAL_CUSTODY_INVALID"):
            SIGNER.load_keys(str(root),self.pin)

    def test_load_keys_rejects_writable_or_public_credentials_directory(self):
        root=self._write_test_credentials(directory_mode=0o755)
        with self.assertRaisesRegex(SIGNER.SignerError,"SYSTEMD_CREDENTIAL_DIRECTORY_CUSTODY_INVALID"):
            SIGNER.load_keys(str(root),self.pin)

    def test_replay_burn_fsyncs_directory_after_each_marker(self):
        original=SIGNER.os.fsync
        directory_syncs=[]
        def record(fd):
            if stat.S_ISDIR(os.fstat(fd).st_mode):
                directory_syncs.append(fd)
            return original(fd)
        with patch.object(SIGNER.os,"fsync",side_effect=record):
            self.call_sign()
        self.assertEqual(len(directory_syncs),2)

    def test_replay_directory_fsync_failure_prevents_signature(self):
        original=SIGNER.os.fsync
        def fail_directory(fd):
            if stat.S_ISDIR(os.fstat(fd).st_mode):
                raise OSError("simulated directory fsync failure")
            return original(fd)
        with patch.object(SIGNER.os,"fsync",side_effect=fail_directory):
            with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_REPLAY_LEDGER_WRITE_FAILED"):
                self.call_sign()
        attempt_sha=self.decision["otpAttemptSha256"]
        self.assertTrue((self.state/(attempt_sha+".used")).exists())

    def _write_activation_files(self,authorized:Path,*,permit_symlink=False):
        authorized.mkdir(parents=True,mode=0o700)
        os.chmod(authorized.parent,0o700)
        os.chmod(authorized,0o700)
        permit={
            "kind":"ISSUE1968_SIGNER_ACTIVATION_PERMIT_V1",
            "issue":1968,
            "environment":"CST-DEV",
            "signerSpkiSha256":self.pin,
            "ownerApprovalReceiptSha256":"f"*64,
            "issuedAtMs":NOW-1000,
            "expiresAtMs":NOW+60_000,
            "maxSignatures":1,
        }
        target=authorized/"permit-target.json"
        target.write_text(json.dumps(permit,separators=(",",":")))
        os.chmod(target,0o600)
        permit_path=authorized/"enable-signing"
        if permit_symlink: permit_path.symlink_to(target.name)
        else:
            permit_path.write_text(json.dumps(permit,separators=(",",":")))
            os.chmod(permit_path,0o600)
        for name in ("owner-otp-verification.json","independent-review-readback.json","reviewer-receipt.json"):
            marker=authorized/name
            marker.write_text("{}")
            os.chmod(marker,0o600)
        return permit_path

    def test_peer_identity_uses_linux_pid_uid_gid_order(self):
        class FakeSocket:
            def getsockopt(self, level, option, size):
                return SIGNER.struct.pack("3i", 1234, 5678, 9012)
        self.assertEqual(SIGNER.peercred(FakeSocket()), (1234, 5678, 9012))
        self.assertEqual(SIGNER.peer_identity(FakeSocket()), (5678, 9012))

    def test_source_artifact_matches_separate_file_sha256_pin(self):
        root=self.state/"source"
        root.mkdir(mode=0o700)
        path=root/"issue1968-ed25519-signer.py"
        path.write_bytes(b"immutable signer source")
        os.chmod(path,0o555)
        SIGNER.verify_source_artifact(path,sha(path.read_bytes()),expected_uid=os.geteuid(),expected_gid=os.getegid())

    def test_source_artifact_rejects_changed_bytes_under_old_pin(self):
        root=self.state/"source"
        root.mkdir(mode=0o700)
        path=root/"issue1968-ed25519-signer.py"
        path.write_bytes(b"modified signer source")
        os.chmod(path,0o555)
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_SOURCE_FILE_SHA_MISMATCH"):
            SIGNER.verify_source_artifact(path,"a"*64,expected_uid=os.geteuid(),expected_gid=os.getegid())

    def test_source_artifact_rejects_symlink(self):
        root=self.state/"source-symlink"
        root.mkdir(mode=0o700)
        target=root/"real.py"
        target.write_bytes(b"immutable signer source")
        os.chmod(target,0o555)
        link=root/"issue1968-ed25519-signer.py"
        link.symlink_to(target.name)
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID"):
            SIGNER.verify_source_artifact(link,sha(target.read_bytes()),expected_uid=os.geteuid(),expected_gid=os.getegid())

    def test_source_file_sha_pin_is_required_by_startup_config(self):
        env={
            "CST_DEV_ISSUE1968_SIGNING_ENABLED":"true",
            "CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256":self.pin,
            "CST_DEV_ISSUE1968_EXPECTED_SPKI_SHA256":self.pin,
            "CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA":"a"*40,
        }
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_SOURCE_FILE_SHA_PIN_REQUIRED"):
            SIGNER.startup_config(env,NOW)

    def test_source_artifact_rejects_writable_source_file(self):
        root=self.state/"source"
        root.mkdir(mode=0o700)
        path=root/"issue1968-ed25519-signer.py"
        path.write_bytes(b"mutable signer source")
        os.chmod(path,0o755)
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID"):
            SIGNER.verify_source_artifact(path,sha(path.read_bytes()),expected_uid=os.geteuid(),expected_gid=os.getegid())

    def test_activation_permit_reads_root_control_files_without_path_following(self):
        root=self.state/"authorization"
        permit=self._write_activation_files(root)
        result=SIGNER.verify_activation_permit(str(permit),self.pin,NOW,expected_uid=os.geteuid(),expected_gid=os.getegid())
        self.assertEqual(result["ownerApprovalReceiptSha256"],"f"*64)

    def test_activation_permit_rejects_symlink(self):
        root=self.state/"authorization-symlink"
        permit=self._write_activation_files(root,permit_symlink=True)
        with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_SIGNER_ACTIVATION_PERMIT_CUSTODY_INVALID"):
            SIGNER.verify_activation_permit(str(permit),self.pin,NOW,expected_uid=os.geteuid(),expected_gid=os.getegid())

    def test_activation_permit_rejects_symlink_parent_directory(self):
        root=self.state/"authorization-parent"
        target=root/"real"
        permit=self._write_activation_files(target)
        link=root/"linked"
        link.symlink_to(target, target_is_directory=True)
        with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_SIGNER_ACTIVATION_DIRECTORY_CUSTODY_INVALID"):
            SIGNER.verify_activation_permit(str(link/"enable-signing"),self.pin,NOW,expected_uid=os.geteuid(),expected_gid=os.getegid())

    def test_startup_activation_marker_fsyncs_directory(self):
        original=SIGNER.os.fsync
        directory_syncs=[]
        def record(fd):
            if stat.S_ISDIR(os.fstat(fd).st_mode): directory_syncs.append(fd)
            return original(fd)
        with patch.object(SIGNER.os,"fsync",side_effect=record):
            SIGNER.create_durable_marker(self.state,"activation-used",{"kind":"test"},"SIGNER_ACTIVATION_ALREADY_USED")
        self.assertEqual(len(directory_syncs),1)

    def test_startup_activation_marker_directory_fsync_failure_denies(self):
        original=SIGNER.os.fsync
        def fail_directory(fd):
            if stat.S_ISDIR(os.fstat(fd).st_mode): raise OSError("simulated directory fsync failure")
            return original(fd)
        with patch.object(SIGNER.os,"fsync",side_effect=fail_directory):
            with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_ACTIVATION_MARKER_WRITE_FAILED"):
                SIGNER.create_durable_marker(self.state,"activation-used",{"kind":"test"},"SIGNER_ACTIVATION_ALREADY_USED")
        self.assertTrue((self.state/"activation-used").exists())

    def test_missing_trust_boundary_configuration_fails_closed(self):
        env={
            "CST_DEV_ISSUE1968_SIGNING_ENABLED":"true",
            "CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256":self.pin,
            "CST_DEV_ISSUE1968_EXPECTED_SPKI_SHA256":self.pin,
            "CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA":"a"*40,
            "CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_FILE_SHA256":"b"*64,
        }
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_TRUST_BOUNDARY_CONFIGURATION_MISSING"):
            SIGNER.startup_config(env,NOW)

    def test_private_activation_credentials_valid_and_writable_rejected(self):
        root=self.state/"authorization-credentials"
        self._write_activation_files(root)
        for p in root.iterdir(): os.chmod(p,0o400)
        os.chmod(root,0o500)
        try:
            self.assertEqual(SIGNER.verify_activation_credentials(str(root),self.pin,NOW)["expiresAtMs"],NOW+60_000)
            os.chmod(root/"enable-signing",0o600)
            with self.assertRaisesRegex(SIGNER.SignerError,"SYSTEMD_CREDENTIAL_CUSTODY_INVALID"):
                SIGNER.verify_activation_credentials(str(root),self.pin,NOW)
        finally:
            os.chmod(root,0o700)

    def test_expired_activation_denies_before_evidence_read(self):
        with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_SIGNER_ACTIVATION_PERMIT_EXPIRED"):
            SIGNER.process_sign_request(self.request,private_key=self.private,pin=self.pin,
                evidence_reader=lambda _:self.fail("expired permit reached reader"),
                state_dir=self.state,activation_expires_at_ms=NOW,now_ms=NOW)
        self.assertEqual(list(self.state.iterdir()),[])

    def test_activation_expiring_during_evidence_read_cannot_sign(self):
        with patch.object(SIGNER.time,"time",side_effect=[NOW/1000,(NOW+1000)/1000]):
            with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_SIGNER_ACTIVATION_PERMIT_EXPIRED"):
                SIGNER.process_sign_request(self.request,private_key=self.private,pin=self.pin,
                    evidence_reader=self.reader,state_dir=self.state,activation_expires_at_ms=NOW+1000)
        self.assertEqual(list(self.state.iterdir()),[])

    def test_activation_expiring_during_durable_burn_cannot_sign(self):
        with patch.object(SIGNER.time,"time",side_effect=[NOW/1000,NOW/1000,(NOW+1000)/1000]):
            with self.assertRaisesRegex(SIGNER.SignerError,"OWNER_SIGNER_ACTIVATION_PERMIT_EXPIRED"):
                SIGNER.process_sign_request(self.request,private_key=self.private,pin=self.pin,
                    evidence_reader=self.reader,state_dir=self.state,activation_expires_at_ms=NOW+1000)
        self.assertTrue((self.state/"one-signature.used").exists())

    def test_owner_activation_permit_allows_only_one_signature_total(self):
        self.call_sign()
        attempt2=dict(self.attempt)
        attempt2["ticketId"]="e"*32
        attempt2["nonceSha256"]="f"*64
        decision2=dict(self.decision)
        decision2["otpAttemptSha256"]=sha(SIGNER.canonical(attempt2))
        decision2["otpTicketIdSha256"]=sha(attempt2["ticketId"])
        raw2=SIGNER.PURPOSE+SIGNER.canonical(decision2)
        request2={"kind":SIGNER.REQ_KIND,"signingBytes":b64(raw2),
            "decisionSha256":sha(SIGNER.canonical(decision2)),"signerSpkiSha256":self.pin}
        evidence2=dict(self.evidence)
        evidence2["otpAttemptSha256"]=decision2["otpAttemptSha256"]
        evidence2["decisionSha256"]=request2["decisionSha256"]
        evidence2["otpTicketIdSha256"]=decision2["otpTicketIdSha256"]
        evidence2["ownerSubjectSha256"]=decision2["ownerSubjectSha256"]
        proof={k:evidence2[k] for k in ("decisionSha256","otpAttemptSha256","otpTicketIdSha256",
                                        "ownerSubjectSha256","reviewReceiptSha256")}
        proof.update(kind="ISSUE1968_OWNER_OTP_VERIFICATION_PROOF_V1",otpVerifiedAtMs=evidence2["otpVerifiedAtMs"])
        evidence2["otpVerificationSha256"]=sha(SIGNER.canonical(proof))
        with self.assertRaisesRegex(SIGNER.SignerError,"SIGNER_ONE_SHOT_LIMIT_REACHED"):
            self.call_sign(request2,lambda _payload:evidence2)

    def test_two_concurrent_requests_only_one_signature(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures=[pool.submit(self.call_sign) for _ in range(2)]
            results=[]
            for f in futures:
                try: results.append(("ok",f.result()))
                except SIGNER.SignerError as e: results.append(("err",e.code))
        self.assertEqual(sum(x[0]=="ok" for x in results),1)
        self.assertEqual(sum(x[1]=="OTP_ATTEMPT_ALREADY_SIGNED" for x in results if x[0]=="err"),1)

if __name__=="__main__":
    unittest.main(verbosity=2)