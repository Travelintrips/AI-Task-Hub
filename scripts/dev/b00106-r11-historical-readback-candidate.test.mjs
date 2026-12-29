import test from 'node:test';
import assert from 'node:assert/strict';
import {R11_HISTORY_SQL,R11_LEDGER_DIGEST_SQL,inspectR11HistoricalRow,readR11HistoryInTransaction} from './b00106-r11-historical-readback-candidate.mjs';
import {r11CandidateScope} from './b00106-r11-generation3-candidate.mjs';
const s=r11CandidateScope(),h='f'.repeat(64);
const row={id:s.r11Id,status:'RUNNING',owner:'gpt02-dev',lease_until:s.leaseExpiresAt,
 observedAt:'2026-12-22T12:30:00.000Z',callbackAbsent:true,resultAbsent:true,eventCount:2,activeSessions:0,
 events:[{},{}],r11RowSha256:h,r11EventsSha256:h,leaseFenceSha256:h};
test('draft SQL fixed read-only, bounded events and no raw lease token projection',()=>{
 for(const sql of [R11_HISTORY_SQL,R11_LEDGER_DIGEST_SQL])assert.doesNotMatch(sql,/\b(insert|update|delete|truncate|alter|create|drop|grant|revoke)\b/i);
 assert.match(R11_HISTORY_SQL,/LIMIT 3/);
 assert.match(R11_HISTORY_SQL,/sha256\(convert_to\(j\.lease_token::text/);
 assert.doesNotMatch(R11_HISTORY_SQL,/j\.lease_token\s+AS/i);
});
test('deny structurally plausible but unbound/native-fixture history',()=>{
 assert.throws(()=>inspectR11HistoricalRow(row),/EXACT_CLAIM_BINDING/);
 for(const patch of [{status:'FAILED'},{resultAbsent:false},{eventCount:3},{activeSessions:1},{observedAt:s.leaseExpiresAt},{owner:'other'},{leaseFenceSha256:'bad'}])
 assert.throws(()=>inspectR11HistoricalRow({...row,...patch}),/EXACT_EXPIRED_STATE/);
});
test('observer role guard refuses unscoped client before data query',async()=>{
 const calls=[];
 const client={query:async sql=>{calls.push(sql);return {rowCount:1,rows:[{actor:'postgres',login:'postgres',ro:'off'}]}}};
 await assert.rejects(readR11HistoryInTransaction(client),/EXACT_READ_ONLY_PRINCIPAL_REQUIRED/);
 assert.equal(calls.length,1);
});
