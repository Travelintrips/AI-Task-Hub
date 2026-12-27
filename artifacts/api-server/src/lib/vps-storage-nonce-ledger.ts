import type { PoolClient } from "pg";

export type PermitNonceClaims = {
  nonce: string;
  permitId: string;
  environment: "CST-DEV";
  previewDigest: string;
  resourceFingerprint: string;
  requesterSubject: string;
  approverSubject: string;
  issuedAt: string;
  expiresAt: string;
};

/**
 * Atomically consumes a nonce in a durable PostgreSQL transaction.
 * The caller must supply a dedicated least-privilege client that can INSERT
 * but cannot UPDATE/DELETE the ledger. No shared app pool or fallback is used.
 * The SQL migration is source-only until separately approved and applied to
 * an isolated DEV database.
 */
export async function consumeVpsDeletionPermitNonce(
  client: Pick<PoolClient, "query">,
  claims: PermitNonceClaims,
): Promise<boolean> {
  if (claims.environment !== "CST-DEV" ||
      claims.requesterSubject === claims.approverSubject ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.nonce) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.permitId) ||
      !/^[0-9a-f]{64}$/.test(claims.previewDigest) ||
      !/^[0-9a-f]{64}$/.test(claims.resourceFingerprint)) {
    throw new Error("invalid nonce ledger claims");
  }
  const issued = Date.parse(claims.issuedAt);
  const expires = Date.parse(claims.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) ||
      expires <= issued || expires - issued > 300_000) {
    throw new Error("invalid nonce ledger lifetime");
  }

  await client.query("BEGIN");
  try {
    const result = await client.query(
      "INSERT INTO vps_storage_private.deletion_permit_nonces " +
      "(nonce, permit_id, environment, preview_digest, resource_fingerprint, " +
      "requester_subject, approver_subject, issued_at, expires_at) " +
      "VALUES ($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8::timestamptz,$9::timestamptz) " +
      "ON CONFLICT DO NOTHING RETURNING nonce",
      [claims.nonce, claims.permitId, claims.environment, claims.previewDigest,
       claims.resourceFingerprint, claims.requesterSubject, claims.approverSubject,
       claims.issuedAt, claims.expiresAt],
    );
    await client.query("COMMIT");
    return result.rowCount === 1;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
