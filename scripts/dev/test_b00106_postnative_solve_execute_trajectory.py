"""Disposable SQLite native solve/execute readbacks; no network or worker."""
import hashlib
import os
import json
import sqlite3
import tempfile
from pathlib import Path
from contextlib import closing
import unittest

from b00106_postnative_solve_execute_trajectory import inspect_phase_store, Denied
from b00106_native_exec_trajectory_reader import BATCH, ORIGINAL_RUN

GEN="11111111-1111-4111-8111-111111111111"
RUN="22222222-2222-4222-8222-222222222222"
SESSION="33333333-3333-4333-8333-333333333333"
COMMAND="synthetic pinned native execute command"
CMDHASH=hashlib.sha256(COMMAND.encode('utf8')).hexdigest()

def event(phase, kind, seq, data, **kwargs):
    return {
        'traceSchema':'openclaw-trajectory','schemaVersion':1,
        'source':'runtime','type':kind,
        'ts':f'2026-12-04T03:30:{seq:02d}.000Z',
        'seq':seq,'sourceSeq':seq,'traceId':kwargs.get('trace','trace-a'),
        'sessionId':kwargs.get('session',SESSION),
        'sessionKey':kwargs.get('key',f'batch-{BATCH}-B001-06-{phase}-signed-postnative-{GEN}'),
        'runId':kwargs.get('run',RUN),'data':data
    }

def call(phase='execute',seq=1,command=COMMAND,trace='trace-a'):
    return event(phase,'tool.call',seq,{
        'toolCallId':'call-abc','name':'exec','args':{'command':command}},trace=trace)

def result(phase='execute',seq=2,exit_code=0,trace='trace-a'):
    return event(phase,'tool.result',seq,{
        'toolCallId':'call-abc','name':'exec','success':True,'result':{
            'details':{'status':'completed','exitCode':exit_code,
                       'exitReason':'exit','exitSignal':None}}},trace=trace)

class PhaseReadbackTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store=Path(temp.name)/'real-agent.sqlite'
        with closing(sqlite3.connect(self.store)) as db:
            db.execute('CREATE TABLE trajectory_runtime_events '
                       '(session_id TEXT,run_id TEXT,seq INTEGER,event_json TEXT)')
            db.commit()
        self.phase='execute'
        self.events=[call(),result()]

    def inspect(self,phase=None,**kw):
        phase=phase or self.phase
        with closing(sqlite3.connect(self.store)) as db:
            db.execute('DELETE FROM trajectory_runtime_events')
            for e in self.events:
                db.execute('INSERT INTO trajectory_runtime_events VALUES (?,?,?,?)',(
                    e['sessionId'],e['runId'],e['seq'],json.dumps(e)))
            db.commit()
        config={
            'phase':phase,'generation_id':GEN,
            'session_id':SESSION,'run_id':RUN,
            'session_key':f'batch-{BATCH}-B001-06-{phase}-signed-postnative-{GEN}',
            'expected_command_sha256':CMDHASH if phase=='execute' else None
        }
        config.update(kw)
        return inspect_phase_store(self.store,**config)

    def test_execute_exact_numeric_zero_is_structural_only(self):
        r=self.inspect()
        self.assertEqual(r['numericToolExitCode'],0)
        self.assertEqual(r['execCallCount'],1)
        self.assertEqual(r['execResultCount'],1)
        self.assertEqual(r['commandSha256'],CMDHASH)
        self.assertEqual(r['releaseDecision'],'NO_GO')
        self.assertFalse(r['grantsAck'])
        self.assertFalse(r['nativeToolReceiptAuthenticated'])
        self.assertFalse(r['osPrincipalAuthenticated'])
        self.assertNotIn('sessionKey',r)
        self.assertNotIn('command',r)

    def test_solver_without_exec_is_not_an_ack(self):
        self.phase='solve'
        self.events=[event('solve','agent.turn',1,{'state':'started'}),
                     event('solve','agent.turn',2,{'state':'completed'})]
        r=self.inspect()
        self.assertIsNone(r['numericToolExitCode'])
        self.assertEqual(r['execCallCount'],0)
        self.assertEqual(r['execResultCount'],0)
        self.assertFalse(r['grantsResult'])
        self.assertEqual(r['releaseDecision'],'NO_GO')

    def test_solver_with_exec_call_is_rejected(self):
        self.phase='solve'
        self.events=[call('solve')]
        with self.assertRaises(Denied):self.inspect()

    def test_solver_without_sqlite_events_is_not_inferred(self):
        self.phase='solve'
        self.events=[]
        with self.assertRaises(Denied):self.inspect()

    def test_execute_exit65_not_promoted_to_zero(self):
        self.events[1]=result(exit_code=65)
        with self.assertRaises(Denied):self.inspect()

    def test_string_exit_zero_rejected(self):
        self.events[1]=result(exit_code='0')
        with self.assertRaises(Denied):self.inspect()

    def test_missing_exit_code_rejected(self):
        self.events[1]=result(exit_code=None)
        with self.assertRaises(Denied):self.inspect()

    def test_changed_command_sha_rejected(self):
        self.events[0]=call(command='forged command')
        with self.assertRaises(Denied):self.inspect()

    def test_changed_expected_sha_rejected(self):
        with self.assertRaises(Denied):self.inspect(expected_command_sha256='f'*64)

    def test_fake_session_key_rejected(self):
        with self.assertRaises(Denied):self.inspect(session_key='legacy-session')

    def test_foreign_run_id_rejected(self):
        with self.assertRaises(Denied):self.inspect(run_id=ORIGINAL_RUN)

    def test_wrong_generation_rejected(self):
        with self.assertRaises(Denied):self.inspect(generation_id='44444444-4444-4444-8444-444444444444')

    def test_call_result_wrong_trace_denied(self):
        self.events[1]=result(trace='forged-trace')
        with self.assertRaises(Denied):self.inspect()

    def test_duplicate_exec_denied(self):
        self.events.append(call(seq=3))
        with self.assertRaises(Denied):self.inspect()

    def test_missing_exec_result_denied(self):
        self.events=[call()]
        with self.assertRaises(Denied):self.inspect()

    def test_extra_exec_result_denied(self):
        self.events.append(result(seq=3))
        with self.assertRaises(Denied):self.inspect()

    def test_non_monotonic_source_seq_denied(self):
        self.events[1]['sourceSeq']=1
        with self.assertRaises(Denied):self.inspect()

    def test_event_time_travel_denied(self):
        self.events[1]['ts']='2026-12-04T03:29:59.000Z'
        with self.assertRaises(Denied):self.inspect()

    def test_model_event_not_runtime_denied(self):
        self.events[0]['source']='model'
        with self.assertRaises(Denied):self.inspect()

    def test_original_sqlite_symlink_denied(self):
        link=self.store.with_name('fake-link.sqlite')
        try:
            link.symlink_to(self.store)
        except OSError as err:
            # Non-privileged Windows accounts cannot create a symlink
            # (WinError 1314). Do NOT weaken the Linux rejection test.
            if os.name == 'nt' and getattr(err, 'winerror', None) == 1314:
                self.skipTest('Windows OS forbids symlink fixture creation')
            raise
        with self.assertRaises(Denied):
            inspect_phase_store(link,phase='execute',generation_id=GEN,
              session_id=SESSION,session_key=f'batch-{BATCH}-B001-06-execute-signed-postnative-{GEN}',
              run_id=RUN,expected_command_sha256=CMDHASH)

    def test_source_scope_extra_change_denied(self):
        self.events[0]['runId']='88888888-8888-4888-8888-888888888888'
        with self.assertRaises(Denied):self.inspect()

if __name__=='__main__':
    unittest.main()
