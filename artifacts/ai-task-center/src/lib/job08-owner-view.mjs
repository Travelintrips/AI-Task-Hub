/** Browser-only display projection for the one-job Owner page. No credential handoff. */
export const HUB_ORIGIN = "https://dev-ai-task.cstlogistic.co.id";
export const CORE_PAGE = "https://dev.cstlogistic.co.id/api/ai/agent-runtime/dev/job08-onejob/approval";
export const PURPOSE = "master483-job08-v1";
const UUID4 = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function safeOwnerView(registration) {
  if (!registration || registration.purpose !== PURPOSE ||
    !UUID4.test(registration.jobId ?? "") || !Number.isSafeInteger(registration.hubTaskId) || registration.hubTaskId <= 195 ||
    registration.genericDispatchPermitted !== false || registration.modelRequestsPermitted !== false) return null;
  const states = ["RESERVED", "ADMITTED", "A_RUNNING", "A_CHECKPOINTED", "B_RUNNING", "COMPLETED"];
  if (!states.includes(registration.sourceState) || !Number.isFinite(Date.parse(registration.approvalDeadline))) return null;
  const receipt = registration.receipt;
  const finalAck = registration.sourceState === "COMPLETED" && receipt?.finalAckVerified === true &&
    receipt.ackState === "FINAL_ACK_PASS" && receipt.jobId === registration.jobId &&
    receipt.hubTaskId === registration.hubTaskId && UUID4.test(registration.resultId ?? "") &&
    receipt.resultId === registration.resultId && UUID4.test(receipt.receiptId ?? "") &&
    Number.isFinite(Date.parse(receipt.acknowledgedAt));
  // The approval ref is intentionally NOT projected. It is neither put in React
  // state, rendered, copied, logged, stored nor sent cross-origin.
  return {
    jobId: registration.jobId, hubTaskId: registration.hubTaskId,
    sourceState: registration.sourceState, approvalDeadline: registration.approvalDeadline,
    finalAck, receiptId: finalAck ? receipt.receiptId : null,
  };
}

export function canOpenCore(view, now = Date.now()) {
  return !!view && view.sourceState === "RESERVED" && Date.parse(view.approvalDeadline) > now;
}
