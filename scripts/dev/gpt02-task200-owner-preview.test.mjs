import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
const api=readFileSync("artifacts/api-server/src/routes/gpt02-preparation.ts","utf8");
const ui=readFileSync("artifacts/ai-task-center/src/pages/gpt02-task200-owner-preview.tsx","utf8");
const app=readFileSync("artifacts/ai-task-center/src/App.tsx","utf8");
test("Task200 preview is fixed-scope, Google-gated and read-only",()=>{
 assert.match(api,/ai-tasks\/200\/gpt02-prepare-owner-preview/);
 assert.match(api,/hasRecentVerifiedGpt02DevGoogleOperator/);
 assert.match(api,/createHash\("sha256"\)/);
 assert.match(api,/decisionRecorded:false/);
 assert.match(api,/dispatchPermitted:false/);
 assert.match(api,/finalAckVerified:false/);
});
test("Task200 Owner UI is separate and cannot sign",()=>{
 assert.match(app,/gpt02-task200-owner-decision/);
 assert.match(ui,/factsSha256/);
 assert.match(ui,/Saya sudah meninjau fakta Task #200/);
 assert.match(ui,/disabled=\{!reviewed\|\|!data\.preparationEligible/);
 assert.match(ui,/method:\s*["']POST["']/);
 assert.match(ui,/gpt02-prepare-owner-decision/);
});
