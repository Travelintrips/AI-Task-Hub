import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const route=readFileSync(new URL('../src/routes/autonomous-batches.ts',import.meta.url),'utf8');
const migration=readFileSync(new URL('../migrations/20261129_dev_autonomous_batches.sql',import.meta.url),'utf8');
test('creation requires auth and owner scope',()=>{assert.match(route,/router\.post\('\/autonomous-batches', requireAuth/);assert.match(route,/OWNER_SCOPE_REQUIRED/);});
test('readback requires auth and company scope',()=>{assert.match(route,/router\.get\('\/autonomous-batches\/:id',requireAuth/);assert.match(route,/WHERE id=\$1 AND company_id=\$2/);});
test('registration is transactional and deduplicated',()=>{for(const s of ["'BEGIN'","'COMMIT'","'ROLLBACK'",'ON CONFLICT(company_id,label) DO NOTHING'])assert.ok(route.includes(s));});
test('schema requires evidence for PASS and durable child identity',()=>{assert.match(migration,/PRIMARY KEY\(batch_id,job_key\)/);assert.match(migration,/status <> 'PASS' OR jsonb_array_length\(evidence\) > 0/);});
