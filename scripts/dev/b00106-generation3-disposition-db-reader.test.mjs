import test from 'node:test';
import assert from 'node:assert/strict';
import {DISPOSITION_STATE_SQL,DISPOSITION_LEDGER_SQL,G3_VISIBILITY_SQL,inspectCommittedR11Disposition,readGeneration3DispositionInTransaction,readAuthenticatedGeneration3Disposition} from './b00106-generation3-disposition-db-reader.mjs';
import {r11CandidateScope} from './b00106-r11-generation3-candidate.mjs';
const s=r11CandidateScope(),h='a'.repeat(64);
const row={id:s.r11Id,status:'FAILED',owner:'gpt02-dev',lease_until:s.leaseExpiresAt,callbackAbsent:true,resultVerifiedAbsent:true,
 priorSessionCount:0,eventCount:3,events:[{id:s.reservationReceiptId,kind:'B00106_SUCCESSOR_RESERVED',sender:'cst-dev-successor-producer',payload:{}},{},{}],
 rowSha256:h,leaseFenceSha256:h,firstTwoSha256:h,archiveHistorySha256:h,dispositionSha256:h};
test('G3 fixed queries read-only, count beyond bound, exclude new ledger columns, detect all collision identities',()=>{
 for(const sql of [DISPOSITION_STATE_SQL,DISPOSITION_LEDGER_SQL,G3_VISIBILITY_SQL])assert.doesNotMatch(sql,/\b(insert|update|delete|truncate|alter|create|drop|grant|revoke)\b/i);
 assert.match(DISPOSITION_STATE_SQL,/count\(\*\)::int FROM ai_task_bridge.job_events/);
 assert.match(DISPOSITION_STATE_SQL,/LIMIT 4/);
 assert.doesNotMatch(DISPOSITION_STATE_SQL,/j\.lease_token\s+AS/i);
 assert.match(DISPOSITION_LEDGER_SQL,/to_jsonb\(l\)-'prior_disposition_event_id'-'prior_disposition_sha256'/);
 assert.match(G3_VISIBILITY_SQL,/source='OPENCLAW' AND idempotency_key=\$2\) OR external_id=\$3/);
});
test('reject active R11, extra event, session, unverified status and fake historical receipt',()=>{
 for(const patch of [{status:'RUNNING'},{id:s.nextId},{owner:'other'},{eventCount:4},{priorSessionCount:1},{callbackAbsent:false},{resultVerifiedAbsent:false},{lease_until:'2026-12-22T12:20:00.000Z'}])
 assert.throws(()=>inspectCommittedR11Disposition({...row,...patch}),/PRIOR_STATE/);
 assert.throws(()=>inspectCommittedR11Disposition(row),/DISPOSITION_BINDING/);
});
test('G3 scoped reader rejects privileged principal before any private row query',async()=>{
 const calls=[];
 const client={query:async sql=>{calls.push(sql);return {rowCount:1,rows:[{actor:'postgres',login:'postgres',ro:'off'}]}}};
 await assert.rejects(readGeneration3DispositionInTransaction(client),/EXACT_READ_ONLY_PRINCIPAL_REQUIRED/);
 assert.equal(calls.length,1);
});
test('authenticated root port cannot be invoked from the test or with caller inputs',async()=>{
 await assert.rejects(readAuthenticatedGeneration3Disposition(),/ROOT_PORT_DEFAULT_OFF/);
 await assert.rejects(readAuthenticatedGeneration3Disposition({client:{}}),/ROOT_PORT_DEFAULT_OFF/);
});
