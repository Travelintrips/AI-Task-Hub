import test from "node:test";
import assert from "node:assert/strict";
import { vpsStorageApprovalPreviewDigest, createVpsStorageOwnerConfirmationClaims } from "./vps-storage-owner-approval.mjs";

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


test("Owner confirmation claims bind the authenticated Owner and one selected DEV resource", () => {
  const claims = createVpsStorageOwnerConfirmationClaims({
    userId: 42, email: "owner@example.test", category: "docker-images",
    resourceId: "sha256:" + "1".repeat(64), resourceFingerprint: "b".repeat(64),
    previewDigest: "c".repeat(64), nowMs: Date.parse("2026-12-29T00:00:00.000Z"),
  });
  assert.equal(claims.environment, "CST-DEV");
  assert.equal(claims.requesterSubject, "vps-storage-panel:42");
  assert.equal(claims.approverSubject, "owner@example.test");
  assert.equal(claims.maxOperations, 1);
  assert.equal(claims.expiresAt, "2026-12-29T00:04:00.000Z");
  assert.match(claims.nonce, /^[0-9a-f-]{36}$/);
  assert.match(claims.permitId, /^[0-9a-f-]{36}$/);
});

test("Owner confirmation rejects malformed or multi-resource scope", () => {
  const base = { userId: 42, email: "owner@example.test", category: "docker-images",
    resourceId: "image-1", resourceFingerprint: "b".repeat(64), previewDigest: "c".repeat(64) };
  assert.throws(() => createVpsStorageOwnerConfirmationClaims({ ...base, category: "volumes" }));
  assert.throws(() => createVpsStorageOwnerConfirmationClaims({ ...base, email: "" }));
  assert.throws(() => createVpsStorageOwnerConfirmationClaims({ ...base, resourceFingerprint: "bad" }));
  assert.throws(() => createVpsStorageOwnerConfirmationClaims({ ...base, previewDigest: "bad" }));
});
