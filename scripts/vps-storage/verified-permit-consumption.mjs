import { verifyDeletionPermit } from "./permit-verifier.mjs";

/**
 * Verify a detached Ed25519 permit and atomically consume its nonce using
 * a caller-provided dedicated durable ledger adapter.
 *
 * This function authorizes no resource operation. It only returns verified
 * claims after successful durable nonce consumption. The host executor must
 * still independently re-check live resource state and append its own
 * intent/completion receipts before any later separately authorized action.
 */
export async function verifyAndConsumeVpsDeletionPermit(envelope, options) {
  if (!options || typeof options.consumeNonce !== "function") {
    throw new Error("durable nonce consumer required");
  }
  const { consumeNonce, ...verificationOptions } = options;
  const claims = await verifyDeletionPermit(envelope, {
    ...verificationOptions,
    // Replay detection is repeated atomically by consumeNonce after signature
    // verification; no in-memory precheck is trusted for one-use semantics.
    isNonceConsumed: async () => false,
  });
  const consumed = await consumeNonce(claims);
  if (consumed !== true) throw new Error("permit nonce already consumed or ledger unavailable");
  return Object.freeze({ ...claims, nonceConsumed: true });
}
