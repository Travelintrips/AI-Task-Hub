"""Local scheduled-monitor bridge with one alert per continuous failure episode."""
from __future__ import annotations
import argparse, hashlib, json, os, sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
if str(HERE) not in sys.path: sys.path.insert(0,str(HERE))
from checkpoint_store import CheckpointStore
from monitor_alert_bridge import evaluate_monitor_snapshot

FAILURE_DS={"OFFLINE","UNAVAILABLE","SESSION_LOST","PROBE_HOLD","LOW_RAM_HOLD","PROBE_ERROR_HOLD"}
FAILURE_BROWSER={"SESSION_LOST","LOGIN_REQUIRED","CONTROL_UNAVAILABLE","PROBE_ERROR_HOLD"}

def _failure_fingerprint(snapshot: dict) -> str | None:
    observed={
      "gateway": snapshot.get("gateway") is False,
      "ollama": snapshot.get("ollama") is False,
      "deepseek": str(snapshot.get("deepseek","")).upper() if str(snapshot.get("deepseek","")).upper() in FAILURE_DS else None,
      "browserSession": str(snapshot.get("browserSession","")).upper() if str(snapshot.get("browserSession","")).upper() in FAILURE_BROWSER else None,
    }
    if not any(observed.values()): return None
    return hashlib.sha256(json.dumps(observed,sort_keys=True,separators=(",",":")).encode()).hexdigest()

def process_snapshot(snapshot_path: str, outbox_root: str) -> str:
    snapshot=json.loads(Path(snapshot_path).read_text(encoding='utf-8-sig'))
    root=Path(outbox_root); root.mkdir(parents=True,exist_ok=True)
    state_path=root/'.active-monitor-failure.json'
    fingerprint=_failure_fingerprint(snapshot)
    if fingerprint is None:
        try: state_path.unlink()
        except FileNotFoundError: pass
        return 'NO_ALERT'
    if state_path.exists():
        state=json.loads(state_path.read_text(encoding='utf-8-sig'))
    else:
        state={}
    is_new_episode = state.get('fingerprint') != fingerprint
    if not is_new_episode:
        # Reuse first-observed timestamp so repeated five-minute polls are idempotent.
        snapshot['time']=state['episode_time']
    else:
        state={'fingerprint':fingerprint,'episode_time':snapshot.get('time')}
        tmp=state_path.with_suffix('.tmp')
        tmp.write_text(json.dumps(state,sort_keys=True),encoding='utf-8')
        os.replace(tmp,state_path)
    store=CheckpointStore(str(root/'events'))
    record=evaluate_monitor_snapshot(store,snapshot)
    if record is None: return 'NO_ALERT'
    return ('ALERT_QUEUED:' if is_new_episode else 'ALERT_ALREADY_QUEUED:')+record.checkpoint_id

def main() -> int:
    ap=argparse.ArgumentParser()
    ap.add_argument('--snapshot',required=True)
    ap.add_argument('--outbox',required=True)
    args=ap.parse_args()
    print(process_snapshot(args.snapshot,args.outbox))
    return 0
if __name__=='__main__': raise SystemExit(main())
