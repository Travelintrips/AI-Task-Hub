export function verifyOwnerVpsStoragePermit(envelope: unknown, options: {
  trustConfigPath: string; expectedUid: number; expectedPreviewDigest: string;
  expectedResourceFingerprint: string; expectedCategory: string; expectedResourceId: string;
  consumeNonce: (claims: Record<string, unknown>) => Promise<boolean>;
}): Promise<Record<string, any> & { nonceConsumed: true; verified: true }>;
