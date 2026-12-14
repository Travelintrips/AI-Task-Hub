#!/usr/bin/env python3
"""Fail-closed CST-DEV Issue #1968 Ed25519 signer daemon.

The private key is never exposed to the API process. A separate AF_UNIX
evidence reader must independently attest the consumed Owner OTP, Owner
identity/session, and cryptographically verified review receipt before signing.
No PostgreSQL, SMTP, HTTP, or worker-dispatch capability exists here.
"""
from __future__ import annotations
import base64, hashlib, json, os, re, socket, stat, struct, sys, time
from pathlib import Path
from typing import Any, Callable
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey

ISSUE=1968
ENV="CST-DEV"
ACTION="APPROVE_OPENAI_DEFAULT_OFF_ISOLATED_GATEWAY_CANDIDATE"
DECISION="APPROVE_DEV_DEFAULT_OFF_CANDIDATE_ONLY"
BASELINE="bd179706aa2ee578f01d630145249db7e4c28549"
CANDIDATE="823a17fcaa0edd047991dc327bfd39713ca8a649"
ARCHIVE="9251891a6da0c297d76f4a1400ca3549d959546b0270826e4e775c0940eccbb5"
ROLLBACK="c29f8c4cc2c500b21bc8b2954477e03b3ef76720e635ec1d7259f718c02e38b2"
PURPOSE=b"CST_DEV_ISSUE1968_OWNER_DECISION_V1\x00"
REQ_KIND="ISSUE1968_DECISION_ED25519_SIGN_REQUEST_V1"
RES_KIND="ISSUE1968_SIGNER_SIGNATURE_RESPONSE_V1"
ERR_KIND="ISSUE1968_SIGNER_ERROR_V1"
EVIDENCE_REQ="ISSUE1968_SIGNER_INDEPENDENT_EVIDENCE_REQUEST_V1"
EVIDENCE_RES="ISSUE1968_SIGNER_INDEPENDENT_EVIDENCE_READBACK_V1"
MAX_FRAME=16*1024
MAX_EVIDENCE=32*1024
HEX32=re.compile(r"^[a-f0-9]{32}$")
HEX64=re.compile(r"^[a-f0-9]{64}$")
GIT40=re.compile(r"^[a-f0-9]{40}$")
UUID=re.compile(r"^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
B64=re.compile(r"^[A-Za-z0-9_-]+$")
DECISION_KEYS={"action","archiveSha256","baselineSha","candidateSha","decision","environment","issuedAtMs","issue","kind","otpAttemptSha256","otpTicketIdSha256","ownerSubjectSha256","reviewReceiptSha256","rollbackPlanSha256"}
REQUEST_KEYS={"kind","signingBytes","decisionSha256","signerSpkiSha256"}
ATTEMPT_KEYS={"kind","ticketId","nonceSha256","ownerGoogleUid","ownerAuthSessionId","ownerInternalUserId","ownerEmailSha256","ownerSessionSha256","reviewReceiptSha256","rollbackPlanSha256","baselineSha","candidateSha","archiveSha256"}
EVIDENCE_KEYS={"kind","verifiedAtMs","decisionSha256","otpAttemptSha256","otpAttemptPersisted","otpAttemptConsumed","otpCodeVerifiedIndependently","otpVerifiedAtMs","otpVerificationSha256","otpIssuedAtMs","otpExpiresAtMs","otpConsumedAtMs","otpTicketIdSha256","ownerSubjectSha256","ownerRole","ownerIdentityVerified","ownerSessionMatched","reviewReceiptSha256","reviewReceiptPersisted","reviewReceiptSignatureVerified","reviewerAgent","executorAgent","reviewerDistinctFromExecutor","reviewedSignerSourceSha","reviewedBaselineSha","reviewedCandidateSha","reviewedArchiveSha256","reviewedRollbackPlanSha256","database"}
DB_KEYS={"environment","serverVersionNum","currentUser","sessionUser","readOnly","rlsEnabled","forceRls","directAuthAccess","bypassRls","superuser","canInsert","canUpdate","canDelete","canTruncate","exactRoleMembership","readerGrantsExact"}

class SignerError(Exception):
    def __init__(self,code:str): super().__init__(code); self.code=code

def deny(code:str): raise SignerError(code)
def exact(v:Any,keys:set[str])->bool: return type(v) is dict and set(v)==keys
def canonical(v:Any)->bytes: return json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()
def sha(v:bytes|str)->str:
    if isinstance(v,str): v=v.encode()
    return hashlib.sha256(v).hexdigest()
def safe_int(v:Any)->bool: return type(v) is int and 0<v<9_007_199_254_740_991

def unb64(v:Any,limit:int)->bytes:
    if not isinstance(v,str) or not B64.fullmatch(v): deny("BASE64URL_FORMAT")
    try: b=base64.urlsafe_b64decode(v+"="*((4-len(v)%4)%4))
    except Exception: deny("BASE64URL_DECODE")
    if len(b)>limit or base64.urlsafe_b64encode(b).decode().rstrip("=")!=v: deny("BASE64URL_NONCANONICAL")
    return b

def validate_request(req:Any,pin:str,now:int)->tuple[dict,bytes,str]:
    if not exact(req,REQUEST_KEYS) or req.get("kind")!=REQ_KIND: deny("REQUEST_SHAPE")
    if not HEX64.fullmatch(pin or "") or req.get("signerSpkiSha256")!=pin: deny("SIGNER_PIN_MISMATCH")
    dsha=req.get("decisionSha256")
    if not isinstance(dsha,str) or not HEX64.fullmatch(dsha): deny("DECISION_DIGEST_FORMAT")
    raw=unb64(req.get("signingBytes"),8192)
    if not raw.startswith(PURPOSE): deny("SIGNING_PURPOSE_INVALID")
    body=raw[len(PURPOSE):]
    try: d=json.loads(body.decode())
    except Exception: deny("DECISION_JSON_INVALID")
    if not exact(d,DECISION_KEYS) or canonical(d)!=body: deny("DECISION_SHAPE_OR_CANONICAL")
    if sha(body)!=dsha: deny("DECISION_DIGEST_MISMATCH")
    if (d.get("kind")!="ISSUE1968_OWNER_DEV_DECISION_V1" or d.get("issue")!=ISSUE or
        d.get("environment")!=ENV or d.get("action")!=ACTION or d.get("decision")!=DECISION or
        d.get("baselineSha")!=BASELINE or d.get("candidateSha")!=CANDIDATE or
        d.get("archiveSha256")!=ARCHIVE or d.get("rollbackPlanSha256")!=ROLLBACK):
        deny("DECISION_SCOPE_MISMATCH")
    for k in ("otpAttemptSha256","otpTicketIdSha256","ownerSubjectSha256","reviewReceiptSha256"):
        if not isinstance(d.get(k),str) or not HEX64.fullmatch(d[k]): deny("DECISION_EVIDENCE_DIGEST_INVALID")
    if not safe_int(d.get("issuedAtMs")) or d["issuedAtMs"]>now+30_000: deny("DECISION_TIME_INVALID")
    if now-d["issuedAtMs"]>90_000: deny("DECISION_STALE")
    return d,raw,dsha

def evidence_request(d:dict,dsha:str)->dict:
    return {"kind":EVIDENCE_REQ,"decisionSha256":dsha,"otpAttemptSha256":d["otpAttemptSha256"],
        "otpTicketIdSha256":d["otpTicketIdSha256"],"ownerSubjectSha256":d["ownerSubjectSha256"],
        "reviewReceiptSha256":d["reviewReceiptSha256"],"baselineSha":BASELINE,
        "candidateSha":CANDIDATE,"archiveSha256":ARCHIVE,"rollbackPlanSha256":ROLLBACK}

def validate_evidence(e:Any,d:dict,dsha:str,now:int)->None:
    if not exact(e,EVIDENCE_KEYS) or e.get("kind")!=EVIDENCE_RES or e.get("decisionSha256")!=dsha:
        deny("INDEPENDENT_EVIDENCE_SHAPE_OR_DIGEST")
    if not safe_int(e.get("verifiedAtMs")) or abs(now-e["verifiedAtMs"])>10_000:
        deny("INDEPENDENT_EVIDENCE_STALE")
    if (e.get("otpAttemptSha256")!=d["otpAttemptSha256"] or
        e.get("otpTicketIdSha256")!=d["otpTicketIdSha256"] or
        e.get("ownerSubjectSha256")!=d["ownerSubjectSha256"] or
        e.get("reviewReceiptSha256")!=d["reviewReceiptSha256"]):
        deny("OTP_ATTEMPT_DIGEST_MISMATCH")
    if (e.get("otpAttemptPersisted") is not True or e.get("otpAttemptConsumed") is not True or
        e.get("ownerIdentityVerified") is not True or e.get("ownerSessionMatched") is not True or
        e.get("ownerRole")!="super_admin"):
        deny("OWNER_OTP_INDEPENDENT_READBACK_REQUIRED")
    verified=e.get("otpVerifiedAtMs")
    if (e.get("otpCodeVerifiedIndependently") is not True or not safe_int(verified)):
        deny("OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED")
    proof={k:e[k] for k in ("decisionSha256","otpAttemptSha256","otpTicketIdSha256",
                           "ownerSubjectSha256","reviewReceiptSha256")}
    proof.update(kind="ISSUE1968_OWNER_OTP_VERIFICATION_PROOF_V1",otpVerifiedAtMs=verified)
    if e.get("otpVerificationSha256")!=sha(canonical(proof)):
        deny("OTP_INDEPENDENT_SUCCESS_PROOF_REQUIRED")
    issued,expires,consumed=e.get("otpIssuedAtMs"),e.get("otpExpiresAtMs"),e.get("otpConsumedAtMs")
    if (not all(safe_int(x) for x in (issued,expires,consumed)) or expires<=issued or
        expires-issued>90_000 or consumed<issued or consumed>verified or verified>=expires or
        verified>now+10_000 or d["issuedAtMs"]<verified):
        deny("OTP_CONSUMPTION_TIME_INVALID")
    if (e.get("reviewReceiptPersisted") is not True or
        e.get("reviewReceiptSignatureVerified") is not True or
        e.get("reviewerDistinctFromExecutor") is not True or
        e.get("reviewerAgent")!="cst-engineering-reviewer" or
        e.get("executorAgent")!="gpt02-dev" or
        e.get("reviewedSignerSourceSha")!=os.environ.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA") or
        not GIT40.fullmatch(os.environ.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA", "")) or
        e.get("reviewedBaselineSha")!=BASELINE or
        e.get("reviewedCandidateSha")!=CANDIDATE or
        e.get("reviewedArchiveSha256")!=ARCHIVE or
        e.get("reviewedRollbackPlanSha256")!=ROLLBACK):
        deny("SIGNED_REVIEW_RECEIPT_READBACK_REQUIRED")
    db=e.get("database")
    if not exact(db,DB_KEYS) or db.get("environment")!=ENV or type(db.get("serverVersionNum")) is not int or db["serverVersionNum"]<170000:
        deny("EVIDENCE_DATABASE_SHAPE")
    if (db.get("currentUser")!="issue1968_signer_evidence_reader" or
        db.get("sessionUser")!="issue1968_evidence_reader_login" or
        db.get("readOnly") is not True or db.get("rlsEnabled") is not True or
        db.get("forceRls") is not True or db.get("directAuthAccess") is not False or db.get("bypassRls") is not False or
        db.get("superuser") is not False or db.get("exactRoleMembership") is not True or
        db.get("readerGrantsExact") is not True or
        any(db.get(k) is not False for k in ("canInsert","canUpdate","canDelete","canTruncate"))):
        deny("EVIDENCE_DATABASE_LEAST_PRIVILEGE_REQUIRED")

def reserve_once(state_dir:str|Path,attempt_sha:str,dsha:str,now:int)->None:
    root=Path(state_dir)
    try: st=os.lstat(root)
    except OSError: deny("SIGNER_STATE_DIRECTORY_MISSING")
    if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode): deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
    if os.name!="nt" and stat.S_IMODE(st.st_mode)!=0o700: deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
    if hasattr(os,"geteuid") and st.st_uid!=os.geteuid(): deny("SIGNER_STATE_DIRECTORY_OWNER_INVALID")
    dir_flags=os.O_RDONLY|getattr(os,"O_DIRECTORY",0)|getattr(os,"O_NOFOLLOW",0)
    try: dir_fd=os.open(root,dir_flags)
    except OSError: deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
    try:
        opened=os.fstat(dir_fd)
        if (not stat.S_ISDIR(opened.st_mode) or
            (os.name!="nt" and (stat.S_IMODE(opened.st_mode)!=0o700 or opened.st_uid!=os.geteuid()))):
            deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
        flags=os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,"O_NOFOLLOW",0)
        def create(name:str,payload:dict,code:str)->None:
            try: fd=os.open(name,flags,0o600,dir_fd=dir_fd)
            except FileExistsError: deny(code)
            except OSError: deny("SIGNER_REPLAY_LEDGER_WRITE_FAILED")
            try:
                raw=canonical(payload)
                view=memoryview(raw)
                while view:
                    written=os.write(fd,view)
                    if written<=0: raise OSError("short replay-ledger write")
                    view=view[written:]
                os.fsync(fd)
            except Exception:
                try:
                    os.unlink(name,dir_fd=dir_fd)
                    os.fsync(dir_fd)
                except OSError: pass
                deny("SIGNER_REPLAY_LEDGER_WRITE_FAILED")
            finally:
                os.close(fd)
            # A file fsync alone does not make its directory entry crash-durable.
            # Persist the containing directory before any signature is produced.
            try: os.fsync(dir_fd)
            except OSError: deny("SIGNER_REPLAY_LEDGER_WRITE_FAILED")
        create(attempt_sha+".used",{"kind":"ISSUE1968_SIGNER_ATTEMPT_BURN_V1",
            "otpAttemptSha256":attempt_sha,"decisionSha256":dsha,"reservedAtMs":now},"OTP_ATTEMPT_ALREADY_SIGNED")
        create("one-signature.used",{"kind":"ISSUE1968_SIGNER_ONE_SHOT_BURN_V1",
            "otpAttemptSha256":attempt_sha,"decisionSha256":dsha,"reservedAtMs":now},"SIGNER_ONE_SHOT_LIMIT_REACHED")
    finally:
        os.close(dir_fd)

def check_activation_deadline(expires_at_ms:int,now:int)->None:
    if not safe_int(expires_at_ms) or now>=expires_at_ms:
        deny("OWNER_SIGNER_ACTIVATION_PERMIT_EXPIRED")


def process_sign_request(req:dict,*,private_key:Ed25519PrivateKey,pin:str,
                         evidence_reader:Callable[[dict],dict],state_dir:str|Path,
                         activation_expires_at_ms:int,now_ms:int|None=None)->dict:
    clock=lambda: int(time.time()*1000) if now_ms is None else now_ms
    now=clock()
    check_activation_deadline(activation_expires_at_ms,now)
    d,raw,dsha=validate_request(req,pin,now)
    ev=evidence_reader(evidence_request(d,dsha))
    now=clock()
    check_activation_deadline(activation_expires_at_ms,now)
    validate_request(req,pin,now)
    validate_evidence(ev,d,dsha,now)
    reserve_once(state_dir,d["otpAttemptSha256"],dsha,now)
    # A slow durable write must not extend the authorization window.
    check_activation_deadline(activation_expires_at_ms,clock())
    sig=private_key.sign(raw)
    return {"kind":RES_KIND,"signatureBase64url":base64.urlsafe_b64encode(sig).decode().rstrip("="),
        "signerSpkiSha256":pin,"decisionSha256":dsha,"otpAttemptSha256":d["otpAttemptSha256"]}

def _read_exact(sock:socket.socket,n:int)->bytes:
    out=b""
    while len(out)<n:
        part=sock.recv(n-len(out))
        if not part: deny("FRAME_TRUNCATED")
        out+=part
    return out

def read_frame(sock:socket.socket,limit:int)->dict:
    n=struct.unpack("!I",_read_exact(sock,4))[0]
    if n<2 or n>limit: deny("FRAME_LENGTH_INVALID")
    raw=_read_exact(sock,n)
    try: value=json.loads(raw.decode())
    except Exception: deny("FRAME_JSON_INVALID")
    if type(value) is not dict or canonical(value)!=raw: deny("FRAME_NONCANONICAL")
    return value

def send_frame(sock:socket.socket,value:dict,limit:int=MAX_FRAME)->None:
    raw=canonical(value)
    if len(raw)>limit: deny("FRAME_TOO_LARGE")
    sock.sendall(struct.pack("!I",len(raw))+raw)

def peercred(sock:socket.socket)->tuple[int,int,int]:
    if not hasattr(socket,"SO_PEERCRED"): deny("SO_PEERCRED_REQUIRED")
    return struct.unpack("3i",sock.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))

def peer_identity(sock:socket.socket)->tuple[int,int]:
    # Linux SO_PEERCRED is always (pid, uid, gid).
    _pid, uid, gid = peercred(sock)
    return uid, gid

def read_evidence_socket(path:str,payload:dict,expected_gid:int,expected_uid:int,timeout:float=3.0)->dict:
    p=Path(path)
    try: parent=os.lstat(p.parent); st=os.lstat(p)
    except OSError: deny("INDEPENDENT_EVIDENCE_READER_UNAVAILABLE")
    if (not p.is_absolute() or p.resolve()!=p or
        stat.S_ISLNK(parent.st_mode) or not stat.S_ISDIR(parent.st_mode) or parent.st_uid!=0 or
        parent.st_gid!=expected_gid or stat.S_IMODE(parent.st_mode)!=0o750 or
        stat.S_ISLNK(st.st_mode) or not stat.S_ISSOCK(st.st_mode) or st.st_uid!=expected_uid or
        st.st_gid!=expected_gid or stat.S_IMODE(st.st_mode)!=0o660):
        deny("INDEPENDENT_READER_SOCKET_CUSTODY_INVALID")
    s=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM); s.settimeout(timeout)
    try:
        s.connect(str(p))
        pid,uid,gid=peercred(s)
        # SocketUser/SocketGroup set filesystem ownership; PID 1 creates
        # the socket-activated listener before the service inherits it.
        if pid<=0 or ((uid,gid)!=(expected_uid,expected_gid) and (pid,uid,gid)!=(1,0,0)):
            deny("INDEPENDENT_READER_PEER_MISMATCH")
        for before,after in ((st,os.lstat(p)),(parent,os.lstat(p.parent))):
            if (before.st_dev,before.st_ino,before.st_uid,before.st_gid,before.st_mode)!=(after.st_dev,after.st_ino,after.st_uid,after.st_gid,after.st_mode):
                deny("INDEPENDENT_READER_SOCKET_CUSTODY_INVALID")
        send_frame(s,payload)
        return read_frame(s,MAX_EVIDENCE)
    except (OSError,TimeoutError): deny("INDEPENDENT_EVIDENCE_READER_UNAVAILABLE")
    finally: s.close()

def _credential_custody_valid(st:os.stat_result,*,directory:bool,max_bytes:int=4096)->bool:
    if directory:
        if not stat.S_ISDIR(st.st_mode): return False
    elif not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or st.st_size>max_bytes:
        return False
    uid=os.geteuid() if hasattr(os,"geteuid") else st.st_uid
    gid=os.getegid() if hasattr(os,"getegid") else st.st_gid
    root_owned=st.st_uid==0 and st.st_gid==0
    service_owned=st.st_uid==uid and st.st_gid==gid
    if not (root_owned or service_owned): return False
    mode=stat.S_IMODE(st.st_mode)
    # systemd LoadCredential* uses root-owned read-only files/directories with
    # an ACL for DynamicUser, or service-owned private copies. Never accept
    # group/other writes or any access by "other".
    if mode & 0o222 or mode & 0o007: return False
    if service_owned and mode & 0o070: return False
    if directory: return (mode & 0o500)==0o500
    return bool(mode & 0o400) and not bool(mode & 0o111)


def _read_credential_at(dir_fd:int,name:str,limit:int=4096)->bytes:
    flags=os.O_RDONLY|getattr(os,"O_NOFOLLOW",0)
    try: fd=os.open(name,flags,dir_fd=dir_fd)
    except FileNotFoundError: deny("SYSTEMD_CREDENTIAL_MISSING")
    except OSError: deny("SYSTEMD_CREDENTIAL_CUSTODY_INVALID")
    try:
        st=os.fstat(fd)
        if not _credential_custody_valid(st,directory=False,max_bytes=limit):
            deny("SYSTEMD_CREDENTIAL_CUSTODY_INVALID")
        data=bytearray()
        while True:
            chunk=os.read(fd,limit+1-len(data))
            if not chunk: break
            data.extend(chunk)
            if len(data)>limit: deny("SYSTEMD_CREDENTIAL_INVALID")
        return bytes(data)
    finally:
        os.close(fd)


def load_keys(credentials_dir:str,pin:str)->tuple[Ed25519PrivateKey,Ed25519PublicKey]:
    root=Path(credentials_dir)
    dir_flags=os.O_RDONLY|getattr(os,"O_DIRECTORY",0)|getattr(os,"O_NOFOLLOW",0)
    try: dir_fd=os.open(root,dir_flags)
    except OSError: deny("SYSTEMD_CREDENTIAL_DIRECTORY_CUSTODY_INVALID")
    try:
        if not _credential_custody_valid(os.fstat(dir_fd),directory=True):
            deny("SYSTEMD_CREDENTIAL_DIRECTORY_CUSTODY_INVALID")
        private_bytes=_read_credential_at(dir_fd,"cst-issue1968-dev-private-key.pkcs8")
        public_bytes=_read_credential_at(dir_fd,"signer-public.pem")
    finally:
        os.close(dir_fd)
    try:
        private=serialization.load_der_private_key(private_bytes,password=None)
        public=serialization.load_pem_public_key(public_bytes)
    except Exception: deny("SYSTEMD_CREDENTIAL_KEY_INVALID")
    if not isinstance(private,Ed25519PrivateKey) or not isinstance(public,Ed25519PublicKey): deny("ED25519_ONLY")
    a=private.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
    b=public.public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
    if a!=b or sha(b)!=pin: deny("SIGNER_KEYPAIR_OR_PIN_MISMATCH")
    return private,public

def _read_fd_limited(fd:int,limit:int,code:str)->bytes:
    data=bytearray()
    while True:
        chunk=os.read(fd,min(4096,limit+1-len(data)))
        if not chunk: break
        data.extend(chunk)
        if len(data)>limit: deny(code)
    return bytes(data)


def verify_source_artifact(path:str|Path,expected_sha256:str,*,expected_uid:int=0,expected_gid:int=0)->None:
    if not HEX64.fullmatch(expected_sha256 or ""): deny("SIGNER_SOURCE_FILE_SHA_PIN_REQUIRED")
    p=Path(path)
    parent=p.parent
    try: parent_st=os.lstat(parent)
    except OSError: deny("SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID")
    if (stat.S_ISLNK(parent_st.st_mode) or not stat.S_ISDIR(parent_st.st_mode) or
        parent_st.st_uid!=expected_uid or parent_st.st_gid!=expected_gid or
        stat.S_IMODE(parent_st.st_mode)&0o022):
        deny("SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID")
    dir_flags=os.O_RDONLY|getattr(os,"O_DIRECTORY",0)|getattr(os,"O_NOFOLLOW",0)
    try: dir_fd=os.open(parent,dir_flags)
    except OSError: deny("SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID")
    try:
        opened_parent=os.fstat(dir_fd)
        if (not stat.S_ISDIR(opened_parent.st_mode) or opened_parent.st_uid!=expected_uid or
            opened_parent.st_gid!=expected_gid or stat.S_IMODE(opened_parent.st_mode)&0o022):
            deny("SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID")
        try: fd=os.open(p.name,os.O_RDONLY|getattr(os,"O_NOFOLLOW",0),dir_fd=dir_fd)
        except OSError: deny("SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID")
        try:
            st=os.fstat(fd)
            if (not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or
                st.st_uid!=expected_uid or st.st_gid!=expected_gid or
                stat.S_IMODE(st.st_mode)!=0o555 or st.st_size>1_048_576):
                deny("SIGNER_SOURCE_ARTIFACT_CUSTODY_INVALID")
            raw=_read_fd_limited(fd,1_048_576,"SIGNER_SOURCE_ARTIFACT_TOO_LARGE")
            if sha(raw)!=expected_sha256: deny("SIGNER_SOURCE_FILE_SHA_MISMATCH")
        finally:
            os.close(fd)
    finally:
        os.close(dir_fd)


def _open_authorization_directory(path:Path,expected_uid:int=0,expected_gid:int=0)->int:
    for directory in (path.parent.parent,path.parent):
        try: st=os.lstat(directory)
        except OSError: deny("OWNER_SIGNER_ACTIVATION_DIRECTORY_CUSTODY_INVALID")
        mode=stat.S_IMODE(st.st_mode)
        if (stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode) or
            st.st_uid!=expected_uid or st.st_gid!=expected_gid or
            mode&0o022 or mode&0o007):
            deny("OWNER_SIGNER_ACTIVATION_DIRECTORY_CUSTODY_INVALID")
    flags=os.O_RDONLY|getattr(os,"O_DIRECTORY",0)|getattr(os,"O_NOFOLLOW",0)
    try: fd=os.open(path.parent,flags)
    except OSError: deny("OWNER_SIGNER_ACTIVATION_DIRECTORY_CUSTODY_INVALID")
    st=os.fstat(fd); mode=stat.S_IMODE(st.st_mode)
    if (not stat.S_ISDIR(st.st_mode) or st.st_uid!=expected_uid or st.st_gid!=expected_gid or
        mode&0o022 or mode&0o007):
        os.close(fd)
        deny("OWNER_SIGNER_ACTIVATION_DIRECTORY_CUSTODY_INVALID")
    return fd


def _open_root_control_file(dir_fd:int,name:str,allowed_modes:set[int],limit:int,
                            missing_code:str,custody_code:str,
                            expected_uid:int=0,expected_gid:int=0)->int:
    try: fd=os.open(name,os.O_RDONLY|getattr(os,"O_NOFOLLOW",0),dir_fd=dir_fd)
    except FileNotFoundError: deny(missing_code)
    except OSError: deny(custody_code)
    st=os.fstat(fd)
    if (not stat.S_ISREG(st.st_mode) or st.st_nlink!=1 or
        st.st_uid!=expected_uid or st.st_gid!=expected_gid or
        stat.S_IMODE(st.st_mode) not in allowed_modes or st.st_size>limit):
        os.close(fd)
        deny(custody_code)
    return fd


def _validate_activation_permit(raw:bytes,pin:str,now:int)->dict:
    try: v=json.loads(raw.decode("utf-8"))
    except Exception: deny("OWNER_SIGNER_ACTIVATION_PERMIT_INVALID")
    keys={"kind","issue","environment","signerSpkiSha256","ownerApprovalReceiptSha256","issuedAtMs","expiresAtMs","maxSignatures"}
    if (not exact(v,keys) or v.get("kind")!="ISSUE1968_SIGNER_ACTIVATION_PERMIT_V1" or
        v.get("issue")!=ISSUE or v.get("environment")!=ENV or v.get("signerSpkiSha256")!=pin or
        not isinstance(v.get("ownerApprovalReceiptSha256"),str) or not HEX64.fullmatch(v["ownerApprovalReceiptSha256"]) or
        not safe_int(v.get("issuedAtMs")) or not safe_int(v.get("expiresAtMs")) or
        v["issuedAtMs"]>now or v["expiresAtMs"]<=now or v["expiresAtMs"]-v["issuedAtMs"]>300_000 or
        v.get("maxSignatures")!=1):
        deny("OWNER_SIGNER_ACTIVATION_PERMIT_SCOPE_INVALID")
    return v


def verify_activation_permit(path:str,pin:str,now:int,*,expected_uid:int=0,expected_gid:int=0)->dict:
    p=Path(path)
    dir_fd=_open_authorization_directory(p,expected_uid,expected_gid)
    try:
        fd=_open_root_control_file(dir_fd,p.name,{0o600},4096,
            "OWNER_SIGNER_ACTIVATION_PERMIT_MISSING","OWNER_SIGNER_ACTIVATION_PERMIT_CUSTODY_INVALID",expected_uid,expected_gid)
        try:
            raw=_read_fd_limited(fd,4096,"OWNER_SIGNER_ACTIVATION_PERMIT_INVALID")
        finally:
            os.close(fd)
        v=_validate_activation_permit(raw,pin,now)
        for name in ("owner-otp-verification.json","independent-review-readback.json","reviewer-receipt.json"):
            marker_fd=_open_root_control_file(dir_fd,name,{0o600,0o640},16_384,
                "ACTIVATION_EVIDENCE_MARKER_MISSING","ACTIVATION_EVIDENCE_MARKER_CUSTODY_INVALID",expected_uid,expected_gid)
            os.close(marker_fd)
        return v
    finally:
        os.close(dir_fd)

def verify_activation_credentials(credentials_dir:str,pin:str,now:int)->dict:
    # PID 1 loads the root-controlled originals as private, immutable
    # credentials. The signer never needs DAC privileges on /etc.
    if not credentials_dir:
        deny("SYSTEMD_CREDENTIALS_REQUIRED")
    root=Path(credentials_dir)
    if not root.is_absolute() or root.resolve()!=root:
        deny("SYSTEMD_CREDENTIAL_DIRECTORY_CUSTODY_INVALID")
    flags=os.O_RDONLY|getattr(os,"O_DIRECTORY",0)|getattr(os,"O_NOFOLLOW",0)
    try: fd=os.open(root,flags)
    except OSError: deny("SYSTEMD_CREDENTIAL_DIRECTORY_CUSTODY_INVALID")
    try:
        if not _credential_custody_valid(os.fstat(fd),directory=True):
            deny("SYSTEMD_CREDENTIAL_DIRECTORY_CUSTODY_INVALID")
        permit=_validate_activation_permit(_read_credential_at(fd,"enable-signing"),pin,now)
        for name in ("owner-otp-verification.json","independent-review-readback.json","reviewer-receipt.json"):
            _read_credential_at(fd,name,16_384)
        return permit
    finally:
        os.close(fd)


def startup_config(env:dict[str,str],now:int)->dict:
    if env.get("CST_DEV_ISSUE1968_SIGNING_ENABLED")!="true": deny("SIGNING_DEFAULT_OFF")
    pin=env.get("CST_DEV_ISSUE1968_OWNER_SIGNER_SPKI_SHA256","")
    if pin!=env.get("CST_DEV_ISSUE1968_EXPECTED_SPKI_SHA256") or not HEX64.fullmatch(pin): deny("SIGNER_PIN_CONFIGURATION_MISMATCH")
    source_sha=env.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_SHA","")
    if not GIT40.fullmatch(source_sha): deny("SIGNER_SOURCE_SHA_PIN_REQUIRED")
    source_file_sha=env.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_FILE_SHA256","")
    if not HEX64.fullmatch(source_file_sha): deny("SIGNER_SOURCE_FILE_SHA_PIN_REQUIRED")
    nums={}
    for name in ("CST_DEV_ISSUE1968_ALLOWED_CLIENT_UID","CST_DEV_ISSUE1968_ALLOWED_CLIENT_GID","CST_DEV_ISSUE1968_EVIDENCE_READER_UID","CST_DEV_ISSUE1968_EVIDENCE_READER_GID"):
        v=env.get(name,"")
        if not v.isdigit(): deny("SIGNER_TRUST_BOUNDARY_CONFIGURATION_MISSING")
        nums[name]=int(v)
    permit=verify_activation_credentials(env.get("CREDENTIALS_DIRECTORY",""),pin,now)
    return {"pin":pin,"permit":permit,"uids":nums,"sourceFileSha256":source_file_sha}

def run_server(path:str,client_uid:int,client_gid:int,private:Ed25519PrivateKey,pin:str,
               reader:Callable[[dict],dict],state_dir:str,activation_expires_at_ms:int)->None:
    p=Path(path)
    if len(str(p))>100 or p.exists() or p.is_symlink() or not p.parent.is_dir() or p.parent.is_symlink():
        deny("SIGNER_SOCKET_PATH_INVALID")
    parent=os.lstat(p.parent)
    if (stat.S_ISLNK(parent.st_mode) or not stat.S_ISDIR(parent.st_mode) or
        parent.st_uid!=os.geteuid() or parent.st_gid!=client_gid or stat.S_IMODE(parent.st_mode)!=0o750):
        deny("SIGNER_RUNTIME_DIRECTORY_CUSTODY_INVALID")
    server=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
    try:
        server.bind(str(p)); os.chmod(p,0o660); os.chown(p,-1,client_gid); server.listen(8)
        while True:
            remaining=activation_expires_at_ms-int(time.time()*1000)
            if remaining<=0: break
            server.settimeout(min(1.0,remaining/1000))
            try: conn,_=server.accept()
            except socket.timeout: continue
            try:
                conn.settimeout(5.0)
                uid,gid=peer_identity(conn)
                if uid!=client_uid or gid!=client_gid: deny("SIGNER_CLIENT_PEER_DENIED")
                req=read_frame(conn,MAX_FRAME)
                response=process_sign_request(req,private_key=private,pin=pin,
                    evidence_reader=reader,state_dir=state_dir,
                    activation_expires_at_ms=activation_expires_at_ms)
            except SignerError as e: response={"kind":ERR_KIND,"code":e.code}
            except Exception: response={"kind":ERR_KIND,"code":"SIGNER_INTERNAL_ERROR"}
            try: send_frame(conn,response)
            except Exception: pass
            conn.close()
    finally:
        server.close()
        try: p.unlink()
        except OSError: pass

def create_durable_marker(state_dir:str|Path,name:str,payload:dict,already_exists_code:str)->None:
    if not name or Path(name).name!=name or name in (".",".."): deny("SIGNER_STATE_MARKER_NAME_INVALID")
    root=Path(state_dir)
    try: st=os.lstat(root)
    except OSError: deny("SIGNER_STATE_DIRECTORY_MISSING")
    if (stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode) or
        stat.S_IMODE(st.st_mode)!=0o700 or st.st_uid!=os.geteuid()):
        deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
    dir_flags=os.O_RDONLY|getattr(os,"O_DIRECTORY",0)|getattr(os,"O_NOFOLLOW",0)
    try: dir_fd=os.open(root,dir_flags)
    except OSError: deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
    try:
        opened=os.fstat(dir_fd)
        if (not stat.S_ISDIR(opened.st_mode) or stat.S_IMODE(opened.st_mode)!=0o700 or
            opened.st_uid!=os.geteuid()):
            deny("SIGNER_STATE_DIRECTORY_CUSTODY_INVALID")
        flags=os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,"O_NOFOLLOW",0)
        try: fd=os.open(name,flags,0o600,dir_fd=dir_fd)
        except FileExistsError: deny(already_exists_code)
        except OSError: deny("SIGNER_ACTIVATION_MARKER_WRITE_FAILED")
        try:
            view=memoryview(canonical(payload))
            while view:
                written=os.write(fd,view)
                if written<=0: raise OSError("short activation marker write")
                view=view[written:]
            os.fsync(fd)
        except Exception:
            try:
                os.unlink(name,dir_fd=dir_fd)
                os.fsync(dir_fd)
            except OSError: pass
            deny("SIGNER_ACTIVATION_MARKER_WRITE_FAILED")
        finally:
            os.close(fd)
        try: os.fsync(dir_fd)
        except OSError: deny("SIGNER_ACTIVATION_MARKER_WRITE_FAILED")
    finally:
        os.close(dir_fd)


def main()->int:
    try:
        env=dict(os.environ); now=int(time.time()*1000)
        if env.get("CST_DEV_ISSUE1968_SIGNING_ENABLED")!="true": deny("SIGNING_DEFAULT_OFF")
        verify_source_artifact(__file__,env.get("CST_DEV_ISSUE1968_EXPECTED_SIGNER_SOURCE_FILE_SHA256",""))
        cfg=startup_config(env,now)
        creds=env.get("CREDENTIALS_DIRECTORY","")
        state=env.get("STATE_DIRECTORY","")
        if not creds or not state: deny("SYSTEMD_CREDENTIAL_OR_STATE_DIRECTORY_REQUIRED")
        private,_=load_keys(creds,cfg["pin"])
        state_dir=Path(state)
        create_durable_marker(state_dir,"activation-used",
            {"permitIssuedAtMs":cfg["permit"]["issuedAtMs"],"startedAtMs":now,"maxSignatures":1},
            "SIGNER_ACTIVATION_ALREADY_USED")
        reader_path=env.get("CST_DEV_ISSUE1968_EVIDENCE_READER_SOCKET","/run/cst1968-evidence/verify.sock")
        reader_gid=cfg["uids"]["CST_DEV_ISSUE1968_EVIDENCE_READER_GID"]
        reader_uid=cfg["uids"]["CST_DEV_ISSUE1968_EVIDENCE_READER_UID"]
        if reader_path!="/run/cst1968-evidence/verify.sock" or reader_uid<=0 or reader_gid<=0:
            deny("INDEPENDENT_READER_SOCKET_CUSTODY_INVALID")
        def reader(payload): return read_evidence_socket(reader_path,payload,reader_gid,reader_uid)
        run_server(env.get("CST_DEV_ISSUE1968_SIGNER_SOCKET","/run/cst-issue1968-signer-dev/sign.sock"),
            cfg["uids"]["CST_DEV_ISSUE1968_ALLOWED_CLIENT_UID"],cfg["uids"]["CST_DEV_ISSUE1968_ALLOWED_CLIENT_GID"],
            private,cfg["pin"],reader,state,cfg["permit"]["expiresAtMs"])
    except SignerError as e:
        print("ISSUE1968_SIGNER_REFUSED="+e.code,file=sys.stderr); return 78
    except Exception:
        print("ISSUE1968_SIGNER_REFUSED=STARTUP_FAILURE",file=sys.stderr); return 78
    return 0

if __name__=="__main__":
    raise SystemExit(main())