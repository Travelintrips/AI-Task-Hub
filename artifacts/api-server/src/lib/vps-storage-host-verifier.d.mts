export interface VpsStorageOwnerHostClaims {
  environment: "CST-DEV";
  category: "dev-artifacts";
  resourceId: "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985";
  resourceFingerprint: string;
  previewDigest: string;
  permitId: string;
  nonce: string;
}

export interface VpsStorageHostExecution {
  status: "owner-confirmed-worktree-removed";
  environment: "CST-DEV";
  owner: string;
  permitId: string;
  resourceId: "/opt/sc-sixflow-dev-releases/audit-pr912-635fc985";
  resourceOperations: 1;
  deletionEnabled: true;
  branchPreserved: "fix/audit-pr912-definition-parity-20261213";
  receipt: string;
}

export function executeVpsStorageOwnerWorktreeRemoval(input: {
  claims: VpsStorageOwnerHostClaims;
  inventoryGeneratedAt: string;
  identityCompany: string;
  socketPath?: string;
  timeoutMs?: number;
}): Promise<VpsStorageHostExecution>;
