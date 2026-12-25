"""Synthetic Human alert outbox. This module never sends messages."""
from __future__ import annotations
import re
from typing import Optional
from checkpoint_store import CheckpointStore, CheckpointRecord, CheckpointCorrupt

ALERT_STEP = "human-notification-delivery"
ALLOWED_FAILURES = {"EXECUTOR_UNAVAILABLE", "BROWSER_SESSION_LOST", "RECOVERY_EXHAUSTED", "CHECKPOINT_INVALID", "LEASE_EXPIRED"}
SECRET_PATTERN = re.compile(r"(?i)(bearer\s+[A-Za-z0-9._-]{12,}|(?:api[_ -]?key|access[_ -]?token|password|secret)\s*[:=]\s*\S+)")

def queue_human_alert(store: CheckpointStore, *, event_id: str, job_id: str, failure_code: str, summary: str, next_action: str, created_at_ts: float, lease_seconds: float = 3600.0) -> Optional[CheckpointRecord]:
    """Queue a Human-review event in the local durable outbox; never delivers it."""
    if not isinstance(event_id, str) or not event_id or len(event_id) > 128 or any(c in event_id for c in ("/", "\\", "..")):
        raise CheckpointCorrupt("event_id invalid")
    if not isinstance(job_id, str) or not job_id or len(job_id) > 128:
        raise CheckpointCorrupt("job_id invalid")
    if failure_code not in ALLOWED_FAILURES:
        raise CheckpointCorrupt("failure_code not allowlisted")
    for name, value in (("summary", summary), ("next_action", next_action)):
        if not isinstance(value, str) or not value.strip() or len(value) > 500:
            raise CheckpointCorrupt(name + " invalid")
        if SECRET_PATTERN.search(value):
            raise CheckpointCorrupt(name + " appears to contain a secret")
    if not isinstance(created_at_ts, (int, float)) or isinstance(created_at_ts, bool):
        raise CheckpointCorrupt("created_at_ts invalid")
    if not isinstance(lease_seconds, (int, float)) or isinstance(lease_seconds, bool):
        raise CheckpointCorrupt("lease_seconds invalid")
    outbox_job = "human-alert-" + event_id
    payload = {
        "event_id": event_id,
        "source_job_id": job_id,
        "failure_code": failure_code,
        "summary": summary.strip(),
        "next_action": next_action.strip(),
        "recipient_group": "HUMAN_OPERATOR",
        "delivery_status": "PENDING_HUMAN_REVIEW",
        "delivery_performed": False,
    }
    return store.append_record(job_id=outbox_job, idempotency_key="human-alert:" + event_id, owner="DS-PCHP-004-local-outbox", lease_expiry_ts=float(created_at_ts) + float(lease_seconds), created_at_ts=float(created_at_ts), attempt=0, completed_steps=(), pending_steps=(ALERT_STEP,), payload=payload)
