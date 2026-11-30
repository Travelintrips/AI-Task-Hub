import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('./batch-partial-recovery-consumer.mjs',import.meta.url),'utf8');
test('explicit DEV opt-in and fenced lease required',()=>{for(const s of ['AI_TASK_DEV_RECOVERY_EXECUTE','recovery-claim','lease_token','OPENCLAW_NODE_BIN','OPENCLAW_CLI_PATH'])assert.ok(src.includes(s),s)});
test('OpenClaw agent is pinned and no receiver ACK is issued',()=>{assert.match(src,/--agent','gpt02-dev'/);assert.doesNotMatch(src,/\/ack[`'\"]/);assert.match(src,/receiverAckRequired:true/)});
test('no shell interpolation and bounded execution',()=>{assert.match(src,/shell:false/);assert.match(src,/--timeout','420'/);assert.match(src,/AbortSignal.timeout/)});

test('agent identity is checked before lease claim',()=>{assert.match(src,/GPT02_DEV_AGENT_NOT_AVAILABLE/);assert.ok(src.indexOf('GPT02_DEV_AGENT_NOT_AVAILABLE')<src.indexOf('const claim=await post'));});

test('partial agent output cannot claim a lease or submit result',()=>{assert.match(src,/PARTIAL_EVIDENCE_ONLY/);assert.match(src,/INDEPENDENT_RESULT_APPROVAL_REQUIRED/);assert.ok(src.indexOf('PARTIAL_EVIDENCE_ONLY')<src.indexOf('const claim=await post'));});

test('unresolved ACK and pending blockers are treated as partial',()=>{assert.match(src,/awaiting ACK/);assert.match(src,/not yet/);assert.match(src,/unable to/);});
