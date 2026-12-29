import test from 'node:test';
import assert from 'node:assert/strict';
import {generation3PreconsentConfigured,readGeneration3PreconsentProposal} from './b00106-generation3-preconsent-reader.mjs';
import {G3_RUNTIME_LEGACY_OFF} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
const e={...Object.fromEntries(G3_RUNTIME_LEGACY_OFF.map(k=>[k,'false'])),
 NODE_ENV:'development',APP_ENV:'development',PUBLIC_APP_BASE_URL:'https://dev-ai-task.cstlogistic.co.id',AI_TASK_DEV_B00106_ADMIN_HOLD:'true',
 B00106_GENERATION3_PRECONSENT_READ_ENABLED:'true',B00106_LINUX_FIXED_DB_ADAPTER_ENABLED:'true',B00106_GITHUB_APP_REVIEW_AUTH_ENABLED:'true',
 B00106_GENERATION3_RUNTIME_ENABLED:'false',B00106_GENERATION3_OBSERVER_ENABLED:'false',B00106_GENERATION3_RESERVATION_ENABLED:'false',
 B00106_GENERATION3_EXECUTION_ENABLED:'false',B00106_GENERATION3_RECEIVER_ENABLED:'false',B00106_GENERATION3_COORDINATOR_ENABLED:'false',
 B00106_GENERATION3_RUNTIME_REVIEW_PR:'560',B00106_GENERATION3_RUNTIME_REVIEW_HEAD:'a'.repeat(40),B00106_GENERATION3_RUNTIME_REVIEW_MERGE:'b'.repeat(40),
 B00106_GENERATION3_RELEASE_ID:'g3-qa',B00106_GENERATION3_OPENAI_MODEL:'qa-model',B00106_GENERATION3_NODE_BIN:'C:\\qa\\node.exe'};
test('pre-consent read-only gate excludes every active execution lane and any consent pin',async()=>{
 assert.equal(generation3PreconsentConfigured(e),true);
 for(const k of [...G3_RUNTIME_LEGACY_OFF,'B00106_GENERATION3_RUNTIME_ENABLED','B00106_GENERATION3_OBSERVER_ENABLED','B00106_GENERATION3_RESERVATION_ENABLED','B00106_GENERATION3_EXECUTION_ENABLED','B00106_GENERATION3_RECEIVER_ENABLED','B00106_GENERATION3_COORDINATOR_ENABLED'])assert.equal(generation3PreconsentConfigured({...e,[k]:'true'}),false);
 assert.equal(generation3PreconsentConfigured({...e,B00106_GENERATION3_CONSENT_PR:'562'}),false);
 assert.equal(generation3PreconsentConfigured({...e,APP_ENV:'production'}),false);
 await assert.rejects(readGeneration3PreconsentProposal(),/ROOT_HOLD_REQUIRED/);
 await assert.rejects(readGeneration3PreconsentProposal({client:{query(){throw Error('must not query')}}}),/ROOT_HOLD_REQUIRED/);
});
