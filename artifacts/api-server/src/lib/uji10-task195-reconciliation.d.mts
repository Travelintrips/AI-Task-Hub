export interface Uji10Trust {
  enabled?: boolean; environment?: string; companyId?: string; taskId?: number;
  sessionId?: string; runId?: string; resultSha256?: string; sourceLogSha256?: string;
  sourcePublicKey?: string; sourceFingerprint?: string; receiverPublicKey?: string; receiverFingerprint?: string;
}
export function verifyTrustConfiguration(trust: Uji10Trust): unknown;
export function verifySourceSignatureAdmission(trust: Uji10Trust, proof: unknown): boolean;
