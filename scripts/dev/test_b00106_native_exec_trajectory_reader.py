"""Disposable, no-network regression tests for native tool event readback."""

import hashlib
import json
import sqlite3
import tempfile
from pathlib import Path
from contextlib import closing
import unittest

from b00106_native_exec_trajectory_reader import inspect_store, Denied, ORIGINAL_RUN

G = "11111111-1111-4111-8111-111111111111"
R = "22222222-2222-4222-8222-222222222222"
S = "33333333-3333-4333-8333-333333333333"
KEY = f"batch-cca69bba-0582-474b-aec8-1c478afbf09e-B001-06-postnative-initial-{G}"
COMMAND = "synthetic-only-qa-command-no-io"
H = hashlib.sha256(COMMAND.encode()).hexdigest()


def event(kind, *, seq, data, session=S, run=R, key=KEY, trace="trace-a"):
    return {"traceSchema": "openclaw-trajectory", "schemaVersion": 1,
            "source": "runtime", "type": kind,
            "ts": f"2026-12-04T03:30:{seq:02d}.000Z", "seq": seq,
            "sourceSeq": seq, "traceId": trace,
            "sessionId": session, "sessionKey": key, "runId": run, "data": data}


def call(seq=1, **kwargs):
    return event("tool.call", seq=seq,
                 data={"toolCallId": "call-123", "name": "exec",
                       "args": {"command": COMMAND, "pty": False}}, **kwargs)


def result(seq=2, code=65, status="completed", **kwargs):
    return event("tool.result", seq=seq, data={
        "toolCallId": "call-123", "name": "exec", "success": True,
        "result": {"details": {"status": status, "exitCode": code,
                               "exitReason": "exit", "exitSignal": None,
                               "aggregated": "model says pass (ignored)"}, "content": []}}, **kwargs)


class ReadbackTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = Path(self.temp.name) / "openclaw-agent.sqlite"
        with closing(sqlite3.connect(self.store)) as db:
            db.execute("CREATE TABLE trajectory_runtime_events (session_id TEXT, run_id TEXT, seq INTEGER, event_json TEXT, created_at INTEGER)")
            db.commit()
        self.events = [call(), result()]

    def run_check(self, **kwargs):
        with closing(sqlite3.connect(self.store)) as db:
            db.execute("DELETE FROM trajectory_runtime_events")
            for e in self.events:
                db.execute("INSERT INTO trajectory_runtime_events VALUES (?,?,?,?,0)",
                           (e["sessionId"], e["runId"], e["seq"], json.dumps(e)))
            db.commit()
        params = {"session_id": S, "session_key": KEY, "run_id": R,
                  "generation_id": G, "qa_command_sha256": H}
        params.update(kwargs)
        return inspect_store(self.store, **params)

    def test_exact_structured_65_is_observed_but_never_authorized(self):
        v = self.run_check()
        self.assertEqual(v["numericToolExitCode"], 65)
        self.assertEqual(v["sessionIdSha256"], hashlib.sha256(S.encode()).hexdigest())
        self.assertEqual(v["runIdSha256"], hashlib.sha256(R.encode()).hexdigest())
        self.assertEqual(v["sessionKeySha256"], hashlib.sha256(KEY.encode()).hexdigest())
        self.assertNotIn("sessionKey", v)
        self.assertFalse(v["nativeToolReceiptAuthenticated"])
        self.assertFalse(v["nativeToolChildExitVerified"])
        self.assertEqual(v["releaseDecision"], "NO_GO")
        for k in ["grantsClaim", "grantsExecution", "grantsResult", "grantsAck"]:
            self.assertFalse(v[k])
        self.assertEqual(len(v["toolResultEventSha256"]), 64)
        self.assertNotIn("command", v)

    def test_exit0_cannot_be_promoted_by_model_text(self):
        self.events[1] = result(code=0)
        with self.assertRaises(Denied): self.run_check()

    def test_missing_numeric_exit_rejected(self):
        self.events[1] = result(code=None)
        with self.assertRaises(Denied): self.run_check()

    def test_string_exit_rejected(self):
        self.events[1] = result(code="65")
        with self.assertRaises(Denied): self.run_check()

    def test_running_state_rejected(self):
        self.events[1] = result(status="running")
        with self.assertRaises(Denied): self.run_check()

    def test_missing_result_rejected(self):
        self.events = [call()]
        with self.assertRaises(Denied): self.run_check()

    def test_duplicate_calls_rejected(self):
        self.events.append(call(seq=3))
        with self.assertRaises(Denied): self.run_check()

    def test_extra_unpinned_exec_is_denied_even_if_original_qa_exited_65(self):
        extra = call(seq=3)
        extra["data"]["args"]["command"] = "unexpected-second-exec"
        extra["data"]["toolCallId"] = "unexpected-call"
        self.events.append(extra)
        with self.assertRaisesRegex(Denied, "UNPINNED_EXEC_CALL_PRESENT"):
            self.run_check()

    def test_extra_exec_result_for_other_call_rejected(self):
        extra = result(seq=3)
        extra["data"]["toolCallId"] = "unrelated-call"
        self.events.append(extra)
        with self.assertRaisesRegex(Denied, "EXACT_ONE_PINNED_QA_CALL_RESULT_REQUIRED"):
            self.run_check()

    def test_duplicate_results_rejected(self):
        self.events.append(result(seq=3))
        with self.assertRaises(Denied): self.run_check()

    def test_mismatched_run_rejected(self):
        self.events[1] = result(run=G)
        with self.assertRaises(Denied): self.run_check()

    def test_mismatched_trace_rejected(self):
        self.events[1] = result(trace="trace-b")
        with self.assertRaises(Denied): self.run_check()

    def test_reverse_order_rejected(self):
        self.events[1] = result(seq=0)
        with self.assertRaises(Denied): self.run_check()

    def test_wrong_command_hash_rejected(self):
        with self.assertRaises(Denied):
            self.run_check(qa_command_sha256="f" * 64)

    def test_wrong_generation_rejected(self):
        with self.assertRaises(Denied):
            self.run_check(generation_id="44444444-4444-4444-8444-444444444444")

    def test_foreign_session_key_even_with_generation_is_denied(self):
        with self.assertRaises(Denied):
            self.run_check(session_key=f"foreign-session-{G}")

    def test_historical_run_denied(self):
        with self.assertRaises(Denied):
            self.run_check(run_id=ORIGINAL_RUN)

    def test_malformed_event_rejected(self):
        self.events[1]["source"] = "model"
        with self.assertRaises(Denied): self.run_check()

    def test_original_store_absent_rejected(self):
        with self.assertRaises(Denied):
            inspect_store(self.store.with_name('missing.sqlite'), session_id=S,
                          session_key=KEY, run_id=R, generation_id=G,
                          qa_command_sha256=H)


if __name__ == "__main__":
    unittest.main()
