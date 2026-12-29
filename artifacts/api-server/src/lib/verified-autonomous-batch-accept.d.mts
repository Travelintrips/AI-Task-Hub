export interface VerifiedBridgeSnapshot {
  id: string;
  source: string;
  external_id: string;
  status: string;
  callback_id: string | null;
  owner: string | null;
  result_verified_at: string | Date | null;
  callback_received_at: string | Date | null;
}
export interface VerifiedAutonomousBatchInput {
  devOnly: boolean;
  batchId: string;
  jobKey: string;
  tenant: string;
  companyId: string;
  batchStatus: string;
  evidence: unknown;
  bridgeJobId: string | null;
  bridgeCallbackId: string | null;
  bridge: VerifiedBridgeSnapshot | null;
  events: {resultCount: number;ackCount: number;receiverIndependent: boolean} | null;
}
export function evaluateVerifiedAutonomousBatchAcceptance(
  input: VerifiedAutonomousBatchInput
): {allowed:boolean;reason:string};
