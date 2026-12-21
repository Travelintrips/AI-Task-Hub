import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const code=readFileSync(new URL('../pages/job08-owner-registration.tsx',import.meta.url),'utf8');
test('job08 Owner UI uses one dedicated API and explicit DEV-only approval',()=>{
 assert.ok(code.includes('dev-ai-task.cstlogistic.co.id'));
 assert.ok(code.includes('user?.role==="super_admin"'));
 assert.ok(code.includes('getStoredToken()'));
 assert.ok(code.includes('/api/job08/dev/onejob'));
 assert.ok(code.includes('companyId=default'));
 assert.ok(code.includes('purpose:"master483-job08-v1",approve:true'));
 assert.ok(code.includes('submitted||!checked'));
 assert.ok(!code.includes('localStorage')&&!code.includes('sessionStorage'));
 assert.ok(code.includes('navigator.clipboard.writeText(reg.ownerApprovalRef)'));
 assert.ok(code.includes('https://dev.cstlogistic.co.id/job08-owner-admission'));
});
