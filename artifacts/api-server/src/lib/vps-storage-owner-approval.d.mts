export function vpsStorageApprovalPreviewDigest(inventory: Record<string, any>, categoryId: string, resourceId: string): {
  previewDigest: string; resourceFingerprint: string; category: string; resourceId: string;
};

export function createVpsStorageOwnerConfirmationClaims(options: {
  userId: string | number; email: string; category: string; resourceId: string;
  resourceFingerprint: string; previewDigest: string; nowMs?: number;
}): Record<string, any>;
