export interface VpsStorageOwnerHostClaims {
  environment: "CST-DEV";
  category: "docker-images" | "dev-artifacts";
  resourceId: string;
  resourceFingerprint: string;
  previewDigest: string;
  permitId: string;
  nonce: string;
  identityCompany: string;
}

export interface VpsStorageHostVerification {
  status: "verified-noop-only";
  environment: "CST-DEV";
  owner: string;
  permitId: string;
  resourceId: string;
  resourceFingerprint: string;
  sourcePR: number;
  sourceCommit: string;
  resourceOperations: 0;
  deletionEnabled: false;
}

export function verifyVpsStorageOwnerOnHost(input: {
  claims: VpsStorageOwnerHostClaims;
  inventoryGeneratedAt: string;
  identityCompany: string;
  socketPath?: string;
  timeoutMs?: number;
}): Promise<VpsStorageHostVerification>;
