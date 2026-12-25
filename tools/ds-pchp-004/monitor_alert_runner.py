"""Local scheduled-monitor bridge to a synthetic Human-review outbox."""
from __future__ import annotations
import argparse, json, sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
if str(HERE) not in sys.path: sys.path.insert(0,str(HERE))
from checkpoint_store import CheckpointStore
from monitor_alert_bridge import evaluate_monitor_snapshot

def process_snapshot(snapshot_path: str, outbox_root: str) -> str:
    snapshot=json.loads(Path(snapshot_path).read_text(encoding='utf-8'))
    store=CheckpointStore(outbox_root)
    record=evaluate_monitor_snapshot(store,snapshot)
    if record is None: return 'NO_ALERT'
    return 'ALERT_QUEUED:'+record.checkpoint_id

def main() -> int:
    ap=argparse.ArgumentParser()
    ap.add_argument('--snapshot',required=True)
    ap.add_argument('--outbox',required=True)
    args=ap.parse_args()
    print(process_snapshot(args.snapshot,args.outbox))
    return 0
if __name__=='__main__': raise SystemExit(main())
