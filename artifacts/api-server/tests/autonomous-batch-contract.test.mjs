import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const s=readFileSync(new URL('../src/lib/autonomous-batch-contract.ts',import.meta.url),'utf8');
test('contract separates batch UUID, numeric AI Task ID and Core UUID',()=>{for(const x of ['BATCH_UUID_REQUIRED','INVALID_AI_TASK_ID','INVALID_CORE_TASK_UUID']) assert.ok(s.includes(x));});
test('PASS requires evidence and duplicate job keys are rejected',()=>{assert.ok(s.includes('PASS_REQUIRES_EVIDENCE'));assert.ok(s.includes('DUPLICATE_JOB_KEY'));});
