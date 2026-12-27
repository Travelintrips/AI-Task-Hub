import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, resolve, sep } from "node:path";
import { verifyOwnerVpsStoragePermit } from "./owner-permit-verifier.mjs";

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) =>
    JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
}

/**
 * A deliberately isolated adapter: image identities live only in memory;
 * artifact bytes may exist only below a mkdtemp directory in os.tmpdir().
 * This module has no Docker, shell, host socket, or production path access.
 */
export class SyntheticVpsResourceStore {
  constructor(root) {
    const resolved = resolve(root);
    const tempRoot = resolve(tmpdir()) + sep;
    if (!resolved.startsWith(tempRoot) || !basename(resolved).startsWith("vps-storage-synthetic-")) {
      throw new Error("synthetic temporary root required");
    }
    this.root = resolved;
    this.images = new Set();
  }

  addImage(imageId) {
    if (typeof imageId !== "string" || !/^sha256:[a-f0-9]{64}$/.test(imageId)) {
      throw new Error("synthetic immutable image digest required");
    }
    this.images.add(imageId);
    return imageId;
  }

  imageFingerprint(imageId) {
    if (!this.images.has(imageId)) throw new Error("synthetic image missing");
    return sha256(canonical({ category: "docker-images", resourceId: imageId, state: "present" }));
  }

  async addArtifact(name, bytes) {
    if (typeof name !== "string" || !/^synthetic-[a-f0-9]{8}\.tmp$/.test(name)) {
      throw new Error("synthetic artifact name required");
    }
    const path = resolve(this.root, name);
    if (dirname(path) !== this.root) throw new Error("synthetic artifact escaped root");
    const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    return path;
  }

  async artifactFingerprint(path) {
    const st = await lstat(path);
    if (!st.isFile() || st.isSymbolicLink() || dirname(resolve(path)) !== this.root ||
        !resolve(path).startsWith(this.root + sep)) throw new Error("artifact outside synthetic root");
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    let bytes;
    try { bytes = await handle.readFile(); } finally { await handle.close(); }
    return sha256(canonical({
      category: "dev-artifacts", resourceId: resolve(path),
      contentDigest: sha256(bytes), device: st.dev, inode: st.ino,
    }));
  }

  async deleteVerified(claims) {
    if (claims.category === "docker-images") {
      const actual = this.imageFingerprint(claims.resourceId);
      if (actual !== claims.resourceFingerprint) throw new Error("synthetic image fingerprint changed");
      this.images.delete(claims.resourceId);
      return;
    }
    if (claims.category === "dev-artifacts") {
      const path = resolve(claims.resourceId);
      if (dirname(path) !== this.root || !path.startsWith(this.root + sep)) {
        throw new Error("artifact outside synthetic root");
      }
      const actual = await this.artifactFingerprint(path);
      if (actual !== claims.resourceFingerprint) throw new Error("synthetic artifact fingerprint changed");
      const st = await lstat(path);
      if (!st.isFile() || st.isSymbolicLink()) throw new Error("synthetic artifact identity changed");
      const { unlink } = await import("node:fs/promises");
      await unlink(path);
      return;
    }
    throw new Error("unsupported synthetic resource category");
  }

  async exists(category, resourceId) {
    if (category === "docker-images") return this.images.has(resourceId);
    if (category === "dev-artifacts") {
      try { const st = await lstat(resourceId); return st.isFile() && !st.isSymbolicLink(); }
      catch { return false; }
    }
    return false;
  }
}

/** Simulation receipts are test-only files under a private temporary directory. */
async function writeSyntheticReceipt(receiptDir, receipt) {
  const st = await lstat(receiptDir);
  if (!st.isDirectory() || st.isSymbolicLink() || (st.mode & 0o777) !== 0o700 ||
      (typeof process.getuid === "function" && st.uid !== process.getuid())) {
    throw new Error("synthetic receipt directory must be caller-owned mode 0700");
  }
  const path = resolve(receiptDir, receipt.receiptId + ".json");
  const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { await handle.writeFile(JSON.stringify(receipt) + "\n"); await handle.sync(); }
  finally { await handle.close(); }
}

/**
 * Executes one operation against SyntheticVpsResourceStore only.
 * The permit is Ed25519-verified and nonce-consumed before receipts/action.
 */
export async function executeVerifiedSyntheticVpsOperation(envelope, {
  trustConfigPath,
  consumeNonce,
  expectedPreviewDigest,
  store,
  receiptDir,
  nowMs = Date.now(),
  expectedUid = process.getuid?.(),
} = {}) {
  if (!(store instanceof SyntheticVpsResourceStore)) throw new Error("synthetic resource store required");
  if (typeof consumeNonce !== "function") throw new Error("durable nonce consumer required");
  const claims = envelope?.payload;
  if (!claims || claims.environment !== "CST-DEV" || claims.maxOperations !== 1) {
    throw new Error("single-operation CST-DEV permit required");
  }
  const currentFingerprint = claims.category === "docker-images"
    ? store.imageFingerprint(claims.resourceId)
    : claims.category === "dev-artifacts"
      ? await store.artifactFingerprint(claims.resourceId)
      : null;
  if (!currentFingerprint) throw new Error("unsupported synthetic resource category");

  const verified = await verifyOwnerVpsStoragePermit(envelope, {
    trustConfigPath,
    consumeNonce,
    expectedPreviewDigest,
    expectedResourceFingerprint: currentFingerprint,
    expectedCategory: claims.category,
    expectedResourceId: claims.resourceId,
    nowMs,
    expectedUid,
  });

  const base = {
    version: 1,
    environment: "CST-DEV",
    permitId: verified.permitId,
    nonce: verified.nonce,
    category: verified.category,
    resourceId: verified.resourceId,
    resourceFingerprint: verified.resourceFingerprint,
    previewDigest: verified.previewDigest,
    actor: verified.requesterSubject,
    approver: verified.approverSubject,
    mode: "synthetic-only",
    timestamp: new Date(nowMs).toISOString(),
  };
  await writeSyntheticReceipt(receiptDir, {
    ...base, receiptId: randomUUID(), phase: "intent", result: "SYNTHETIC_OPERATION_ONLY",
  });
  await store.deleteVerified(verified);
  await writeSyntheticReceipt(receiptDir, {
    ...base, receiptId: randomUUID(), phase: "complete", result: "SYNTHETIC_RESOURCE_REMOVED",
  });
  return Object.freeze({
    status: "synthetic-operation-complete",
    operationCount: 1,
    environment: "CST-DEV",
    resourceCategory: verified.category,
    resourceId: verified.resourceId,
    nonceConsumed: true,
    destructiveOperationsOnHost: 0,
  });
}
