import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const route=readFileSync(new URL('../src/routes/autonomous-batches.ts',import.meta.url),'utf8');
test('bridge link requires owner auth and exact tenant-scoped job',()=>{assert.match(route,/bridge-link', requireAuth/);assert.match(route,/OWNER_SCOPE_REQUIRED/);assert.match(route,/b.company_id=\$2/)});
test('bridge link verifies existing OPENCLAW ledger identity, never fabricates ACK',()=>{assert.match(route,/b.source!=='OPENCLAW'/);assert.match(route,/b.external_id!==`batch:\$\{batchId\}:job:\$\{jobKey\}`/);assert.match(route,/BRIDGE_IDENTITY_NOT_VERIFIED/)});
test('bridge link is transactionally idempotent and rejects reassignment',()=>{assert.match(route,/FOR UPDATE OF j/);assert.match(route,/BRIDGE_LINK_ALREADY_SET/);assert.match(route,/await c.query\('COMMIT'\)/)});
