import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

/**
 * Synthetic-only receipt simulator. It has no Docker, filesystem deletion,
 * shell, socket, or host executor integration.
 */
export async function recordSyntheticPermitSimulation(claims, {
  receiptDir,
  now = () => new Date(),
  expectedUid = process.getuid?.(),
} = {}) {
  if (!claims || claims.verified !== true || claims.nonceConsumed !== true ||
      claims.environment !== "CST-DEV" || claims.maxOperations !== 1 ||
      !["docker-images", "dev-artifacts"].includes(claims.category) ||
      typeof claims.permitId !== "string" || typeof claims.nonce !== "string" ||
      typeof claims.resourceFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(claims.resourceFingerprint) ||
      typeof claims.previewDigest !== "string" || !/^[a-f0-9]{64}$/.test(claims.previewDigest)) {
    throw new Error("verified synthetic claims required");
  }
  if (typeof receiptDir !== "string" || !receiptDir.startsWith("/")) {
    throw new Error("absolute synthetic receipt directory required");
  }
  const dir = await lstat(receiptDir);
  if (!dir.isDirectory() || dir.isSymbolicLink() ||
      (expectedUid !== undefined && dir.uid !== expectedUid) ||
      (dir.mode & 0o777) !== 0o700) {
    throw new Error("synthetic receipt directory must be owned by caller mode 0700");
  }

  const timestamp = now().toISOString();
  const base = {
    version: 1,
    environment: "CST-DEV",
    permitId: claims.permitId,
    nonce: claims.nonce,
    category: claims.category,
    resourceFingerprint: claims.resourceFingerprint,
    previewDigest: claims.previewDigest,
    actor: claims.requesterSubject,
    approver: claims.approverSubject,
    timestamp,
    mode: "synthetic-no-op",
  };
  const receipts = [
    { ...base, receiptId: randomUUID(), phase: "intent", result: "SIMULATION_ONLY" },
    { ...base, receiptId: randomUUID(), phase: "complete", result: "NO_RESOURCE_OPERATION" },
  ];

  for (const receipt of receipts) {
    const path = join(receiptDir, receipt.receiptId + ".json");
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
      await handle.writeFile(JSON.stringify(receipt) + "\n", "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  return Object.freeze({ status: "simulation-recorded", operationCount: 0, receipts });
}
