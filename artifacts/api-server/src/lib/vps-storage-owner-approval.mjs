import { createHash } from "node:crypto";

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


export function isVpsStorageApprovalActorBound(payload, { userId, email, expectedKeyId }) {
  return Boolean(payload && typeof payload === "object" &&
    payload.requesterSubject === `vps-storage-panel:${userId}` &&
    payload.approverSubject === email &&
    payload.keyId === expectedKeyId &&
    payload.environment === "CST-DEV" && payload.maxOperations === 1);
}
