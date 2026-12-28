import test from "node:test";
import assert from "node:assert/strict";
import { vpsStorageApprovalPreviewDigest, isVpsStorageApprovalActorBound } from "./vps-storage-owner-approval.mjs";

const inventory = () => ({
  generatedAt: "2026-12-28T15:00:00.000Z",
  readOnly: true,
  categories: [{ id: "docker-images", items: [{
    id: "sha256:" + "1".repeat(64),
    name: "synthetic-image",
    protected: true,
    resourceFingerprint: "b".repeat(64),
  }] }],
});

test("approval preview digest binds exact live item fingerprint and inventory timestamp", () => {
  const source = inventory();
  const a = vpsStorageApprovalPreviewDigest(source, "docker-images", source.categories[0].items[0].id);
  const b = vpsStorageApprovalPreviewDigest(source, "docker-images", source.categories[0].items[0].id);
  assert.equal(a.previewDigest, b.previewDigest);
  assert.equal(a.resourceFingerprint, "b".repeat(64));
  source.categories[0].items[0].resourceFingerprint = "c".repeat(64);
  const changed = vpsStorageApprovalPreviewDigest(source, "docker-images", source.categories[0].items[0].id);
  assert.notEqual(a.previewDigest, changed.previewDigest);
});

test("approval preview rejects missing, unprotected, or malformed fingerprint", () => {
  const source = inventory();
  source.categories[0].items[0].protected = false;
  assert.throws(() => vpsStorageApprovalPreviewDigest(source, "docker-images", source.categories[0].items[0].id));
  source.categories[0].items[0].protected = true;
  source.categories[0].items[0].resourceFingerprint = "bad";
  assert.throws(() => vpsStorageApprovalPreviewDigest(source, "docker-images", source.categories[0].items[0].id));
  assert.throws(() => vpsStorageApprovalPreviewDigest(source, "missing", "missing"));
});


test("Owner permit must bind requester, authenticated approver, key ID and DEV one-op scope", () => {
  const payload = { requesterSubject: "vps-storage-panel:42", approverSubject: "owner@example.test", keyId: "owner-dell", environment: "CST-DEV", maxOperations: 1 };
  assert.equal(isVpsStorageApprovalActorBound(payload, { userId: 42, email: "owner@example.test", expectedKeyId: "owner-dell" }), true);
  assert.equal(isVpsStorageApprovalActorBound({ ...payload, approverSubject: "other@example.test" }, { userId: 42, email: "owner@example.test", expectedKeyId: "owner-dell" }), false);
  assert.equal(isVpsStorageApprovalActorBound({ ...payload, requesterSubject: "other" }, { userId: 42, email: "owner@example.test", expectedKeyId: "owner-dell" }), false);
  assert.equal(isVpsStorageApprovalActorBound({ ...payload, keyId: "old-key" }, { userId: 42, email: "owner@example.test", expectedKeyId: "owner-dell" }), false);
});
