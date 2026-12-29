import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepare,verifyRollback,baseline,candidate} from './b00106-openclaw-exit-forwarding-source.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const fixture=fs.readFileSync(path.join(here,'fixtures','openclaw-2026.12.21-bash-tools.exec-host-spawn.ts'),'utf8');

test('exact OpenClaw 2026.12.21 source transforms to the pinned agent-scoped candidate',()=>{
 const patched=prepare(fixture,'2026.12.21');
 assert.equal(verifyRollback(fixture),true);
 assert.notEqual(baseline,candidate);
 assert.match(patched,/agentId\?: string;/);
 assert.match(patched,/params\.agentId === "pr699-native-e2e"/);
 assert.match(patched,/commandWithPathPrepend === fixedQaCommand/);
 assert.ok(patched.includes('commandWithPathPrepend += "; exit $LASTEXITCODE";'));
 assert.equal(patched.split('exit $LASTEXITCODE').length-1,1);
});

test('wrong version, changed source and duplicate anchors fail closed',()=>{
 assert.throws(()=>prepare(fixture,'2026.12.20'),/BASELINE_DENIED/);
 assert.throws(()=>prepare(fixture+'\n// drift\n','2026.12.21'),/BASELINE_DENIED/);
 assert.throws(()=>prepare(fixture.replace('  usePty: boolean;','  usePty: boolean;\n  usePty: boolean;'),'2026.12.21'),/BASELINE_DENIED/);
 assert.throws(()=>verifyRollback(fixture+'x'),/ROLLBACK_DENIED/);
});
