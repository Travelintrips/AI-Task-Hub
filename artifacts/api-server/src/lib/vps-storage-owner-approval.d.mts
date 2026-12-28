export function vpsStorageApprovalPreviewDigest(inventory: Record<string, any>, categoryId: string, resourceId: string): {
  previewDigest: string; resourceFingerprint: string; category: string; resourceId: string;
};

export function isVpsStorageApprovalActorBound(payload: Record<string, any>, options: { userId: string | number; email: string; expectedKeyId: string }): boolean;
