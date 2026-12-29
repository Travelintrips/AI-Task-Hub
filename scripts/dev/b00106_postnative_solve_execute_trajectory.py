#!/usr/bin/env python3
"""CST-DEV B001-06 independent, passive OpenClaw SOLVE/EXECUTE native tool readback.

Reads the authorized agent's existing SQLite trajectory in URI mode=ro with
PRAGMA query_only=ON. Never calls OpenClaw, a tool, network, model, DB writer
or ACK. This validates a structural native event trace, NOT authentic origin.
"""
import argparse
import hashlib
import json
import sqlite3
from pathlib import Path
from urllib.parse import quote
from contextlib import closing
from b00106_native_exec_trajectory_reader import (
    BATCH, BRIDGE, ORIGINAL_RUN, UUID, DIGEST, MAX_MATCHING_EVENTS,
    Denied, deny, _timestamp, _sha, _validate_event,
)

def inspect_phase_store(store, *, phase, generation_id, session_id,
                        session_key, run_id, expected_command_sha256=None):
    if (phase not in ('solve', 'execute') or
            not UUID.fullmatch(generation_id or '') or generation_id == BRIDGE or
            not UUID.fullmatch(session_id or '') or
            not UUID.fullmatch(run_id or '') or run_id == ORIGINAL_RUN or
            session_key !=
            f"batch-{BATCH}-B001-06-{phase}-signed-postnative-{generation_id}" or
            (phase == 'execute' and
             not DIGEST.fullmatch(expected_command_sha256 or '')) or
            (phase == 'solve' and expected_command_sha256 is not None)):
        deny('POSTNATIVE_PHASE_AND_GENERATION_UNBOUND')
    original = Path(store).expanduser()
    if original.is_symlink():
        deny('POSTNATIVE_SQLITE_SYMLINK_DENIED')
    path = original.resolve()
    if not path.is_file() or path.is_symlink():
        deny('POSTNATIVE_SQLITE_FILE_NOT_FOUND')
    url = 'file:' + quote(path.as_posix(), safe='/:') + '?mode=ro'
    try:
        with closing(sqlite3.connect(url, uri=True, timeout=3.0)) as db:
            db.execute('PRAGMA query_only=ON')
            cols = {row[1] for row in
                    db.execute('PRAGMA table_info(trajectory_runtime_events)')}
            if not {'event_json', 'session_id', 'run_id', 'seq'}.issubset(cols):
                deny('POSTNATIVE_TRAJECTORY_SCHEMA_MISSING')
            rows = list(db.execute(
                'SELECT event_json FROM trajectory_runtime_events '
                'WHERE session_id=? AND run_id=? ORDER BY seq LIMIT ?',
                (session_id, run_id, MAX_MATCHING_EVENTS + 1)))
    except sqlite3.Error:
        deny('POSTNATIVE_SQLITE_READ_ONLY_UNAVAILABLE')
    if not rows or len(rows) > MAX_MATCHING_EVENTS:
        deny('POSTNATIVE_PHASE_TRACE_ABSENT_OR_UNBOUNDED')
    calls, results, events = [], [], []
    for raw, in rows:
        e = _validate_event(raw, session_id=session_id,
                            session_key=session_key, run_id=run_id)
        if e['type'] == 'tool.call' and e['data'].get('name') == 'exec':
            calls.append((e, raw))
        if e['type'] == 'tool.result' and e['data'].get('name') == 'exec':
            results.append((e, raw))
        events.append((e, raw))
    sequences = [e['sourceSeq'] for e, _ in events]
    if (len(set(sequences)) != len(sequences) or
            any(sequences[i] <= sequences[i - 1] for i in range(1, len(sequences)))):
        deny('POSTNATIVE_EVENT_SEQUENCE_NOT_MONOTONIC')
    if any(_timestamp(events[i][0]['ts']) < _timestamp(events[i - 1][0]['ts'])
           for i in range(1, len(events))):
        deny('POSTNATIVE_EVENT_TIME_TRAVEL')
    if phase == 'solve':
        if calls or results:
            deny('SOLVE_PHASE_MUST_NOT_EXEC')
        return {
            'kind': 'B00106_POSTNATIVE_NATIVE_PHASE_TRAJECTORY',
            'phase': 'solve',
            'state': 'STRUCTURAL_NO_EXEC_EVENTS_NOT_AUTHENTICATED',
            'generationId': generation_id,
            'sessionIdSha256': _sha(session_id),
            'sessionKeySha256': _sha(session_key),
            'runIdSha256': _sha(run_id),
            'eventCount': len(events),
            'eventDigestSha256': hashlib.sha256(
                '\n'.join(raw for _, raw in events).encode('utf-8')).hexdigest(),
            'execCallCount': 0,
            'execResultCount': 0,
            'numericToolExitCode': None,
            'nativeToolReceiptAuthenticated': False,
            'osPrincipalAuthenticated': False,
            'grantsAck': False, 'grantsResult': False,
            'releaseDecision': 'NO_GO',
        }
    if len(calls) != 1 or len(results) != 1:
        deny('EXECUTE_EXACT_ONE_NATIVE_EXEC_PAIR_REQUIRED')
    call, call_raw = calls[0]
    result, result_raw = results[0]
    args = call['data'].get('args')
    if (not isinstance(args, dict) or not isinstance(args.get('command'), str)
            or _sha(args['command']) != expected_command_sha256):
        deny('EXECUTE_UNPINNED_COMMAND_DENIED')
    tool_id = call['data'].get('toolCallId')
    if (not isinstance(tool_id, str) or not tool_id or len(tool_id) > 200 or
            result['data'].get('toolCallId') != tool_id or
            call['traceId'] != result['traceId'] or
            result['sourceSeq'] <= call['sourceSeq'] or
            _timestamp(result['ts']) < _timestamp(call['ts'])):
        deny('EXECUTE_CALL_RESULT_NOT_CORRELATED')
    data = result['data']
    details = ((data.get('result') or {}).get('details')
               if isinstance(data.get('result'), dict) else None)
    if (data.get('success') is not True or not isinstance(details, dict) or
            details.get('status') != 'completed' or
            type(details.get('exitCode')) is not int or
            details.get('exitCode') != 0 or
            details.get('exitReason') != 'exit' or
            details.get('exitSignal') is not None):
        deny('EXECUTE_TOOL_EXIT_ZERO_NOT_STRUCTURALLY_OBSERVED')
    return {
        'kind': 'B00106_POSTNATIVE_NATIVE_PHASE_TRAJECTORY',
        'phase': 'execute',
        'state': 'STRUCTURAL_NATIVE_EXEC_EXIT0_NOT_AUTHENTICATED',
        'generationId': generation_id,
        'sessionIdSha256': _sha(session_id),
        'sessionKeySha256': _sha(session_key),
        'runIdSha256': _sha(run_id),
        'eventCount': len(events),
        'eventDigestSha256': hashlib.sha256(
            '\n'.join(raw for _, raw in events).encode('utf-8')).hexdigest(),
        'execCallCount': 1,
        'execResultCount': 1,
        'commandSha256': expected_command_sha256,
        'callEventSha256': _sha(call_raw),
        'resultEventSha256': _sha(result_raw),
        'numericToolExitCode': 0,
        'nativeToolReceiptAuthenticated': False,
        'osPrincipalAuthenticated': False,
        'grantsAck': False, 'grantsResult': False,
        'releaseDecision': 'NO_GO',
    }

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--store', required=True)
    p.add_argument('--phase', choices=('solve', 'execute'), required=True)
    p.add_argument('--generation-id', required=True)
    p.add_argument('--session-id', required=True)
    p.add_argument('--session-key', required=True)
    p.add_argument('--run-id', required=True)
    p.add_argument('--expected-command-sha256')
    a = p.parse_args()
    try:
        result = inspect_phase_store(
            a.store, phase=a.phase, generation_id=a.generation_id,
            session_id=a.session_id, session_key=a.session_key,
            run_id=a.run_id, expected_command_sha256=a.expected_command_sha256)
    except (Denied, OSError) as err:
        error = str(err) if isinstance(err, Denied) else 'B00106_TOOL_TRAJECTORY_READ_ONLY_STORE_ERROR'
        print(json.dumps({'kind':'B00106_POSTNATIVE_NATIVE_PHASE_TRAJECTORY',
                          'state':'BLOCKED','reason':error,
                          'grantsAck':False,'releaseDecision':'NO_GO'},sort_keys=True))
        return 2
    print(json.dumps(result,sort_keys=True))
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
