import { loadVpsStorageTrustConfig } from "./trust-config.mjs";
import { verifyAndConsumeVpsDeletionPermit } from "./verified-permit-consumption.mjs";

/**
 * Root-configured verifier boundary for a future DEV-only host executor.
 * It verifies and consumes a one-use nonce but performs NO resource operation.
 */
export async function verifyOwnerVpsStoragePermit(envelope, {
  trustConfigPath = "/etc/ai-task/vps-storage-deletion/trusted-keys.json",
  consumeNonce,
  expectedPreviewDigest,
  expectedResourceFingerprint,
  expectedCategory,
  expectedResourceId,
  nowMs = Date.now(),
  expectedUid = 0,
} = {}) {
  if (typeof consumeNonce !== "function") {
    throw new Error("durable nonce consumer required");
  }
  const trust = await loadVpsStorageTrustConfig(trustConfigPath, { expectedUid });
  return verifyAndConsumeVpsDeletionPermit(envelope, {
    keys: trust.keys,
    consumeNonce,
    expectedPreviewDigest,
    expectedResourceFingerprint,
    expectedCategory,
    expectedResourceId,
    nowMs,
  });
}
