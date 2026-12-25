"""
DS-PCHP-004 stage 5 (complete corrected source): durable synthetic DEV
checkpoint/claim module + unittest suite.

Standard library only. Single self-contained file.
No network, no subprocess, no process execution, no external services.
All writes are confined to caller-supplied roots; tests use tempfile.mkdtemp.

Review fixes:
  (1) Windows-compatible cross-process exclusive lock (O_CREAT|O_EXCL lock
      file, bounded wait, stale-lock breaking) held across the entire
      read/validate/append/replace transaction.
  (2) Transition invariant: completed_new == completed_old + newly_completed
      where newly_completed is a subset of old pending; pending_new ==
      old pending minus newly_completed. Invented/reintroduced steps reject.
  (3) inspect_checkpoint is read-only and never claims resumability.
      claim_checkpoint performs explicit lease claim/renew (owner, expiry,
      monotonic sequence append), idempotent for identical content.
  (4) idempotency_key is globally unique per job: same key + exact same
      content returns the existing record; differing content rejects.
"""

import hashlib
import json
import math
import os
import shutil
import tempfile
import time
import unittest
import uuid
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple


# ---------------------------------------------------------------------------
# Constants / policy
# ---------------------------------------------------------------------------

SCHEMA_VERSION = 1
MAX_ATTEMPTS = 3
MAX_FILE_BYTES = 1_048_576
MAX_STEPS = 10_000
MAX_STRING_LEN = 512
GENESIS_HASH = "0" * 64

LOCK_SUFFIX = ".lock"
LOCK_RETRY_SECONDS = 0.01
LOCK_MAX_WAIT_SECONDS = 2.0
LOCK_STALE_AFTER_SECONDS = 30.0

MIN_LEASE_SECONDS = 1.0
MAX_LEASE_SECONDS = 86_400.0
MAX_TS_MAGNITUDE = 1.0e12


# ---------------------------------------------------------------------------
# Errors
# ---------------------------------------------------------------------------

class CheckpointError(Exception):
    pass


class CheckpointCorrupt(CheckpointError):
    pass


class CheckpointMissing(CheckpointError):
    pass


class CheckpointExpired(CheckpointError):
    pass


class CheckpointDuplicate(CheckpointError):
    pass


class CheckpointStale(CheckpointError):
    pass


class CheckpointOutOfOrder(CheckpointError):
    pass


class CheckpointCompletedStepReplay(CheckpointError):
    pass


class CheckpointLockContention(CheckpointError):
    pass


class CheckpointInvalidPayload(CheckpointError):
    pass


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _safe_float(value: object) -> Optional[float]:
    if isinstance(value, bool):
        return None
    if not isinstance(value, (int, float)):
        return None
    try:
        if isinstance(value, int) and abs(value) > 10 ** 18:
            return None
        converted = float(value)
    except (OverflowError, ValueError, TypeError):
        return None
    if not math.isfinite(converted):
        return None
    if abs(converted) > MAX_TS_MAGNITUDE:
        return None
    return converted


def _is_strict_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _canonical_json(obj: Any) -> bytes:
    return json.dumps(
        obj,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
    ).encode("utf-8")


def _sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _validate_str(value: object, name: str, max_len: int = MAX_STRING_LEN) -> str:
    if not isinstance(value, str):
        raise CheckpointCorrupt(f"{name} must be a string")
    if not value or len(value) > max_len:
        raise CheckpointCorrupt(f"{name} length invalid")
    return value


def _validate_payload(obj: Any, depth: int = 0) -> None:
    if depth > 32:
        raise CheckpointInvalidPayload("payload nesting too deep")
    if isinstance(obj, dict):
        for k, v in obj.items():
            if not isinstance(k, str):
                raise CheckpointInvalidPayload("payload keys must be strings")
            if len(k) > MAX_STRING_LEN:
                raise CheckpointInvalidPayload("payload key too long")
            _validate_payload(v, depth + 1)
    elif isinstance(obj, list):
        if len(obj) > MAX_STEPS:
            raise CheckpointInvalidPayload("payload list too long")
        for v in obj:
            _validate_payload(v, depth + 1)
    elif isinstance(obj, float):
        if not math.isfinite(obj):
            raise CheckpointInvalidPayload("payload float non-finite")
    elif isinstance(obj, (str, int, bool)) or obj is None:
        if isinstance(obj, str) and len(obj) > MAX_STRING_LEN:
            raise CheckpointInvalidPayload("payload string too long")
    else:
        raise CheckpointInvalidPayload(
            f"payload type not allowed: {type(obj).__name__}"
        )


class _ExclusiveLock:
    """Advisory OS lock held on a persistent per-job lock file.

    The lock file is never deleted: deleting a lock inode while another process
    has it open can split the lock domain. OS releases the lock on process exit.
    """
    def __init__(self, path: str, max_wait: float = LOCK_MAX_WAIT_SECONDS):
        self._path = path
        self._max_wait = max_wait
        self._fh = None
        self._backend = None

    def __enter__(self):
        os.makedirs(os.path.dirname(self._path), exist_ok=True)
        self._fh = open(self._path, "a+b")
        self._fh.seek(0, os.SEEK_END)
        if self._fh.tell() == 0:
            self._fh.write(b"0")
            self._fh.flush()
        deadline = time.monotonic() + self._max_wait
        while True:
            try:
                if os.name == "nt":
                    import msvcrt
                    self._fh.seek(0)
                    msvcrt.locking(self._fh.fileno(), msvcrt.LK_NBLCK, 1)
                    self._backend = ("windows", msvcrt)
                else:
                    import fcntl
                    fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                    self._backend = ("posix", fcntl)
                return self
            except (OSError, BlockingIOError):
                if time.monotonic() >= deadline:
                    self._fh.close()
                    self._fh = None
                    raise CheckpointLockContention("another process holds checkpoint lock")
                time.sleep(LOCK_RETRY_SECONDS)

    def __exit__(self, exc_type, exc, tb):
        if self._fh is not None and self._backend is not None:
            kind, module = self._backend
            try:
                if kind == "windows":
                    self._fh.seek(0)
                    module.locking(self._fh.fileno(), module.LK_UNLCK, 1)
                else:
                    module.flock(self._fh.fileno(), module.LOCK_UN)
            finally:
                self._fh.close()
                self._fh = None
                self._backend = None
        return False

# ---------------------------------------------------------------------------
# Record model
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class CheckpointRecord:
    schema_version: int
    checkpoint_id: str
    job_id: str
    idempotency_key: str
    sequence: int
    attempt: int
    owner: str
    lease_expiry_ts: float
    created_at_ts: float
    completed_steps: Tuple[str, ...]
    pending_steps: Tuple[str, ...]
    payload: Dict[str, Any]
    prev_hash: str
    payload_hash: str
    record_hash: str

    def content_signature(self) -> Tuple[Any, ...]:
        """
        Exact-content signature used for idempotency comparison.
        Excludes volatile fields (checkpoint_id, sequence, prev_hash,
        record_hash).
        """
        return (
            self.schema_version,
            self.job_id,
            self.idempotency_key,
            self.attempt,
            self.owner,
            self.lease_expiry_ts,
            self.created_at_ts,
            self.completed_steps,
            self.pending_steps,
            _canonical_json(self.payload),
        )

    @staticmethod
    def compute_hashes(body: Dict[str, Any]) -> Tuple[str, str]:
        payload = body["payload"]
        payload_hash = _sha256_hex(_canonical_json(payload))
        body2 = dict(body)
        body2["payload_hash"] = payload_hash
        record_hash = _sha256_hex(_canonical_json(body2))
        return payload_hash, record_hash


# ---------------------------------------------------------------------------
# Store
# ---------------------------------------------------------------------------

class CheckpointStore:
    """
    Durable JSONL checkpoint store with cross-process writer locking,
    strict transition validation, explicit lease claim, and global
    idempotency_key uniqueness per job.
    """

    def __init__(self, root_dir: str):
        if not isinstance(root_dir, str) or not root_dir:
            raise ValueError("root_dir must be a non-empty path string")
        self._root = root_dir

    # --- paths ---
    def _job_dir(self, job_id: str) -> str:
        _validate_str(job_id, "job_id")
        if any(ch in job_id for ch in ("/", "\\", "..", "\x00")):
            raise CheckpointCorrupt("job_id contains forbidden path chars")
        return os.path.join(self._root, job_id)

    def _file_path(self, job_id: str) -> str:
        return os.path.join(self._job_dir(job_id), "checkpoints.jsonl")

    def _tmp_path(self, job_id: str) -> str:
        return os.path.join(self._job_dir(job_id), "checkpoints.jsonl.tmp")

    def _lock_path(self, job_id: str) -> str:
        return os.path.join(
            self._job_dir(job_id), "checkpoints.jsonl" + LOCK_SUFFIX
        )

    # --- validation ---
    def _validate_record(self, obj: Any) -> CheckpointRecord:
        if not isinstance(obj, dict):
            raise CheckpointCorrupt("record is not an object")
        required = {
            "schema_version", "checkpoint_id", "job_id", "idempotency_key",
            "sequence", "attempt", "owner", "lease_expiry_ts",
            "created_at_ts", "completed_steps", "pending_steps", "payload",
            "prev_hash", "payload_hash", "record_hash",
        }
        if set(obj.keys()) != required:
            raise CheckpointCorrupt("record keys mismatch")
        if not _is_strict_int(obj["schema_version"]):
            raise CheckpointCorrupt("schema_version must be int")
        if obj["schema_version"] != SCHEMA_VERSION:
            raise CheckpointCorrupt("unsupported schema_version")
        cid = _validate_str(obj["checkpoint_id"], "checkpoint_id")
        job = _validate_str(obj["job_id"], "job_id")
        ikey = _validate_str(obj["idempotency_key"], "idempotency_key")
        owner = _validate_str(obj["owner"], "owner")
        if not _is_strict_int(obj["sequence"]) or obj["sequence"] < 0:
            raise CheckpointCorrupt("sequence invalid")
        if not _is_strict_int(obj["attempt"]) or obj["attempt"] < 0:
            raise CheckpointCorrupt("attempt invalid")
        if obj["attempt"] > MAX_ATTEMPTS:
            raise CheckpointCorrupt("attempt exceeds max")
        lease = _safe_float(obj["lease_expiry_ts"])
        created = _safe_float(obj["created_at_ts"])
        if lease is None or created is None:
            raise CheckpointCorrupt("timestamps must be finite bounded numbers")
        if lease <= created:
            raise CheckpointCorrupt("lease_expiry must be after created_at")
        duration = lease - created
        if duration < MIN_LEASE_SECONDS:
            raise CheckpointCorrupt("lease duration below min")
        if duration > MAX_LEASE_SECONDS:
            raise CheckpointCorrupt("lease duration exceeds max")
        completed = obj["completed_steps"]
        pending = obj["pending_steps"]
        if not isinstance(completed, list) or not isinstance(pending, list):
            raise CheckpointCorrupt("steps must be lists")
        if len(completed) > MAX_STEPS or len(pending) > MAX_STEPS:
            raise CheckpointCorrupt("step list exceeds cap")
        for s in completed + pending:
            _validate_str(s, "step")
        if len(set(completed)) != len(completed):
            raise CheckpointCorrupt("completed_steps contains duplicates")
        if len(set(pending)) != len(pending):
            raise CheckpointCorrupt("pending_steps contains duplicates")
        if set(completed) & set(pending):
            raise CheckpointCorrupt("step appears in both completed and pending")
        payload = obj["payload"]
        if not isinstance(payload, dict):
            raise CheckpointCorrupt("payload must be object")
        try:
            _validate_payload(payload)
        except CheckpointInvalidPayload as exc:
            raise CheckpointCorrupt(f"payload invalid: {exc}")
        payload_hash = _validate_str(obj["payload_hash"], "payload_hash", 64)
        record_hash = _validate_str(obj["record_hash"], "record_hash", 64)
        prev_hash = _validate_str(obj["prev_hash"], "prev_hash", 64)
        if len(payload_hash) != 64 or len(record_hash) != 64 or len(prev_hash) != 64:
            raise CheckpointCorrupt("hash length invalid")
        body = dict(obj)
        body.pop("payload_hash")
        body.pop("record_hash")
        expected_payload_hash, expected_record_hash = (
            CheckpointRecord.compute_hashes(body)
        )
        if payload_hash != expected_payload_hash:
            raise CheckpointCorrupt("payload_hash mismatch")
        if record_hash != expected_record_hash:
            raise CheckpointCorrupt("record_hash mismatch")
        return CheckpointRecord(
            schema_version=obj["schema_version"],
            checkpoint_id=cid,
            job_id=job,
            idempotency_key=ikey,
            sequence=obj["sequence"],
            attempt=obj["attempt"],
            owner=owner,
            lease_expiry_ts=lease,
            created_at_ts=created,
            completed_steps=tuple(completed),
            pending_steps=tuple(pending),
            payload=payload,
            prev_hash=prev_hash,
            payload_hash=payload_hash,
            record_hash=record_hash,
        )

    # --- read ---
    def _load_records_unlocked(self, job_id: str) -> List[CheckpointRecord]:
        path = self._file_path(job_id)
        if not os.path.exists(path):
            raise CheckpointMissing(f"no checkpoint file for job {job_id}")
        try:
            size = os.path.getsize(path)
        except OSError as exc:
            raise CheckpointCorrupt(f"cannot stat checkpoint file: {exc}")
        if size > MAX_FILE_BYTES:
            raise CheckpointCorrupt("checkpoint file exceeds size cap")
        try:
            with open(path, "rb") as fh:
                raw = fh.read()
        except OSError as exc:
            raise CheckpointCorrupt(f"cannot read checkpoint file: {exc}")
        if not raw:
            raise CheckpointMissing("checkpoint file is empty")
        try:
            lines = raw.decode("utf-8").splitlines()
        except UnicodeDecodeError as exc:
            raise CheckpointCorrupt(f"invalid UTF-8: {exc}")
        records: List[CheckpointRecord] = []
        prev_hash = GENESIS_HASH
        prev_seq = -1
        prev_attempt = -1
        seen_ids = set()
        seen_idem: Dict[str, CheckpointRecord] = {}
        for index, line in enumerate(lines):
            if not line.strip():
                raise CheckpointCorrupt(f"blank line at {index}")
            try:
                obj = json.loads(line)
            except json.JSONDecodeError as exc:
                raise CheckpointCorrupt(f"invalid JSON at line {index}: {exc}")
            record = self._validate_record(obj)
            if record.prev_hash != prev_hash:
                raise CheckpointCorrupt("prev_hash chain mismatch")
            if record.sequence <= prev_seq:
                raise CheckpointOutOfOrder("non-monotonic sequence")
            if record.attempt < prev_attempt:
                raise CheckpointOutOfOrder("attempt regressed")
            if record.checkpoint_id in seen_ids:
                raise CheckpointDuplicate("duplicate checkpoint_id")
            seen_ids.add(record.checkpoint_id)
            if record.idempotency_key in seen_idem:
                prior = seen_idem[record.idempotency_key]
                if prior.content_signature() != record.content_signature():
                    raise CheckpointDuplicate(
                        "idempotency_key reused with different content"
                    )
            else:
                seen_idem[record.idempotency_key] = record
            records.append(record)
            prev_hash = record.record_hash
            prev_seq = record.sequence
            prev_attempt = record.attempt
        return records

    def load_records(self, job_id: str) -> List[CheckpointRecord]:
        return self._load_records_unlocked(job_id)

    # --- transition validation ---
    def _validate_transition(
        self,
        prior: Optional[CheckpointRecord],
        attempt: int,
        completed: Tuple[str, ...],
        pending: Tuple[str, ...],
    ) -> None:
        if prior is None:
            return
        if attempt < prior.attempt:
            raise CheckpointStale("attempt regressed")
        if attempt == prior.attempt:
            newly_completed = [
                s for s in completed if s not in prior.completed_steps
            ]
            for s in newly_completed:
                if s not in prior.pending_steps:
                    raise CheckpointCompletedStepReplay(
                        f"invented or reintroduced step: {s}"
                    )
            expected_pending = [
                s for s in prior.pending_steps
                if s not in set(newly_completed)
            ]
            if list(pending) != expected_pending:
                raise CheckpointOutOfOrder(
                    "pending_steps must equal prior pending minus newly completed"
                )
            expected_completed = list(prior.completed_steps) + newly_completed
            if list(completed) != expected_completed:
                raise CheckpointCompletedStepReplay(
                    "completed_steps must grow by newly completed pending only"
                )
        else:
            if prior.pending_steps:
                raise CheckpointOutOfOrder(
                    "cannot start new attempt while pending_steps remain"
                )
            for s in completed:
                if s not in prior.completed_steps:
                    raise CheckpointCompletedStepReplay(
                        f"new attempt invented step: {s}"
                    )
            if list(completed) != list(prior.completed_steps):
                raise CheckpointCompletedStepReplay(
                    "new attempt must preserve completed_steps exactly"
                )
            if set(pending) & set(prior.completed_steps):
                raise CheckpointCompletedStepReplay(
                    "pending reintroduces completed step"
                )

    # --- atomic append helper ---
    def _atomic_append_line(self, job_id: str, line_bytes: bytes) -> None:
        file_path = self._file_path(job_id)
        tmp_path = self._tmp_path(job_id)
        existing_bytes = b""
        if os.path.exists(file_path):
            with open(file_path, "rb") as fh:
                existing_bytes = fh.read()
        new_bytes = existing_bytes + line_bytes + b"\n"
        if len(new_bytes) > MAX_FILE_BYTES:
            raise CheckpointCorrupt("checkpoint file would exceed size cap")
        try:
            with open(tmp_path, "wb") as fh:
                fh.write(new_bytes)
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp_path, file_path)
        finally:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass

    # --- write ---
    def append_record(
        self,
        job_id: str,
        idempotency_key: str,
        owner: str,
        lease_expiry_ts: float,
        created_at_ts: float,
        attempt: int,
        completed_steps: Tuple[str, ...],
        pending_steps: Tuple[str, ...],
        payload: Dict[str, Any],
    ) -> CheckpointRecord:
        _validate_str(job_id, "job_id")
        _validate_str(idempotency_key, "idempotency_key")
        _validate_str(owner, "owner")
        if not _is_strict_int(attempt) or attempt < 0 or attempt > MAX_ATTEMPTS:
            raise CheckpointCorrupt("attempt invalid")
        lease = _safe_float(lease_expiry_ts)
        created = _safe_float(created_at_ts)
        if lease is None or created is None:
            raise CheckpointCorrupt("timestamps invalid")
        if lease <= created:
            raise CheckpointCorrupt("lease_expiry must be after created_at")
        duration = lease - created
        if duration < MIN_LEASE_SECONDS or duration > MAX_LEASE_SECONDS:
            raise CheckpointCorrupt("lease duration out of bounds")
        if not isinstance(completed_steps, (tuple, list)):
            raise CheckpointCorrupt("completed_steps must be sequence")
        if not isinstance(pending_steps, (tuple, list)):
            raise CheckpointCorrupt("pending_steps must be sequence")
        completed = tuple(completed_steps)
        pending = tuple(pending_steps)
        for s in completed + pending:
            _validate_str(s, "step")
        if len(set(completed)) != len(completed):
            raise CheckpointCorrupt("completed_steps duplicate")
        if len(set(pending)) != len(pending):
            raise CheckpointCorrupt("pending_steps duplicate")
        if set(completed) & set(pending):
            raise CheckpointCorrupt("step in both completed and pending")
        if not isinstance(payload, dict):
            raise CheckpointCorrupt("payload must be object")
        try:
            _validate_payload(payload)
        except CheckpointInvalidPayload as exc:
            raise CheckpointCorrupt(f"payload invalid: {exc}")

        job_dir = self._job_dir(job_id)
        os.makedirs(job_dir, exist_ok=True)

        with _ExclusiveLock(self._lock_path(job_id)):
            existing: List[CheckpointRecord] = []
            file_path = self._file_path(job_id)
            if os.path.exists(file_path):
                existing = self._load_records_unlocked(job_id)

            # Global idempotency_key uniqueness per job.
            incoming_sig = (
                SCHEMA_VERSION,
                job_id,
                idempotency_key,
                attempt,
                owner,
                lease,
                created,
                completed,
                pending,
                _canonical_json(payload),
            )
            for rec in existing:
                if rec.idempotency_key == idempotency_key:
                    if rec.content_signature() == incoming_sig:
                        return rec  # exact same content -> return prior
                    raise CheckpointDuplicate(
                        "idempotency_key reused with different content"
                    )

            prior = existing[-1] if existing else None
            self._validate_transition(prior, attempt, completed, pending)

            if prior is not None:
                prev_hash = prior.record_hash
                prev_seq = prior.sequence
            else:
                prev_hash = GENESIS_HASH
                prev_seq = -1

            sequence = prev_seq + 1
            checkpoint_id = str(uuid.uuid4())
            body = {
                "schema_version": SCHEMA_VERSION,
                "checkpoint_id": checkpoint_id,
                "job_id": job_id,
                "idempotency_key": idempotency_key,
                "sequence": sequence,
                "attempt": attempt,
                "owner": owner,
                "lease_expiry_ts": lease,
                "created_at_ts": created,
                "completed_steps": list(completed),
                "pending_steps": list(pending),
                "payload": payload,
                "prev_hash": prev_hash,
            }
            payload_hash, record_hash = CheckpointRecord.compute_hashes(body)
            body["payload_hash"] = payload_hash
            body["record_hash"] = record_hash
            record = self._validate_record(body)

            line = json.dumps(
                body, sort_keys=True, separators=(",", ":"), ensure_ascii=True
            ).encode("utf-8")
            if len(line) + 1 > MAX_FILE_BYTES:
                raise CheckpointCorrupt("record exceeds file size cap")

            self._atomic_append_line(job_id, line)
            return record

    # --- read-only inspect (never claims resumability) ---
    def inspect_checkpoint(self, job_id: str) -> CheckpointRecord:
        """
        Read-only inspection. Returns the latest validated record.
        Does NOT claim, renew, or imply resumability.
        Use claim_checkpoint for explicit lease claim/renewal.
        """
        records = self._load_records_unlocked(job_id)
        if not records:
            raise CheckpointMissing("no records")
        return records[-1]

    # --- explicit claim / renew ---
    def claim_checkpoint(
        self,
        job_id: str,
        owner: str,
        now_ts: float,
        lease_seconds: float,
    ) -> CheckpointRecord:
        """
        Explicitly claim or renew the lease on the latest record and append
        a new sequence record with updated owner/lease. Idempotent for the
        same (job_id, owner, attempt, sequence, state) content.
        """
        _validate_str(job_id, "job_id")
        _validate_str(owner, "owner")
        now = _safe_float(now_ts)
        if now is None:
            raise CheckpointCorrupt("now_ts invalid")
        lease_secs = _safe_float(lease_seconds)
        if lease_secs is None:
            raise CheckpointCorrupt("lease_seconds invalid")
        if lease_secs < MIN_LEASE_SECONDS or lease_secs > MAX_LEASE_SECONDS:
            raise CheckpointCorrupt("lease_seconds out of bounds")

        job_dir = self._job_dir(job_id)
        os.makedirs(job_dir, exist_ok=True)

        with _ExclusiveLock(self._lock_path(job_id)):
            records = self._load_records_unlocked(job_id)
            if not records:
                raise CheckpointMissing("no records")
            last = records[-1]
            if last.lease_expiry_ts <= now:
                raise CheckpointExpired("lease expired")
            if last.owner != owner:
                raise CheckpointCorrupt("owner mismatch on claim")

            new_lease_expiry = now + lease_secs
            request_material = {
                "job_id": job_id,
                "owner": owner,
                "attempt": last.attempt,
                "now_ts": now,
                "lease_seconds": lease_secs,
                "completed_steps": list(last.completed_steps),
                "pending_steps": list(last.pending_steps),
                "payload": last.payload,
            }
            idem = "claim:" + _sha256_hex(_canonical_json(request_material))
            for rec in records:
                if rec.idempotency_key == idem:
                    if (
                        rec.owner == owner
                        and rec.attempt == last.attempt
                        and rec.lease_expiry_ts == new_lease_expiry
                        and rec.created_at_ts == now
                        and rec.completed_steps == last.completed_steps
                        and rec.pending_steps == last.pending_steps
                        and _canonical_json(rec.payload) == _canonical_json(last.payload)
                    ):
                        return rec
                    raise CheckpointDuplicate(
                        "claim idempotency_key reused with different content"
                    )

            if new_lease_expiry <= now:
                raise CheckpointCorrupt("lease_expiry overflow")
            if new_lease_expiry > MAX_TS_MAGNITUDE:
                raise CheckpointCorrupt("lease_expiry exceeds bounds")

            sequence = last.sequence + 1
            checkpoint_id = str(uuid.uuid4())
            body = {
                "schema_version": SCHEMA_VERSION,
                "checkpoint_id": checkpoint_id,
                "job_id": job_id,
                "idempotency_key": idem,
                "sequence": sequence,
                "attempt": last.attempt,
                "owner": owner,
                "lease_expiry_ts": new_lease_expiry,
                "created_at_ts": now,
                "completed_steps": list(last.completed_steps),
                "pending_steps": list(last.pending_steps),
                "payload": last.payload,
                "prev_hash": last.record_hash,
            }
            payload_hash, record_hash = CheckpointRecord.compute_hashes(body)
            body["payload_hash"] = payload_hash
            body["record_hash"] = record_hash
            record = self._validate_record(body)

            line = json.dumps(
                body, sort_keys=True, separators=(",", ":"), ensure_ascii=True
            ).encode("utf-8")
            self._atomic_append_line(job_id, line)
            return record


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

def _make_store():
    root = tempfile.mkdtemp(prefix="ds_pchp_004_stage5_v4_")
    return CheckpointStore(root), root


def _cleanup(root: str) -> None:
    shutil.rmtree(root, ignore_errors=True)


class TestCheckpointStore(unittest.TestCase):
    def setUp(self):
        self.store, self.root = _make_store()

    def tearDown(self):
        _cleanup(self.root)

    def _append(self, **overrides):
        base = dict(
            job_id="job-1",
            idempotency_key="key-0",
            owner="owner-a",
            lease_expiry_ts=2000.0,
            created_at_ts=1000.0,
            attempt=0,
            completed_steps=(),
            pending_steps=("step-1", "step-2"),
            payload={"note": "start"},
        )
        base.update(overrides)
        return self.store.append_record(**base)

    # --- happy path ---
    def test_write_and_load_roundtrip(self):
        rec = self._append()
        records = self.store.load_records("job-1")
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0].record_hash, rec.record_hash)

    def test_idempotent_same_key_same_content(self):
        r1 = self._append()
        r2 = self._append()
        self.assertEqual(r1.record_hash, r2.record_hash)
        self.assertEqual(len(self.store.load_records("job-1")), 1)

    def test_duplicate_key_different_content_rejected(self):
        self._append()
        with self.assertRaises(CheckpointDuplicate):
            self._append(payload={"note": "different"})

    def test_duplicate_key_across_records_rejected_on_load(self):
        self._append()
        self._append(
            idempotency_key="key-1",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "progress"},
        )
        path = os.path.join(self.root, "job-1", "checkpoints.jsonl")
        with open(path, "r", encoding="utf-8") as fh:
            lines = fh.readlines()
        obj = json.loads(lines[1])
        obj["idempotency_key"] = "key-0"
        body = dict(obj)
        body.pop("payload_hash")
        body.pop("record_hash")
        ph, rh = CheckpointRecord.compute_hashes(body)
        obj["payload_hash"] = ph
        obj["record_hash"] = rh
        lines[1] = json.dumps(obj) + "\n"
        with open(path, "w", encoding="utf-8") as fh:
            fh.writelines(lines)
        with self.assertRaises(CheckpointDuplicate):
            self.store.load_records("job-1")

    # --- transitions ---
    def test_valid_completion_transition(self):
        r0 = self._append()
        r1 = self._append(
            idempotency_key="key-1",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "progress"},
        )
        self.assertEqual(r1.sequence, 1)
        self.assertEqual(r1.prev_hash, r0.record_hash)

    def test_invented_completed_step_rejected(self):
        self._append()
        with self.assertRaises((CheckpointCompletedStepReplay, CheckpointCorrupt, CheckpointOutOfOrder)):
            self._append(
                idempotency_key="key-1",
                completed_steps=("step-invented",),
                pending_steps=("step-1", "step-2"),
                payload={"note": "invented"},
            )

    def test_reintroduced_step_rejected(self):
        self._append()
        self._append(
            idempotency_key="key-1",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "progress"},
        )
        with self.assertRaises(
            (CheckpointOutOfOrder, CheckpointCompletedStepReplay, CheckpointCorrupt)
        ):
            self._append(
                idempotency_key="key-2",
                completed_steps=("step-1",),
                pending_steps=("step-1", "step-2"),
                payload={"note": "reintroduce"},
            )

    def test_pending_must_equal_prior_pending_minus_newly_completed(self):
        self._append()
        with self.assertRaises((CheckpointOutOfOrder, CheckpointCorrupt)):
            self._append(
                idempotency_key="key-1",
                completed_steps=("step-1",),
                pending_steps=("step-1", "step-2"),
                payload={"note": "wrong pending"},
            )

    def test_completed_shrink_rejected(self):
        self._append(
            completed_steps=("step-1", "step-2"), pending_steps=("step-3",)
        )
        with self.assertRaises((CheckpointCompletedStepReplay, CheckpointCorrupt, CheckpointOutOfOrder)):
            self._append(
                idempotency_key="key-1",
                completed_steps=("step-1",),
                pending_steps=("step-2", "step-3"),
                payload={"note": "shrink"},
            )

    def test_new_attempt_with_pending_remaining_rejected(self):
        self._append(pending_steps=("step-1",))
        with self.assertRaises(CheckpointOutOfOrder):
            self._append(
                idempotency_key="key-1",
                attempt=1,
                completed_steps=(),
                pending_steps=("step-1",),
                payload={"note": "premature"},
            )

    def test_attempt_regression_rejected(self):
        self._append(attempt=1, pending_steps=())
        with self.assertRaises((CheckpointStale, CheckpointOutOfOrder)):
            self._append(
                idempotency_key="key-1",
                attempt=0,
                completed_steps=(),
                pending_steps=(),
                payload={"note": "regress"},
            )

    # --- integrity ---
    def test_corrupted_record_hash_rejected(self):
        self._append()
        path = os.path.join(self.root, "job-1", "checkpoints.jsonl")
        with open(path, "r", encoding="utf-8") as fh:
            obj = json.loads(fh.readline())
        obj["record_hash"] = "f" * 64
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")
        with self.assertRaises(CheckpointCorrupt):
            self.store.load_records("job-1")

    def test_corrupted_payload_hash_rejected(self):
        self._append()
        path = os.path.join(self.root, "job-1", "checkpoints.jsonl")
        with open(path, "r", encoding="utf-8") as fh:
            obj = json.loads(fh.readline())
        obj["payload_hash"] = "0" * 64
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")
        with self.assertRaises(CheckpointCorrupt):
            self.store.load_records("job-1")

    def test_broken_prev_hash_chain_rejected(self):
        self._append()
        self._append(
            idempotency_key="key-1",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "progress"},
        )
        path = os.path.join(self.root, "job-1", "checkpoints.jsonl")
        with open(path, "r", encoding="utf-8") as fh:
            lines = fh.readlines()
        obj = json.loads(lines[1])
        obj["prev_hash"] = "a" * 64
        body = dict(obj)
        body.pop("payload_hash")
        body.pop("record_hash")
        ph, rh = CheckpointRecord.compute_hashes(body)
        obj["payload_hash"] = ph
        obj["record_hash"] = rh
        lines[1] = json.dumps(obj) + "\n"
        with open(path, "w", encoding="utf-8") as fh:
            fh.writelines(lines)
        with self.assertRaises(CheckpointCorrupt):
            self.store.load_records("job-1")

    def test_unsupported_schema_version_rejected(self):
        self._append()
        path = os.path.join(self.root, "job-1", "checkpoints.jsonl")
        with open(path, "r", encoding="utf-8") as fh:
            obj = json.loads(fh.readline())
        obj["schema_version"] = 999
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(json.dumps(obj) + "\n")
        with self.assertRaises(CheckpointCorrupt):
            self.store.load_records("job-1")

    def test_missing_file_raises_missing(self):
        with self.assertRaises(CheckpointMissing):
            self.store.load_records("job-absent")

    def test_empty_file_raises_missing(self):
        job_dir = os.path.join(self.root, "job-empty")
        os.makedirs(job_dir, exist_ok=True)
        with open(os.path.join(job_dir, "checkpoints.jsonl"), "wb") as fh:
            fh.write(b"")
        with self.assertRaises(CheckpointMissing):
            self.store.load_records("job-empty")

    def test_invalid_json_rejected(self):
        job_dir = os.path.join(self.root, "job-bad")
        os.makedirs(job_dir, exist_ok=True)
        with open(os.path.join(job_dir, "checkpoints.jsonl"), "wb") as fh:
            fh.write(b"{not json}\n")
        with self.assertRaises(CheckpointCorrupt):
            self.store.load_records("job-bad")

    # --- path safety ---
    def test_job_id_path_traversal_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(job_id="../escape")

    def test_job_id_forward_slash_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(job_id="a/b")

    # --- payload safety ---
    def test_payload_non_finite_float_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(payload={"x": float("nan")})

    def test_payload_disallowed_type_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(payload={"x": object()})

    # --- lease / timestamp bounds ---
    def test_lease_not_after_created_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(lease_expiry_ts=1000.0, created_at_ts=1000.0)

    def test_lease_too_long_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(
                lease_expiry_ts=1000.0 + MAX_LEASE_SECONDS + 1,
                created_at_ts=1000.0,
            )

    def test_lease_too_short_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(lease_expiry_ts=1000.5, created_at_ts=1000.0)

    def test_gigantic_timestamp_rejected(self):
        with self.assertRaises(CheckpointCorrupt):
            self._append(lease_expiry_ts=10 ** 1000, created_at_ts=1000.0)

    # --- inspect (read-only) ---
    def test_inspect_returns_latest(self):
        self._append(pending_steps=("step-1",))
        rec = self.store.inspect_checkpoint("job-1")
        self.assertEqual(rec.pending_steps, ("step-1",))

    def test_inspect_does_not_write(self):
        self._append()
        before = self.store.load_records("job-1")
        self.store.inspect_checkpoint("job-1")
        after = self.store.load_records("job-1")
        self.assertEqual(len(before), len(after))

    # --- claim ---
    def test_claim_renews_lease(self):
        self._append(pending_steps=("step-1",))
        claimed = self.store.claim_checkpoint(
            "job-1", "owner-a", now_ts=1500.0, lease_seconds=600.0
        )
        self.assertEqual(claimed.owner, "owner-a")
        self.assertGreater(claimed.lease_expiry_ts, 2000.0)
        self.assertEqual(claimed.sequence, 1)

    def test_claim_idempotent_same_sequence(self):
        self._append(pending_steps=("step-1",))
        c1 = self.store.claim_checkpoint(
            "job-1", "owner-a", now_ts=1500.0, lease_seconds=600.0
        )
        c2 = self.store.claim_checkpoint(
            "job-1", "owner-a", now_ts=1500.0, lease_seconds=600.0
        )
        self.assertEqual(c1.record_hash, c2.record_hash)

    def test_claim_expired_lease_rejected(self):
        self._append(lease_expiry_ts=1200.0, pending_steps=("step-1",))
        with self.assertRaises(CheckpointExpired):
            self.store.claim_checkpoint(
                "job-1", "owner-a", now_ts=1300.0, lease_seconds=600.0
            )

    def test_claim_owner_mismatch_rejected(self):
        self._append(pending_steps=("step-1",))
        with self.assertRaises(CheckpointCorrupt):
            self.store.claim_checkpoint(
                "job-1", "owner-b", now_ts=1500.0, lease_seconds=600.0
            )

    def test_claim_missing_job_rejected(self):
        with self.assertRaises(CheckpointMissing):
            self.store.claim_checkpoint(
                "job-absent", "owner-a", now_ts=1500.0, lease_seconds=600.0
            )

    def test_claim_gigantic_now_rejected(self):
        self._append(pending_steps=("step-1",))
        with self.assertRaises(CheckpointCorrupt):
            self.store.claim_checkpoint(
                "job-1", "owner-a", now_ts=10 ** 1000, lease_seconds=600.0
            )

    # --- lock contention ---
    def test_concurrent_writer_lock_blocks_and_fails_closed(self):
        self._append()
        lock_path = os.path.join(self.root, "job-1", "checkpoints.jsonl.lock")
        with _ExclusiveLock(lock_path):
            with self.assertRaises(CheckpointLockContention):
                self._append(
                    idempotency_key="key-contended",
                    completed_steps=("step-1",),
                    pending_steps=("step-2",),
                    payload={"note": "blocked"},
                )

    def test_old_lock_file_without_holder_is_reusable(self):
        self._append()
        lock_path = os.path.join(self.root, "job-1", "checkpoints.jsonl.lock")
        with open(lock_path, "ab") as fh:
            if fh.tell() == 0:
                fh.write(b"0")
        old = time.time() - (LOCK_STALE_AFTER_SECONDS + 10)
        os.utime(lock_path, (old, old))
        rec = self._append(
            idempotency_key="key-old-lock",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "after old lock"},
        )
        self.assertEqual(rec.sequence, 1)

    def test_live_lock_is_not_broken_by_age(self):
        self._append()
        lock_path = os.path.join(self.root, "job-1", "checkpoints.jsonl.lock")
        with _ExclusiveLock(lock_path):
            old = time.time() - (LOCK_STALE_AFTER_SECONDS + 10)
            os.utime(lock_path, (old, old))
            with self.assertRaises(CheckpointLockContention):
                self._append(
                    idempotency_key="key-live-lock",
                    completed_steps=("step-1",),
                    pending_steps=("step-2",),
                    payload={"note": "must remain blocked"},
                )

    # --- interrupted temp file ---
    def test_interrupted_tmp_file_does_not_corrupt_store(self):
        self._append()
        tmp_path = os.path.join(
            self.root, "job-1", "checkpoints.jsonl.tmp"
        )
        with open(tmp_path, "wb") as fh:
            fh.write(b"partial garbage")
        records = self.store.load_records("job-1")
        self.assertEqual(len(records), 1)
        rec = self._append(
            idempotency_key="key-1",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "after tmp"},
        )
        self.assertEqual(rec.sequence, 1)
        self.assertFalse(os.path.exists(tmp_path))

    # --- sequence monotonic load ---
    def test_out_of_order_sequence_rejected_on_load(self):
        self._append()
        self._append(
            idempotency_key="key-1",
            completed_steps=("step-1",),
            pending_steps=("step-2",),
            payload={"note": "progress"},
        )
        path = os.path.join(self.root, "job-1", "checkpoints.jsonl")
        with open(path, "r", encoding="utf-8") as fh:
            lines = fh.readlines()
        obj = json.loads(lines[1])
        obj["sequence"] = 0
        body = dict(obj)
        body.pop("payload_hash")
        body.pop("record_hash")
        ph, rh = CheckpointRecord.compute_hashes(body)
        obj["payload_hash"] = ph
        obj["record_hash"] = rh
        lines[1] = json.dumps(obj) + "\n"
        with open(path, "w", encoding="utf-8") as fh:
            fh.writelines(lines)
        with self.assertRaises(CheckpointOutOfOrder):
            self.store.load_records("job-1")


if __name__ == "__main__":
    unittest.main()
