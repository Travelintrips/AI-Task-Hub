export function recordSyntheticPermitSimulation(claims: Record<string, any>, options: {
  receiptDir: string; expectedUid?: number;
}): Promise<{ status: string; operationCount: number; receipts: Array<{ receiptId: string; phase: string }> }>;
