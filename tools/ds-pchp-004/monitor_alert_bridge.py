"""Bridge local monitor snapshots into a synthetic Human-review outbox."""
from __future__ import annotations
import hashlib, json
from datetime import datetime
from typing import Any, Dict, Optional
from checkpoint_store import CheckpointStore, CheckpointRecord, CheckpointCorrupt
from human_notification import queue_human_alert

def evaluate_monitor_snapshot(store: CheckpointStore, snapshot: Dict[str, Any]) -> Optional[CheckpointRecord]:
    """Queue an alert only for explicitly observed unhealthy components.

    Unknown/NOT_CHECKED values are deliberately not treated as failures.
    This is a testable local bridge, not a scheduled task or message sender.
    """
    if not isinstance(snapshot, dict):
        raise CheckpointCorrupt("monitor snapshot must be an object")
    observed = []
    if snapshot.get("gateway") is False:
        observed.append("OpenClaw Gateway explicitly unhealthy")
    if snapshot.get("ollama") is False:
        observed.append("Ollama explicitly unhealthy")
    ds = snapshot.get("deepseek")
    if isinstance(ds, str) and ds.upper() in {"OFFLINE", "UNAVAILABLE", "SESSION_LOST"}:
        observed.append("DeepSeek browser session explicitly unavailable")
    elif isinstance(ds, str) and ds.upper() in {"PROBE_HOLD", "LOW_RAM_HOLD", "PROBE_ERROR_HOLD"}:
        observed.append("DeepSeek local admission probe failed or held")
    bs = snapshot.get("browserSession")
    if isinstance(bs, str) and bs.upper() in {"SESSION_LOST", "LOGIN_REQUIRED"}:
        observed.append("DeepSeek browser login/session explicitly unavailable")
    elif isinstance(bs, str) and bs.upper() in {"CONTROL_UNAVAILABLE", "PROBE_ERROR_HOLD"}:
        observed.append("OpenClaw browser control unavailable")
    if not observed:
        return None
    stamp = snapshot.get("time")
    if not isinstance(stamp, str) or not stamp:
        raise CheckpointCorrupt("monitor timestamp missing")
    try:
        created = datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except (ValueError, OverflowError) as exc:
        raise CheckpointCorrupt("monitor timestamp invalid") from exc
    source_job = "DS-PCHP-004-monitor"
    fingerprint = hashlib.sha256(json.dumps({"time": stamp, "observed": observed}, sort_keys=True).encode()).hexdigest()[:24]
    return queue_human_alert(store, event_id="monitor-" + fingerprint, job_id=source_job,
        failure_code="BROWSER_SESSION_LOST" if any("DeepSeek browser" in x for x in observed) else "EXECUTOR_UNAVAILABLE",
        summary="; ".join(observed),
        next_action="Human reviews local diagnostics; resume only after explicit authorization.",
        created_at_ts=created)
