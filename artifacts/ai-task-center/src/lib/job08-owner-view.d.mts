export const HUB_ORIGIN: string;
export const CORE_PAGE: string;
export const PURPOSE: string;
export type OwnerView = {
  jobId: string;
  hubTaskId: number;
  sourceState: string;
  approvalDeadline: string;
  finalAck: boolean;
  receiptId: string | null;
};
export function safeOwnerView(registration: unknown): OwnerView | null;
export function canOpenCore(view: OwnerView | null, now?: number): boolean;
