import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
test("Task200 CST-DEV migration is source-only until reviewed",()=>{
 const m=readFileSync("supabase/migrations/20261225104435_task200_cst_dev_runtime_foundation.sql","utf8");
 const r=readFileSync("deploy/hostinger/task200-cst-dev-rollback.sql.candidate","utf8");
 assert.match(m,/state='issued'/);
 assert.match(m,/state='consumed'/);
 assert.match(m,/dispatch_permitted IS DISTINCT FROM false/);
 assert.match(r,/TASK200_ROLLBACK_EVIDENCE_OR_SESSION_PRESENT/);
});
