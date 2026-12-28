import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canAdvanceJobWaDeliveryStatus } from "../src/lib/ai-job-wa-delivery-status.ts";

test("allow only explicit receipt advances for queued/sent/delivered", () => {
  const states = ["pending", "queued", "processing", "sent", "delivered", "read", "failed", "skipped", "unknown"];
  const expected = { queued: ["sent", "delivered", "read", "failed"], sent: ["delivered", "read", "failed"], delivered: ["read"] };
  for (const current of states) for (const incoming of states) {
    assert.equal(canAdvanceJobWaDeliveryStatus(current, incoming), (expected[current] ?? []).includes(incoming), current + " -> " + incoming);
  }
});

test("out-of-order duplicate receipt stream preserves confirmed delivery", () => {
  let status = "queued";
  for (const incoming of ["delivered", "sent", "processing", "failed", "delivered", "read", "sent", "failed"]) {
    if (canAdvanceJobWaDeliveryStatus(status, incoming)) status = incoming;
  }
  assert.equal(status, "read");
  assert.equal(canAdvanceJobWaDeliveryStatus("sent", "failed"), true);
});

test("reconciliation binds update to observed row, status, message and recipient; count only committed updates", () => {
  const source = readFileSync(new URL("../src/lib/ai-job-wa-delivery.ts", import.meta.url), "utf8");
  const start = source.indexOf("if (!receipt || !canAdvanceJobWaDeliveryStatus(");
  assert.ok(start >= 0);
  const update = source.slice(start, source.indexOf("confirmed += updated.length;", start) + "confirmed += updated.length;".length);
  for (const condition of [
    "eq(whatsappNotificationsTable.id, notification.id)",
    "eq(whatsappNotificationsTable.status, notification.status)",
    "eq(whatsappNotificationsTable.externalMessageId, notification.externalMessageId)",
    "eq(whatsappNotificationsTable.recipientPhone, expectedRecipient)",
    'eq(whatsappNotificationsTable.templateName, "ai_core_job_digest")',
    ".returning({ id: whatsappNotificationsTable.id })",
    "confirmed += updated.length;",
  ]) assert.ok(update.includes(condition), condition);
  assert.ok(source.includes("if (!jobWaConfig().ready || inProgress)"));
});
