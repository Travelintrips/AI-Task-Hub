import { createPublicKey, verify as verifySignature } from "node:crypto";

const REQUIRED = [
  "version", "environment", "permitId", "nonce", "keyId", "category",
  "resourceId", "resourceFingerprint", "previewDigest", "requesterSubject",
  "approverSubject", "approvalReference", "reason", "issuedAt", "expiresAt",
  "maxOperations",
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function exactKeys(value) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === REQUIRED.length &&
    REQUIRED.every((key) => Object.hasOwn(value, key));
}

function validateClaims(claims, nowMs) {
  if (!exactKeys(claims)) throw new Error("invalid permit schema");
  if (claims.version !== 1 || claims.environment !== "CST-DEV" ||
      claims.maxOperations !== 1) throw new Error("unsupported permit scope");
  if (!UUID.test(claims.permitId) || !UUID.test(claims.nonce)) throw new Error("invalid permit/nonce");
  if (!["docker-images", "dev-artifacts"].includes(claims.category)) throw new Error("invalid category");
  if (typeof claims.keyId !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(claims.keyId)) throw new Error("invalid key id");
  for (const key of ["resourceId", "requesterSubject", "approverSubject", "approvalReference", "reason"]) {
    if (typeof claims[key] !== "string" || !claims[key].trim() || claims[key].length > 512) throw new Error(`invalid ${key}`);
  }
  if (claims.requesterSubject === claims.approverSubject) throw new Error("independent approver required");
  if (!SHA256.test(claims.resourceFingerprint) || !SHA256.test(claims.previewDigest)) throw new Error("invalid fingerprint");
  const issued = Date.parse(claims.issuedAt);
  const expires = Date.parse(claims.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires)) throw new Error("invalid timestamps");
  if (expires <= issued || expires - issued > 300_000) throw new Error("invalid permit lifetime");
  if (issued > nowMs + 30_000 || expires <= nowMs) throw new Error("permit expired or not yet valid");
  return claims;
}

/**
 * Verify a detached Ed25519 permit.
 * keys maps keyId to a trusted public-key PEM supplied by root-owned configuration.
 * isNonceConsumed must query a durable, atomic host ledger; no production fallback exists.
 * This module only verifies authority. It does not execute or delete resources.
 */
export async function verifyDeletionPermit(envelope, {
  keys,
  isNonceConsumed,
  nowMs = Date.now(),
  expectedPreviewDigest,
  expectedResourceFingerprint,
  expectedCategory,
  expectedResourceId,
}) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope) ||
      Object.keys(envelope).sort().join(",") !== "payload,signature") throw new Error("invalid envelope");
  const { payload, signature } = envelope;
  validateClaims(payload, nowMs);
  if (typeof signature !== "string" || signature.length > 256 || !B64URL.test(signature)) throw new Error("invalid signature encoding");
  if (!keys || typeof keys !== "object" || !Object.hasOwn(keys, payload.keyId)) throw new Error("unknown signing key");
  const bytes = Buffer.from(canonicalJson(payload), "utf8");
  const key = createPublicKey(keys[payload.keyId]);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("signing key must be Ed25519");
  const sig = Buffer.from(signature, "base64url");
  if (sig.length !== 64 || !verifySignature(null, bytes, key, sig)) throw new Error("invalid permit signature");
  if (expectedPreviewDigest && payload.previewDigest !== expectedPreviewDigest) throw new Error("preview digest mismatch");
  if (expectedResourceFingerprint && payload.resourceFingerprint !== expectedResourceFingerprint) throw new Error("resource fingerprint mismatch");
  if (expectedCategory && payload.category !== expectedCategory) throw new Error("category mismatch");
  if (expectedResourceId && payload.resourceId !== expectedResourceId) throw new Error("resource identity mismatch");
  if (typeof isNonceConsumed !== "function") throw new Error("durable nonce ledger required");
  if (await isNonceConsumed(payload.nonce)) throw new Error("permit replay detected");
  return Object.freeze({ ...payload, verified: true });
}
