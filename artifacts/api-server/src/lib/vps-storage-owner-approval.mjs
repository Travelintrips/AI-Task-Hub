import { createHash, randomUUID } from "node:crypto";

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
}

/** Stable digest of the exact selected live inventory item, not client-supplied labels. */
export function vpsStorageApprovalPreviewDigest(inventory, categoryId, resourceId) {
  if (!inventory || inventory.readOnly !== true || typeof inventory.generatedAt !== "string" ||
      !Array.isArray(inventory.categories) || typeof categoryId !== "string" ||
      typeof resourceId !== "string") throw new Error("invalid current inventory snapshot");
  const category = inventory.categories.find(x => x?.id === categoryId);
  const item = category?.items?.find(x => x?.id === resourceId);
  if (!item || item.protected !== true || typeof item.resourceFingerprint !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.resourceFingerprint)) throw new Error("resource unavailable or fingerprint missing");
  const snapshot = {
    version: 1,
    environment: "CST-DEV",
    generatedAt: inventory.generatedAt,
    category: categoryId,
    resourceId,
    resourceFingerprint: item.resourceFingerprint,
  };
  const previewDigest = createHash("sha256").update(canonical(snapshot), "utf8").digest("hex");
  return Object.freeze({ previewDigest, resourceFingerprint: item.resourceFingerprint, category: categoryId, resourceId });
}


/** Creates a short-lived, single-use confirmation claim for an authenticated DEV Owner. */
export function createVpsStorageOwnerConfirmationClaims({
  userId, email, category, resourceId, resourceFingerprint, previewDigest, nowMs = Date.now(),
}) {
  if ((typeof userId !== "string" && typeof userId !== "number") || !String(userId) ||
      typeof email !== "string" || !email.includes("@") ||
      !["docker-images", "dev-artifacts"].includes(category) ||
      typeof resourceId !== "string" || !resourceId || resourceId.length > 160 ||
      typeof resourceFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(resourceFingerprint) ||
      typeof previewDigest !== "string" || !/^[a-f0-9]{64}$/.test(previewDigest) ||
      !Number.isFinite(nowMs)) throw new Error("invalid Owner confirmation scope");
  const issuedAt = new Date(nowMs).toISOString();
  return Object.freeze({
    version: 1, environment: "CST-DEV", permitId: randomUUID(), nonce: randomUUID(),
    keyId: "owner-session-confirmation", category, resourceId, resourceFingerprint, previewDigest,
    requesterSubject: `vps-storage-panel:${userId}`, approverSubject: email,
    approvalReference: `vps-storage-owner-confirmation:${randomUUID()}`,
    reason: "Authenticated Owner confirmation; synthetic no-op receipt only.",
    issuedAt, expiresAt: new Date(nowMs + 4 * 60_000).toISOString(), maxOperations: 1,
  });
}
