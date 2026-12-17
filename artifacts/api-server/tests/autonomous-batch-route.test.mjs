import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const route=readFileSync(new URL('../src/routes/autonomous-batches.ts',import.meta.url),'utf8');
const migration=readFileSync(new URL('../migrations/20261129_dev_autonomous_batches.sql',import.meta.url),'utf8');
test('creation requires auth and owner scope',()=>{assert.match(route,/router\.post\('\/autonomous-batches', requireAuth/);assert.match(route,/OWNER_SCOPE_REQUIRED/);});
test('readback requires auth and company scope',()=>{assert.match(route,/router\.get\('\/autonomous-batches\/:id',requireAuth/);assert.match(route,/WHERE id=\$1 AND company_id=\$2/);});
test('registration is transactional and deduplicated',()=>{for(const s of ["'BEGIN'","'COMMIT'","'ROLLBACK'",'ON CONFLICT(company_id,label) DO NOTHING'])assert.ok(route.includes(s));});
test('schema requires evidence for PASS and durable child identity',()=>{assert.match(migration,/PRIMARY KEY\(batch_id,job_key\)/);assert.match(migration,/status <> 'PASS' OR jsonb_array_length\(evidence\) > 0/);});
test('progress update requires owner scope, tenant match and evidence for PASS',()=>{assert.match(route,/router\.patch\('\/autonomous-batches\/:id\/jobs\/:jobKey', requireAuth/);assert.match(route,/status==='PASS'&&evidence\.length===0/);assert.match(route,/b\.company_id=\$2 AND j\.job_key=\$7/);});
test('list endpoint is tenant scoped and exposes batch progress counts',()=>{assert.match(route,/router\.get\('\/autonomous-batches', requireAuth/);assert.match(route,/WHERE b\.company_id=\$1/);assert.match(route,/pass_count/);});

test('B001-06 reserved job family is excluded from ordinary creation and generic mutation',()=>{
 const create=route.slice(route.indexOf("router.post('/autonomous-batches',"),route.indexOf("router.get('/autonomous-batches/:id'"));
 const link=route.slice(route.indexOf("router.post('/autonomous-batches/:id/jobs/:jobKey/bridge-link'"),route.indexOf("router.post('/autonomous-batches/:id/jobs/:jobKey/worker-checkpoint'"));
 const accept=route.slice(route.indexOf("router.post('/autonomous-batches/:id/jobs/:jobKey/accept-verified-bridge'"),route.indexOf("router.patch('/autonomous-batches/:id/jobs/:jobKey'"));
 const patch=route.slice(route.indexOf("router.patch('/autonomous-batches/:id/jobs/:jobKey'"));
 assert.match(route,/value\.trim\(\)\.toUpperCase\(\) === B006_JOB/);
 assert.ok(create.indexOf("B00106_DEDICATED_REGISTRATION_REQUIRED")>=0&&create.indexOf("B00106_DEDICATED_REGISTRATION_REQUIRED")<create.indexOf("INSERT INTO autonomous_batches"));
 assert.match(link,/reservedB006JobKey\(jobKey\)&&!isB006\(batchId,jobKey\)/);
 assert.match(link,/B00106_CANONICAL_SCOPE_REQUIRED/);
 assert.match(accept,/reservedB006JobKey\(jobKey\).*B00106_DEDICATED_ACCEPTANCE_REQUIRED/);
 assert.match(patch,/reservedB006JobKey\(jobKey\).*B00106_GUARDED_PROGRESS_REQUIRED/);
});
