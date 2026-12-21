import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { HUB_ORIGIN, CORE_PAGE, PURPOSE, safeOwnerView, canOpenCore } from "../src/lib/job08-owner-view.mjs";
const jobId = randomUUID(), resultId = randomUUID(), receiptId = randomUUID();
const now = Date.parse("2026-12-21T10:00:00Z");
const secret = "b".repeat(64);
const reserved = { purpose: PURPOSE, jobId, hubTaskId: 196, approvalDeadline: new Date(now + 600_000).toISOString(),
  sourceState: "RESERVED", genericDispatchPermitted: false, modelRequestsPermitted: false, ownerApprovalRef: secret };
const final = { ...reserved, sourceState: "COMPLETED", resultId,
  receipt: { jobId, hubTaskId: 196, resultId, receiptId, acknowledgedAt: new Date(now + 1_000).toISOString(),
    ackState: "FINAL_ACK_PASS", finalAckVerified: true } };
test("exact fixed DEV Core page, no query, fragment, or user info", () => {
  assert.equal(HUB_ORIGIN, "https://dev-ai-task.cstlogistic.co.id");
  const url = new URL(CORE_PAGE);
  assert.equal(url.href, "https://dev.cstlogistic.co.id/api/ai/agent-runtime/dev/job08-onejob/approval");
  assert.equal(url.search + url.hash + url.username + url.password, "");
});
test("display projection strips all opaque approval and auth data", () => {
  const projected = safeOwnerView({...reserved, password: "x", token: "x", ownerApprovalRef: secret});
  assert.deepEqual(Object.keys(projected).sort(), ["approvalDeadline","finalAck","hubTaskId","jobId","receiptId","sourceState"]);
  assert.ok(!JSON.stringify(projected).includes(secret));
  assert.equal(projected.finalAck, false);
  assert.equal(canOpenCore(projected, now), true);
  assert.equal(canOpenCore(projected, now + 600_000), false);
});
test("reject malformed or non-isolated, prior task, wrong purpose/state", () => {
  for (const patch of [{purpose:"other"},{modelRequestsPermitted:true},{genericDispatchPermitted:true},{hubTaskId:194},
    {hubTaskId:195},{hubTaskId:"196"},{jobId:"not-uuid"},{approvalDeadline:"bad"},{sourceState:"PASS"}]) {
    assert.equal(safeOwnerView({...reserved,...patch}), null);
  }
});
test("final ACK rendered only from exact persisted receipt association", () => {
  assert.equal(safeOwnerView(final).finalAck,true);
  assert.equal(safeOwnerView(final).receiptId,receiptId);
  assert.equal(canOpenCore(safeOwnerView(final),now),false);
  for (const patch of [{jobId:randomUUID()},{hubTaskId:197},{resultId:randomUUID()},{receiptId:"bad"},
    {acknowledgedAt:"bad"},{ackState:"PASS"},{finalAckVerified:false}]) {
    const rejected=safeOwnerView({...final,receipt:{...final.receipt,...patch}});
    assert.equal(rejected.finalAck,false);
    assert.equal(rejected.receiptId,null);
  }
  assert.equal(safeOwnerView({...final,receipt:null}).finalAck,false);
});
test("page only same-origin authenticated API; Core link cannot receive opener or reference", () => {
  const page=readFileSync(new URL("../src/pages/job08-owner-approval.tsx", import.meta.url),"utf8");
  assert.match(page,/Authorization: "Bearer " \+ token/);
  assert.match(page,/purpose: PURPOSE, approve: true/);
  assert.match(page,/redirect: "error"/);
  assert.match(page,/href=\{CORE_PAGE\} target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(page,/postMessage|ownerApprovalRef|localStorage|sessionStorage|console\.|\/receiver\/ack/);
  assert.match(page,/disabled=\{!checked \|\| busy\}/);
  assert.match(page,/view\?\.finalAck \? "PASS terverifikasi"/);
  const app=readFileSync(new URL("../src/App.tsx", import.meta.url),"utf8");
  assert.match(app,/path="\/job08-approval"[^\n]+https:\/\/dev-ai-task\.cstlogistic\.co\.id/);
});

test("owner-only DEV sidebar and mobile re-entry after Google login",()=>{
  const layout=readFileSync(new URL("../src/components/layout/app-layout.tsx",import.meta.url),"utf8");
  assert.match(layout,/const job08OwnerDev = window.location.origin === HUB_ORIGIN && user\?\.role === "super_admin" && user.companyId === "default" && user.isActive === true/);
  assert.match(layout,/job08OwnerDev \? \[\{ name: "JOB-08 DEV", href: "\/job08-approval"/);
  assert.match(layout,/job08OwnerDev && location !== "\/job08-approval"/);
});
