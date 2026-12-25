import assert from "node:assert/strict";import {test} from "node:test";import {readFileSync} from "node:fs";
const route=readFileSync("artifacts/api-server/src/routes/gpt02-operational-decision.ts","utf8");
const page=readFileSync("artifacts/ai-task-center/src/pages/gpt02-task200-owner-preview.tsx","utf8");
test("Task200 approval derives claims server-side and rejects stale preview hashes",()=>{
 assert.match(route,/readPreparationFacts\(200,"default"/);assert.match(route,/TASK200_FACTS_CHANGED_REFRESH_PREVIEW/);
 assert.match(route,/req\.body\.confirmedFactsSha256/);assert.doesNotMatch(route,/req\.body\.claims/);
 assert.match(route,/randomBytes\(32\)/);assert.match(route,/expiresAtMs=issuedAtMs\+120000/);
});
test("Task200 Owner -> Issuer -> Grant is sequential and receipt checked",()=>{
 assert.ok(route.indexOf("await createRequestDecisionWriter")<route.indexOf("await ownerSign("));
 assert.ok(route.indexOf("await ownerSign(")<route.indexOf("await issuerSign("));
 assert.ok(route.indexOf("await issuerSign(")<route.indexOf("await issueGrant("));
 assert.match(route,/OWNER_SIGNER_RECEIPT_INVALID/);assert.match(route,/ISSUER_SIGNER_RECEIPT_INVALID/);
 assert.match(route,/GRANT_ISSUER_RECEIPT_INVALID/);assert.match(route,/retryPermitted:false/);
});
test("Task200 UI requires review and explicit intent",()=>{
 assert.match(page,/confirmedFactsSha256:data\.factsSha256/);assert.match(page,/x-gpt02-intent/);
 assert.match(page,/window\.confirm/);assert.match(page,/disabled=\{!reviewed\|\|!data\.preparationEligible/);
});
