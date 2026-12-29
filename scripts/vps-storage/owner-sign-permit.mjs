import { constants } from "node:fs";
import { open, readFile } from "node:fs/promises";
import { createPrivateKey, createPublicKey, createHash, sign } from "node:crypto";
import { canonicalJson } from "./permit-verifier.mjs";

const REQUIRED = [
  "version", "environment", "permitId", "nonce", "keyId", "category",
  "resourceId", "resourceFingerprint", "previewDigest", "requesterSubject",
  "approverSubject", "approvalReference", "reason", "issuedAt", "expiresAt",
  "maxOperations",
];

export async function signVpsStoragePermitLocally(payload, privateKeyPath, {
  expectedOwnerUid = process.getuid?.(),
  nowMs = Date.now(),
} = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      Object.keys(payload).length !== REQUIRED.length ||
      REQUIRED.some(key => !Object.hasOwn(payload, key))) {
    throw new Error("invalid permit schema");
  }
  if (payload.version !== 1 || payload.environment !== "CST-DEV" ||
      payload.maxOperations !== 1 ||
      !["docker-images", "dev-artifacts"].includes(payload.category) ||
      payload.requesterSubject === payload.approverSubject) {
    throw new Error("invalid permit scope or approver separation");
  }
  const issued = Date.parse(payload.issuedAt);
  const expires = Date.parse(payload.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) ||
      issued > nowMs + 30000 || expires <= nowMs ||
      expires <= issued || expires - issued > 300000) {
    throw new Error("invalid permit lifetime");
  }
  if (typeof privateKeyPath !== "string" || !privateKeyPath.startsWith("/")) {
    throw new Error("absolute Owner-local key path required");
  }

  const handle = await open(privateKeyPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = await handle.stat();
    if (!st.isFile() || st.nlink !== 1 ||
        (expectedOwnerUid !== undefined && st.uid !== expectedOwnerUid) ||
        (st.mode & 0o777) !== 0o600) {
      throw new Error("Owner private key must be a single-link regular file owned by Owner with mode 0600");
    }
    const pem = await handle.readFile();
    const key = createPrivateKey(pem);
    if (key.asymmetricKeyType !== "ed25519") throw new Error("Owner key must be Ed25519");
    const signature = sign(null, Buffer.from(canonicalJson(payload), "utf8"), key).toString("base64url");
    return Object.freeze({ payload, signature });
  } finally {
    await handle.close();
  }
}
export async function readVpsStorageOwnerPublicKeyLocally(privateKeyPath, {
  expectedOwnerUid = process.getuid?.(),
} = {}) {
  if (typeof privateKeyPath !== "string" || !privateKeyPath.startsWith("/")) {
    throw new Error("absolute Owner-local key path required");
  }
  const handle = await open(privateKeyPath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const st = await handle.stat();
    if (!st.isFile() || st.nlink !== 1 ||
        (expectedOwnerUid !== undefined && st.uid !== expectedOwnerUid) ||
        (st.mode & 0o777) !== 0o600) {
      throw new Error("Owner private key must be a single-link regular file owned by Owner with mode 0600");
    }
    const privateKey = createPrivateKey(await handle.readFile());
    if (privateKey.asymmetricKeyType !== "ed25519") {
      throw new Error("Owner key must be Ed25519");
    }
    const publicKey = createPublicKey(privateKey);
    const der = publicKey.export({ type: "spki", format: "der" });
    return Object.freeze({
      algorithm: "Ed25519",
      publicKeyPem: publicKey.export({ type: "spki", format: "pem" }),
      fingerprintSha256: createHash("sha256").update(der).digest("hex"),
    });
  } finally {
    await handle.close();
  }
}

